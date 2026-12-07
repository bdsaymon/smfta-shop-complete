import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";

type Provider = "google" | "openai" | "anthropic" | "xai" | "groq" | "custom";

async function assertAdmin(ctx: { supabase: any; userId: string; claims?: any }) {
  await assertSuperAdmin(ctx);
}

/** Hosts the server is allowed to make outbound AI-provider requests to. */
const ALLOWED_HOSTS = new Set([
  "api.openai.com",
  "api.groq.com",
  "api.x.ai",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "jules.googleapis.com",
  "aiplatform.googleapis.com",
  "openrouter.ai",
  "api.zyloo.io",
  "api.mistral.ai",
  "api.deepseek.com",
  "api.together.xyz",
  "api.perplexity.ai",
  "api.bytez.com",
]);

/** Validate a caller-supplied base URL: https only, allow-listed host, no internal targets. */
function sanitizeBaseUrl(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Invalid base URL");
  }
  if (url.protocol !== "https:") throw new Error("Base URL must use https");
  if (url.username || url.password || url.port) throw new Error("Invalid base URL");
  const host = url.hostname.toLowerCase();
  // Allow any Google API subdomain (jules, aiplatform, generativelanguage, …)
  const allowed = ALLOWED_HOSTS.has(host) || host.endsWith(".googleapis.com");
  if (!allowed) {
    throw new Error(`Base URL host not allowed: ${host}`);
  }
  return `${url.origin}${url.pathname.replace(/\/$/, "")}`;
}

function detectProvider(key: string): Provider {
  const k = key.trim();
  if (k.startsWith("gsk_")) return "groq";
  if (k.startsWith("xai-") || k.startsWith("xai_")) return "xai";
  if (k.startsWith("sk-ant-")) return "anthropic";
  if (k.startsWith("sk-zy-")) return "custom";
  if (k.startsWith("sk-or-")) return "custom";
  if (k.startsWith("AIza") || k.startsWith("AQ.")) return "google";
  if (k.startsWith("sk-")) return "openai";
  return "custom";
}

function baseUrlFor(p: Provider, key: string, override?: string): string | null {
  const safeOverride = sanitizeBaseUrl(override);
  if (safeOverride) {
    // Jules (developers.google.com/jules/api) is a coding-agent API — it has no
    // chat/completions or generateContent endpoint, so every model probe 404s.
    // Same Google API key works on Gemini, so silently use the Gemini endpoint
    // for chat and keep Jules only for its own agent calls.
    if (isJulesUrl(safeOverride)) return "https://generativelanguage.googleapis.com/v1beta";
    return safeOverride;
  }
  if (key.startsWith("sk-or-")) return "https://openrouter.ai/api/v1";
  if (key.startsWith("sk-zy-")) return "https://api.zyloo.io/v1";
  switch (p) {
    case "openai":
      return "https://api.openai.com/v1";
    case "groq":
      return "https://api.groq.com/openai/v1";
    case "xai":
      return "https://api.x.ai/v1";
    case "anthropic":
      return "https://api.anthropic.com/v1";
    case "google":
      return "https://generativelanguage.googleapis.com/v1beta";
    default:
      return null;
  }
}

/** True for a Jules API base URL (jules.googleapis.com/v1alpha …). */
export function isJulesUrl(raw?: string | null) {
  try {
    return !!raw && new URL(raw).hostname.toLowerCase() === "jules.googleapis.com";
  } catch {
    return false;
  }
}

/**
 * Verify a Jules API key exactly as Google documents it:
 * GET https://jules.googleapis.com/v1alpha/sources with the `X-Goog-Api-Key` header.
 */
async function verifyJulesKey(apiKey: string): Promise<boolean> {
  try {
    const r = await fetchWithTimeout("https://jules.googleapis.com/v1alpha/sources", {
      headers: { "X-Goog-Api-Key": apiKey },
    });
    return r.ok;
  } catch {
    return false;
  }
}

const PROVIDER_FALLBACK_MODELS: Record<Provider, string[]> = {
  google: ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"],
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
  anthropic: ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest"],
  xai: ["grok-2-latest", "grok-beta"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
  custom: ["gpt-4o-mini"],
};

/** Fetch model catalog for the provider. Filters to chat/text models where possible. */
async function fetchModels(
  provider: Provider,
  apiKey: string,
  baseUrl: string | null,
): Promise<string[]> {
  try {
    if (provider === "google") {
      const url = `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`;
      const r = await fetch(url);
      if (!r.ok) return [];
      const j = await r.json();
      return (j.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""));
    }
    if (provider === "anthropic") {
      const r = await fetch(`${baseUrl}/models`, {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      });
      if (!r.ok) return [];
      const j = await r.json();
      return (j.data ?? []).map((m: any) => m.id);
    }
    // OpenAI-compatible
    const r = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!r.ok) return [];
    const j = await r.json();
    return (j.data ?? []).map((m: any) => m.id);
  } catch {
    return [];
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

async function probeModel(
  provider: Provider,
  apiKey: string,
  baseUrl: string | null,
  model: string,
): Promise<boolean> {
  try {
    if (!apiKey || !model) return false;
    if (provider === "google") {
      const root = baseUrl || "https://generativelanguage.googleapis.com/v1beta";
      const name = model.startsWith("models/") ? model : `models/${model}`;
      const r = await fetchWithTimeout(
        `${root}/${name}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "ping" }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
        },
      );
      return r.ok;
    }
    if (provider === "anthropic") {
      const r = await fetchWithTimeout(`${baseUrl || "https://api.anthropic.com/v1"}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
      });
      return r.ok;
    }
    const root = baseUrl || baseUrlFor(provider, apiKey) || "";
    if (!root) return false;
    const r = await fetchWithTimeout(`${root}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], max_tokens: 1 }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function firstWorkingModel(
  provider: Provider,
  apiKey: string,
  baseUrl: string | null,
  ranked: string[],
) {
  for (const model of ranked.slice(0, 10)) {
    if (await probeModel(provider, apiKey, baseUrl, model)) return model;
  }
  return null;
}

/** Rank models: prefer known good chat models first. */
function rankModels(provider: Provider, models: string[]): string[] {
  const preferred: RegExp[] =
    provider === "google"
      ? [
          /gemini-flash-latest$/,
          /gemini-2\.5-flash$/,
          /gemini-2\.0-flash$/,
          /gemini-1\.5-flash-latest/,
          /gemini-1\.5-flash$/,
          /gemini-1\.5-pro/,
          /flash/,
          /pro/,
        ]
      : provider === "openai"
        ? [/^gpt-4o-mini$/, /^gpt-4o$/, /^gpt-4\.1-mini/, /^gpt-4/, /^o4-mini/]
        : provider === "anthropic"
          ? [/claude-3-5-sonnet/, /claude-3-5-haiku/, /claude-3-opus/, /claude/]
          : provider === "groq"
            ? [
                /llama-3\.3-70b-versatile/,
                /llama-3\.1-70b/,
                /llama-3\.1-8b-instant/,
                /mixtral/,
                /llama/,
              ]
            : provider === "xai"
              ? [/grok-2-latest/, /grok-2/, /grok-beta/, /grok/]
              : [/./];
  // block obviously non-chat models
  const blocked =
    /(embed|whisper|tts|audio|image|dall-e|vision-preview|moderation|realtime|guard|instruct-only)/i;
  const usable = models.filter((m) => !blocked.test(m));
  const seen = new Set<string>();
  const ranked: string[] = [];
  for (const rx of preferred) {
    for (const m of usable)
      if (rx.test(m) && !seen.has(m)) {
        seen.add(m);
        ranked.push(m);
      }
  }
  for (const m of usable)
    if (!seen.has(m)) {
      seen.add(m);
      ranked.push(m);
    }
  for (const m of PROVIDER_FALLBACK_MODELS[provider] ?? []) {
    if (!seen.has(m)) {
      seen.add(m);
      ranked.push(m);
    }
  }
  return ranked;
}

/** Add / discover an API key. Detects provider, fetches available models, picks best default. */
const AddAiKeyInput = z.object({
  label: z.string().trim().min(1).max(100),
  api_key: z.string().trim().min(8).max(500),
  base_url: z.string().trim().max(300).optional(),
  provider: z
    .enum(["google", "openai", "anthropic", "xai", "groq", "mistral", "custom"])
    .optional(),
});

export const addAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => AddAiKeyInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const julesGiven = isJulesUrl(data.base_url);
    // Jules is Google's coding-agent API (no chat models) → chat runs on Gemini.
    const safeBase = julesGiven
      ? "https://generativelanguage.googleapis.com/v1beta"
      : sanitizeBaseUrl(data.base_url);
    const { verifyProviderKey } = await import("@/lib/ai-verify.server");
    const result = await verifyProviderKey(data.api_key.trim(), {
      provider: julesGiven ? "google" : ((data.provider ?? "auto") as any),
      baseUrl: safeBase,
    });
    const provider = result.provider;
    const baseUrl = result.baseUrl;
    const ranked = result.models;
    const active = result.verifiedModel ?? ranked[0] ?? null;
    const note = result.ok
      ? result.suspiciousAggregator
        ? "⚠ 50+ models returned — this looks like an aggregator/proxy provider."
        : null
      : result.reason;

    const { data: row, error } = await supabaseAdmin
      .from("ai_api_keys")
      .insert({
        user_id: context.userId,
        label: data.label.trim(),
        provider_kind: provider,
        api_key: data.api_key.trim(),
        base_url: baseUrl,
        default_model: active,
        active_model: active,
        discovered_models: ranked,
        is_active: result.ok,
        last_checked_at: new Date().toISOString(),
        last_error: note,
        // A freshly verified key joins the shared fallback chain immediately.
        chain_status: result.ok ? "ok" : "broken",
        cooldown_until: null,
        ...(result.ok
          ? { last_ok_at: new Date().toISOString(), last_ok_model: active }
          : {}),
      })
      .select("id,label,provider_kind,default_model,discovered_models,base_url")
      .single();
    if (error) throw new Error(error.message);
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");
    clearAiChainCache();
    return {
      key: row,
      models: ranked,
      provider,
      providerLabel: result.providerLabel,
      ok: result.ok,
      reason: result.reason,
      verifiedModel: result.verifiedModel,
      untestedModels: result.untestedModels,
      suspiciousAggregator: result.suspiciousAggregator,
      steps: result.steps,
    };
  });

/** Re-discover models for existing key. */
export const rediscoverAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("ai_api_keys")
      .select("id,api_key,provider_kind,base_url,user_id,active_model")
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!row) throw new Error("Key not found");
    const safeBase = row.base_url ? sanitizeBaseUrl(row.base_url) : null;
    // Rediscover re-runs the FULL 5-step pipeline, not just the model list.
    const { verifyProviderKey } = await import("@/lib/ai-verify.server");
    const result = await verifyProviderKey(row.api_key, {
      provider: (row.provider_kind ?? "auto") as any,
      baseUrl: safeBase,
    });
    const ranked = result.models;
    const active = result.verifiedModel ?? ranked[0] ?? row.active_model ?? null;
    await supabaseAdmin
      .from("ai_api_keys")
      .update({
        provider_kind: result.provider,
        base_url: result.baseUrl,
        discovered_models: ranked,
        active_model: active,
        default_model: active,
        last_checked_at: new Date().toISOString(),
        last_error: result.ok
          ? result.suspiciousAggregator
            ? "⚠ 50+ models returned — this looks like an aggregator/proxy provider."
            : null
          : result.reason,
        chain_status: result.ok ? "ok" : "broken",
        cooldown_until: null,
        ...(result.ok
          ? { last_ok_at: new Date().toISOString(), last_ok_model: active }
          : {}),
      })
      .eq("id", data.id);
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");
    clearAiChainCache();
    return {
      models: ranked,
      active,
      ok: result.ok,
      reason: result.reason,
      provider: result.provider,
      providerLabel: result.providerLabel,
      verifiedModel: result.verifiedModel,
      untestedModels: result.untestedModels,
      suspiciousAggregator: result.suspiciousAggregator,
      steps: result.steps,
    };
  });
