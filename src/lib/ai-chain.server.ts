// ─────────────────────────────────────────────────────────────────────────────
// THE single source of truth for which AI key/model the whole site uses.
//
// One "active fallback chain" is shared by the admin assistant (/api/chat,
// /api/admin-assistant) and the public homepage widget (/api/public/site-assistant).
// There is no per-surface "active"/"use on site" flag any more: every saved key
// that verified successfully is in the pool, ordered by priority. A key that is
// rate-limited or out of credit is put on cooldown and skipped; a broken key is
// dropped until it is re-verified.
//
// Credit discipline (this is why credits used to vanish):
//  - a key that answered recently is used with NO probe at all;
//  - unknown keys are probed with 8 output tokens, never the full budget;
//  - the resolved head is cached in memory, so one visitor message = one call.
// ─────────────────────────────────────────────────────────────────────────────
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";

export type ChainProvider =
  | "google"
  | "openai"
  | "anthropic"
  | "mistral"
  | "xai"
  | "groq"
  | "custom";

export type ChainCandidate = {
  /** ai_api_keys.id — null for environment-based fallbacks. */
  rowId: string | null;
  label: string;
  provider: ChainProvider;
  apiKey: string;
  baseUrl: string | null;
  /** Ordered models to try on this key, best first. */
  models: string[];
  priority: number;
  /** Recently confirmed working → no probe needed. */
  trusted: boolean;
  source: "saved" | "env";
};

const DEFAULT_BASE_URL: Partial<Record<ChainProvider, string>> = {
  google: "https://generativelanguage.googleapis.com/v1beta",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  mistral: "https://api.mistral.ai/v1",
  xai: "https://api.x.ai/v1",
  groq: "https://api.groq.com/openai/v1",
};

const DEFAULT_MODELS: Record<ChainProvider, string[]> = {
  google: ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"],
  openai: ["gpt-4o-mini", "gpt-4o"],
  anthropic: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"],
  mistral: ["mistral-small-latest", "open-mistral-nemo"],
  xai: ["grok-2-latest"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
  custom: [],
};

/**
 * Cheap, high-quota chat models first. Preview / experimental / thinking /
 * computer-use models have tiny free quotas and burn a day's allowance in a
 * couple of requests — they are pushed to the very back.
 */
const PREFERRED: Partial<Record<ChainProvider, RegExp[]>> = {
  google: [
    /^gemini-2\.0-flash-lite$/,
    /^gemini-flash-lite-latest$/,
    /flash-lite/,
    /^gemini-flash-latest$/,
    /^gemini-2\.5-flash$/,
    /^gemini-2\.0-flash$/,
    /^gemini-1\.5-flash/,
    /flash/,
  ],
  openai: [/^gpt-4o-mini$/, /^gpt-4\.1-mini$/, /mini$/, /^gpt-4o$/],
  anthropic: [/haiku/, /sonnet/],
  mistral: [/^ministral-8b/, /^mistral-small-latest$/, /small/, /^open-mistral/],
  groq: [/llama-3\.3-70b-versatile/, /gpt-oss-20b/, /llama/],
  xai: [/grok-2-latest/, /grok/],
  custom: [/flash-lite/, /flash/, /mini/, /haiku/, /small/],
};

/** Never usable for chat, or so expensive/quota-poor that it must be avoided. */
const BLOCKED =
  /(embed|whisper|tts|audio|speech|image|imagen|dall-e|moderation|rerank|ocr|guard|vision-only|veo|learnlm)/i;
/** Usable, but pushed to the back: tiny free quotas. */
const DEPRIORITISED = /(preview|experimental|-exp|computer-use|thinking|reasoning|pro|opus|o1|o3)/i;

export function rankChainModels(
  provider: ChainProvider,
  discovered: string[],
  preferredFirst?: string | null,
) {
  const clean = (discovered ?? [])
    .map((m) => String(m ?? "").trim())
    .filter(Boolean)
    .filter((m) => !BLOCKED.test(m));
  const cheap = clean.filter((m) => !DEPRIORITISED.test(m));
  const costly = clean.filter((m) => DEPRIORITISED.test(m));
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (m?: string | null) => {
    const id = String(m ?? "").trim();
    if (!id || seen.has(id) || BLOCKED.test(id)) return;
    seen.add(id);
    ordered.push(id);
  };
  // The admin's hand-picked model wins — unless it is a quota-poor preview model,
  // which is exactly what silently ate the daily allowance.
  if (preferredFirst && !DEPRIORITISED.test(preferredFirst)) push(preferredFirst);
  for (const rx of PREFERRED[provider] ?? []) for (const m of cheap) if (rx.test(m)) push(m);
  for (const m of cheap) push(m);
  for (const m of DEFAULT_MODELS[provider] ?? []) push(m);
  if (preferredFirst) push(preferredFirst);
  for (const m of costly) push(m);
  return ordered.slice(0, 6);
}

function providerOf(raw?: string | null): ChainProvider {
  const p = String(raw ?? "").trim().toLowerCase();
  if (p === "gemini") return "google";
  if (p === "claude") return "anthropic";
  if (p === "grok") return "xai";
  if (
    p === "google" ||
    p === "openai" ||
    p === "anthropic" ||
    p === "mistral" ||
    p === "xai" ||
    p === "groq"
  )
    return p as ChainProvider;
  return "custom";
}

const TRUST_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Build the ordered fallback chain from saved keys + environment fallbacks. */
export async function loadAiChain(): Promise<ChainCandidate[]> {
  const out: ChainCandidate[] = [];
  const push = (c: ChainCandidate) => {
    if (!c.apiKey || !c.models.length) return;
    if (out.some((x) => x.apiKey === c.apiKey && x.models[0] === c.models[0])) return;
    out.push(c);
  };

  try {
    if (process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await (supabaseAdmin as any)
        .from("ai_api_keys")
        .select(
          "id,label,provider_kind,api_key,base_url,active_model,default_model,discovered_models,is_active,priority,chain_status,cooldown_until,last_ok_at,last_ok_model",
        )
        .eq("is_active", true)
        .neq("chain_status", "broken")
        .order("priority", { ascending: true })
        .order("last_ok_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(30)
        // v9.2 — 5s ceiling: a dead Supabase must fall through to the
        // env candidates (then the honest ai_not_configured 503) instead
        // of hanging the assistant request forever.
        .abortSignal(AbortSignal.timeout(5000));

      const now = Date.now();
      for (const row of Array.isArray(data) ? data : []) {
        const apiKey = String(row?.api_key ?? "").trim();
        if (!apiKey) continue;
        // Rate-limited / out-of-credit keys are skipped until cooldown expires.
        if (row?.cooldown_until && new Date(row.cooldown_until).getTime() > now) continue;
        const provider = providerOf(row?.provider_kind);
        const okAt = row?.last_ok_at ? new Date(row.last_ok_at).getTime() : 0;
        const models = rankChainModels(
          provider,
          Array.isArray(row?.discovered_models) ? row.discovered_models : [],
          row?.last_ok_model || row?.active_model || row?.default_model,
        );
        push({
          rowId: row.id as string,
          label: String(row?.label ?? provider),
          provider,
          apiKey,
          baseUrl:
            (row?.base_url ? String(row.base_url).replace(/\/$/, "") : "") ||
            DEFAULT_BASE_URL[provider] ||
            null,
          models,
          priority: Number(row?.priority ?? 100),
          trusted: okAt > 0 && now - okAt < TRUST_WINDOW_MS,
          source: "saved",
        });
      }
    }
  } catch {
    // fall through to env candidates
  }

  // Environment fallbacks (portable hosting), always at the back of the chain.
  const envKey = (process.env["AI_API_KEY"] ?? "").trim();
  if (envKey) {
    const provider = providerOf(process.env["AI_PROVIDER"]);
    push({
      rowId: null,
      label: "Environment key",
      provider,
      apiKey: envKey,
      baseUrl:
        (process.env["AI_BASE_URL"] ?? "").trim().replace(/\/$/, "") ||
        DEFAULT_BASE_URL[provider] ||
        null,
      models: rankChainModels(provider, [], (process.env["AI_MODEL"] ?? "").trim() || null),
      priority: 900,
      trusted: false,
      source: "env",
    });
  }

  const zyloo = (process.env["ZYLOO_API_KEY"] ?? "").trim();
  if (zyloo) {
    push({
      rowId: null,
      label: "Built-in backup AI",
      provider: "custom",
      apiKey: zyloo,
      baseUrl: (process.env["ZYLOO_BASE_URL"] ?? "").trim() || "https://api.zyloo.io/v1",
      models: [process.env["ZYLOO_MODEL"]?.trim() || "zyloo/claude-fable-5", "zyloo/claude-sonnet-5"],
      priority: 950,
      trusted: false,
      source: "env",
    });
  }

  return out;
}

/** Build an AI SDK model for one chain entry. */
export function buildChainModel(candidate: ChainCandidate, model: string) {
  switch (candidate.provider) {
    case "google":
      return createGoogleGenerativeAI({
        apiKey: candidate.apiKey,
        ...(candidate.baseUrl ? { baseURL: candidate.baseUrl } : {}),
      })(model);
    case "openai":
      return createOpenAI({ apiKey: candidate.apiKey })(model);
    case "anthropic":
      return createAnthropic({ apiKey: candidate.apiKey })(model);
    default: {
      const baseURL = candidate.baseUrl || DEFAULT_BASE_URL[candidate.provider];
      if (!baseURL) throw new Error(`Missing base URL for ${candidate.label}`);
      return createOpenAICompatible({
        name: candidate.provider,
        baseURL,
        apiKey: candidate.apiKey,
      })(model);
    }
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Minimal 8-token liveness probe — deliberately cheap. */
async function probe(candidate: ChainCandidate, model: string) {
  try {
    if (candidate.provider === "google") {
      const root = candidate.baseUrl || DEFAULT_BASE_URL.google!;
      const name = model.startsWith("models/") ? model : `models/${model}`;
      const r = await fetchWithTimeout(
        `${root}/${name}:generateContent?key=${encodeURIComponent(candidate.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Hi" }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
        },
      );
      return { ok: r.ok, status: r.status, error: r.ok ? null : (await r.text()).slice(0, 200) };
    }
    if (candidate.provider === "anthropic") {
      const r = await fetchWithTimeout(`${candidate.baseUrl || DEFAULT_BASE_URL.anthropic}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": candidate.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "Hi" }] }),
      });
      return { ok: r.ok, status: r.status, error: r.ok ? null : (await r.text()).slice(0, 200) };
    }
    const root = candidate.baseUrl || DEFAULT_BASE_URL[candidate.provider];
    if (!root) return { ok: false, status: 0, error: "missing base URL" };
    const r = await fetchWithTimeout(`${root}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${candidate.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Hi" }],
        max_tokens: 8,
      }),
    });
    return { ok: r.ok, status: r.status, error: r.ok ? null : (await r.text()).slice(0, 200) };
  } catch (cause) {
    return { ok: false, status: 0, error: cause instanceof Error ? cause.message : "network error" };
  }
}

export type ChainPick = { candidate: ChainCandidate; model: string };

let headCache: { pick: ChainPick; at: number } | null = null;
const HEAD_TTL_MS = 10 * 60 * 1000;

export function clearAiChainCache() {
  headCache = null;
}

function classify(status: number, error: string | null) {
  const text = `${status} ${error ?? ""}`;
  if (/quota|rate.?limit|429|too many requests|tokens per/i.test(text))
    return { status: "rate_limited", cooldownMs: 15 * 60 * 1000 };
  if (/402|payment.?required|insufficient.?(credit|quota|balance)|billing|balance/i.test(text))
    return { status: "no_credit", cooldownMs: 6 * 60 * 60 * 1000 };
  if (/401|403|invalid.?api.?key|unauthor/i.test(text))
    return { status: "broken", cooldownMs: 0 };
  return { status: "error", cooldownMs: 5 * 60 * 1000 };
}

async function updateRow(rowId: string | null, patch: Record<string, unknown>) {
  if (!rowId) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("ai_api_keys").update(patch).eq("id", rowId);
  } catch {
    /* non-fatal */
  }
}

/** Remember that this key/model answered — the next request skips all probing. */
export async function markChainSuccess(pick: ChainPick) {
  headCache = { pick, at: Date.now() };
  await updateRow(pick.candidate.rowId, {
    chain_status: "ok",
    cooldown_until: null,
    last_ok_at: new Date().toISOString(),
    last_ok_model: pick.model,
    active_model: pick.model,
    last_error: null,
    last_checked_at: new Date().toISOString(),
  });
}

/** Record a failure so the very next request automatically uses the next key. */
export async function markChainFailure(
  candidate: ChainCandidate,
  model: string,
  status: number,
  error: string | null,
) {
  headCache = null;
  const verdict = classify(status, error);
  await updateRow(candidate.rowId, {
    chain_status: verdict.status === "error" ? "unknown" : verdict.status,
    cooldown_until: verdict.cooldownMs
      ? new Date(Date.now() + verdict.cooldownMs).toISOString()
      : null,
    last_error: `${model}: ${status || ""} ${error ?? "failed"}`.trim().slice(0, 300),
    last_checked_at: new Date().toISOString(),
  });
}

/**
 * Resolve the head of the chain: the key/model the whole site should use now.
 * Trusted keys are returned without any provider call at all.
 */
export async function resolveChainHead(): Promise<{ pick: ChainPick | null; errors: string[] }> {
  if (headCache && Date.now() - headCache.at < HEAD_TTL_MS) {
    return { pick: headCache.pick, errors: [] };
  }
  const chain = await loadAiChain();
  const errors: string[] = [];
  for (const candidate of chain) {
    for (const model of candidate.models) {
      if (candidate.trusted && model === candidate.models[0]) {
        const pick = { candidate, model };
        headCache = { pick, at: Date.now() };
        return { pick, errors };
      }
      const res = await probe(candidate, model);
      if (res.ok) {
        const pick = { candidate, model };
        await markChainSuccess(pick);
        return { pick, errors };
      }
      errors.push(`${candidate.label}/${model} → ${res.status} ${res.error ?? "failed"}`);
      const verdict = classify(res.status, res.error);
      if (verdict.status !== "error") {
        // Key-level problem (auth, credit, quota): stop trying its other models.
        await markChainFailure(candidate, model, res.status, res.error);
        break;
      }
    }
  }
  headCache = null;
  return { pick: null, errors };
}

/** Chain snapshot for the admin UI: exactly one entry is "currently in use". */
export async function describeChain() {
  const chain = await loadAiChain();
  const { pick } = await resolveChainHead();
  return {
    inUse: pick
      ? { rowId: pick.candidate.rowId, label: pick.candidate.label, model: pick.model }
      : null,
    pool: chain.map((c) => ({
      rowId: c.rowId,
      label: c.label,
      provider: c.provider,
      model: c.models[0] ?? null,
      priority: c.priority,
      source: c.source,
    })),
  };
}