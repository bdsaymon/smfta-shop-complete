import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";

// Never return secret credentials (anon_key/service_key) to the browser.
const SHARD_PUBLIC_COLUMNS =
  "id,name,supabase_url,priority,max_rows,max_bytes,row_count,byte_count,usage_percent,is_active,is_full,is_primary,last_checked_at,notes,created_at,updated_at";

async function assertAdmin(ctx: { supabase: any; userId: string; claims?: any }) {
  await assertSuperAdmin(ctx);
}

// List shards (admin)
export const listShards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("db_shards")
      .select(SHARD_PUBLIC_COLUMNS)
      .order("priority", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

// Test a shard's connectivity + roughly compute row/byte counts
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
    // list some tables via PostgREST OpenAPI paths
    const json = (await res.json().catch(() => ({}))) as any;
    const tables = json?.definitions ? Object.keys(json.definitions) : [];
    return { ok: true, status: res.status, tables };
  } catch (e: any) {
    return { ok: false, status: 0, message: e?.message ?? "Network error" };
  }
}

export const testShardConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { url: string; service_key: string }) =>
    z.object({ url: z.string().url(), service_key: z.string().min(10) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const res = await pingShard(data.url, data.service_key);
    return res;
  });

// Count rows across a shard's known entity tables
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
      // ignore missing tables
    }
  }
  return { rows: total, per };
}

// Poll usage for one shard
export const refreshShardUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: shard, error } = await context.supabase
      .from("db_shards")
      .select("id,supabase_url,service_key,max_rows")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !shard) throw new Error(error?.message ?? "Not found");

    const ping = await pingShard(shard.supabase_url, shard.service_key);
    if (!ping.ok) {
      await context.supabase
        .from("db_shards")
        .update({
          is_active: false,
          notes: `Ping failed (${ping.status}): ${ping.message ?? ""}`,
          last_checked_at: new Date().toISOString(),
        })
        .eq("id", data.id);
      return { ok: false, message: ping.message };
    }
    const { rows, per } = await countRowsIn(shard.supabase_url, shard.service_key);
    const usage = shard.max_rows > 0 ? (rows / shard.max_rows) * 100 : 0;
    const isFull = usage >= 90;

    const { error: upErr } = await context.supabase
      .from("db_shards")
      .update({
        row_count: rows,
        usage_percent: Math.round(usage * 100) / 100,
        is_full: isFull,
        is_active: true,
        last_checked_at: new Date().toISOString(),
        notes: `Tables: ${
          Object.entries(per)
            .map(([k, v]) => `${k}:${v}`)
            .join(", ") || "—"
        }`,
      })
      .eq("id", data.id);
    if (upErr) throw new Error(upErr.message);
    return { ok: true, rows, usage, per };
  });

// Add a new shard (validates connectivity first)
export const addShard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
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
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const ping = await pingShard(data.supabase_url, data.service_key);
    if (!ping.ok) throw new Error(`Cannot reach Supabase: ${ping.message ?? ping.status}`);

    if (data.is_primary) {
      await context.supabase.from("db_shards").update({ is_primary: false }).eq("is_primary", true);
    }

    const { data: row, error } = await context.supabase
      .from("db_shards")
      .insert({
        name: data.name,
        supabase_url: data.supabase_url,
        anon_key: data.anon_key,
        service_key: data.service_key,
        max_rows: data.max_rows ?? 45000,
        priority: data.priority ?? 100,
        is_primary: data.is_primary ?? false,
        is_active: true,
      })
      .select(SHARD_PUBLIC_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateShard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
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
          id: z.string().uuid(),
          name: z.string().optional(),
          priority: z.number().int().optional(),
          max_rows: z.number().int().positive().optional(),
          is_active: z.boolean().optional(),
          is_full: z.boolean().optional(),
          is_primary: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { id, ...patch } = data;
    if (patch.is_primary) {
      await context.supabase.from("db_shards").update({ is_primary: false }).eq("is_primary", true);
    }
    const { data: row, error } = await context.supabase
      .from("db_shards")
      .update(patch)
      .eq("id", id)
      .select(SHARD_PUBLIC_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteShard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("db_shards").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Get the current active write shard: not full, is_active, lowest priority number.
// Returns null → app should use its own primary DB.
export const getActiveWriteShard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("db_shards")
      .select("id,name,supabase_url,priority,usage_percent,is_full,is_active")
      .eq("is_active", true)
      .eq("is_full", false)
      .order("priority", { ascending: true })
      .limit(1);
    if (error) throw new Error(error.message);
    return data?.[0] ?? null;
  });

// ---------------------------------------------------------------------------
// Schema bootstrap: push all local migrations to a remote shard in one shot.
// Requires the operator to first run BOOTSTRAP_SQL in that shard's SQL editor
// so that public.exec_migration_sql(text) exists.
// ---------------------------------------------------------------------------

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
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { getBundleMeta, BOOTSTRAP_SQL } = await import("@/lib/shard/schema-bundle.server");
    return { ...getBundleMeta(), bootstrapSql: BOOTSTRAP_SQL };
  });

export const applyShardSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: shard, error } = await context.supabase
      .from("db_shards")
      .select("id,supabase_url,service_key,name")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !shard) throw new Error(error?.message ?? "Shard not found");

    const { getSchemaBundle } = await import("@/lib/shard/schema-bundle.server");
    const bundle = getSchemaBundle();
    // Wrap in a single top-level DO block so errors abort partway rather than
    // leaving the target in a half-migrated state. exec_migration_sql catches
    // the error and returns it in JSON.
    const wrapped = `DO $migration_bundle$
BEGIN
${bundle}
END
$migration_bundle$;`;

    const result = await callExecMigration(shard.supabase_url, shard.service_key, wrapped);

    await context.supabase
      .from("db_shards")
      .update({
        last_checked_at: new Date().toISOString(),
        notes: result.ok
          ? `Schema applied ${new Date().toISOString()}`
          : `Schema apply failed: ${result.error ?? "unknown"}`,
      })
      .eq("id", data.id);

    return result;
  });

// ---------------------------------------------------------------------------
// Global routing toggle stored in app_config so admin can flip without a
// redeploy. Reads/writes are admin-gated via assertAdmin.
// ---------------------------------------------------------------------------

const ROUTING_KEY = "shard_routing";

export const getShardRoutingFlag = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data } = await context.supabase
      .from("app_config")
      .select("value")
      .eq("key", ROUTING_KEY)
      .maybeSingle();
    return { enabled: !!(typeof data?.value === "object" && data?.value !== null && (data.value as { enabled?: boolean }).enabled) };
  });

export const setShardRoutingFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { enabled: boolean }) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("app_config")
      .upsert({ key: ROUTING_KEY, value: { enabled: data.enabled } }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { enabled: data.enabled };
  });
