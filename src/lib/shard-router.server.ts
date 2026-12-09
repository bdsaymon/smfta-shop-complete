// Server-only helper: routes reads/writes across registered Supabase shards.
// Never import from client code.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAppDbAdminClient } from "@/lib/app-db.server";

const supabaseAdmin = createAppDbAdminClient();

function makeShardClient(url: string, serviceKey: string): SupabaseClient {
  const clean = url.replace(/\/$/, "");
  return createClient(clean, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        const isOpaque =
          serviceKey.startsWith("sb_secret_") || serviceKey.startsWith("sb_publishable_");
        if (isOpaque && h.get("Authorization") === `Bearer ${serviceKey}`)
          h.delete("Authorization");
        h.set("apikey", serviceKey);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export type ShardInfo = {
  id: string | null; // null = local primary
  name: string;
  client: SupabaseClient;
  isLocal: boolean;
};

const LOCAL: ShardInfo = {
  id: null,
  name: "primary (local)",
  client: supabaseAdmin as unknown as SupabaseClient,
  isLocal: true,
};

// Cache the routing flag briefly so we don't hit app_config on every write.
let _routingCache: { enabled: boolean; at: number } | null = null;
async function routingEnabled(): Promise<boolean> {
  if (_routingCache && Date.now() - _routingCache.at < 15_000) return _routingCache.enabled;
  try {
    const { data } = await supabaseAdmin
      .from("app_config")
      .select("value")
      .eq("key", "shard_routing")
      .maybeSingle();
    const enabled =
      !!(data as any)?.value?.enabled || process.env.AI_EXTERNAL_WRITE_SHARDS === "true";
    _routingCache = { enabled, at: Date.now() };
    return enabled;
  } catch {
    return process.env.AI_EXTERNAL_WRITE_SHARDS === "true";
  }
}

/** Pick the shard where new writes for a given entity should go. */
export async function getWriteTarget(): Promise<ShardInfo> {
  if (!(await routingEnabled())) return LOCAL;

  const { data } = await supabaseAdmin
    .from("db_shards")
    .select("id,name,supabase_url,service_key,priority,is_full,is_active,is_primary")
    .eq("is_active", true)
    .eq("is_full", false)
    .order("is_primary", { ascending: false })
    .order("priority", { ascending: true })
    .limit(1);
  const s = data?.[0];
  if (!s) return LOCAL;
  return {
    id: s.id,
    name: s.name,
    client: makeShardClient(s.supabase_url, s.service_key),
    isLocal: false,
  };
}

/** All active shards + local, for aggregated reads. */
export async function listAllShards(): Promise<ShardInfo[]> {
  const out: ShardInfo[] = [LOCAL];
  if (!(await routingEnabled())) return out;

  const { data } = await supabaseAdmin
    .from("db_shards")
    .select("id,name,supabase_url,service_key,is_active")
    .eq("is_active", true);
  for (const s of data ?? []) {
    out.push({
      id: s.id,
      name: s.name,
      client: makeShardClient(s.supabase_url, s.service_key),
      isLocal: false,
    });
  }
  return out;
}

/** Locate the shard holding a specific entity row, via shard_routing (fallback: local). */
export async function getEntityShard(entity: string, entityId: string): Promise<ShardInfo> {
  if (!(await routingEnabled())) return LOCAL;

  const { data } = await supabaseAdmin
    .from("shard_routing")
    .select("shard_id, db_shards ( id, name, supabase_url, service_key )")
    .eq("entity", entity)
    .eq("entity_id", entityId)
    .maybeSingle();
  const s: any = (data as any)?.db_shards;
  if (!s) return LOCAL;
  return {
    id: s.id,
    name: s.name,
    client: makeShardClient(s.supabase_url, s.service_key),
    isLocal: false,
  };
}

/** Record where an entity lives (only needed for non-local shards). */
export async function recordRouting(entity: string, entityId: string, shardId: string | null) {
  if (!shardId) return;
  await supabaseAdmin
    .from("shard_routing")
    .upsert({ entity, entity_id: entityId, shard_id: shardId }, { onConflict: "entity,entity_id" });
}

/** Read one table across every active shard + primary, merge and sort. */
export async function readAcrossShards<T = any>(
  table: string,
  opts: {
    select?: string;
    orderBy?: { column: string; ascending?: boolean };
    limit?: number;
    filters?: Array<{ column: string; op: "eq" | "in" | "gte" | "lte"; value: any }>;
  } = {},
): Promise<T[]> {
  const shards = await listAllShards();
  const select = opts.select ?? "*";
  const results = await Promise.allSettled(
    shards.map(async (s) => {
      let q: any = s.client.from(table).select(select);
      for (const f of opts.filters ?? []) {
        q = f.op === "in" ? q.in(f.column, f.value) : q[f.op](f.column, f.value);
      }
      if (opts.orderBy)
        q = q.order(opts.orderBy.column, { ascending: opts.orderBy.ascending ?? false });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) return [] as T[];
      return (data ?? []) as T[];
    }),
  );
  const merged: T[] = [];
  for (const r of results) if (r.status === "fulfilled") merged.push(...r.value);
  if (opts.orderBy) {
    const { column, ascending = false } = opts.orderBy;
    merged.sort((a: any, b: any) => {
      const av = a?.[column],
        bv = b?.[column];
      if (av === bv) return 0;
      return (av > bv ? 1 : -1) * (ascending ? 1 : -1);
    });
  }
  return opts.limit ? merged.slice(0, opts.limit) : merged;
}

/** Insert with auto-failover: if the picked shard is over capacity, mark it full and retry the next one. */
export async function autoFailoverInsert<T = any>(
  table: string,
  row: Record<string, any>,
): Promise<{ shard: ShardInfo; data: T }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const shard = await getWriteTarget();
    const { data, error } = await shard.client.from(table).insert(row).select().single();
    if (!error) {
      if (shard.id && (row as any).id)
        await recordRouting(table, String((row as any).id ?? (data as any)?.id), shard.id);
      return { shard, data: data as T };
    }
    // Capacity / quota-ish errors → mark shard full, try next.
    const msg = String(error.message || "").toLowerCase();
    if (
      shard.id &&
      (msg.includes("quota") ||
        msg.includes("disk") ||
        msg.includes("storage") ||
        msg.includes("size"))
    ) {
      await supabaseAdmin
        .from("db_shards")
        .update({ is_full: true, notes: `Auto-marked full: ${error.message}` })
        .eq("id", shard.id);
      continue;
    }
    throw new Error(error.message);
  }
  throw new Error("All shards exhausted");
}

/** Find an entity across all shards by fuzzy name match. Returns first hit + its shard. */
export async function findEntityAcrossShards(
  entity: "products" | "categories" | "offers",
  match: { id?: string; nameLike?: string; column?: string },
): Promise<{ shard: ShardInfo; row: any } | null> {
  const shards = await listAllShards();
  const col = match.column ?? (entity === "offers" ? "title" : "name");
  for (const shard of shards) {
    let q = shard.client.from(entity).select("*").limit(1);
    if (match.id) q = q.eq("id", match.id);
    else if (match.nameLike) q = q.ilike(col, `%${match.nameLike}%`);
    const { data } = await q.maybeSingle();
    if (data) return { shard, row: data };
  }
  return null;
}
