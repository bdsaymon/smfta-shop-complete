import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

function toPublicShard(row: any) {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    supabase_url: String(row.supabase_url ?? ""),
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
}> {
  try {
    const cleanUrl = url.replace(/\/$/, "");
    const res = await fetch(`${cleanUrl}/rest/v1/?apikey=${encodeURIComponent(serviceKey)}`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: res.status, message: body.slice(0, 200) };
    }
    const json = (await res.json().catch(() => ({}))) as any;
    const tables = json?.definitions ? Object.keys(json.definitions) : [];
    return { ok: true, status: res.status, tables };
  } catch (e: any) {
    return { ok: false, status: 0, message: e?.message ?? "Network error" };
  }
}

export const testShardConnection = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { url: string; service_key: string }) =>
    z.object({ url: z.string().url(), service_key: z.string().min(10) }).parse(d),
  )
  .handler(async ({ data }) => {
    return pingShard(data.url, data.service_key);
  });

async function countRowsIn(
  url: string,
  serviceKey: string,
): Promise<{ rows: number; per: Record<string, number> }> {
  const tables = ["products", "offers", "orders", "categories"];
  const cleanUrl = url.replace(/\/$/, "");
  let total = 0;
  const per: Record<string, number> = {};
  for (const t of tables) {
    try {
      const r = await fetch(`${cleanUrl}/rest/v1/${t}?select=id`, {
        method: "HEAD",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: "count=exact",
          Range: "0-0",
        },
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
    const shard = getTableRows("db_shards").find((s) => s.id === data.id);
    if (!shard) throw new Error("Shard not found");

    const ping = await pingShard(shard.supabase_url, shard.service_key);
    const now = new Date().toISOString();
    if (!ping.ok) {
      shard.is_active = false;
      shard.notes = `Ping failed (${ping.status}): ${ping.message ?? ""}`;
      shard.last_checked_at = now;
      saveStoreNow();
      return { ok: false, message: ping.message };
    }
    const { rows, per } = await countRowsIn(shard.supabase_url, shard.service_key);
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
          supabase_url: z.string().url(),
          anon_key: z.string().min(10),
          service_key: z.string().min(10),
          max_rows: z.number().int().positive().optional(),
          priority: z.number().int().optional(),
          is_primary: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const ping = await pingShard(data.supabase_url, data.service_key);
    if (!ping.ok) throw new Error(`Cannot reach Supabase: ${ping.message ?? ping.status}`);

    const shards = getTableRows("db_shards");
    if (data.is_primary) {
      for (const s of shards) s.is_primary = false;
    }
    const now = new Date().toISOString();
    const row = {
      id: randomUUID(),
      name: data.name,
      supabase_url: data.supabase_url,
      anon_key: data.anon_key,
      service_key: data.service_key,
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
      notes: null,
      created_at: now,
      updated_at: now,
    };
    shards.unshift(row);
    saveStoreNow();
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
      .sort((a, b) => Number(a.priority ?? 100) - Number(b.priority ?? 100))[0];
    return active ? toPublicShard(active) : null;
  });

async function callExecMigration(url: string, serviceKey: string, sql: string) {
  const cleanUrl = url.replace(/\/$/, "");
  const res = await fetch(`${cleanUrl}/rest/v1/rpc/exec_migration_sql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({ sql }),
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

export const getSchemaBundleInfo = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getBundleMeta, BOOTSTRAP_SQL } = await import("@/lib/shard/schema-bundle.server");
    return { ...getBundleMeta(), bootstrapSql: BOOTSTRAP_SQL };
  });

export const applyShardSchema = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().min(1) }).parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const shard = getTableRows("db_shards").find((s) => s.id === data.id);
    if (!shard) throw new Error("Shard not found");

    const { getSchemaBundle } = await import("@/lib/shard/schema-bundle.server");
    const bundle = getSchemaBundle();
    const wrapped = `DO $migration_bundle$
BEGIN
${bundle}
END
$migration_bundle$;`;

    const result = await callExecMigration(shard.supabase_url, shard.service_key, wrapped);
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
