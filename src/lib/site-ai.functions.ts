import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

const ScopeInput = z.object({
  scope: z.enum(["website", "admin"]).default("website"),
});

/**
 * Admin-only health check for either the isolated Website AI chain
 * or the isolated Admin AI chain.
 */
export const testSiteAssistant = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => ScopeInput.parse(input ?? {}))
  .handler(async ({ data }) => {
    const { clearAiChainCache, resolveChainHead } = await import("@/lib/ai-chain.server");
    clearAiChainCache(data.scope);
    const { pick, errors } = await resolveChainHead(data.scope);
    return {
      ok: !!pick,
      scope: data.scope,
      provider: pick?.candidate.provider ?? null,
      label: pick?.candidate.label ?? null,
      model: pick?.model ?? null,
      source: pick?.candidate.source ?? null,
      errors: errors.slice(0, 6),
    };
  });

/** Admin-only snapshot of the isolated fallback chain for Website AI or Admin AI. */
export const getAiChainStatus = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => ScopeInput.parse(input ?? {}))
  .handler(async ({ data }) => {
    const { describeChain } = await import("@/lib/ai-chain.server");
    return describeChain(data.scope);
  });
