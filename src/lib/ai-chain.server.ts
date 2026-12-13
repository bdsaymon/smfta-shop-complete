// ─────────────────────────────────────────────────────────────────────────────
// Scoped AI Fallback Chain — STRICTLY SEPARATES Website AI & Admin AI.
//
// - scope === "website": Public storefront assistant (/api/public/site-assistant).
//   Uses ONLY `ai_scope = "website"` keys + Website env vars (`AI_API_KEY`, `ZYLOO_API_KEY`).
// - scope === "admin": Admin panel AI (/api/chat, /api/admin-assistant).
//   Uses ONLY `ai_scope = "admin"` keys + Admin env vars (`ADMIN_AI_API_KEY`).
//
// Neither system reads, mutates, or shares the other's provider chain or cache.
// Reads from the live persisted local DB (app-db.server.ts) first, with
// optional fallback to Supabase if configured.
// ─────────────────────────────────────────────────────────────────────────────
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { getTableRows, saveStoreNow } from "@/lib/app-db.server";
import { hydrateServerRowFromStorage, syncRowsToFirestore } from "@/lib/firestore-bridge.server";
import { getConfiguredGeminiModels, probeGeminiModelWithSdk } from "@/lib/gemini.server";

export type AiScope = "website" | "admin";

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
  scope: AiScope;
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
  google: [
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ],
  openai: ["gpt-4o-mini", "gpt-4o"],
  anthropic: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"],
  mistral: ["mistral-small-latest", "open-mistral-nemo"],
  xai: ["grok-2-latest"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
  custom: [],
};

const PREFERRED: Partial<Record<ChainProvider, RegExp[]>> = {
  google: [
    /^gemini-2\.0-flash-lite$/,
    /^gemini-flash-lite-latest$/,
    /flash-lite/,
    /^gemini-2\.5-flash$/,
    /^gemini-2\.0-flash$/,
    /^gemini-flash-latest$/,
    /^gemini-1\.5-flash/,
    /flash/,
  ],
  openai: [/^gpt-4o-mini$/, /^gpt-4\.1-mini$/, /mini$/, /^gpt-4o$/],
  anthropic: [/haiku/, /sonnet/],
  mistral: [/^ministral-8b/, /^mistral-small-latest$/, /small/, /^open-mistral/],
  groq: [/llama-3\.1-8b-instant/, /llama-3\.3-70b-versatile/, /llama/, /mixtral/],
  xai: [/grok-2-latest/, /grok/],
  custom: [/llama-3\.1-8b-instant/, /llama-3\.3-70b-versatile/, /flash-lite/, /flash/, /mini/, /haiku/, /small/, /deepseek-chat/],
};

const BLOCKED =
  /(embed|whisper|tts|audio|speech|image|imagen|dall-e|moderation|rerank|ocr|guard|vision-only|veo|learnlm)/i;
const DEPRIORITISED =
  /(preview|experimental|-exp|computer-use|thinking|reasoning|qwen\/?3|qwen3\.|deepseek-r1|qwq|pro|opus|o1|o3)/i;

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

function rowScopeOf(row: any): AiScope {
  return row?.ai_scope === "admin" ? "admin" : "website";
}

const TRUST_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Build the ordered fallback chain for ONE isolated scope ("website" or "admin"). */
export async function loadAiChain(scope: AiScope = "website"): Promise<ChainCandidate[]> {
  const out: ChainCandidate[] = [];
  const push = (c: ChainCandidate) => {
    if (!c.apiKey || !c.models.length) return;
    if (out.some((x) => x.rowId && x.rowId === c.rowId)) return;
    if (out.some((x) => x.apiKey === c.apiKey && x.baseUrl === c.baseUrl && x.models[0] === c.models[0]))
      return;
    out.push(c);
  };

  const now = Date.now();

  // 1. Primary source: local persisted app-db.server.ts
  try {
    const statusWeight = (status?: string | null) => {
      if (status === "ok") return 0;
      if (status === "unknown" || !status) return 1;
      if (status === "rate_limited") return 2;
      if (status === "no_credit") return 3;
      return 4; // broken / error tried last among saved active keys
    };

    const localRows = getTableRows("ai_api_keys")
      .filter((r) => rowScopeOf(r) === scope && r.is_active !== false)
      .sort((a, b) => {
        const sa = statusWeight(a.chain_status);
        const sb = statusWeight(b.chain_status);
        if (sa !== sb) return sa - sb;
        const pa = Number(a.priority ?? 100);
        const pb = Number(b.priority ?? 100);
        if (pa !== pb) return pa - pb;
        return String(b.last_ok_at ?? b.created_at ?? "").localeCompare(
          String(a.last_ok_at ?? a.created_at ?? ""),
        );
      });

    for (const rawRow of localRows) {
      const row = hydrateServerRowFromStorage("ai_api_keys", rawRow);
      const apiKey = String(row?.api_key ?? "").trim();
      if (!apiKey || apiKey.startsWith("enc:v1:")) continue;
      if (row?.cooldown_until && new Date(row.cooldown_until).getTime() > now) continue;
      const provider = providerOf(row?.provider_kind);
      const okAt = row?.last_ok_at ? new Date(row.last_ok_at).getTime() : 0;
      const discoveredList =
        Array.isArray(row?.discovered_models) && row.discovered_models.length > 0
          ? row.discovered_models
          : provider === "google"
            ? getConfiguredGeminiModels(scope)
            : DEFAULT_MODELS[provider] ?? [];
      const models = rankChainModels(
        provider,
        discoveredList,
        row?.active_model || row?.last_ok_model || row?.default_model,
      );
      const finalModels =
        models.length > 0
          ? models
          : [
              String(
                row?.active_model ||
                  row?.default_model ||
                  DEFAULT_MODELS[provider]?.[0] ||
                  "gpt-4o-mini",
              ),
            ];
      push({
        rowId: String(row.id),
        scope,
        label: String(row?.label ?? provider),
        provider,
        apiKey,
        baseUrl:
          (row?.base_url ? String(row.base_url).replace(/\/+$/, "") : "") ||
          DEFAULT_BASE_URL[provider] ||
          null,
        models: finalModels,
        priority: Number(row?.priority ?? 100),
        trusted: okAt > 0 && now - okAt < TRUST_WINDOW_MS && row?.chain_status === "ok",
        source: "saved",
      });
    }
  } catch {
    // ignore local read error
  }

  // 2. Strictly scoped environment fallbacks (never cross-contaminate Admin & Website)
  if (scope === "admin") {
    const adminEnvKey = (
      process.env["ADMIN_AI_API_KEY"] ||
      process.env["GEMINI_API_KEY"] ||
      ""
    ).trim();
    if (adminEnvKey) {
      const provider = providerOf(process.env["ADMIN_AI_PROVIDER"] || "google");
      push({
        rowId: null,
        scope: "admin",
        label: "Google AI Studio (Admin Gemini)",
        provider,
        apiKey: adminEnvKey,
        baseUrl:
          (process.env["ADMIN_AI_BASE_URL"] ?? "").trim().replace(/\/+$/, "") ||
          DEFAULT_BASE_URL[provider] ||
          null,
        models: rankChainModels(
          provider,
          provider === "google" ? getConfiguredGeminiModels("admin") : [],
          (process.env["ADMIN_AI_MODEL"] ?? "").trim() || null,
        ),
        priority: 900,
        trusted: false,
        source: "env",
      });
    }
  } else {
    const envKey = (
      process.env["AI_API_KEY"] ||
      process.env["GEMINI_API_KEY"] ||
      ""
    ).trim();
    if (envKey) {
      const provider = providerOf(process.env["AI_PROVIDER"] || "google");
      push({
        rowId: null,
        scope: "website",
        label: "Google AI Studio (Website Gemini)",
        provider,
        apiKey: envKey,
        baseUrl:
          (process.env["AI_BASE_URL"] ?? "").trim().replace(/\/+$/, "") ||
          DEFAULT_BASE_URL[provider] ||
          null,
        models: rankChainModels(
          provider,
          provider === "google" ? getConfiguredGeminiModels("website") : [],
          (process.env["AI_MODEL"] ?? "").trim() || null,
        ),
        priority: 900,
        trusted: false,
        source: "env",
      });
    }

    const zyloo = (process.env["ZYLOO_API_KEY"] ?? "").trim();
    if (zyloo) {
      push({
        rowId: null,
        scope: "website",
        label: "Website Backup Provider",
        provider: "custom",
        apiKey: zyloo,
        baseUrl: (process.env["ZYLOO_BASE_URL"] ?? "").trim() || "https://api.zyloo.io/v1",
        models: [process.env["ZYLOO_MODEL"]?.trim() || "zyloo/claude-fable-5", "zyloo/claude-sonnet-5"],
        priority: 950,
        trusted: false,
        source: "env",
      });
    }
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
      return createOpenAI({
        apiKey: candidate.apiKey,
        ...(candidate.baseUrl ? { baseURL: candidate.baseUrl } : {}),
      })(model);
    case "anthropic":
      return createAnthropic({
        apiKey: candidate.apiKey,
        ...(candidate.baseUrl ? { baseURL: candidate.baseUrl } : {}),
      })(model);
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

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 7_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function probe(candidate: ChainCandidate, model: string) {
  const started = Date.now();
  try {
    if (candidate.provider === "google") {
      const root = candidate.baseUrl || DEFAULT_BASE_URL.google!;
      if (root === DEFAULT_BASE_URL.google && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
        return probeGeminiModelWithSdk(candidate.apiKey, model);
      }
      const name = model.startsWith("models/") ? model : `models/${model}`;
      const r = await fetchWithTimeout(
        `${root}/${name}:generateContent?key=${encodeURIComponent(candidate.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": "aistudio-build" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Hi" }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
        },
      );
      return {
        ok: r.ok,
        status: r.status,
        latencyMs: Date.now() - started,
        error: r.ok ? null : (await r.text()).slice(0, 200),
      };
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
      return {
        ok: r.ok,
        status: r.status,
        latencyMs: Date.now() - started,
        error: r.ok ? null : (await r.text()).slice(0, 200),
      };
    }
    const root = candidate.baseUrl || DEFAULT_BASE_URL[candidate.provider];
    if (!root) return { ok: false, status: 0, latencyMs: 0, error: "missing base URL" };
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
    return {
      ok: r.ok,
      status: r.status,
      latencyMs: Date.now() - started,
      error: r.ok ? null : (await r.text()).slice(0, 200),
    };
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: cause instanceof Error ? cause.message : "network error",
    };
  }
}

export type ChainPick = { candidate: ChainCandidate; model: string };

type HeadCacheMap = Record<AiScope, { pick: ChainPick; at: number } | null>;
const chainGlobal = globalThis as unknown as {
  __smftaAiChainHeadCache?: HeadCacheMap;
};
const headCache: HeadCacheMap =
  chainGlobal.__smftaAiChainHeadCache ??
  (chainGlobal.__smftaAiChainHeadCache = {
    website: null,
    admin: null,
  });
const HEAD_TTL_MS = 10 * 60 * 1000;

export function clearAiChainCache(scope?: AiScope) {
  if (scope) {
    headCache[scope] = null;
  } else {
    headCache.website = null;
    headCache.admin = null;
  }
}

function classify(status: number, error: string | null) {
  const text = `${status} ${error ?? ""}`;
  if (/request too large|output tokens per|context_length|max_tokens|413/i.test(text))
    return { status: "rate_limited", cooldownMs: 30 * 1000 };
  if (/quota|rate.?limit|429|too many requests|tokens per/i.test(text))
    return { status: "rate_limited", cooldownMs: 2 * 60 * 1000 };
  if (/402|payment.?required|insufficient.?(credit|quota|balance)|billing|balance/i.test(text))
    return { status: "no_credit", cooldownMs: 6 * 60 * 60 * 1000 };
  if (/401|403|invalid.?api.?key|unauthor/i.test(text))
    return { status: "broken", cooldownMs: 0 };
  return { status: "error", cooldownMs: 2 * 60 * 1000 };
}

async function updateRow(rowId: string | null, patch: Record<string, unknown>) {
  if (!rowId) return;
  try {
    const rows = getTableRows("ai_api_keys");
    const row = rows.find((r) => r.id === rowId);
    if (row) {
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      saveStoreNow();
      void syncRowsToFirestore("ai_api_keys", [row]);
    }
  } catch {
    /* non-fatal */
  }
}

export async function markChainSuccess(
  pick: ChainPick,
  scope: AiScope = pick.candidate.scope,
  latencyMs?: number,
) {
  headCache[scope] = { pick, at: Date.now() };
  await updateRow(pick.candidate.rowId, {
    chain_status: "ok",
    cooldown_until: null,
    last_ok_at: new Date().toISOString(),
    last_ok_model: pick.model,
    active_model: pick.model,
    last_error: null,
    last_checked_at: new Date().toISOString(),
    ...(typeof latencyMs === "number" ? { last_latency_ms: latencyMs } : {}),
  });
}

export async function markChainFailure(
  candidate: ChainCandidate,
  model: string,
  status: number,
  error: string | null,
  scope: AiScope = candidate.scope,
) {
  headCache[scope] = null;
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

/** Resolve the head of the isolated chain for the requested scope ("website" or "admin"). */
export async function resolveChainHead(
  scope: AiScope = "website",
): Promise<{ pick: ChainPick | null; errors: string[] }> {
  const cached = headCache[scope];
  if (cached && Date.now() - cached.at < HEAD_TTL_MS) {
    return { pick: cached.pick, errors: [] };
  }
  const chain = await loadAiChain(scope);
  const errors: string[] = [];
  for (const candidate of chain) {
    for (const model of candidate.models) {
      if (candidate.trusted && model === candidate.models[0]) {
        const pick = { candidate, model };
        headCache[scope] = { pick, at: Date.now() };
        return { pick, errors };
      }
      const res = await probe(candidate, model);
      if (res.ok) {
        const pick = { candidate, model };
        await markChainSuccess(pick, scope, res.latencyMs);
        return { pick, errors };
      }
      errors.push(`${candidate.label}/${model} → ${res.status} ${res.error ?? "failed"}`);
      const verdict = classify(res.status, res.error);
      if (verdict.status !== "error") {
        await markChainFailure(candidate, model, res.status, res.error, scope);
        break;
      }
    }
  }
  headCache[scope] = null;
  return { pick: null, errors };
}

/** Chain snapshot for the admin UI, scoped strictly to "website" or "admin". */
export async function describeChain(scope: AiScope = "website") {
  const chain = await loadAiChain(scope);
  const { pick } = await resolveChainHead(scope);
  return {
    scope,
    inUse: pick
      ? {
          rowId: pick.candidate.rowId,
          label: pick.candidate.label,
          provider: pick.candidate.provider,
          model: pick.model,
        }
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