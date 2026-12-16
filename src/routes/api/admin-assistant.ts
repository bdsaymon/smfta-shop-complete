import { createFileRoute } from "@tanstack/react-router";
import { type UIMessage } from "ai";
import { loadAiChain } from "@/lib/ai-chain.server";
import {
  resolveWorkingAdminAi,
  clearSiteAiCache,
} from "@/lib/site-ai.server";
import {
  authenticateAdminRequest,
  isConfirmation,
  wrapAdminAssistantTools,
} from "@/lib/admin-assistant.server";
import { buildLocalAdminTools } from "@/lib/admin-ai-tools-local.server";
import { buildAdminMcpTools } from "@/lib/mcp-client.server";
import { buildConfidentialCopyrightPromptBlock } from "@/lib/copyright-ai-guard.server";
import {
  buildStreamAttempts,
  createResilientAiStreamResponse,
} from "@/lib/ai-stream-fallback.server";

const MAX_OUTPUT_TOKENS = 1200;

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

        const body = (await request.json()) as { messages?: UIMessage[]; fullAccess?: boolean };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-12);

        const latestText = lastUserText(messages);
        const confirmed = isConfirmation(latestText);
        const baseTools = buildLocalAdminTools({
          userId: auth.identity.userId,
          isSuperAdmin: auth.identity.isSuperAdmin,
          email: auth.identity.email,
        });
        const mcpTools = buildAdminMcpTools();
        const combinedTools = { ...baseTools, ...mcpTools };
        const tools = wrapAdminAssistantTools(combinedTools, {
          identity: auth.identity,
          confirmed,
          fullAccess: body?.fullAccess !== false,
        });

        const copyrightGuard = buildConfidentialCopyrightPromptBlock({
          userText: latestText,
          requestHost: request.headers.get("host"),
        });

        const system = `You are the full-power Admin Mode Assistant for SMFTA SHOP (strictly isolated from Website AI).
CAPABILITIES & RULES:
1. You have full Admin control over SMFTA SHOP via your tools: Products & Packages/Variants, Categories, Orders, Users & Wallet Balances, Hero Banners/Sliders, Coupons, Notices, Redeem Codes, Payment Gateways, Store Pages/Sections, Support Tickets, Site Settings, Admin AI Providers, Outbound MCP Servers, and full DB operations.
2. NEVER modify Website AI providers, keys, or prompts unless explicitly permitted.
3. CONFIRMATION REQUIRED: For destructive or critical changes (deletes, user bans, wallet balance changes, provider deletion, critical settings), summarize clearly and ask the admin to reply "yes" or "confirm".
4. Always execute real tool calls rather than pretending—report the exact saved result concisely in Bengali or English matching the admin.${copyrightGuard}`;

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

        const fullChain = await loadAiChain("admin");
        const attempts = buildStreamAttempts({
          primaryCandidate: cfg.candidate,
          primaryModel: cfg.model,
          fallbackChain: fullChain,
          initialMaxOutputTokens: MAX_OUTPUT_TOKENS,
          compactMaxOutputTokens: 320,
        });

        return createResilientAiStreamResponse({
          scope: "admin",
          attempts,
          system,
          messages,
          tools,
          maxSteps: 10,
        });
      },
    },
  },
});
