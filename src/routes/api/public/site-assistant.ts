import { createFileRoute } from "@tanstack/react-router";
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import { buildSiteModel, resolveSiteAiForSystem, reportSiteAiFailure } from "@/lib/site-ai.server";
import { buildSiteAssistantTools } from "@/lib/site-assistant-tools.server";
import {
  buildCustomerAssistantPrompt,
  CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS,
} from "@/lib/ai-assistant-prompt";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { getTableRows } from "@/lib/app-db.server";
import { parseSessionCookie } from "@/lib/admin-session.server";
import { buildConfidentialCopyrightPromptBlock } from "@/lib/copyright-ai-guard.server";

const MAX_OUTPUT_TOKENS = CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS;

/**
 * Public storefront helper (Website AI ONLY — strictly isolated from Admin AI).
 * Confidential copyright protection instructions are injected strictly server-side
 * into the AI system prompt and are NEVER returned to the browser.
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

        const body = (await request.json().catch(() => ({}))) as { messages?: UIMessage[] };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-6);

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

        // Signed-in visitor unlocks read-only personal tools (orders/wallet/referrals).
        const authHeader = request.headers.get("Authorization") ?? "";
        const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
          ? authHeader.slice(7).trim() || null
          : null;
        const cookieToken = parseSessionCookie(request.headers.get("cookie"));
        const accessToken = bearerToken || cookieToken;

        // Read storefront settings & private Website AI extra prompt directly from local server DB.
        let siteInfo = "";
        let extraPrompt = "";
        try {
          const wanted = new Set([
            "site_name",
            "currency",
            "support_hours",
            "order_notice",
            "instant_pay_extra_percent",
            "site_assistant_prompt",
          ]);
          const rows = getTableRows("app_config");
          for (const row of rows) {
            if (!wanted.has(String(row.key ?? ""))) continue;
            const v =
              row.value && typeof row.value === "object" && "value" in row.value
                ? row.value.value
                : row.value;
            if (row.key === "site_assistant_prompt") {
              extraPrompt = String(v ?? "").trim();
            } else if (v != null && String(v).trim()) {
              siteInfo += `${row.key}: ${v}\n`;
            }
          }
        } catch {
          /* settings are optional */
        }

        const latestUserText = [...messages]
          .reverse()
          .find((m) => m.role === "user")
          ?.parts?.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : ""))
          .join("\n") ?? "";

        const system = buildCustomerAssistantPrompt(siteInfo);
        const copyrightGuardBlock = buildConfidentialCopyrightPromptBlock({
          userText: latestUserText,
          requestHost: request.headers.get("host"),
        });

        const fullSystem = [
          system,
          extraPrompt ? `STOREFRONT ASSISTANT INSTRUCTIONS\n${extraPrompt}` : "",
          copyrightGuardBlock,
        ]
          .filter(Boolean)
          .join("\n\n");

        const convoText = messages
          .map((m) =>
            (m.parts ?? [])
              .map((part: any) => (part?.type === "text" ? String(part.text ?? "") : ""))
              .join(""),
          )
          .join("\n");

        // Strictly uses Website AI scope ("website") — never falls back to Admin AI keys.
        const { cfg: aiConfig, errors: aiErrors } = await resolveSiteAiForSystem(
          `${fullSystem}\n\n${convoText}`,
          MAX_OUTPUT_TOKENS,
        );
        if (!aiConfig) {
          console.error("[site-assistant] no working Website AI model", aiErrors);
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
