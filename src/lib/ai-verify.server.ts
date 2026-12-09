// Unified API-key verification & connection-testing pipeline.
// Supports Google Gemini, OpenAI, Anthropic, xAI, Groq, Mistral, and ANY
// public HTTPS Custom OpenAI-compatible provider with strict SSRF protection.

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
    fallbackModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
  },
  {
    id: "google",
    label: "Google Gemini",
    style: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    prefixes: [/^AIza/, /^AQ\./],
    preferred: [
      /gemini-2\.5-flash$/,
      /gemini-2\.0-flash$/,
      /gemini-flash-latest$/,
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
    prefixes: [],
    preferred: [/mistral-small-latest/, /open-mistral/, /mistral/, /ministral/],
    fallbackModels: ["mistral-small-latest"],
  },
  {
    id: "custom",
    label: "Custom OpenAI-compatible",
    style: "openai",
    baseUrl: null,
    prefixes: [/^sk-or-/, /^sk-zy-/],
    preferred: [
      /llama-3\.1-8b-instant/,
      /llama-3\.3-70b/,
      /gemini.*flash/,
      /gpt-4o-mini/,
      /deepseek-chat/,
      /./,
    ],
    fallbackModels: [],
  },
  {
    id: "openai",
    label: "OpenAI",
    style: "openai",
    baseUrl: "https://api.openai.com/v1",
    prefixes: [/^sk-proj-/, /^sk-svcacct-/],
    preferred: [/^gpt-4o-mini$/, /^gpt-4o$/, /^gpt-4\.1-mini/, /^gpt-4/, /^o4-mini/],
    fallbackModels: ["gpt-4o-mini"],
  },
];

export function configFor(id: ProviderId): ProviderConfig {
  return PROVIDER_CONFIGS.find((c) => c.id === id) ?? PROVIDER_CONFIGS[PROVIDER_CONFIGS.length - 1]!;
}

/** True for private/loopback/link-local/metadata IPv4/IPv6 addresses or internal hostnames. */
export function isBlockedInternalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "ip6-localhost" ||
    host === "ip6-loopback" ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }

  // Pure numeric IPv4 or shorthand octal/hex IP
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // AWS/GCP/Azure link-local metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  // Single-integer IPv4 bypass attempt (e.g. http://2130706433)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;

  // IPv6 loopback, link-local, unique-local, mapped IPv4
  if (host.includes(":")) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.") ||
      host.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }

  // Must contain a dot (public FQDN or public IP)
  if (!host.includes(".")) return true;

  return false;
}

/**
 * Validates and normalizes a provider base URL.
 * Allows any public HTTPS endpoint (so Custom OpenAI-compatible providers work),
 * while strictly blocking private/loopback/metadata SSRF targets.
 * Strips trailing `/chat/completions`, `/models`, `/messages`, and trailing slashes.
 */
export function validateProviderBaseUrl(
  raw?: string | null,
  opts: { allowLocalTest?: boolean } = {},
): string | null {
  if (!raw || !raw.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Invalid Base URL format. Example: https://api.example.com/v1");
  }

  const isLocalTest =
    opts.allowLocalTest === true &&
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost");

  if (!isLocalTest) {
    if (url.protocol !== "https:") {
      throw new Error("Base URL must use https://");
    }
    if (url.username || url.password) {
      throw new Error("Base URL must not contain embedded credentials");
    }
    if (url.port && url.port !== "443") {
      throw new Error("Custom non-443 ports are not allowed for Base URL");
    }
    if (isBlockedInternalHost(url.hostname)) {
      throw new Error(`Private or internal host is not allowed: ${url.hostname}`);
    }
  }

  let pathname = url.pathname.replace(/\/+$/, "");
  pathname = pathname
    .replace(/\/chat\/completions$/i, "")
    .replace(/\/models$/i, "")
    .replace(/\/messages$/i, "");

  return `${url.origin}${pathname}`;
}

export function isJulesUrl(raw?: string | null): boolean {
  try {
    return !!raw && new URL(raw).hostname.toLowerCase() === "jules.googleapis.com";
  } catch {
    return false;
  }
}

function baseUrlFor(cfg: ProviderConfig, apiKey: string, override?: string | null) {
  if (override) {
    if (isJulesUrl(override)) return "https://generativelanguage.googleapis.com/v1beta";
    return override.replace(/\/+$/, "");
  }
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

function extractModelsFromPayload(body: any): string[] {
  const rawList = Array.isArray(body)
    ? body
    : Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body?.models)
        ? body.models
        : Array.isArray(body?.data?.models)
          ? body.data.models
          : [];
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim());
    } else if (item && typeof item === "object") {
      const id = item.id ?? item.name ?? item.model;
      if (typeof id === "string" && id.trim()) {
        out.push(id.trim().replace(/^models\//, ""));
      }
    }
  }
  return Array.from(new Set(out));
}

/** Provider-shaped models-list request. */
async function listModels(
  cfg: ProviderConfig,
  apiKey: string,
  baseUrl: string,
): Promise<{
  ok: boolean;
  status: number;
  models: string[];
  error: string | null;
  latencyMs: number;
  resolvedBaseUrl?: string;
}> {
  const started = Date.now();
  try {
    if (cfg.style === "google") {
      const r = await fetchWithTimeout(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`);
      const latencyMs = Date.now() - started;
      const body: any = await r.json().catch(() => ({}));
      if (!r.ok) {
        return {
          ok: false,
          status: r.status,
          models: [],
          error: body?.error?.message ?? null,
          latencyMs,
        };
      }
      const models = (body.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""));
      return { ok: true, status: r.status, models, error: null, latencyMs };
    }

    const headers: Record<string, string> =
      cfg.style === "anthropic"
        ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
        : { Authorization: `Bearer ${apiKey}` };

    const tryUrls = [baseUrl];
    // For custom providers where user pasted root host without /v1, also probe /v1
    if (cfg.id === "custom" && !/\/v\d+(?:alpha|beta)?$/i.test(baseUrl)) {
      tryUrls.push(`${baseUrl}/v1`);
    }

    let lastRes: {
      ok: boolean;
      status: number;
      models: string[];
      error: string | null;
      latencyMs: number;
    } = { ok: false, status: 0, models: [], error: "No endpoint reachable", latencyMs: 0 };

    for (const candidateBase of tryUrls) {
      const t0 = Date.now();
      const r = await fetchWithTimeout(`${candidateBase}/models`, { headers });
      const latencyMs = Date.now() - t0;
      const text = await r.text().catch(() => "");
      let body: any = {};
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        body = {};
      }
      if (r.ok) {
        const models = extractModelsFromPayload(body);
        return {
          ok: true,
          status: r.status,
          models,
          error: null,
          latencyMs,
          resolvedBaseUrl: candidateBase,
        };
      }
      lastRes = {
        ok: false,
        status: r.status,
        models: [],
        error: body?.error?.message ?? body?.message ?? (text.slice(0, 140) || null),
        latencyMs,
      };
      // Stop immediately on auth errors (401/403) — retrying /v1 won't fix a bad key
      if (r.status === 401 || r.status === 403) break;
    }
    return lastRes;
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      models: [],
      error: cause instanceof Error ? cause.message : "network error",
      latencyMs: Date.now() - started,
    };
  }
}

/** Tiny real chat completion probe. */
export async function chatProbe(
  cfg: ProviderConfig,
  apiKey: string,
  baseUrl: string,
  model: string,
): Promise<{ ok: boolean; status: number; error: string | null; latencyMs: number }> {
  const started = Date.now();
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
      const latencyMs = Date.now() - started;
      const body: any = await r.json().catch(() => ({}));
      return {
        ok: r.ok,
        status: r.status,
        error: r.ok ? null : (body?.error?.message ?? null),
        latencyMs,
      };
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
      const latencyMs = Date.now() - started;
      const body: any = await r.json().catch(() => ({}));
      return {
        ok: r.ok,
        status: r.status,
        error: r.ok ? null : (body?.error?.message ?? null),
        latencyMs,
      };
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
    const latencyMs = Date.now() - started;
    const text = await r.text().catch(() => "");
    let body: any = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = {};
    }
    return {
      ok: r.ok,
      status: r.status,
      error: r.ok ? null : (body?.error?.message ?? body?.message ?? (text.slice(0, 160) || null)),
      latencyMs,
    };
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      error: cause instanceof Error ? cause.message : "network error",
      latencyMs: Date.now() - started,
    };
  }
}

function reasonFor(status: number, error: string | null) {
  const detail = error ? ` — ${error}` : "";
  if (status === 401 || status === 403) return `Invalid API key or unauthorized (${status})${detail}`;
  if (status === 429) return `Rate limit exceeded (429)${detail}`;
  if (status === 402) return `Credit/balance exhausted (402)${detail}`;
  if (status === 404) return `Endpoint or model not found (404)${detail}`;
  if (status === 400) return `Request rejected by provider (400)${detail}`;
  if (status === 0) return `Could not reach provider${detail}`;
  return `Provider error (${status})${detail}`;
}

function rankModels(cfg: ProviderConfig, models: string[], preferredModel?: string | null) {
  const blocked =
    /(embed|whisper|tts|audio|image|dall-e|moderation|realtime|guard|rerank|ocr|codestral-mamba)/i;
  const heavy = /(thinking|reasoning|qwen\/?3|qwen3\.|deepseek-r1|qwq|preview|experimental|-exp)/i;
  const usable = models.filter((m) => !blocked.test(m));
  const fast = usable.filter((m) => !heavy.test(m));
  const slow = usable.filter((m) => heavy.test(m));
  const seen = new Set<string>();
  const ranked: string[] = [];

  if (preferredModel && preferredModel.trim()) {
    const cleanPref = preferredModel.trim();
    seen.add(cleanPref);
    ranked.push(cleanPref);
  }

  for (const rx of cfg.preferred) {
    for (const m of fast) {
      if (rx.test(m) && !seen.has(m)) {
        seen.add(m);
        ranked.push(m);
      }
    }
  }
  for (const m of fast) {
    if (!seen.has(m)) {
      seen.add(m);
      ranked.push(m);
    }
  }
  for (const m of slow) {
    if (!seen.has(m)) {
      seen.add(m);
      ranked.push(m);
    }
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
  latencyMs: number | null;
  httpStatus: number | null;
  steps: StepResult[];
};

async function detectByValidation(apiKey: string, override?: string | null) {
  if (override) {
    const customCfg = configFor("custom");
    const res = await listModels(customCfg, apiKey, override);
    if (res.ok) return { cfg: customCfg, baseUrl: res.resolvedBaseUrl ?? override, res };
    return null;
  }
  const candidates = PROVIDER_CONFIGS.filter((c) => c.baseUrl);
  for (const cfg of candidates) {
    const baseUrl = baseUrlFor(cfg, apiKey, null);
    if (!baseUrl) continue;
    const res = await listModels(cfg, apiKey, baseUrl);
    if (res.ok) return { cfg, baseUrl, res };
  }
  return null;
}

/**
 * Full 5-step provider verification pipeline.
 * Supports built-in providers and ANY public HTTPS Custom OpenAI-compatible provider,
 * including custom endpoints that omit `/models` when a `preferredModel` is supplied.
 */
export async function verifyProviderKey(
  apiKey: string,
  opts: {
    provider?: ProviderId | "auto";
    baseUrl?: string | null;
    preferredModel?: string | null;
    allowLocalTest?: boolean;
  } = {},
): Promise<VerifyResult> {
  const key = apiKey.trim();
  const preferredModel = opts.preferredModel?.trim() || null;
  const steps: StepResult[] = [];
  const fail = (partial: Partial<VerifyResult>, reason: string): VerifyResult => ({
    ok: false,
    provider: partial.provider ?? "custom",
    providerLabel: partial.providerLabel ?? "Custom Provider",
    baseUrl: partial.baseUrl ?? null,
    detection: partial.detection ?? "validation",
    models: partial.models ?? [],
    verifiedModel: null,
    untestedModels: partial.untestedModels ?? [],
    suspiciousAggregator: partial.suspiciousAggregator ?? false,
    reason,
    latencyMs: partial.latencyMs ?? null,
    httpStatus: partial.httpStatus ?? null,
    steps,
  });

  let override: string | null = null;
  if (opts.baseUrl && opts.baseUrl.trim()) {
    try {
      override = validateProviderBaseUrl(opts.baseUrl, { allowLocalTest: opts.allowLocalTest });
    } catch (e: any) {
      const reason = e?.message ?? "Invalid Base URL";
      steps.push({ step: "detect", label: "Validating Base URL", ok: false, detail: reason });
      return fail({ provider: opts.provider === "auto" ? "custom" : (opts.provider ?? "custom") }, reason);
    }
  }

  // ── Step 1: provider detection ───────────────────────────────────────────
  let cfg: ProviderConfig | null = null;
  let detection: VerifyResult["detection"] = "prefix";

  if (opts.provider && opts.provider !== "auto") {
    cfg = configFor(opts.provider);
    detection = "explicit";
  } else if (override) {
    cfg = configFor("custom");
    detection = "explicit";
  } else {
    cfg = PROVIDER_CONFIGS.find((c) => c.prefixes.some((rx) => rx.test(key))) ?? null;
  }

  let baseUrl = cfg ? baseUrlFor(cfg, key, override) : override;
  let listed: Awaited<ReturnType<typeof listModels>> | null = null;

  if (cfg?.id === "custom" && !baseUrl) {
    const reason = "Custom provider requires a Base URL (e.g. https://api.provider.com/v1)";
    steps.push({ step: "detect", label: "Detecting provider", ok: false, detail: reason });
    return fail({ provider: "custom", providerLabel: cfg.label }, reason);
  }

  if (!cfg || !baseUrl) {
    const found = await detectByValidation(key, override);
    if (!found) {
      const reason = "No provider accepted this key. For custom providers, enter the Base URL.";
      steps.push({ step: "detect", label: "Detecting provider", ok: false, detail: reason });
      return fail({}, reason);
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
    detail: `${cfg.label} (${detection}) → ${baseUrl}`,
  });

  // ── Step 2: connection & model listing ───────────────────────────────────
  if (!listed) listed = await listModels(cfg, key, baseUrl!);
  if (listed.resolvedBaseUrl) {
    baseUrl = listed.resolvedBaseUrl;
  }

  // Custom providers sometimes disable GET /models (404/405/501) while still
  // supporting POST /chat/completions if the user supplied a model name.
  const canBypassModelsList =
    cfg.id === "custom" &&
    !listed.ok &&
    (listed.status === 404 || listed.status === 405 || listed.status === 501) &&
    !!preferredModel;

  if (!listed.ok && !canBypassModelsList) {
    const reason = reasonFor(listed.status, listed.error);
    steps.push({
      step: "connect",
      label: "Connecting",
      ok: false,
      detail: `${reason} (${listed.latencyMs}ms)`,
    });
    return fail(
      {
        provider: cfg.id,
        providerLabel: cfg.label,
        baseUrl,
        detection,
        latencyMs: listed.latencyMs,
        httpStatus: listed.status,
      },
      reason,
    );
  }

  steps.push({
    step: "connect",
    label: "Connecting",
    ok: true,
    detail: canBypassModelsList
      ? `Endpoint reachable (/models returned ${listed.status}; probing configured model directly)`
      : `Endpoint reachable (${listed.latencyMs}ms)`,
  });

  // ── Step 3: model discovery ──────────────────────────────────────────────
  const ranked = rankModels(cfg, listed.models, preferredModel);
  const suspiciousAggregator = listed.models.length >= 50;
  if (!ranked.length) {
    const reason =
      "Provider returned no chat models. Specify a Model ID manually and scan again.";
    steps.push({ step: "discover", label: "Discovering models", ok: false, detail: reason });
    return fail(
      {
        provider: cfg.id,
        providerLabel: cfg.label,
        baseUrl,
        detection,
        latencyMs: listed.latencyMs,
        httpStatus: listed.status,
      },
      reason,
    );
  }

  steps.push({
    step: "discover",
    label: "Discovering models",
    ok: true,
    detail: `${ranked.length} model${ranked.length === 1 ? "" : "s"}${
      suspiciousAggregator ? " · 50+ models (aggregator/router)" : ""
    }`,
  });

  // ── Step 4: real live chat probe on top 1–3 models ───────────────────────
  const tested = ranked.slice(0, 3);
  const errors: string[] = [];
  let verifiedModel: string | null = null;
  let probeLatency = listed.latencyMs;
  let probeStatus = listed.status;

  for (const model of tested) {
    const probe = await chatProbe(cfg, key, baseUrl!, model);
    probeLatency = probe.latencyMs;
    probeStatus = probe.status;
    if (probe.ok) {
      verifiedModel = model;
      break;
    }
    errors.push(`${model}: ${reasonFor(probe.status, probe.error)}`);
    // Stop probing other models if auth/balance failed
    if (probe.status === 401 || probe.status === 402 || probe.status === 403) break;
  }

  const untestedModels = ranked.filter((m) => m !== verifiedModel && !tested.includes(m));

  if (!verifiedModel) {
    const reason = errors[0] ?? "Model probe failed";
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
        latencyMs: probeLatency,
        httpStatus: probeStatus,
      },
      reason,
    );
  }

  steps.push({
    step: "test",
    label: "Testing model",
    ok: true,
    detail: `${verifiedModel} responded in ${probeLatency}ms`,
  });

  // ── Step 5: result ───────────────────────────────────────────────────────
  steps.push({
    step: "result",
    label: "Result",
    ok: true,
    detail: `Connected — ${verifiedModel} verified (${probeLatency}ms)`,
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
    latencyMs: probeLatency,
    httpStatus: probeStatus,
    steps,
  };
}

/** Fast live connection test for an existing provider + model. */
export async function testProviderConnection(params: {
  provider: ProviderId;
  apiKey: string;
  baseUrl?: string | null;
  model?: string | null;
  allowLocalTest?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  model: string | null;
  error: string | null;
  checkedAt: string;
}> {
  const checkedAt = new Date().toISOString();
  const cfg = configFor(params.provider);
  let safeBase: string | null = null;
  try {
    safeBase = params.baseUrl
      ? validateProviderBaseUrl(params.baseUrl, { allowLocalTest: params.allowLocalTest })
      : baseUrlFor(cfg, params.apiKey, null);
  } catch (e: any) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      model: params.model ?? null,
      error: e?.message ?? "Invalid Base URL",
      checkedAt,
    };
  }
  if (!safeBase) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      model: params.model ?? null,
      error: "Base URL is required for custom provider",
      checkedAt,
    };
  }
  const model = params.model?.trim() || cfg.fallbackModels[0] || null;
  if (!model) {
    // Fall back to /models ping if no model is set yet
    const listed = await listModels(cfg, params.apiKey.trim(), safeBase);
    return {
      ok: listed.ok,
      status: listed.status,
      latencyMs: listed.latencyMs,
      model: listed.models[0] ?? null,
      error: listed.ok ? null : reasonFor(listed.status, listed.error),
      checkedAt,
    };
  }
  const res = await chatProbe(cfg, params.apiKey.trim(), safeBase, model);
  return {
    ok: res.ok,
    status: res.status,
    latencyMs: res.latencyMs,
    model,
    error: res.ok ? null : reasonFor(res.status, res.error),
    checkedAt,
  };
}