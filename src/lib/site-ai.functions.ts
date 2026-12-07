import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(context: any) {
  const { data: roles } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  if (!(roles ?? []).some((r: any) => r.role === "admin")) throw new Error("Forbidden");
}

/**
 * Admin-only health check: forgets the cached chain head, re-resolves the shared
 * fallback chain and reports which key/model is now serving the whole site.
 */
export const testSiteAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { clearAiChainCache, resolveChainHead } = await import("@/lib/ai-chain.server");
    clearAiChainCache();
    const { pick, errors } = await resolveChainHead();
    return {
      ok: !!pick,
      provider: pick?.candidate.provider ?? null,
      label: pick?.candidate.label ?? null,
      model: pick?.model ?? null,
      source: pick?.candidate.source ?? null,
      errors: errors.slice(0, 6),
    };
  });

/** Admin-only snapshot of the single active fallback chain. */
export const getAiChainStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { describeChain } = await import("@/lib/ai-chain.server");
    return describeChain();
  });
