import { createFileRoute } from "@tanstack/react-router";
import { type UIMessage } from "ai";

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

const STREAM_MAX_TOKENS = 1200;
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
          const { getTableRows } = await import("@/lib/app-db.server");

          if (url.searchParams.get("list") === "1") {
            const q = (url.searchParams.get("q") || "").trim().toLowerCase();
            const chats = getTableRows("ai_chats")
              .filter(
                (c) =>
                  c.user_id === auth.identity.userId &&
                  (c.ai_scope === "admin" || !c.ai_scope),
              )
              .sort((a, b) =>
                String(b.updated_at || b.created_at || "").localeCompare(
                  String(a.updated_at || a.created_at || ""),
                ),
              )
              .map((c) => {
                const msgList = Array.isArray(c.messages) ? c.messages : [];
                const preview = msgList
                  .map((m: any) =>
                    Array.isArray(m?.parts)
                      ? m.parts
                          .filter((p: any) => p?.type === "text")
                          .map((p: any) => p.text)
                          .join(" ")
                      : String(m?.content || ""),
                  )
                  .filter(Boolean)
                  .slice(-1)[0] || "";
                return {
                  id: c.id,
                  title: c.title || "Admin AI Conversation",
                  model: c.model || c.last_model || "gemini-3-flash-preview",
                  provider: c.provider || c.last_provider || "google",
                  messageCount: msgList.length,
                  preview: String(preview).slice(0, 120),
                  created_at: c.created_at || c.updated_at || new Date().toISOString(),
                  updated_at: c.updated_at || c.created_at || new Date().toISOString(),
                };
              })
              .filter((c) =>
                !q
                  ? true
                  : c.title.toLowerCase().includes(q) ||
                    c.preview.toLowerCase().includes(q) ||
                    c.model.toLowerCase().includes(q),
              );
            return Response.json({ conversations: chats });
          }

          const chatId = url.searchParams.get("chatId");
          if (!chatId || !/^[0-9a-f-]{36}$/i.test(chatId)) {
            return Response.json({ messages: [] });
          }

          const chat = getTableRows("ai_chats").find(
            (c) => c.id === chatId && c.user_id === auth.identity.userId,
          );
          const stored = Array.isArray(chat?.messages) ? chat.messages : [];
          return Response.json({
            id: chat?.id ?? chatId,
            title: chat?.title ?? "SMFTA SHOP Admin AI Chat",
            model: chat?.model ?? null,
            provider: chat?.provider ?? null,
            updated_at: chat?.updated_at ?? null,
            messages: stored,
          });
        } catch (e) {
          console.error("[/api/chat:get]", e);
          return new Response(e instanceof Error ? e.message : "Error", { status: 500 });
        }
      },

      PATCH: async ({ request }) => {
        try {
          const { authenticateAdminRequest } = await import("@/lib/admin-assistant.server");
          const auth = await authenticateAdminRequest(request);
          if (!auth.ok) return new Response(auth.message, { status: auth.status });

          const body = (await request.json()) as { chatId?: string; title?: string };
          const chatId = String(body.chatId || "").trim();
          const title = String(body.title || "").trim().slice(0, 120);
          if (!chatId || !title) {
            return new Response("chatId and title are required", { status: 400 });
          }

          const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
          const { syncRowsToFirestore } = await import("@/lib/firestore-bridge.server");
          const now = new Date().toISOString();
          const chats = getTableRows("ai_chats");
          const chat = chats.find((c) => c.id === chatId && c.user_id === auth.identity.userId);
          if (!chat) {
            return new Response("Conversation not found", { status: 404 });
          }
          chat.title = title;
          chat.custom_title = true;
          chat.updated_at = now;

          const convs = getTableRows("ai_conversations");
          const conv = convs.find((c) => c.id === chatId);
          if (conv) {
            conv.title = title;
            conv.updated_at = now;
            void syncRowsToFirestore("ai_conversations", [conv]);
          }
          saveStoreNow();
          void syncRowsToFirestore("ai_chats", [chat]);
          return Response.json({ ok: true, id: chatId, title });
        } catch (e) {
          return new Response(e instanceof Error ? e.message : "Error", { status: 500 });
        }
      },

      DELETE: async ({ request }) => {
        try {
          const { authenticateAdminRequest } = await import("@/lib/admin-assistant.server");
          const auth = await authenticateAdminRequest(request);
          if (!auth.ok) return new Response(auth.message, { status: auth.status });

          const url = new URL(request.url);
          const chatId = url.searchParams.get("chatId") || "";
          if (!chatId) {
            return new Response("chatId required", { status: 400 });
          }

          const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
          const { deleteRowsFromFirestore } = await import("@/lib/firestore-bridge.server");

          const chats = getTableRows("ai_chats");
          const idx = chats.findIndex((c) => c.id === chatId && c.user_id === auth.identity.userId);
          if (idx >= 0) {
            const [removed] = chats.splice(idx, 1);
            if (removed) void deleteRowsFromFirestore("ai_chats", [removed]);
          }
          const convs = getTableRows("ai_conversations");
          const cIdx = convs.findIndex((c) => c.id === chatId);
          if (cIdx >= 0) {
            const [removedConv] = convs.splice(cIdx, 1);
            if (removedConv) void deleteRowsFromFirestore("ai_conversations", [removedConv]);
          }
          const msgs = getTableRows("ai_messages");
          const removedMsgs = msgs.filter((m) => m.conversation_id === chatId);
          if (removedMsgs.length > 0) {
            const keep = msgs.filter((m) => m.conversation_id !== chatId);
            msgs.length = 0;
            msgs.push(...keep);
            void deleteRowsFromFirestore("ai_messages", removedMsgs);
          }
          saveStoreNow();
          return Response.json({ ok: true, deletedId: chatId });
        } catch (e) {
          return new Response(e instanceof Error ? e.message : "Error", { status: 500 });
        }
      },

      POST: async ({ request }) => {
        try {
          const { messages, chatId, lang, selectedKeyId, selectedModel, fullAccess } =
            (await request.json()) as {
              messages: UIMessage[];
              chatId?: string;
              lang?: "bn" | "en";
              selectedKeyId?: string;
              selectedModel?: string;
              fullAccess?: boolean;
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
          const { syncRowsToFirestore } = await import("@/lib/firestore-bridge.server");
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
          const { resolveChainHead, loadAiChain } = await import("@/lib/ai-chain.server");
          const fullAdminChain = await loadAiChain("admin");

          const hasSelectedKey = typeof selectedKeyId === "string" && selectedKeyId.trim().length > 0;
          const cleanSelectedModel =
            typeof selectedModel === "string" ? selectedModel.trim() : "";
          let pick: { candidate: import("@/lib/ai-chain.server").ChainCandidate; model: string } | null =
            null;
          let chainErrors: string[] = [];

          if (hasSelectedKey) {
            const selected = fullAdminChain.find((c) => c.rowId === selectedKeyId);
            if (selected && selected.models.length > 0) {
              const chosenModel =
                cleanSelectedModel &&
                (selected.models.includes(cleanSelectedModel) || cleanSelectedModel.length <= 120)
                  ? cleanSelectedModel
                  : selected.models[0]!;
              pick = { candidate: selected, model: chosenModel };
            }
          }

          if (!pick) {
            const resolved = await resolveChainHead("admin");
            pick = resolved.pick;
            if (pick && cleanSelectedModel) {
              pick = { candidate: pick.candidate, model: cleanSelectedModel };
            }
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

          const incomingMessages = sanitizeMessages(messages ?? []);
          const latestText = lastUserText(incomingMessages);
          const confirmed = isConfirmation(latestText);
          const hasFullAccess = fullAccess !== false;

          // Live local-DB Admin AI tools + connected Admin-only MCP Server tools
          const { buildLocalAdminTools } = await import("@/lib/admin-ai-tools-local.server");
          const { buildAdminMcpTools } = await import("@/lib/mcp-client.server");
          const baseTools = buildLocalAdminTools({ userId, isSuperAdmin, email });
          const { tools: mcpTools, summaryLines: mcpSummaryLines } = buildAdminMcpTools();
          const tools = wrapAdminAssistantTools(
            { ...baseTools, ...mcpTools },
            {
              identity: { userId, email, isSuperAdmin },
              confirmed,
              fullAccess: hasFullAccess,
            },
          );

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

          const mcpBlock =
            mcpSummaryLines.length > 0
              ? `\nCONNECTED EXTERNAL MCP SERVERS (ADMIN-ONLY):\n${mcpSummaryLines.join("\n")}\nYou can call any of these MCP tools directly to integrate with connected external apps/services.`
              : "\nYou also support Admin-only MCP (Model Context Protocol) servers via manage_mcp_servers or /admin/ai-settings → MCP Servers.";

          const baseSystem =
            lang === "en"
              ? `You are SMFTA AI Pro, the dedicated Admin Panel AI Assistant for SMFTA SHOP (strictly isolated from Website AI).
You have full authorized access to create and manage Products (with packages/variants), Categories, Storefront Pages/Sections (create_store_page_or_section), Offers, Sliders, Notices, Coupons, Redeem Codes, Orders, Users, Wallet Topups, Support Tickets, Settings, AI Permissions, Admin Database tables, Admin AI Providers, and Admin-only External MCP Servers.
Rules:
1. NEVER modify Website AI providers, prompt, or configuration (read-only diagnostics only).
2. ${hasFullAccess ? "Full Access Mode is ON: execute authorized Admin Panel changes directly using tools whenever the admin requests." : 'Ask admin to reply "yes" or "confirm" before risky/destructive changes.'}
3. Only report success after tool returns success=true. Keep replies helpful, accurate, and concise.${mcpBlock}`
              : `তুমি SMFTA AI Pro — SMFTA SHOP-এর সম্পূর্ণ ক্ষমতাসম্পন্ন Admin Panel AI সহকারী (Website AI থেকে সম্পূর্ণ পৃথক)।
তোমার কাছে Product ও Package/Variant তৈরি, Category, Storefront Page/Banner/Offer (create_store_page_or_section), Notice, Coupon, Redeem Code, Order, User, Wallet Topup, Support Ticket, Settings, AI Permissions, Database টেবিল, Admin AI Provider এবং Admin-only External MCP Server পরিচালনার পূর্ণ অনুমতি আছে।
নিয়ম:
১. Website AI-এর Provider, Prompt বা Configuration কখনো পরিবর্তন করবে না (শুধু Read-only Scan/Test)।
২. ${hasFullAccess ? "Full Permission চালু আছে: অ্যাডমিন চাইলে সরাসরি অনুমোদিত টুল ব্যবহার করে প্রোডাক্ট, ক্যাটাগরি, পেজ/সেকশন বা MCP কাজ সম্পন্ন করো।" : 'ঝুঁকিপূর্ণ কাজের আগে অ্যাডমিনের "হ্যাঁ" বা "confirm" অনুমোদন নাও।'}
৩. Tool সফল হলেই "হয়েছে" জানাবে। উত্তর স্পষ্ট ও সংক্ষিপ্ত রাখো।${mcpBlock}`;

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
            ? existingChat.messages.slice(-8)
            : [];

          const merged = new Map<string, UIMessage>();
          for (const m of [...storedMessages, ...incomingMessages]) {
            merged.set(m.id || crypto.randomUUID(), m);
          }
          const cleanMessages = Array.from(merged.values()).slice(-10);

          const { buildStreamAttempts, createResilientAiStreamResponse } = await import(
            "@/lib/ai-stream-fallback.server"
          );
          const attempts = buildStreamAttempts({
            primaryCandidate: pick.candidate,
            primaryModel: pick.model,
            fallbackChain: fullAdminChain,
            initialMaxOutputTokens: STREAM_MAX_TOKENS,
            compactMaxOutputTokens: 260,
          });

          return createResilientAiStreamResponse({
            scope: "admin",
            attempts,
            system: fullSystem,
            messages: cleanMessages,
            tools,
            maxSteps: 8,
            onSuccessEnd: async ({ messages: finalMessages, candidate, model }) => {
              try {
                const now = new Date().toISOString();
                const allChats = getTableRows("ai_chats");
                const idx = allChats.findIndex((c) => c.id === activeChatId && c.user_id === userId);
                const firstUserPrompt =
                  latestText.slice(0, 56) ||
                  existingChat?.title ||
                  "SMFTA SHOP Admin AI Chat";
                const resolvedTitle =
                  existingChat?.custom_title && existingChat?.title
                    ? existingChat.title
                    : existingChat?.title && existingChat.title !== "SMFTA SHOP Admin AI Chat"
                      ? existingChat.title
                      : firstUserPrompt;

                const stampedMessages = finalMessages.slice(-40).map((m: any) => ({
                  ...m,
                  createdAt: m.createdAt || now,
                  model: m.role === "assistant" ? m.model || model : undefined,
                  provider: m.role === "assistant" ? m.provider || candidate.provider : undefined,
                }));

                const payload = {
                  id: activeChatId,
                  user_id: userId,
                  ai_scope: "admin",
                  title: resolvedTitle,
                  custom_title: Boolean(existingChat?.custom_title),
                  provider: candidate.provider,
                  model,
                  messages: stampedMessages,
                  updated_at: now,
                };
                if (idx >= 0) {
                  allChats[idx] = { ...allChats[idx], ...payload };
                } else {
                  allChats.unshift({ ...payload, created_at: now });
                }

                // Also persist structured conversation + message records in Firestore collections
                const convs = getTableRows("ai_conversations");
                const convRow = {
                  id: activeChatId,
                  user_id: userId,
                  ai_scope: "admin",
                  title: resolvedTitle,
                  model,
                  provider: candidate.provider,
                  created_at: existingChat?.created_at || now,
                  updated_at: now,
                };
                const cIdx = convs.findIndex((c) => c.id === activeChatId);
                if (cIdx >= 0) convs[cIdx] = { ...convs[cIdx], ...convRow };
                else convs.unshift(convRow);

                saveStoreNow();
                void syncRowsToFirestore("ai_chats", [allChats[idx >= 0 ? idx : 0]!]);
                void syncRowsToFirestore("ai_conversations", [convRow]);
              } catch (persistError) {
                console.error("[/api/chat:persist]", persistError);
              }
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
