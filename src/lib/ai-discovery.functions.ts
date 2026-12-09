import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";
import type { AiScope } from "@/lib/ai-chain.server";
import type { ProviderId } from "@/lib/ai-verify.server";

const ProviderEnum = z.enum([
  "google",
  "openai",
  "anthropic",
  "xai",
  "groq",
  "mistral",
  "custom",
]);
const ScopeEnum = z.enum(["website", "admin"]);

function maskApiKey(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function toSafeProviderRow(row: any) {
  return {
    id: String(row.id),
    label: String(row.label ?? ""),
    ai_scope: (row.ai_scope === "admin" ? "admin" : "website") as AiScope,
    provider_kind: String(row.provider_kind ?? "custom") as ProviderId,
    api_key_masked: maskApiKey(row.api_key),
    base_url: row.base_url ? String(row.base_url) : null,
    default_model: row.default_model ? String(row.default_model) : null,
    active_model: row.active_model ? String(row.active_model) : null,
    discovered_models: Array.isArray(row.discovered_models) ? row.discovered_models.map(String) : [],
    is_active: Boolean(row.is_active),
    priority: Number(row.priority ?? 100),
    chain_status: row.chain_status ? String(row.chain_status) : "unknown",
    cooldown_until: row.cooldown_until ? String(row.cooldown_until) : null,
    last_error: row.last_error ? String(row.last_error) : null,
    last_checked_at: row.last_checked_at ? String(row.last_checked_at) : null,
    last_ok_at: row.last_ok_at ? String(row.last_ok_at) : null,
    last_latency_ms: typeof row.last_latency_ms === "number" ? row.last_latency_ms : null,
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

/** List providers for a specific isolated AI scope ("website" or "admin"). Never exposes raw API keys. */
export const listAiProviders = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => z.object({ scope: ScopeEnum.optional() }).parse(input ?? {}))
  .handler(async ({ data }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const rows = getTableRows("ai_api_keys")
      .filter((r) => !data.scope || (r.ai_scope === "admin" ? "admin" : "website") === data.scope)
      .sort((a, b) => {
        const pa = Number(a.priority ?? 100);
        const pb = Number(b.priority ?? 100);
        if (pa !== pb) return pa - pb;
        return String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
      });
    return rows.map(toSafeProviderRow);
  });

const AddAiKeyInput = z.object({
  scope: ScopeEnum.default("website"),
  label: z.string().trim().min(1).max(100),
  api_key: z.string().trim().min(6).max(500),
  base_url: z.string().trim().max(400).optional(),
  model: z.string().trim().max(160).optional(),
  provider: ProviderEnum.optional(),
  priority: z.number().int().min(1).max(999).optional(),
});

/** Add a new AI provider key (scoped to Website AI or Admin AI), scan & verify live. */
export const addAiKey = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => AddAiKeyInput.parse(input))
  .handler(async ({ data, context }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { verifyProviderKey, validateProviderBaseUrl, isJulesUrl } = await import(
      "@/lib/ai-verify.server"
    );
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");

    const julesGiven = isJulesUrl(data.base_url);
    const safeBase = julesGiven
      ? "https://generativelanguage.googleapis.com/v1beta"
      : validateProviderBaseUrl(data.base_url);

    const result = await verifyProviderKey(data.api_key.trim(), {
      provider: julesGiven ? "google" : ((data.provider ?? "auto") as any),
      baseUrl: safeBase,
      preferredModel: data.model?.trim() || null,
    });

    const provider = result.provider;
    const baseUrl = result.baseUrl;
    const ranked = result.models;
    const active = result.verifiedModel ?? data.model?.trim() ?? ranked[0] ?? null;
    const now = new Date().toISOString();

    const note = result.ok
      ? result.suspiciousAggregator
        ? "50+ models returned — aggregator/router provider"
        : null
      : result.reason;

    const newRow = {
      id: randomUUID(),
      user_id: context.userId,
      ai_scope: data.scope,
      label: data.label.trim(),
      provider_kind: provider,
      api_key: data.api_key.trim(),
      base_url: baseUrl,
      default_model: active,
      active_model: active,
      discovered_models: ranked,
      is_active: result.ok,
      priority: data.priority ?? 100,
      last_checked_at: now,
      last_error: note,
      chain_status: result.ok ? "ok" : "broken",
      cooldown_until: null,
      last_ok_at: result.ok ? now : null,
      last_ok_model: result.ok ? active : null,
      last_latency_ms: result.latencyMs ?? null,
      created_at: now,
      updated_at: now,
    };

    getTableRows("ai_api_keys").unshift(newRow);
    saveStoreNow();
    clearAiChainCache(data.scope);

    return {
      key: toSafeProviderRow(newRow),
      models: ranked,
      provider,
      providerLabel: result.providerLabel,
      ok: result.ok,
      reason: result.reason,
      verifiedModel: result.verifiedModel,
      untestedModels: result.untestedModels,
      suspiciousAggregator: result.suspiciousAggregator,
      latencyMs: result.latencyMs,
      steps: result.steps,
    };
  });

const UpdateAiKeyInput = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(100).optional(),
  provider: ProviderEnum.optional(),
  api_key: z.string().trim().min(6).max(500).optional(),
  base_url: z.string().trim().max(400).nullable().optional(),
  active_model: z.string().trim().max(160).nullable().optional(),
  is_active: z.boolean().optional(),
  priority: z.number().int().min(1).max(999).optional(),
  rescan: z.boolean().optional(),
});

/** Edit an existing provider (label, URL, model, key, priority, active toggle) and optionally re-scan. */
export const updateAiKey = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => UpdateAiKeyInput.parse(input))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { validateProviderBaseUrl, verifyProviderKey, isJulesUrl } = await import(
      "@/lib/ai-verify.server"
    );
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");

    const rows = getTableRows("ai_api_keys");
    const row = rows.find((r) => r.id === data.id);
    if (!row) throw new Error("Provider key not found");

    if (data.label !== undefined) row.label = data.label.trim();
    if (data.provider !== undefined) row.provider_kind = data.provider;
    if (data.api_key !== undefined && data.api_key.trim()) {
      row.api_key = data.api_key.trim();
    }
    if (data.base_url !== undefined) {
      row.base_url =
        data.base_url && data.base_url.trim()
          ? isJulesUrl(data.base_url)
            ? "https://generativelanguage.googleapis.com/v1beta"
            : validateProviderBaseUrl(data.base_url)
          : null;
    }
    if (data.active_model !== undefined) {
      const m = data.active_model?.trim() || null;
      row.active_model = m;
      row.default_model = m;
      if (m && Array.isArray(row.discovered_models) && !row.discovered_models.includes(m)) {
        row.discovered_models = [m, ...row.discovered_models];
      }
    }
    if (data.is_active !== undefined) row.is_active = data.is_active;
    if (data.priority !== undefined) {
      row.priority = data.priority;
      row.cooldown_until = null;
    }

    const now = new Date().toISOString();
    row.updated_at = now;

    let scanResult: any = null;
    if (data.rescan) {
      const safeBase = row.base_url ? validateProviderBaseUrl(row.base_url) : null;
      scanResult = await verifyProviderKey(String(row.api_key), {
        provider: (row.provider_kind ?? "auto") as any,
        baseUrl: safeBase,
        preferredModel: row.active_model || row.default_model || null,
      });
      const ranked = scanResult.models;
      const active = scanResult.verifiedModel ?? row.active_model ?? ranked[0] ?? null;
      row.provider_kind = scanResult.provider;
      row.base_url = scanResult.baseUrl;
      row.discovered_models = ranked;
      row.active_model = active;
      row.default_model = active;
      row.last_checked_at = now;
      row.last_latency_ms = scanResult.latencyMs ?? null;
      row.last_error = scanResult.ok ? null : scanResult.reason;
      row.chain_status = scanResult.ok ? "ok" : "broken";
      row.cooldown_until = null;
      if (scanResult.ok) {
        row.last_ok_at = now;
        row.last_ok_model = active;
        row.is_active = true;
      }
    }

    saveStoreNow();
    const scope: AiScope = row.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);

    return {
      ok: scanResult ? scanResult.ok : true,
      key: toSafeProviderRow(row),
      scan: scanResult,
    };
  });

/** Delete an AI provider key by ID. */
export const deleteAiKey = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");
    const rows = getTableRows("ai_api_keys");
    const idx = rows.findIndex((r) => r.id === data.id);
    if (idx < 0) throw new Error("Provider key not found");
    const removed = rows.splice(idx, 1)[0];
    saveStoreNow();
    const scope: AiScope = removed?.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);
    return { ok: true, id: data.id, scope };
  });

/** Re-scan (full 5-step discovery & verification pipeline) an existing provider key. */
export const rediscoverAiKey = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { verifyProviderKey, validateProviderBaseUrl } = await import("@/lib/ai-verify.server");
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");

    const rows = getTableRows("ai_api_keys");
    const row = rows.find((r) => r.id === data.id);
    if (!row) throw new Error("Provider key not found");

    const safeBase = row.base_url ? validateProviderBaseUrl(String(row.base_url)) : null;
    const result = await verifyProviderKey(String(row.api_key ?? ""), {
      provider: (row.provider_kind ?? "auto") as any,
      baseUrl: safeBase,
      preferredModel: row.active_model || row.default_model || null,
    });

    const ranked = result.models;
    const active = result.verifiedModel ?? ranked[0] ?? row.active_model ?? null;
    const now = new Date().toISOString();

    row.provider_kind = result.provider;
    row.base_url = result.baseUrl;
    row.discovered_models = ranked;
    row.active_model = active;
    row.default_model = active;
    row.last_checked_at = now;
    row.last_latency_ms = result.latencyMs ?? null;
    row.last_error = result.ok
      ? result.suspiciousAggregator
        ? "50+ models returned — aggregator/router provider"
        : null
      : result.reason;
    row.chain_status = result.ok ? "ok" : "broken";
    row.cooldown_until = null;
    if (result.ok) {
      row.last_ok_at = now;
      row.last_ok_model = active;
    }
    row.updated_at = now;

    saveStoreNow();
    const scope: AiScope = row.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);

    return {
      key: toSafeProviderRow(row),
      models: ranked,
      active,
      ok: result.ok,
      reason: result.reason,
      provider: result.provider,
      providerLabel: result.providerLabel,
      verifiedModel: result.verifiedModel,
      untestedModels: result.untestedModels,
      suspiciousAggregator: result.suspiciousAggregator,
      latencyMs: result.latencyMs,
      steps: result.steps,
    };
  });

/** Fast live connection test for a saved provider key. Updates Connection Status & latency. */
export const testAiKey = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { testProviderConnection } = await import("@/lib/ai-verify.server");
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");

    const rows = getTableRows("ai_api_keys");
    const row = rows.find((r) => r.id === data.id);
    if (!row) throw new Error("Provider key not found");

    const res = await testProviderConnection({
      provider: (row.provider_kind ?? "custom") as ProviderId,
      apiKey: String(row.api_key ?? ""),
      baseUrl: row.base_url ? String(row.base_url) : null,
      model: row.active_model || row.default_model || null,
    });

    row.last_checked_at = res.checkedAt;
    row.last_latency_ms = res.latencyMs;
    if (res.ok) {
      row.chain_status = "ok";
      row.cooldown_until = null;
      row.last_ok_at = res.checkedAt;
      row.last_ok_model = res.model ?? row.active_model;
      row.last_error = null;
    } else {
      row.chain_status =
        res.status === 429
          ? "rate_limited"
          : res.status === 402
            ? "no_credit"
            : res.status === 401 || res.status === 403
              ? "broken"
              : "error";
      row.last_error = res.error;
    }
    row.updated_at = res.checkedAt;

    saveStoreNow();
    const scope: AiScope = row.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);

    return {
      ...res,
      key: toSafeProviderRow(row),
    };
  });

/** Admin-only: read & write isolated assistant prompts (never publicly exposed). */
export const getAiPrompts = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const cfg = getTableRows("app_config");
    const readKey = (k: string) => {
      const row = cfg.find((r) => r.key === k);
      const v = row?.value;
      return String(v && typeof v === "object" && "value" in v ? (v.value ?? "") : (v ?? ""));
    };
    return {
      websitePrompt: readKey("site_assistant_prompt"),
      adminPrompt: readKey("admin_assistant_prompt"),
    };
  });

export const saveAiPrompt = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) =>
    z.object({ scope: ScopeEnum, prompt: z.string().max(6000) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const key = data.scope === "admin" ? "admin_assistant_prompt" : "site_assistant_prompt";
    const rows = getTableRows("app_config");
    const now = new Date().toISOString();
    const idx = rows.findIndex((r) => r.key === key);
    if (idx >= 0) {
      rows[idx] = { ...rows[idx], key, value: { value: data.prompt }, is_public: false, updated_at: now };
    } else {
      rows.unshift({ key, value: { value: data.prompt }, is_public: false, created_at: now, updated_at: now });
    }
    saveStoreNow();
    return { ok: true, scope: data.scope };
  });
