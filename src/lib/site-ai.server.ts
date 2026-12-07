// Thin adapter over THE single AI fallback chain (see ai-chain.server.ts).
//
// Every surface — homepage widget, voice assistant, admin assistant — resolves
// its model through the same chain, so a newly verified key is used immediately
// and an exhausted key is skipped automatically. There is no per-surface
// "use on site" flag any more.
import {
  buildChainModel,
  clearAiChainCache,
  resolveChainHead,
  markChainFailure,
  type ChainCandidate,
  type ChainProvider,
} from "@/lib/ai-chain.server";

export type SiteAiProvider = ChainProvider;

export type SiteAiConfig = {
  provider: SiteAiProvider;
  apiKey: string;
  model: string;
  baseUrl: string | null;
  source: "admin" | "env";
  label: string;
  /** Internal chain entry, used to build the model and report failures. */
  candidate: ChainCandidate;
};

function toConfig(candidate: ChainCandidate, model: string): SiteAiConfig {
  return {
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

/** Resolve the current head of the shared fallback chain. */
export async function resolveWorkingSiteAi(_maxOutputTokens = 1200): Promise<{
  cfg: SiteAiConfig | null;
  errors: string[];
}> {
  const { pick, errors } = await resolveChainHead();
  return { cfg: pick ? toConfig(pick.candidate, pick.model) : null, errors };
}

/** Same chain; the system prompt no longer changes which key is used. */
export async function resolveSiteAiForSystem(
  _system: string,
  maxOutputTokens = 1200,
): Promise<{ cfg: SiteAiConfig | null; errors: string[] }> {
  return resolveWorkingSiteAi(maxOutputTokens);
}

/** Report a mid-stream provider failure so the next request moves down the chain. */
export async function reportSiteAiFailure(cfg: SiteAiConfig, error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "failed");
  await markChainFailure(cfg.candidate, cfg.model, 0, message);
}

/** Forget the cached chain head so a newly saved key is picked up at once. */
export function clearSiteAiCache() {
  clearAiChainCache();
}
