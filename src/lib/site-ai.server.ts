// Scoped adapter over the isolated AI fallback chains (website vs admin).
// Website AI and Admin AI NEVER share providers, caches, or failure state.
import {
  buildChainModel,
  clearAiChainCache,
  resolveChainHead,
  markChainFailure,
  type AiScope,
  type ChainCandidate,
  type ChainProvider,
} from "@/lib/ai-chain.server";

export type SiteAiProvider = ChainProvider;

export type SiteAiConfig = {
  scope: AiScope;
  provider: SiteAiProvider;
  apiKey: string;
  model: string;
  baseUrl: string | null;
  source: "admin" | "env";
  label: string;
  candidate: ChainCandidate;
};

function toConfig(candidate: ChainCandidate, model: string): SiteAiConfig {
  return {
    scope: candidate.scope,
    provider: candidate.provider,
    apiKey: candidate.apiKey,
    model,
    baseUrl: candidate.baseUrl,
    source: candidate.source === "saved" ? "admin" : "env",
    label: candidate.label,
    candidate,
  };
}

/** Build an AI SDK model for the resolved configuration. */
export function buildSiteModel(cfg: SiteAiConfig) {
  return buildChainModel(cfg.candidate, cfg.model);
}

/** Resolve the current head of the isolated WEBSITE AI chain. */
export async function resolveWorkingSiteAi(
  _maxOutputTokens = 1200,
  scope: AiScope = "website",
): Promise<{
  cfg: SiteAiConfig | null;
  errors: string[];
}> {
  const { pick, errors } = await resolveChainHead(scope);
  return { cfg: pick ? toConfig(pick.candidate, pick.model) : null, errors };
}

/** Resolve the current head of the isolated ADMIN AI chain. */
export async function resolveWorkingAdminAi(maxOutputTokens = 1400): Promise<{
  cfg: SiteAiConfig | null;
  errors: string[];
}> {
  return resolveWorkingSiteAi(maxOutputTokens, "admin");
}

/** Website AI resolver (always strictly "website" scope). */
export async function resolveSiteAiForSystem(
  _system: string,
  maxOutputTokens = 1200,
): Promise<{ cfg: SiteAiConfig | null; errors: string[] }> {
  return resolveWorkingSiteAi(maxOutputTokens, "website");
}

/** Report a mid-stream provider failure on its own scope only. */
export async function reportSiteAiFailure(cfg: SiteAiConfig, error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "failed");
  await markChainFailure(cfg.candidate, cfg.model, 0, message, cfg.scope);
}

/** Forget the cached chain head for a scope (defaults to website). */
export function clearSiteAiCache(scope?: AiScope) {
  clearAiChainCache(scope);
}
