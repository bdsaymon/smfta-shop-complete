import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";
import type { AiScope } from "@/lib/ai-chain.server";
import type { ProviderId } from "@/lib/ai-verify.server";
import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
} from "@/lib/admin-session.server";
import {
  deleteRowsFromFirestore,
  hydrateServerRowFromStorage,
  syncRowsToFirestore,
} from "@/lib/firestore-bridge.server";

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

const FALLBACK_MODELS_BY_PROVIDER: Record<ProviderId, string[]> = {
  google: [
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
  ],
  openai: ["gpt-4o-mini", "gpt-4o"],
  anthropic: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"],
  xai: ["grok-2-latest"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
  mistral: ["mistral-small-latest", "open-mistral-nemo"],
  custom: ["gpt-4o-mini"],
};

function maskApiKey(raw: unknown, fallbackFingerprint?: unknown): string {
  const fp = String(fallbackFingerprint ?? "").trim();
  if (fp && !fp.startsWith("enc:v1:")) return fp;
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const plain = s.startsWith("enc:v1:") ? decryptApiKeyFromStorage(s) : s;
  if (!plain) return "••••••••";
  if (plain.length <= 8) return "••••";
  return `${plain.slice(0, 4)}••••${plain.slice(-4)}`;
}

function getDecryptedApiKey(row: any): string {
  const hydrated = hydrateServerRowFromStorage("ai_api_keys", row);
  const raw = String(hydrated?.api_key ?? row?.api_key_plain ?? row?.api_key ?? "").trim();
  if (raw.startsWith("enc:v1:")) {
    return decryptApiKeyFromStorage(raw);
  }
  return raw;
}

function applyEncryptedKeyToRow(row: Record<string, any>, plainKey: string): void {
  const clean = plainKey.trim();
  if (!clean) return;
  const { encrypted, fingerprint } = encryptApiKeyForStorage(clean);
  row.api_key = encrypted;
  row.api_key_encrypted = encrypted;
  row.key_fingerprint = fingerprint;
  delete row.api_key_plain;
}

function toEncryptedSyncDoc(rawRow: any): Record<string, any> | null {
  if (!rawRow || typeof rawRow !== "object" || !rawRow.id) return null;
  const enc = String(rawRow.api_key_encrypted || rawRow.api_key || "").trim();
  if (!enc || !enc.startsWith("enc:v1:")) return null;
  return {
    id: String(rawRow.id),
    user_id: rawRow.user_id ? String(rawRow.user_id) : null,
    ai_scope: rawRow.ai_scope === "admin" ? "admin" : "website",
    label: String(rawRow.label ?? ""),
    provider_kind: String(rawRow.provider_kind ?? "custom"),
    api_key: enc,
    api_key_encrypted: enc,
    key_fingerprint: String(rawRow.key_fingerprint ?? maskApiKey(rawRow.api_key, rawRow.key_fingerprint)),
    base_url: rawRow.base_url ? String(rawRow.base_url) : null,
    default_model: rawRow.default_model ? String(rawRow.default_model) : null,
    active_model: rawRow.active_model ? String(rawRow.active_model) : null,
    discovered_models: Array.isArray(rawRow.discovered_models)
      ? rawRow.discovered_models.map(String).filter(Boolean)
      : [],
    is_active: rawRow.is_active !== false,
    priority: Number(rawRow.priority ?? 100),
    chain_status: rawRow.chain_status ? String(rawRow.chain_status) : "unknown",
    cooldown_until: rawRow.cooldown_until ? String(rawRow.cooldown_until) : null,
    last_error: rawRow.last_error ? String(rawRow.last_error) : null,
    last_checked_at: rawRow.last_checked_at ? String(rawRow.last_checked_at) : null,
    last_ok_at: rawRow.last_ok_at ? String(rawRow.last_ok_at) : null,
    last_ok_model: rawRow.last_ok_model ? String(rawRow.last_ok_model) : null,
    last_latency_ms: typeof rawRow.last_latency_ms === "number" ? rawRow.last_latency_ms : null,
    created_at: rawRow.created_at ? String(rawRow.created_at) : new Date().toISOString(),
    updated_at: rawRow.updated_at ? String(rawRow.updated_at) : new Date().toISOString(),
  };
}

function toSafeProviderRow(rawRow: any) {
  const row = hydrateServerRowFromStorage("ai_api_keys", rawRow);
  const decrypted = getDecryptedApiKey(rawRow);
  const keyReadable = Boolean(decrypted && !decrypted.startsWith("enc:v1:"));
  const providerKind = String(row.provider_kind ?? "custom") as ProviderId;
  const rawDiscovered = Array.isArray(row.discovered_models)
    ? row.discovered_models.map(String).filter(Boolean)
    : [];
  const discovered =
    rawDiscovered.length > 0
      ? rawDiscovered
      : FALLBACK_MODELS_BY_PROVIDER[providerKind] ?? [];
  const activeModel =
    (row.active_model ? String(row.active_model) : null) ||
    (row.default_model ? String(row.default_model) : null) ||
    discovered[0] ||
    null;

  return {
    id: String(row.id),
    label: String(row.label ?? ""),
    ai_scope: (row.ai_scope === "admin" ? "admin" : "website") as AiScope,
    provider_kind: providerKind,
    api_key_masked: maskApiKey(row.api_key, rawRow?.key_fingerprint),
    key_readable: keyReadable,
    base_url: row.base_url ? String(row.base_url) : null,
    default_model: row.default_model ? String(row.default_model) : activeModel,
    active_model: activeModel,
    discovered_models: discovered,
    is_active: row.is_active !== false,
    priority: Number(row.priority ?? 100),
    chain_status: keyReadable
      ? row.chain_status
        ? String(row.chain_status)
        : "unknown"
      : "broken",
    cooldown_until: row.cooldown_until ? String(row.cooldown_until) : null,
    last_error: keyReadable
      ? row.last_error
        ? String(row.last_error)
        : null
      : "API key encryption key changed on an earlier restart — click Edit and re-enter the API key once to reactivate.",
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

/** Add a new AI provider key (scoped to Website AI or Admin AI), scan & verify live, and persist permanently. */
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

    const plainKey = data.api_key.trim();
    const result = await verifyProviderKey(plainKey, {
      provider: julesGiven ? "google" : ((data.provider ?? "auto") as any),
      baseUrl: safeBase,
      preferredModel: data.model?.trim() || null,
    });

    const provider: ProviderId =
      result.provider ||
      (julesGiven ? "google" : (data.provider as ProviderId | undefined)) ||
      (plainKey.startsWith("AIza") ? "google" : "custom");
    const baseUrl =
      result.baseUrl ||
      safeBase ||
      (provider === "google" ? "https://generativelanguage.googleapis.com/v1beta" : null);

    const fallbackModels = [
      ...(data.model?.trim() ? [data.model.trim()] : []),
      ...(FALLBACK_MODELS_BY_PROVIDER[provider] ?? []),
    ];
    const ranked =
      result.models && result.models.length > 0
        ? result.models
        : Array.from(new Set(fallbackModels));
    const active = result.verifiedModel ?? data.model?.trim() ?? ranked[0] ?? null;
    const now = new Date().toISOString();

    const note = result.ok
      ? result.suspiciousAggregator
        ? "50+ models returned — aggregator/router provider"
        : null
      : result.reason;

    const initialChainStatus = result.ok
      ? "ok"
      : result.httpStatus === 429
        ? "rate_limited"
        : result.httpStatus === 402
          ? "no_credit"
          : result.httpStatus === 401 || result.httpStatus === 403
            ? "broken"
            : "unknown";

    const newRow: Record<string, any> = {
      id: randomUUID(),
      user_id: context.userId,
      ai_scope: data.scope,
      label: data.label.trim(),
      provider_kind: provider,
      base_url: baseUrl,
      default_model: active,
      active_model: active,
      discovered_models: ranked,
      // Always keep newly added provider keys active in the saved configuration so settings persist
      is_active: true,
      priority: data.priority ?? 100,
      last_checked_at: now,
      last_error: note,
      chain_status: initialChainStatus,
      cooldown_until: null,
      last_ok_at: result.ok ? now : null,
      last_ok_model: result.ok ? active : null,
      last_latency_ms: result.latencyMs ?? null,
      created_at: now,
      updated_at: now,
    };
    applyEncryptedKeyToRow(newRow, plainKey);

    getTableRows("ai_api_keys").unshift(newRow);
    saveStoreNow();
    void syncRowsToFirestore("ai_api_keys", [newRow]);
    clearAiChainCache(data.scope);

    return {
      key: toSafeProviderRow(newRow),
      encryptedRow: toEncryptedSyncDoc(newRow),
      models: ranked,
      provider,
      providerLabel: result.providerLabel,
      ok: result.ok,
      reason: result.reason,
      verifiedModel: result.verifiedModel ?? active,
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
      applyEncryptedKeyToRow(row, data.api_key.trim());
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
      if (m) {
        const currentModels = Array.isArray(row.discovered_models)
          ? row.discovered_models.map(String)
          : [];
        if (!currentModels.includes(m)) {
          row.discovered_models = [m, ...currentModels];
        }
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
      const plainKey = getDecryptedApiKey(row);
      const safeBase = row.base_url ? validateProviderBaseUrl(row.base_url) : null;
      scanResult = await verifyProviderKey(plainKey, {
        provider: (row.provider_kind ?? "auto") as any,
        baseUrl: safeBase,
        preferredModel: row.active_model || row.default_model || null,
      });
      const ranked =
        scanResult.models?.length > 0
          ? scanResult.models
          : Array.isArray(row.discovered_models) && row.discovered_models.length > 0
            ? row.discovered_models
            : FALLBACK_MODELS_BY_PROVIDER[(row.provider_kind as ProviderId) || "google"] ?? [];
      const active = scanResult.verifiedModel ?? row.active_model ?? ranked[0] ?? null;
      row.provider_kind = scanResult.provider || row.provider_kind;
      row.base_url = scanResult.baseUrl ?? row.base_url;
      row.discovered_models = ranked;
      row.active_model = active;
      row.default_model = active;
      row.last_checked_at = now;
      row.last_latency_ms = scanResult.latencyMs ?? null;
      row.last_error = scanResult.ok ? null : scanResult.reason;
      row.chain_status = scanResult.ok
        ? "ok"
        : scanResult.httpStatus === 429
          ? "rate_limited"
          : scanResult.httpStatus === 401 || scanResult.httpStatus === 403
            ? "broken"
            : "unknown";
      row.cooldown_until = null;
      if (scanResult.ok) {
        row.last_ok_at = now;
        row.last_ok_model = active;
        row.is_active = true;
      }
    }

    saveStoreNow();
    void syncRowsToFirestore("ai_api_keys", [row]);
    const scope: AiScope = row.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);

    return {
      ok: scanResult ? scanResult.ok : true,
      key: toSafeProviderRow(row),
      encryptedRow: toEncryptedSyncDoc(row),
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
    if (removed) {
      void deleteRowsFromFirestore("ai_api_keys", [removed]);
    }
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

    const plainKey = getDecryptedApiKey(row);
    const safeBase = row.base_url ? validateProviderBaseUrl(String(row.base_url)) : null;
    const result = await verifyProviderKey(plainKey, {
      provider: (row.provider_kind ?? "auto") as any,
      baseUrl: safeBase,
      preferredModel: row.active_model || row.default_model || null,
    });

    const ranked =
      result.models && result.models.length > 0
        ? result.models
        : Array.isArray(row.discovered_models) && row.discovered_models.length > 0
          ? row.discovered_models
          : FALLBACK_MODELS_BY_PROVIDER[(row.provider_kind as ProviderId) || "google"] ?? [];
    const active = result.verifiedModel ?? row.active_model ?? ranked[0] ?? null;
    const now = new Date().toISOString();

    row.provider_kind = result.provider || row.provider_kind;
    row.base_url = result.baseUrl ?? row.base_url;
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
    row.chain_status = result.ok
      ? "ok"
      : result.httpStatus === 429
        ? "rate_limited"
        : result.httpStatus === 402
          ? "no_credit"
          : result.httpStatus === 401 || result.httpStatus === 403
            ? "broken"
            : "unknown";
    row.cooldown_until = null;
    if (result.ok) {
      row.last_ok_at = now;
      row.last_ok_model = active;
    }
    row.updated_at = now;
    applyEncryptedKeyToRow(row, plainKey);

    saveStoreNow();
    void syncRowsToFirestore("ai_api_keys", [row]);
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
      verifiedModel: result.verifiedModel ?? active,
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

    const plainKey = getDecryptedApiKey(row);
    const res = await testProviderConnection({
      provider: (row.provider_kind ?? "custom") as ProviderId,
      apiKey: plainKey,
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
    applyEncryptedKeyToRow(row, plainKey);

    saveStoreNow();
    void syncRowsToFirestore("ai_api_keys", [row]);
    const scope: AiScope = row.ai_scope === "admin" ? "admin" : "website";
    clearAiChainCache(scope);

    return {
      ...res,
      key: toSafeProviderRow(row),
    };
  });

/** Admin-only: read & write isolated assistant prompts and active preferences (never publicly exposed). */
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
      adminSelectedKeyId: readKey("admin_ai_selected_key_id"),
      adminSelectedModel: readKey("admin_ai_selected_model"),
      adminFullAccess: readKey("admin_ai_full_access") !== "false",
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
    let savedRow: Record<string, any>;
    if (idx >= 0) {
      savedRow = {
        ...rows[idx],
        key,
        value: { value: data.prompt },
        is_public: false,
        updated_at: now,
      };
      rows[idx] = savedRow;
    } else {
      savedRow = {
        id: key,
        key,
        value: { value: data.prompt },
        is_public: false,
        created_at: now,
        updated_at: now,
      };
      rows.unshift(savedRow);
    }
    saveStoreNow();
    void syncRowsToFirestore("app_config", [savedRow]);
    return { ok: true, scope: data.scope };
  });

export const saveAdminAiPreferences = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) =>
    z
      .object({
        selectedKeyId: z.string().max(120).optional(),
        selectedModel: z.string().max(160).optional(),
        fullAccess: z.boolean().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const rows = getTableRows("app_config");
    const now = new Date().toISOString();
    const mutated: Record<string, any>[] = [];

    const upsertPrivate = (key: string, val: string) => {
      const idx = rows.findIndex((r) => r.key === key);
      const row = {
        id: key,
        key,
        value: { value: val },
        is_public: false,
        updated_at: now,
      };
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...row };
        mutated.push(rows[idx]);
      } else {
        rows.unshift({ ...row, created_at: now });
        mutated.push(rows[0]);
      }
    };

    if (data.selectedKeyId !== undefined) {
      upsertPrivate("admin_ai_selected_key_id", data.selectedKeyId.trim());
    }
    if (data.selectedModel !== undefined) {
      upsertPrivate("admin_ai_selected_model", data.selectedModel.trim());
    }
    if (data.fullAccess !== undefined) {
      upsertPrivate("admin_ai_full_access", data.fullAccess ? "true" : "false");
    }

    saveStoreNow();
    if (mutated.length > 0) {
      void syncRowsToFirestore("app_config", mutated);
    }
    return { ok: true };
  });

/**
 * Admin-only: returns AES-256-GCM encrypted ai_api_keys rows (NEVER plaintext)
 * so an authenticated Firebase Admin browser can mirror them to Cloud Firestore.
 */
export const getEncryptedAiKeysForSync = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    return getTableRows("ai_api_keys")
      .map(toEncryptedSyncDoc)
      .filter((x): x is Record<string, any> => x !== null);
  });

const RestoreAiKeyItemSchema = z.object({
  id: z.string().min(1).max(128),
  user_id: z.string().nullable().optional(),
  ai_scope: ScopeEnum.optional(),
  label: z.string().min(1).max(120),
  provider_kind: z.string().min(1).max(40).optional(),
  api_key: z.string().startsWith("enc:v1:").max(2000).optional(),
  api_key_encrypted: z.string().startsWith("enc:v1:").max(2000).optional(),
  key_fingerprint: z.string().max(64).optional(),
  base_url: z.string().max(400).nullable().optional(),
  default_model: z.string().max(160).nullable().optional(),
  active_model: z.string().max(160).nullable().optional(),
  discovered_models: z.array(z.string().max(160)).max(100).optional(),
  is_active: z.boolean().optional(),
  priority: z.number().int().min(1).max(999).optional(),
  chain_status: z.string().max(40).optional(),
  cooldown_until: z.string().nullable().optional(),
  last_error: z.string().max(500).nullable().optional(),
  last_checked_at: z.string().nullable().optional(),
  last_ok_at: z.string().nullable().optional(),
  last_ok_model: z.string().max(160).nullable().optional(),
  last_latency_ms: z.number().nullable().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
});

/**
 * Admin-only: restores encrypted ai_api_keys rows from Cloud Firestore into the
 * server database if any persisted keys were lost during a container/disk reset.
 */
export const restoreAiKeysFromFirestore = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) =>
    z.object({ rows: z.array(RestoreAiKeyItemSchema).max(100) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { clearAiChainCache } = await import("@/lib/ai-chain.server");
    const existing = getTableRows("ai_api_keys");
    const existingIds = new Set(existing.map((r) => String(r.id)));
    let restored = 0;

    for (const item of data.rows) {
      if (existingIds.has(item.id)) continue;
      const enc = item.api_key_encrypted || item.api_key;
      if (!enc || !enc.startsWith("enc:v1:")) continue;
      existing.push({
        ...item,
        ai_scope: item.ai_scope === "admin" ? "admin" : "website",
        api_key: enc,
        api_key_encrypted: enc,
        is_active: item.is_active !== false,
        priority: item.priority ?? 100,
      });
      existingIds.add(item.id);
      restored++;
    }

    if (restored > 0) {
      saveStoreNow();
      clearAiChainCache("website");
      clearAiChainCache("admin");
    }
    return { ok: true, restored };
  });
