// Unified API-key verification pipeline.
// Every provider runs the SAME 5 steps; provider differences live ONLY in
// PROVIDER_CONFIGS below (endpoints, key prefixes, auth header, api style).

export type ProviderId =
  | "google"
  | "openai"
  | "anthropic"
  | "xai"
  | "groq"
  | "mistral"
  | "custom";

export type ApiStyle = "openai" | "google" | "anthropic";

export type ProviderConfig = {
  id: ProviderId;
  label: string;
  style: ApiStyle;
  baseUrl: string | null;
  /** Key prefixes that uniquely identify this provider (checked in order). */
  prefixes: RegExp[];
  /** Preferred chat model patterns, best first. */
  preferred: RegExp[];
  /** Used only when the models list is empty. */
  fallbackModels: string[];
};

export const PROVIDER_CONFIGS: ProviderConfig[] = [
  {
    id: "groq",
    label: "Groq",
    style: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    prefixes: [/^gsk_/],
    preferred: [/llama-3\.3-70b-versatile/, /llama-3\.1-8b-instant/, /llama/, /mixtral/],
    fallbackModels: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
  },
  {
    id: "google",
    label: "Google Gemini",
    style: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    prefixes: [/^AIza/, /^AQ\./],
    preferred: [
      /gemini-flash-latest$/,
      /gemini-2\.5-flash$/,
      /gemini-2\.0-flash$/,
      /gemini-1\.5-flash/,
      /flash/,
      /pro/,
    ],
    fallbackModels: ["gemini-2.5-flash", "gemini-2.0-flash"],
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    style: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    prefixes: [/^sk-ant-/],
    preferred: [/claude-3-5-haiku/, /claude-3-5-sonnet/, /claude/],
    fallbackModels: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"],
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    style: "openai",
    baseUrl: "https://api.x.ai/v1",
    prefixes: [/^xai[-_]/],
    preferred: [/grok-2-latest/, /grok-2/, /grok/],
    fallbackModels: ["grok-2-latest"],
  },
  {
    id: "mistral",
    label: "Mistral",
    style: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    // Mistral keys carry no unique prefix — detection falls back to step 1b.
    prefixes: [],
    preferred: [/mistral-small-latest/, /open-mistral/, /mistral/, /ministral/],
    fallbackModels: ["mistral-small-latest"],
  },
  {
    id: "custom",
    label: "OpenRouter / Custom",
    style: "openai",
    baseUrl: null,
    prefixes: [/^sk-or-/, /^sk-zy-/],
    preferred: [/gemini.*flash/, /gpt-4o-mini/, /llama-3\.3-70b/, /./],
    fallbackModels: [],
  },
  {
    id: "openai",
    label: "OpenAI",
    style: "openai",
    baseUrl: "https://api.openai.com/v1",
    // Checked LAST: `sk-` alone is shared by many providers, so OpenAI is
    // never assumed as a generic default.
    prefixes: [/^sk-proj-/, /^sk-svcacct-/],
    preferred: [/^gpt-4o-mini$/, /^gpt-4o$/, /^gpt-4\.1-mini/, /^gpt-4/, /^o4-mini/],
    fallbackModels: ["gpt-4o-mini"],
  },
];

export function configFor(id: ProviderId): ProviderConfig {
  return PROVIDER_CONFIGS.find((c) => c.id === id) ?? PROVIDER_CONFIGS[PROVIDER_CONFIGS.length - 1]!;
}

function baseUrlFor(cfg: ProviderConfig, apiKey: string, override?: string | null) {
  if (override) return override.replace(/\/$/, "");
  if (apiKey.startsWith("sk-or-")) return "https://openrouter.ai/api/v1";
  if (apiKey.startsWith("sk-zy-")) return "https://api.zyloo.io/v1";
  return cfg.baseUrl;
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

/** Provider-shaped models-list request. Same call for everyone, different config. */
async function listModels(
  cfg: ProviderConfig,
  apiKey: string,
  baseUrl: string,
): Promise<{ ok: boolean; status: number; models: string[]; error: string | null }> {
  try {
    if (cfg.style === "google") {
      const r = await fetchWithTimeout(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`);
      const body: any = await r.json().catch(() => ({}));
      if (!r.ok)
        return { ok: false, status: r.status, models: [], error: body?.error?.message ?? null };
      const models = (body.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""));
      return { ok: true, status: r.status, models, error: null };
    }
    const headers: Record<string, string> =
      cfg.style === "anthropic"
        ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
        : { Authorization: `Bearer ${apiKey}` };
    const r = await fetchWithTimeout(`${baseUrl}/models`, { headers });
    const body: any = await r.json().catch(() => ({}));
    if (!r.ok)
      return {
        ok: false,
        status: r.status,
        models: [],
        error: body?.error?.message ?? body?.message ?? null,
      };
    const models = (body.data ?? body.models ?? []).map((m: any) => String(m.id ?? m.name));
    return { ok: true, status: r.status, models, error: null };
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      models: [],
      error: cause instanceof Error ? cause.message : "network error",
    };
  }
}

/** Tiny real chat completion. Same contract for all providers. */
async function chatProbe(
  cfg: ProviderConfig,
  apiKey: string,
  baseUrl: string,
  model: string,
): Promise<{ ok: boolean; status: number; error: string | null }> {
  try {
    if (cfg.style === "google") {
      const name = model.startsWith("models/") ? model : `models/${model}`;
      const r = await fetchWithTimeout(
        `${baseUrl}/${name}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Hi" }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
        },
      );
      const body: any = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, error: r.ok ? null : (body?.error?.message ?? null) };
    }
    if (cfg.style === "anthropic") {
      const r = await fetchWithTimeout(`${baseUrl}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "Hi" }] }),
      });
      const body: any = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, error: r.ok ? null : (body?.error?.message ?? null) };
    }
    const r = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Hi" }],
        max_tokens: 8,
      }),
    });
    const body: any = await r.json().catch(() => ({}));
    return {
      ok: r.ok,
      status: r.status,
      error: r.ok ? null : (body?.error?.message ?? body?.message ?? null),
    };
  } catch (cause) {
    return { ok: false, status: 0, error: cause instanceof Error ? cause.message : "network error" };
  }
}

/** Turn any provider failure into a specific, human reason — never generic. */
function reasonFor(status: number, error: string | null) {
  const detail = error ? ` — ${error}` : "";
  if (status === 401 || status === 403) return `❌ Invalid key (${status})${detail}`;
  if (status === 429) return `❌ Rate limit exceeded${detail}`;
  if (status === 402) return `❌ Credit/balance exhausted${detail}`;
  if (status === 404) return `❌ Model unavailable (404)${detail}`;
  if (status === 400) return `❌ Request rejected by provider${detail}`;
  if (status === 0) return `❌ Could not reach provider${detail}`;
  return `❌ Provider error ${status}${detail}`;
}

function rankModels(cfg: ProviderConfig, models: string[]) {
  const blocked =
    /(embed|whisper|tts|audio|image|dall-e|moderation|realtime|guard|rerank|ocr|codestral-mamba)/i;
  const usable = models.filter((m) => !blocked.test(m));
  const seen = new Set<string>();
  const ranked: string[] = [];
  for (const rx of cfg.preferred)
    for (const m of usable)
      if (rx.test(m) && !seen.has(m)) {
        seen.add(m);
        ranked.push(m);
      }
  for (const m of usable)
    if (!seen.has(m)) {
      seen.add(m);
      ranked.push(m);
    }
  if (!ranked.length) ranked.push(...cfg.fallbackModels);
  return ranked;
}

export type StepName = "detect" | "connect" | "discover" | "test" | "result";
export type StepResult = {
  step: StepName;
  label: string;
  ok: boolean;
  detail: string;
};

export type VerifyResult = {
  ok: boolean;
  provider: ProviderId;
  providerLabel: string;
  baseUrl: string | null;
  detection: "prefix" | "validation" | "explicit";
  models: string[];
  verifiedModel: string | null;
  untestedModels: string[];
  suspiciousAggregator: boolean;
  reason: string | null;
  steps: StepResult[];
};

/** Step 1b — validation-based detection: try each candidate's models endpoint. */
async function detectByValidation(apiKey: string, override?: string | null) {
  const candidates = override
    ? PROVIDER_CONFIGS.filter((c) => c.style === "openai")
    : PROVIDER_CONFIGS.filter((c) => c.baseUrl);
  for (const cfg of candidates) {
    const baseUrl = baseUrlFor(cfg, apiKey, override);
    if (!baseUrl) continue;
    const res = await listModels(cfg, apiKey, baseUrl);
    if (res.ok) return { cfg, baseUrl, res };
  }
  return null;
}

/**
 * THE shared pipeline. Identical 5 steps for every provider.
 * Any step failing halts the pipeline with a specific reason.
 */
export async function verifyProviderKey(
  apiKey: string,
  opts: { provider?: ProviderId | "auto"; baseUrl?: string | null } = {},
): Promise<VerifyResult> {
  const key = apiKey.trim();
  const override = opts.baseUrl?.trim() ? opts.baseUrl.trim().replace(/\/$/, "") : null;
  const steps: StepResult[] = [];
  const fail = (partial: Partial<VerifyResult>, reason: string): VerifyResult => ({
    ok: false,
    provider: partial.provider ?? "custom",
    providerLabel: partial.providerLabel ?? "Unknown",
    baseUrl: partial.baseUrl ?? override,
    detection: partial.detection ?? "validation",
    models: partial.models ?? [],
    verifiedModel: null,
    untestedModels: partial.untestedModels ?? [],
    suspiciousAggregator: partial.suspiciousAggregator ?? false,
    reason,
    steps,
  });

  // ── Step 1: provider detection (prefix first, validation fallback) ────────
  let cfg: ProviderConfig | null = null;
  let detection: VerifyResult["detection"] = "prefix";
  if (opts.provider && opts.provider !== "auto") {
    cfg = configFor(opts.provider);
    detection = "explicit";
  } else {
    cfg = PROVIDER_CONFIGS.find((c) => c.prefixes.some((rx) => rx.test(key))) ?? null;
  }
  let baseUrl = cfg ? baseUrlFor(cfg, key, override) : override;
  let listed: Awaited<ReturnType<typeof listModels>> | null = null;

  if (!cfg || !baseUrl) {
    const found = await detectByValidation(key, override);
    if (!found) {
      steps.push({
        step: "detect",
        label: "Detecting provider",
        ok: false,
        detail: "No provider accepted this key",
      });
      return fail({}, "❌ Invalid key — no known provider accepted it");
    }
    cfg = found.cfg;
    baseUrl = found.baseUrl;
    listed = found.res;
    detection = "validation";
  }
  steps.push({
    step: "detect",
    label: "Detecting provider",
    ok: true,
    detail: `${cfg.label} (${detection})`,
  });

  // ── Step 2: connection test (models-list GET) ─────────────────────────────
  if (!listed) listed = await listModels(cfg, key, baseUrl!);
  if (!listed.ok) {
    const reason = reasonFor(listed.status, listed.error);
    steps.push({ step: "connect", label: "Connecting", ok: false, detail: reason });
    return fail({ provider: cfg.id, providerLabel: cfg.label, baseUrl, detection }, reason);
  }
  steps.push({ step: "connect", label: "Connecting", ok: true, detail: "Endpoint reachable" });

  // ── Step 3: model discovery (+ aggregator sanity check) ───────────────────
  const ranked = rankModels(cfg, listed.models);
  const suspiciousAggregator = listed.models.length >= 50;
  if (!ranked.length) {
    const reason = "❌ Model unavailable — provider returned no usable chat model";
    steps.push({ step: "discover", label: "Discovering models", ok: false, detail: reason });
    return fail({ provider: cfg.id, providerLabel: cfg.label, baseUrl, detection }, reason);
  }
  steps.push({
    step: "discover",
    label: "Discovering models",
    ok: true,
    detail: `${ranked.length} model${ranked.length === 1 ? "" : "s"}${
      suspiciousAggregator ? " · ⚠ 50+ models — likely aggregator/proxy" : ""
    }`,
  });

  // ── Step 4: real test call on 1–2 discovered models ───────────────────────
  const tested = ranked.slice(0, 2);
  const errors: string[] = [];
  let verifiedModel: string | null = null;
  for (const model of tested) {
    const probe = await chatProbe(cfg, key, baseUrl!, model);
    if (probe.ok) {
      verifiedModel = model;
      break;
    }
    errors.push(`${model}: ${reasonFor(probe.status, probe.error)}`);
  }
  const untestedModels = ranked.filter((m) => m !== verifiedModel && !tested.includes(m));

  if (!verifiedModel) {
    const reason = errors[0] ?? "❌ Model unavailable";
    steps.push({ step: "test", label: "Testing model", ok: false, detail: errors.join(" · ") });
    return fail(
      {
        provider: cfg.id,
        providerLabel: cfg.label,
        baseUrl,
        detection,
        models: ranked,
        untestedModels,
        suspiciousAggregator,
      },
      reason,
    );
  }
  steps.push({
    step: "test",
    label: "Testing model",
    ok: true,
    detail: `${verifiedModel} replied`,
  });

  // ── Step 5: result ────────────────────────────────────────────────────────
  steps.push({
    step: "result",
    label: "Result",
    ok: true,
    detail: `🟢 Verified — ${verifiedModel} কাজ করছে`,
  });

  return {
    ok: true,
    provider: cfg.id,
    providerLabel: cfg.label,
    baseUrl,
    detection,
    models: ranked,
    verifiedModel,
    untestedModels,
    suspiciousAggregator,
    reason: null,
    steps,
  };
}