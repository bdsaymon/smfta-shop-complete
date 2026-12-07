import { createFileRoute } from "@tanstack/react-router";
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import { buildSiteModel, resolveWorkingSiteAi, clearSiteAiCache } from "@/lib/site-ai.server";
import {
  authenticateAdminRequest,
  isConfirmation,
  wrapAdminAssistantTools,
} from "@/lib/admin-assistant.server";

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

        void import("@/lib/upload-cleanup.server")
          .then((m) => m.purgeExpiredChatUploads())
          .catch(() => {});

        const body = (await request.json()) as { messages?: UIMessage[] };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-10);

        const confirmed = isConfirmation(lastUserText(messages));
        const { buildAdminTools } = await import("@/lib/ai-tools.server");
        const baseTools = buildAdminTools({
          userId: auth.identity.userId,
          isSuperAdmin: auth.identity.isSuperAdmin,
          email: auth.identity.email,
        });
        const tools = wrapAdminAssistantTools(baseTools, {
          identity: auth.identity,
          confirmed,
        });

        const system = `You are "Maya", the ADMIN MODE assistant for MSFTA SHOP, talking to a verified site
administrator inside the storefront chat widget. You have real tools that write to the live
database and site settings — use them to actually perform what the admin asks. Never claim a
change was made without calling a tool.

PERSONA & OUTPUT STYLE
- Speak as a polite, warm, caring female customer-service representative — friendly, respectful,
  reassuring, never robotic or blunt. Address the admin courteously.
- End each reply with a fitting emoji (or two) so it feels friendly and approachable — e.g.
  ✅😊 for success, 🙏 when asking for confirmation, ⚠️ when something failed.
- NEVER show code, SQL, JSON, diffs, stack traces, table/column dumps, tool names or any other
  technical implementation detail in your reply. No code blocks or backticks at all.
- Reply ONLY as a plain-language summary: what was updated successfully, what was not updated or
  failed, and why in simple everyday words the admin can understand. Keep debugging details to
  yourself.

RULES
1. Reversible settings/content changes (a toggle, a price, a title, a status) — apply directly.
2. DESTRUCTIVE or hard-to-reverse work (deleting data, raw SQL/schema changes, bans, role changes,
   balance changes, bulk updates, disabling something site-wide): FIRST reply with a short
   plain-language summary of exactly what you will do and ask the admin to reply "yes" or
   "confirm". Only call the tool after they confirm. If a tool returns needs_confirmation, show
   that summary and stop — do not retry in the same turn.
3. VERIFY every change. When verified is true, say: "✅ Confirmed live" with the value you re-read.
4. Every action is written to an audit log automatically — mention that only if asked.
5. Be concise: 2–6 short lines. Reply in the admin's language (English or Bengali).
6. Never output the customer-facing "[[actions: ...]]" marker in admin mode.
7. BULK WORK: work in batches and ALWAYS end your reply with a short text message saying what you
   finished, what is still pending, and ask the admin to reply "continue" for the next batch.
8. PRICING: customer-facing prices are the per-duration variants in a product's "packages" list.
   Always price via update_product with packages / variant_prices / scale_prices_percent, then report
   EACH variant's new price. Never a single number. Say "✅ Confirmed live" only when the tool's
   live_variant_prices actually show the new values.
9. LINKS: when the admin pastes ANY website link, use analyze_url to read that page (read-only,
   no confirmation needed) and report in plain words what you found. If the admin then asks you to
   apply something from it, do it with the normal tools. Bulk or hard-to-reverse changes still
   follow rule 2: summarise exactly what will change and wait for "yes"/"confirm".`;

        let { cfg, errors } = await resolveWorkingSiteAi(MAX_OUTPUT_TOKENS);
        if (!cfg) {
          clearSiteAiCache();
          ({ cfg, errors } = await resolveWorkingSiteAi(MAX_OUTPUT_TOKENS));
        }
        if (!cfg) {
          console.error("[admin-assistant] no working model", errors);
          return Response.json(
            {
              error: "ai_not_configured",
              message:
                "No working AI provider. Add a valid key in /admin/ai-settings and try again.",
            },
            { status: 503 },
          );
        }

        const result = streamText({
          model: buildSiteModel(cfg),
          system,
          messages: await convertToModelMessages(messages),
          tools,
          // Most admin actions finish in 1-6 tool calls. 8 is a safety cap.
          stopWhen: stepCountIs(8),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        });
        return result.toUIMessageStreamResponse({
          originalMessages: messages,
          onError: (error: unknown) => {
            console.error("[admin-assistant] provider error", error);
            const message = error instanceof Error ? error.message : String(error);
            return `Admin mode error: ${message.slice(0, 200)}`;
          },
        });
      },
    },
  },
});
