import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

function toPublicShard(row: any) {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    supabase_url: String(row.supabase_url ?? ""),
    anon_key: String(row.anon_key ?? ""),
    service_key_fingerprint: String(row.service_key_fingerprint ?? ""),
    priority: Number(row.priority ?? 100),
    max_rows: Number(row.max_rows ?? 45000),
    max_bytes: Number(row.max_bytes ?? 500 * 1024 * 1024),
    row_count: Number(row.row_count ?? 0),
    byte_count: Number(row.byte_count ?? 0),
    usage_percent: Number(row.usage_percent ?? 0),
    is_active: Boolean(row.is_active),
    is_full: Boolean(row.is_full),
    is_primary: Boolean(row.is_primary),
    last_checked_at: row.last_checked_at ?? null,
    notes: row.notes ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// List shards (admin)
export const listShards = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    return [...getTableRows("db_shards")]
      .sort((a, b) => Number(a.priority ?? 100) - Number(b.priority ?? 100))
      .map(toPublicShard);
  });

async function pingShard(
  url: string,
  serviceKey: string,
): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  rows?: number;
  tables?: string[];
  kvTableReady?: boolean;
  storageBucketReady?: boolean;
  execMigrationReady?: boolean;
}> {
  const { testSupabasePrimaryConnection } = await import("@/lib/supabase-sync.server");
  const health = await testSupabasePrimaryConnection(url, serviceKey);
  return {
    ok: health.ok,
    status: health.status,
    message: health.message,
    tables: health.tables,
    kvTableReady: health.kvTableReady,
    storageBucketReady: health.storageBucketReady,
    execMigrationReady: health.execMigrationReady,
  };
}

export const testShardConnection = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { url: string; service_key: string }) =>
    z.object({ url: z.string().min(8).max(300), service_key: z.string().min(10).max(2048) }).parse(d),
  )
  .handler(async ({ data }) => {
    return pingShard(data.url, data.service_key);
  });

async function countRowsIn(
  url: string,
  serviceKey: string,
): Promise<{ rows: number; per: Record<string, number> }> {
  const { validateSafeSupabaseUrl } = await import("@/lib/supabase-sync.server");
  const valid = validateSafeSupabaseUrl(url);
  if (!valid.ok || !valid.normalized) return { rows: 0, per: {} };

  const tables = ["smfta_kv_store", "products", "offers", "orders", "categories"];
  const cleanUrl = valid.normalized;
  let total = 0;
  const per: Record<string, number> = {};
  for (const t of tables) {
    try {
      const r = await fetch(`${cleanUrl}/rest/v1/${t}?select=*`, {
        method: "HEAD",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: "count=exact",
          Range: "0-0",
        },
        signal: AbortSignal.timeout(6000),
      });
      const cr = r.headers.get("content-range");
      if (cr) {
        const c = parseInt(cr.split("/")[1] ?? "0", 10);
        if (!Number.isNaN(c)) {
          total += c;
          per[t] = c;
        }
      }
    } catch {
      // ignore
    }
  }
  return { rows: total, per };
}

export const refreshShardUsage = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().min(1) }).parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { decryptShardServiceKey } = await import("@/lib/supabase-sync.server");
    const shard = getTableRows("db_shards").find((s) => s.id === data.id);
    if (!shard) throw new Error("Shard not found");

    const serviceKey = decryptShardServiceKey(shard.service_key_encrypted || shard.service_key);
    const ping = await pingShard(shard.supabase_url, serviceKey);
    const now = new Date().toISOString();
    if (!ping.ok) {
      shard.is_active = false;
      shard.notes = `Ping failed (${ping.status}): ${ping.message ?? ""}`;
      shard.last_checked_at = now;
      saveStoreNow();
      return { ok: false, message: ping.message };
    }
    const { rows, per } = await countRowsIn(shard.supabase_url, serviceKey);
    const usage = shard.max_rows > 0 ? (rows / shard.max_rows) * 100 : 0;
    const isFull = usage >= 90;

    shard.row_count = rows;
    shard.usage_percent = Math.round(usage * 100) / 100;
    shard.is_full = isFull;
    shard.is_active = true;
    shard.last_checked_at = now;
    shard.notes = `Tables: ${
      Object.entries(per)
        .map(([k, v]) => `${k}:${v}`)
        .join(", ") || "—"
    }`;
    saveStoreNow();
    return { ok: true, rows, usage, per };
  });

export const addShard = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator(
    (d: {
      name: string;
      supabase_url: string;
      anon_key: string;
      service_key: string;
      max_rows?: number;
      priority?: number;
      is_primary?: boolean;
    }) =>
      z
        .object({
          name: z.string().min(1).max(80),
          supabase_url: z.string().min(8).max(300),
          anon_key: z.string().max(2048).optional().default(""),
          service_key: z.string().min(10).max(2048),
          max_rows: z.number().int().positive().optional(),
          priority: z.number().int().optional(),
          is_primary: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow, syncStoreToPrimarySupabase } = await import("@/lib/app-db.server");
    const { encryptShardServiceKey, validateSafeSupabaseUrl } = await import("@/lib/supabase-sync.server");

    const validUrl = validateSafeSupabaseUrl(data.supabase_url);
    if (!validUrl.ok || !validUrl.normalized) {
      throw new Error(validUrl.error ?? "Invalid Supabase URL");
    }

    const ping = await pingShard(validUrl.normalized, data.service_key);
    if (!ping.ok) throw new Error(`Cannot reach Supabase: ${ping.message ?? ping.status}`);

    const shards = getTableRows("db_shards");
    if (data.is_primary) {
      for (const s of shards) s.is_primary = false;
    }
    const enc = encryptShardServiceKey(data.service_key);
    const now = new Date().toISOString();
    const row = {
      id: randomUUID(),
      name: data.name.trim(),
      supabase_url: validUrl.normalized,
      anon_key: data.anon_key.trim(),
      service_key_encrypted: enc.encrypted,
      service_key_fingerprint: enc.fingerprint,
      max_rows: data.max_rows ?? 45000,
      max_bytes: 500 * 1024 * 1024,
      row_count: 0,
      byte_count: 0,
      usage_percent: 0,
      priority: data.priority ?? 100,
      is_primary: data.is_primary ?? false,
      is_active: true,
      is_full: false,
      last_checked_at: now,
      notes: ping.kvTableReady ? "Connected (smfta_kv_store ready)" : "Connected (run Setup SQL to sync)",
      created_at: now,
      updated_at: now,
    };
    shards.unshift(row);
    saveStoreNow();
    if (row.is_primary && ping.kvTableReady) {
      await syncStoreToPrimarySupabase().catch(() => {});
    }
    return toPublicShard(row);
  });

export const updateShard = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator(
    (d: {
      id: string;
      name?: string;
      priority?: number;
      max_rows?: number;
      is_active?: boolean;
      is_full?: boolean;
      is_primary?: boolean;
    }) =>
      z
        .object({
          id: z.string().min(1),
          name: z.string().optional(),
          priority: z.number().int().optional(),
          max_rows: z.number().int().positive().optional(),
          is_active: z.boolean().optional(),
          is_full: z.boolean().optional(),
          is_primary: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { id, ...patch } = data;
    const shards = getTableRows("db_shards");
    if (patch.is_primary) {
      for (const s of shards) s.is_primary = false;
    }
    const row = shards.find((s) => s.id === id);
    if (!row) throw new Error("Shard not found");
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    saveStoreNow();
    return toPublicShard(row);
  });

export const deleteShard = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().min(1) }).parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const shards = getTableRows("db_shards");
    const idx = shards.findIndex((s) => s.id === data.id);
    if (idx < 0) throw new Error("Shard not found");
    shards.splice(idx, 1);
    saveStoreNow();
    return { ok: true };
  });

export const getActiveWriteShard = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const active = getTableRows("db_shards")
      .filter((s) => s.is_active && !s.is_full)
      .sort((a, b) => {
        if (Boolean(a.is_primary) !== Boolean(b.is_primary)) return a.is_primary ? -1 : 1;
        return Number(a.priority ?? 100) - Number(b.priority ?? 100);
      })[0];
    return active ? toPublicShard(active) : null;
  });

export const getPrimarySupabaseStatus = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d?: { checkLive?: boolean }) =>
    z.object({ checkLive: z.boolean().optional() }).optional().parse(d),
  )
  .handler(async ({ data }) => {
    const { getActivePrimarySupabaseConfig, getSupabaseSyncMeta } = await import("@/lib/app-db.server");
    const { SUPABASE_PRIMARY_SETUP_SQL, testSupabasePrimaryConnection } = await import(
      "@/lib/supabase-sync.server"
    );

    const cfg = getActivePrimarySupabaseConfig();
    const syncMeta = getSupabaseSyncMeta();
    let health = null;
    if (cfg && data?.checkLive) {
      health = await testSupabasePrimaryConnection(cfg.url, cfg.serviceKey);
    }

    return {
      connected: Boolean(cfg),
      config: cfg
        ? {
            source: cfg.source,
            shardId: cfg.shardId ?? null,
            name: cfg.name,
            url: cfg.url,
            anonKey: cfg.anonKey,
            keyFingerprint: cfg.keyFingerprint,
          }
        : null,
      health,
      syncMeta,
      setupSql: SUPABASE_PRIMARY_SETUP_SQL,
      isVercelRuntime: process.env.VERCEL === "1",
    };
  });

export const savePrimarySupabaseConfig = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator(
    (d: {
      name?: string;
      supabase_url: string;
      anon_key?: string;
      service_key?: string;
    }) =>
      z
        .object({
          name: z.string().max(80).optional(),
          supabase_url: z.string().min(8).max(300),
          anon_key: z.string().max(2048).optional().default(""),
          service_key: z.string().max(2048).optional().default(""),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const {
      getActivePrimarySupabaseConfig,
      getTableRows,
      saveStoreNow,
      syncStoreToPrimarySupabase,
    } = await import("@/lib/app-db.server");
    const {
      decryptShardServiceKey,
      encryptShardServiceKey,
      testSupabasePrimaryConnection,
      validateSafeSupabaseUrl,
    } = await import("@/lib/supabase-sync.server");

    const validUrl = validateSafeSupabaseUrl(data.supabase_url);
    if (!validUrl.ok || !validUrl.normalized) {
      throw new Error(validUrl.error ?? "Invalid Supabase URL");
    }

    const shards = getTableRows("db_shards");
    const existingPrimary = shards.find((s) => s.is_primary) ?? shards[0];
    const currentCfg = getActivePrimarySupabaseConfig();
    const plainServiceKey =
      data.service_key.trim() ||
      decryptShardServiceKey(existingPrimary?.service_key_encrypted || existingPrimary?.service_key) ||
      currentCfg?.serviceKey ||
      "";

    if (plainServiceKey.length < 16) {
      throw new Error("Supabase Service Role Key is required.");
    }

    const health = await testSupabasePrimaryConnection(validUrl.normalized, plainServiceKey);
    if (!health.ok) {
      throw new Error(`Supabase connection failed: ${health.message}`);
    }

    const enc = encryptShardServiceKey(plainServiceKey);
    const now = new Date().toISOString();
    const cleanName = data.name?.trim() || "Primary Supabase";

    for (const s of shards) s.is_primary = false;

    let target = existingPrimary;
    if (target) {
      target.name = cleanName;
      target.supabase_url = validUrl.normalized;
      target.anon_key = data.anon_key.trim() || String(target.anon_key ?? "");
      target.service_key_encrypted = enc.encrypted;
      target.service_key_fingerprint = enc.fingerprint;
      delete target.service_key;
      target.is_primary = true;
      target.is_active = true;
      target.is_full = false;
      target.priority = 1;
      target.last_checked_at = now;
      target.updated_at = now;
      target.notes = health.message;
    } else {
      target = {
        id: randomUUID(),
        name: cleanName,
        supabase_url: validUrl.normalized,
        anon_key: data.anon_key.trim(),
        service_key_encrypted: enc.encrypted,
        service_key_fingerprint: enc.fingerprint,
        max_rows: 500000,
        max_bytes: 500 * 1024 * 1024,
        row_count: 0,
        byte_count: 0,
        usage_percent: 0,
        priority: 1,
        is_primary: true,
        is_active: true,
        is_full: false,
        last_checked_at: now,
        notes: health.message,
        created_at: now,
        updated_at: now,
      };
      shards.unshift(target);
    }

    saveStoreNow();

    let syncResult: { ok: boolean; syncedTables: number; totalRows: number; error?: string } | null = null;
    if (health.kvTableReady) {
      syncResult = await syncStoreToPrimarySupabase();
    }

    return {
      ok: true,
      shard: toPublicShard(target),
      health,
      syncResult,
    };
  });

export const syncAllDataToSupabase = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { syncStoreToPrimarySupabase } = await import("@/lib/app-db.server");
    return syncStoreToPrimarySupabase();
  });

export const pullAllDataFromSupabase = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { hydrateStoreFromPrimarySupabase } = await import("@/lib/app-db.server");
    return hydrateStoreFromPrimarySupabase();
  });

async function callExecMigration(url: string, serviceKey: string, sql: string) {
  const { validateSafeSupabaseUrl } = await import("@/lib/supabase-sync.server");
  const valid = validateSafeSupabaseUrl(url);
  if (!valid.ok || !valid.normalized) {
    return { ok: false, status: 400, error: valid.error ?? "Invalid Supabase URL", needsBootstrap: false };
  }
  const cleanUrl = valid.normalized;
  const res = await fetch(`${cleanUrl}/rest/v1/rpc/exec_migration_sql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({ sql }),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: text.slice(0, 500),
      needsBootstrap: /exec_migration_sql|function .* does not exist|PGRST202/i.test(text),
    };
  }
  try {
    const parsed = JSON.parse(text);
    return { ok: !!parsed?.ok, status: 200, error: parsed?.error, sqlstate: parsed?.sqlstate };
  } catch {
    return { ok: true, status: 200 };
  }
}

export const setupPrimarySupabaseSchema = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getActivePrimarySupabaseConfig, syncStoreToPrimarySupabase } = await import("@/lib/app-db.server");
    const { SUPABASE_PRIMARY_SETUP_SQL } = await import("@/lib/supabase-sync.server");
    const cfg = getActivePrimarySupabaseConfig();
    if (!cfg) {
      return {
        ok: false,
        needsManualSql: true,
        error: "Connect a Primary Supabase project first.",
      };
    }
    const res = await callExecMigration(cfg.url, cfg.serviceKey, SUPABASE_PRIMARY_SETUP_SQL);
    if (!res.ok) {
      return {
        ok: false,
        needsManualSql: Boolean(res.needsBootstrap),
        error: res.error ?? "Could not run setup SQL automatically — paste the Setup SQL once in Supabase SQL Editor.",
      };
    }
    const syncResult = await syncStoreToPrimarySupabase();
    return {
      ok: true,
      needsManualSql: false,
      syncResult,
    };
  });

export const getSchemaBundleInfo = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getBundleMeta, BOOTSTRAP_SQL } = await import("@/lib/shard/schema-bundle.server");
    const { SUPABASE_PRIMARY_SETUP_SQL } = await import("@/lib/supabase-sync.server");
    return {
      ...getBundleMeta(),
      bootstrapSql: BOOTSTRAP_SQL,
      primarySetupSql: SUPABASE_PRIMARY_SETUP_SQL,
    };
  });

export const applyShardSchema = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().min(1) }).parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { decryptShardServiceKey } = await import("@/lib/supabase-sync.server");
    const shard = getTableRows("db_shards").find((s) => s.id === data.id);
    if (!shard) throw new Error("Shard not found");

    const serviceKey = decryptShardServiceKey(shard.service_key_encrypted || shard.service_key);
    const { getSchemaBundle } = await import("@/lib/shard/schema-bundle.server");
    const bundle = getSchemaBundle();
    const wrapped = `DO $migration_bundle$
BEGIN
${bundle}
END
$migration_bundle$;`;

    const result = await callExecMigration(shard.supabase_url, serviceKey, wrapped);
    shard.last_checked_at = new Date().toISOString();
    shard.notes = result.ok
      ? `Schema applied ${new Date().toISOString()}`
      : `Schema apply failed: ${result.error ?? "unknown"}`;
    saveStoreNow();
    return result;
  });

const ROUTING_KEY = "shard_routing";

export const getShardRoutingFlag = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const row = getTableRows("app_config").find((r) => r.key === ROUTING_KEY);
    return {
      enabled: !!(
        typeof row?.value === "object" &&
        row?.value !== null &&
        (row.value as { enabled?: boolean }).enabled
      ),
    };
  });

export const setShardRoutingFlag = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { enabled: boolean }) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const rows = getTableRows("app_config");
    const now = new Date().toISOString();
    const idx = rows.findIndex((r) => r.key === ROUTING_KEY);
    if (idx >= 0) {
      rows[idx] = { ...rows[idx], value: { enabled: data.enabled }, is_public: false, updated_at: now };
    } else {
      rows.unshift({ key: ROUTING_KEY, value: { enabled: data.enabled }, is_public: false, created_at: now, updated_at: now });
    }
    saveStoreNow();
    return { enabled: data.enabled };
  });
