import { createFileRoute } from "@tanstack/react-router";
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import { buildSiteModel, resolveSiteAiForSystem, reportSiteAiFailure } from "@/lib/site-ai.server";
import { buildSiteAssistantTools, publicClient } from "@/lib/site-assistant-tools.server";
import {
  buildCustomerAssistantPrompt,
  CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS,
} from "@/lib/ai-assistant-prompt";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";

const MAX_OUTPUT_TOKENS = CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS;

/**
 * Public storefront helper.
 *
 * Token strategy: the catalog is NOT dumped into the prompt any more. The model
 * looks things up with small read-only tools, so a simple message costs a few
 * hundred tokens instead of several thousand.
 */
export const Route = createFileRoute("/api/public/site-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rateCheck = await checkRateLimit(request);
        const rateResponse = rateLimitResponse(
          rateCheck.ok,
          rateCheck.remaining,
          rateCheck.reset,
          rateCheck.message,
        );
        if (rateResponse) return rateResponse;

        const body = (await request.json()) as { messages?: UIMessage[] };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-6);

        // Max 6 messages per request, total under 3000 chars
        const totalLength = messages.reduce((sum, m) => {
          const parts = m.parts ?? [];
          return (
            sum +
            parts.reduce((pSum, p) => pSum + (p?.type === "text" ? (p?.text?.length ?? 0) : 0), 0)
          );
        }, 0);
        if (totalLength > 3000) {
          return new Response("Messages are too long. Keep total under 3000 characters.", {
            status: 400,
          });
        }

        // Optional: a signed-in visitor unlocks the personal tools (orders/wallet).
        const authHeader = request.headers.get("Authorization") ?? "";
        const accessToken = authHeader.toLowerCase().startsWith("bearer ")
          ? authHeader.slice(7).trim() || null
          : null;

        // Tiny store identity block (a few settings only, never the catalog).
        let siteInfo = "";
        let extraPrompt = "";
        try {
          // Internal keys (system prompt) are no longer publicly readable, so
          // read config server-side with the privileged client.
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const sb = supabaseAdmin;
          if (sb) {
            const { data } = await sb
              .from("app_config")
              .select("key,value")
              .in("key", [
                "site_name",
                "currency",
                "support_hours",
                "order_notice",
                "instant_pay_extra_percent",
                "site_assistant_prompt",
              ])
              // v9.2 — 5s ceiling: a dead Supabase must not hang the
              // assistant request (the honest ai_not_configured 503
              // below never fires while this await is stuck).
              .abortSignal(AbortSignal.timeout(5000));
            for (const row of (data ?? []) as any[]) {
              const v = row.value && typeof row.value === "object" ? row.value.value : row.value;
              if (row.key === "site_assistant_prompt") extraPrompt = String(v ?? "").trim();
              else if (v != null && String(v).trim()) siteInfo += `${row.key}: ${v}\n`;
            }
          }
        } catch {
          /* settings are optional */
        }

        // Behaviour rules live in one shared module so chat and voice
        // transcripts (sent as chat messages) get the same prompt.
        const system = buildCustomerAssistantPrompt(siteInfo);

        const fullSystem = extraPrompt
          ? `${system}\nADMIN INSTRUCTIONS (highest priority)\n${extraPrompt}`
          : system;

        const convoText = messages
          .map((m) =>
            (m.parts ?? [])
              .map((part: any) => (part?.type === "text" ? String(part.text ?? "") : ""))
              .join(""),
          )
          .join("\n");
        const { cfg: aiConfig, errors: aiErrors } = await resolveSiteAiForSystem(
          `${fullSystem}\n\n${convoText}`,
          MAX_OUTPUT_TOKENS,
        );
        if (!aiConfig) {
          console.error("[site-assistant] no working model", aiErrors);
          return Response.json(
            {
              error: "ai_not_configured",
              message:
                "Our assistant is offline right now. Please contact support and we will help you straight away.",
            },
            { status: 503 },
          );
        }

        const result = streamText({
          model: buildSiteModel(aiConfig),
          system: fullSystem,
          messages: await convertToModelMessages(messages),
          tools: buildSiteAssistantTools(accessToken),
          stopWhen: stepCountIs(6),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        });
        return result.toUIMessageStreamResponse({
          originalMessages: messages,
          onError: (error) => {
            console.error("[site-assistant] provider error", error);
            void reportSiteAiFailure(aiConfig, error);
            return "Our assistant is unavailable right now. Please contact our support team — we reply quickly.";
          },
        });
      },
    },
  },
});
