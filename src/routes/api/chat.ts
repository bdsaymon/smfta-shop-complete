import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, stepCountIs, type UIMessage } from "ai";

function sanitizeMessages(messages: UIMessage[]): UIMessage[] {
  return messages
    .filter((message) => message.id !== "welcome")
    .map((message) => {
      if (!Array.isArray(message.parts)) return message;
      const parts = message.parts.filter((part) => {
        const partType = part.type;
        if (typeof partType === "string" && partType.startsWith("tool-")) {
          return (part as { state?: string }).state === "output-available";
        }
        return partType !== "step-start";
      });
      return { ...message, parts };
    })
    .filter((message) => (Array.isArray(message.parts) ? message.parts.length > 0 : true));
}

const STREAM_MAX_TOKENS = 1400;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const MAX_INPUT_CHARS = 12_000;

function lastUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: string; parts?: unknown[] };
    if (m?.role !== "user") continue;
    return (m.parts ?? [])
      .map((p) => {
        const part = p as { type?: string; text?: string };
        return part?.type === "text" ? String(part.text ?? "") : "";
      })
      .join("")
      .trim();
  }
  return "";
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { authenticateAdminRequest } = await import("@/lib/admin-assistant.server");
          const auth = await authenticateAdminRequest(request);
          if (!auth.ok) return new Response(auth.message, { status: auth.status });

          const url = new URL(request.url);
          const chatId = url.searchParams.get("chatId");
          if (!chatId || !/^[0-9a-f-]{36}$/i.test(chatId)) {
            return Response.json({ messages: [] });
          }

          const { getTableRows } = await import("@/lib/app-db.server");
          const chat = getTableRows("ai_chats").find(
            (c) => c.id === chatId && c.user_id === auth.identity.userId,
          );
          const stored = Array.isArray(chat?.messages) ? chat.messages : [];
          return Response.json({ messages: stored });
        } catch (e) {
          console.error("[/api/chat:get]", e);
          return new Response(e instanceof Error ? e.message : "Error", { status: 500 });
        }
      },

      POST: async ({ request }) => {
        try {
          const { messages, chatId, lang, selectedKeyId } = (await request.json()) as {
            messages: UIMessage[];
            chatId?: string;
            lang?: "bn" | "en";
            selectedKeyId?: string;
          };

          const totalInputChars = (messages ?? [])
            .map((m) => JSON.stringify(m.parts ?? "").length)
            .reduce((sum, n) => sum + n, 0);
          if (totalInputChars > MAX_INPUT_CHARS) {
            return new Response(
              `Input too large — please trim the conversation (limit ${MAX_INPUT_CHARS} chars per request).`,
              { status: 413 },
            );
          }

          // Strict Admin-only auth
          const {
            authenticateAdminRequest,
            isConfirmation,
            wrapAdminAssistantTools,
          } = await import("@/lib/admin-assistant.server");
          const auth = await authenticateAdminRequest(request);
          if (!auth.ok) return new Response(auth.message, { status: auth.status });

          const { userId, email, isSuperAdmin } = auth.identity;

          // Rate limit per admin user in local DB
          const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
          const nowMs = Date.now();
          const windowStart = nowMs - RATE_LIMIT_WINDOW_MS;
          const logs = getTableRows("rate_limit_logs");
          const recentCount = logs.filter(
            (l) =>
              l.identifier === `admin_chat:${userId}` &&
              new Date(l.created_at).getTime() >= windowStart,
          ).length;
          if (recentCount >= RATE_LIMIT_MAX_REQUESTS) {
            return new Response("Rate limit exceeded — please wait a moment.", {
              status: 429,
              headers: { "Retry-After": "60" },
            });
          }
          logs.unshift({
            id: crypto.randomUUID(),
            identifier: `admin_chat:${userId}`,
            created_at: new Date().toISOString(),
          });
          if (logs.length > 500) logs.length = 500;
          saveStoreNow();

          // Resolve model STRICTLY from the isolated ADMIN AI chain (NEVER Website AI!)
          const {
            resolveChainHead,
            buildChainModel,
            loadAiChain,
            clearAiChainCache,
            markChainFailure,
          } = await import("@/lib/ai-chain.server");

          const hasSelectedKey = typeof selectedKeyId === "string" && selectedKeyId.trim().length > 0;
          let pick: { candidate: import("@/lib/ai-chain.server").ChainCandidate; model: string } | null =
            null;
          let chainErrors: string[] = [];

          if (hasSelectedKey) {
            const chain = await loadAiChain("admin");
            const selected = chain.find((c) => c.rowId === selectedKeyId);
            if (!selected || !selected.models.length) {
              return new Response(
                "Selected Admin AI provider not found or inactive. Configure an Admin AI provider in /admin/ai-settings.",
                { status: 400 },
              );
            }
            pick = { candidate: selected, model: selected.models[0]! };
          } else {
            const resolved = await resolveChainHead("admin");
            pick = resolved.pick;
            chainErrors = resolved.errors;
          }

          if (!pick) {
            return new Response(
              `কোনো Admin AI provider কাজ করছে না। /admin/ai-settings → "Admin AI Providers" ট্যাবে একটি valid API key যোগ ও Scan করুন। (Website AI এবং Admin AI সম্পূর্ণ আলাদা।) ${
                chainErrors.length ? `Checked: ${chainErrors.slice(0, 4).join(" | ")}` : ""
              }`,
              { status: 503 },
            );
          }

          let model;
          try {
            model = buildChainModel(pick.candidate, pick.model);
          } catch (e) {
            return new Response(e instanceof Error ? e.message : "Failed to build Admin AI model", {
              status: 400,
            });
          }

          const incomingMessages = sanitizeMessages(messages ?? []);
          const latestText = lastUserText(incomingMessages);
          const confirmed = isConfirmation(latestText);

          // Live local-DB Admin AI tools with Website AI isolation + Confirmation gate
          const { buildLocalAdminTools } = await import("@/lib/admin-ai-tools-local.server");
          const baseTools = buildLocalAdminTools({ userId, isSuperAdmin, email });
          const tools = wrapAdminAssistantTools(baseTools, {
            identity: { userId, email, isSuperAdmin },
            confirmed,
          });

          // Load private Admin AI extra prompt + confidential Copyright AI Guard (server-side only)
          const adminPromptRow = getTableRows("app_config").find(
            (r) => r.key === "admin_assistant_prompt",
          );
          const adminExtraPrompt = String(
            adminPromptRow?.value && typeof adminPromptRow.value === "object"
              ? (adminPromptRow.value.value ?? "")
              : (adminPromptRow?.value ?? ""),
          ).trim();

          const { buildConfidentialCopyrightPromptBlock } = await import(
            "@/lib/copyright-ai-guard.server"
          );
          const copyrightGuard = buildConfidentialCopyrightPromptBlock({
            userText: latestText,
            requestHost: request.headers.get("host"),
          });

          const baseSystem =
            lang === "en"
              ? `You are the dedicated Admin Panel AI Assistant for SMFTA SHOP.
You operate on a COMPLETELY SEPARATE system and provider configuration from the public Website AI.

CAPABILITIES:
- Manage Products, Categories, Orders, Users, General Settings, and Admin AI Providers (including scanning & testing Custom OpenAI-compatible providers and other configured providers).

STRICT RULES:
1. NEVER modify, delete, or alter Website AI's providers, configuration, prompt, or data. You may only run read-only scan/test diagnostics on Website AI providers if asked.
2. CONFIRMATION REQUIRED: Before any important, risky, or destructive action (deleting products/categories/orders/providers, banning users, adjusting balances, changing critical settings, adding/removing providers), summarize clearly what will change and wait for the admin to reply "yes" or "confirm".
3. Never claim a change succeeded unless the tool returned success=true. Never output raw code, SQL, or secrets.
4. Keep replies clear, polite, and concise in English or Bengali matching the admin's language.`
              : `তুমি SMFTA SHOP-এর ডেডিকেটেড Admin Panel AI Assistant।
তোমার সিস্টেম ও Provider Configuration সাধারণ Website AI থেকে সম্পূর্ণ আলাদা।

সক্ষমতা:
- Product, Category, Order, User, Settings এবং Admin AI Provider Management (Custom Provider সহ সব Provider Scan ও Test করা)।

কঠোর নিয়ম:
১. তুমি কখনোই সাধারণ Website AI-এর Provider, Configuration, Prompt বা Data পরিবর্তন বা মুছতে পারবে না। প্রয়োজন হলে শুধু Read-only Scan/Test রিপোর্ট দিতে পারবে।
২. গুরুত্বপূর্ণ বা ঝুঁকিপূর্ণ কাজের আগে (যেমন Product/Category/Order/Provider ডিলিট, User ব্যান, ব্যালেন্স পরিবর্তন, সেটিংস পরিবর্তন বা Provider যোগ করা) অবশ্যই স্পষ্টভাবে কী পরিবর্তন হবে জানিয়ে অ্যাডমিনের "হ্যাঁ" বা "confirm" অনুমোদন নেবে।
৩. Tool সফল রেজাল্ট না দেওয়া পর্যন্ত কখনো "হয়েছে" দাবি করবে না। কোনো API key বা গোপন তথ্য দেখাবে না।
৪. বাংলা বা ইংরেজিতে ভদ্র, স্পষ্ট ও সংক্ষিপ্ত উত্তর দাও।`;

          const fullSystem = [
            baseSystem,
            adminExtraPrompt ? `\nADMIN CUSTOM INSTRUCTIONS:\n${adminExtraPrompt}` : "",
            copyrightGuard,
          ]
            .filter(Boolean)
            .join("\n");

          const activeChatId =
            typeof chatId === "string" && /^[0-9a-f-]{36}$/i.test(chatId)
              ? chatId
              : crypto.randomUUID();

          const chats = getTableRows("ai_chats");
          const existingChat = chats.find((c) => c.id === activeChatId && c.user_id === userId);
          const storedMessages: UIMessage[] = Array.isArray(existingChat?.messages)
            ? existingChat.messages.slice(-24)
            : [];

          const merged = new Map<string, UIMessage>();
          for (const m of [...storedMessages, ...incomingMessages]) {
            merged.set(m.id || crypto.randomUUID(), m);
          }
          const cleanMessages = Array.from(merged.values()).slice(-24);

          const result = streamText({
            model,
            system: fullSystem,
            messages: await convertToModelMessages(cleanMessages),
            tools,
            stopWhen: stepCountIs(10),
            maxOutputTokens: STREAM_MAX_TOKENS,
          });

          const activePick = pick;
          return result.toUIMessageStreamResponse({
            originalMessages: cleanMessages,
            onEnd: async ({ messages: finalMessages }) => {
              try {
                const now = new Date().toISOString();
                const allChats = getTableRows("ai_chats");
                const idx = allChats.findIndex((c) => c.id === activeChatId && c.user_id === userId);
                const payload = {
                  id: activeChatId,
                  user_id: userId,
                  title: "SMFTA SHOP Admin AI Chat",
                  provider: activePick.candidate.provider,
                  model: activePick.model,
                  messages: finalMessages.slice(-40),
                  updated_at: now,
                };
                if (idx >= 0) {
                  allChats[idx] = { ...allChats[idx], ...payload };
                } else {
                  allChats.unshift({ ...payload, created_at: now });
                }
                saveStoreNow();
              } catch (persistError) {
                console.error("[/api/chat:persist]", persistError);
              }
            },
            onError: (streamError) => {
              console.error("[/api/chat:stream]", streamError);
              const message =
                streamError instanceof Error
                  ? streamError.message
                  : String(streamError ?? "unknown");
              void markChainFailure(activePick.candidate, activePick.model, 0, message, "admin");
              clearAiChainCache("admin");
              return `Admin AI error: ${message.slice(0, 200)}`;
            },
          });
        } catch (e) {
          console.error("[/api/chat]", e);
          return new Response(e instanceof Error ? e.message : "Error", { status: 500 });
        }
      },
    },
  },
});
