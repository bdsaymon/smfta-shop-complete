import { createFileRoute } from "@tanstack/react-router";
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import {
  buildSiteModel,
  resolveWorkingAdminAi,
  clearSiteAiCache,
  reportSiteAiFailure,
} from "@/lib/site-ai.server";
import {
  authenticateAdminRequest,
  isConfirmation,
  wrapAdminAssistantTools,
} from "@/lib/admin-assistant.server";
import { buildLocalAdminTools } from "@/lib/admin-ai-tools-local.server";
import { buildConfidentialCopyrightPromptBlock } from "@/lib/copyright-ai-guard.server";

const MAX_OUTPUT_TOKENS = 1400;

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

export const Route = createFileRoute("/api/admin-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticateAdminRequest(request);
        if (!auth.ok) {
          return Response.json({ error: auth.message }, { status: auth.status });
        }

        const body = (await request.json()) as { messages?: UIMessage[] };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-10);

        const latestText = lastUserText(messages);
        const confirmed = isConfirmation(latestText);
        const baseTools = buildLocalAdminTools({
          userId: auth.identity.userId,
          isSuperAdmin: auth.identity.isSuperAdmin,
          email: auth.identity.email,
        });
        const tools = wrapAdminAssistantTools(baseTools, {
          identity: auth.identity,
          confirmed,
        });

        const copyrightGuard = buildConfidentialCopyrightPromptBlock({
          userText: latestText,
          requestHost: request.headers.get("host"),
        });

        const system = `You are the Admin Mode Assistant for SMFTA SHOP, talking to a verified administrator.
You operate on the dedicated ADMIN AI provider system — completely separate from Website AI.

RULES:
1. Manage Products, Categories, Orders, Users, Settings, and Admin AI Providers (including scanning/testing Custom Providers).
2. NEVER modify, delete, or alter Website AI's provider, configuration, prompt, or data.
3. CONFIRMATION REQUIRED: For destructive or important changes (deletes, bans, balance changes, provider add/delete, critical settings), summarize clearly and ask the admin to reply "yes" or "confirm". Never retry a blocked tool in the same turn.
4. Reply concisely in plain language (Bengali or English matching the admin). Never output raw code, SQL, or secrets.${copyrightGuard}`;

        // Strictly use the isolated ADMIN AI chain (never Website AI!)
        let { cfg, errors } = await resolveWorkingAdminAi(MAX_OUTPUT_TOKENS);
        if (!cfg) {
          clearSiteAiCache("admin");
          ({ cfg, errors } = await resolveWorkingAdminAi(MAX_OUTPUT_TOKENS));
        }
        if (!cfg) {
          console.error("[admin-assistant] no working admin AI provider", errors);
          return Response.json(
            {
              error: "admin_ai_not_configured",
              message:
                'No working Admin AI provider configured. Add & scan an Admin AI key under /admin/ai-settings → "Admin AI Providers".',
            },
            { status: 503 },
          );
        }

        const result = streamText({
          model: buildSiteModel(cfg),
          system,
          messages: await convertToModelMessages(messages),
          tools,
          stopWhen: stepCountIs(8),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        });
        return result.toUIMessageStreamResponse({
          originalMessages: messages,
          onError: (error: unknown) => {
            console.error("[admin-assistant] provider error", error);
            void reportSiteAiFailure(cfg, error);
            const message = error instanceof Error ? error.message : String(error);
            return `Admin AI error: ${message.slice(0, 200)}`;
          },
        });
      },
    },
  },
});
