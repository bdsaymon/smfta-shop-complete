import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
} from "@/lib/admin-session.server";
import { isFallbackProcessEnv } from "@/lib/runtime-env-bridge.server";

export type PrimarySupabaseConfig = {
  source: "admin_panel" | "env";
  shardId?: string;
  name: string;
  url: string;
  anonKey: string;
  serviceKey: string;
  keyFingerprint: string;
};

export type SupabaseHealthStatus = {
  ok: boolean;
  status: number;
  message: string;
  kvTableReady: boolean;
  storageBucketReady: boolean;
  execMigrationReady: boolean;
  tables: string[];
};

const KV_TABLE = "smfta_kv_store";
const MAINTENANCE_BUCKET = "maintenance-images";

export const SUPABASE_PRIMARY_SETUP_SQL = `-- ============================================================================
-- SMFTA SHOP — One-Time Primary Supabase Database & Storage Setup
-- Paste this into your Supabase Dashboard → SQL Editor → Run (one time only).
-- ============================================================================

-- 1. Unified persistent store table for all SMFTA SHOP data (Vercel + Admin sync)
create table if not exists public.smfta_kv_store (
  table_name text primary key,
  rows jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.smfta_kv_store enable row level security;

-- Lock down public access: only the server-side service_role key can read/write.
revoke all on table public.smfta_kv_store from public, anon, authenticated;
grant all on table public.smfta_kv_store to service_role;

-- 2. Public storage bucket for System Update / Maintenance Mode banners
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'maintenance-images',
  'maintenance-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Public read maintenance-images'
  ) then
    create policy "Public read maintenance-images"
      on storage.objects for select
      using (bucket_id = 'maintenance-images');
  end if;
end $$;

-- 3. Optional remote schema bootstrap helper (service_role only)
create or replace function public.exec_migration_sql(sql text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
begin
  execute sql;
  return jsonb_build_object('ok', true);
exception when others then
  return jsonb_build_object('ok', false, 'error', SQLERRM, 'sqlstate', SQLSTATE);
end
$$;
revoke all on function public.exec_migration_sql(text) from public, anon, authenticated;
grant execute on function public.exec_migration_sql(text) to service_role;
`;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "::" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost")
  ) {
    return true;
  }
  // IPv4 literal check
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 private/link-local/loopback check
  if (h.includes(":")) {
    if (
      h.startsWith("fe80:") ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("::ffff:127.") ||
      h.startsWith("::ffff:10.") ||
      h.startsWith("::ffff:192.168.") ||
      h.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }
  return false;
}

export function validateSafeSupabaseUrl(rawUrl: string): {
  ok: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Supabase URL is required." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid Supabase URL format." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Supabase URL must start with https://" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Supabase URL must not contain embedded credentials." };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: "Private or local network URLs are not allowed." };
  }
  return { ok: true, normalized: parsed.origin };
}

export function fingerprintSecretKey(rawKey: string): string {
  const clean = String(rawKey || "").trim();
  if (!clean) return "";
  if (clean.length <= 10) return "••••••••";
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

export function encryptShardServiceKey(plainKey: string): {
  encrypted: string;
  fingerprint: string;
} {
  const clean = String(plainKey || "").trim();
  if (!clean) return { encrypted: "", fingerprint: "" };
  if (clean.startsWith("enc:v1:")) {
    const dec = decryptApiKeyFromStorage(clean);
    return { encrypted: clean, fingerprint: fingerprintSecretKey(dec || clean) };
  }
  const { encrypted } = encryptApiKeyForStorage(clean);
  return { encrypted, fingerprint: fingerprintSecretKey(clean) };
}

export function decryptShardServiceKey(stored: unknown): string {
  const raw = String(stored ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("enc:v1:")) {
    return decryptApiKeyFromStorage(raw);
  }
  return raw;
}

export function resolvePrimarySupabaseConfigFromRows(
  shardRows: Record<string, any>[],
  env: Record<string, string | undefined> = process.env,
): PrimarySupabaseConfig | null {
  const activeShards = (shardRows ?? [])
    .filter((s) => s && s.is_active !== false && s.supabase_url)
    .sort((a, b) => {
      if (Boolean(a.is_primary) !== Boolean(b.is_primary)) {
        return a.is_primary ? -1 : 1;
      }
      return Number(a.priority ?? 100) - Number(b.priority ?? 100);
    });

  for (const shard of activeShards) {
    const valid = validateSafeSupabaseUrl(String(shard.supabase_url ?? ""));
    const serviceKey = decryptShardServiceKey(shard.service_key_encrypted || shard.service_key);
    if (valid.ok && valid.normalized && serviceKey.length >= 16) {
      return {
        source: "admin_panel",
        shardId: String(shard.id),
        name: String(shard.name || "Primary Supabase"),
        url: valid.normalized,
        anonKey: String(shard.anon_key ?? "").trim(),
        serviceKey,
        keyFingerprint:
          String(shard.service_key_fingerprint || "").trim() ||
          fingerprintSecretKey(serviceKey),
      };
    }
  }

  // Fallback to explicit server-side environment variables (ignore fallback-injected publishable keys)
  const envUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim();
  const envService = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "").trim();
  const envAnon = String(env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || "").trim();
  const isFallbackKey =
    (env === process.env && isFallbackProcessEnv("SUPABASE_SERVICE_ROLE_KEY")) ||
    (envService && envAnon && envService === envAnon && envService.startsWith("sb_publishable_"));

  if (envUrl && envService.length >= 16 && !isFallbackKey) {
    const valid = validateSafeSupabaseUrl(envUrl);
    if (valid.ok && valid.normalized) {
      return {
        source: "env",
        name: "Environment Supabase",
        url: valid.normalized,
        anonKey: envAnon,
        serviceKey: envService,
        keyFingerprint: fingerprintSecretKey(envService),
      };
    }
  }

  return null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000,
): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function testSupabasePrimaryConnection(
  rawUrl: string,
  serviceKey: string,
): Promise<SupabaseHealthStatus> {
  const valid = validateSafeSupabaseUrl(rawUrl);
  if (!valid.ok || !valid.normalized) {
    return {
      ok: false,
      status: 0,
      message: valid.error ?? "Invalid Supabase URL",
      kvTableReady: false,
      storageBucketReady: false,
      execMigrationReady: false,
      tables: [],
    };
  }
  const cleanUrl = valid.normalized;
  const cleanKey = String(serviceKey || "").trim();
  if (cleanKey.length < 16) {
    return {
      ok: false,
      status: 0,
      message: "Service Role Key is too short.",
      kvTableReady: false,
      storageBucketReady: false,
      execMigrationReady: false,
      tables: [],
    };
  }

  try {
    const restRes = await fetchWithTimeout(
      `${cleanUrl}/rest/v1/`,
      {
        headers: {
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
        },
      },
      8000,
    );
    if (!restRes.ok) {
      const text = await restRes.text().catch(() => "");
      return {
        ok: false,
        status: restRes.status,
        message: text.slice(0, 220) || `HTTP ${restRes.status}`,
        kvTableReady: false,
        storageBucketReady: false,
        execMigrationReady: false,
        tables: [],
      };
    }

    const spec = (await restRes.json().catch(() => ({}))) as Record<string, any>;
    const tables = spec?.definitions ? Object.keys(spec.definitions) : [];
    const paths = spec?.paths ? Object.keys(spec.paths) : [];

    // Direct probe for smfta_kv_store (OpenAPI spec can be cached briefly after DDL)
    let kvTableReady = tables.includes(KV_TABLE);
    if (!kvTableReady) {
      const kvProbe = await fetchWithTimeout(
        `${cleanUrl}/rest/v1/${KV_TABLE}?select=table_name&limit=1`,
        {
          headers: {
            apikey: cleanKey,
            Authorization: `Bearer ${cleanKey}`,
          },
        },
        6000,
      ).catch(() => null);
      kvTableReady = Boolean(kvProbe && kvProbe.ok);
    }

    const execMigrationReady = paths.includes("/rpc/exec_migration_sql");

    // Check maintenance-images storage bucket
    let storageBucketReady = false;
    try {
      const bucketRes = await fetchWithTimeout(
        `${cleanUrl}/storage/v1/bucket/${MAINTENANCE_BUCKET}`,
        {
          headers: {
            apikey: cleanKey,
            Authorization: `Bearer ${cleanKey}`,
          },
        },
        6000,
      );
      storageBucketReady = bucketRes.ok;
    } catch {
      storageBucketReady = false;
    }

    return {
      ok: true,
      status: restRes.status,
      message: kvTableReady
        ? "Connected to Supabase — primary data table ready."
        : "Connected to Supabase — run the one-time Setup SQL to enable full data sync.",
      kvTableReady,
      storageBucketReady,
      execMigrationReady,
      tables,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      message: err?.message ?? "Network error contacting Supabase",
      kvTableReady: false,
      storageBucketReady: false,
      execMigrationReady: false,
      tables: [],
    };
  }
}

export async function pushTablesToSupabase(
  config: PrimarySupabaseConfig,
  entries: Array<{ table_name: string; rows: unknown }>,
): Promise<{ ok: boolean; syncedTables: number; error?: string }> {
  if (!entries.length) return { ok: true, syncedTables: 0 };
  const now = new Date().toISOString();
  const payload = entries.map((e) => ({
    table_name: e.table_name,
    rows: e.rows,
    updated_at: now,
  }));

  // Chunk into batches of 15 tables so request payload stays well below PostgREST body limits
  const BATCH_SIZE = 15;
  let synced = 0;
  for (let i = 0; i < payload.length; i += BATCH_SIZE) {
    const batch = payload.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetchWithTimeout(
        `${config.url}/rest/v1/${KV_TABLE}?on_conflict=table_name`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: config.serviceKey,
            Authorization: `Bearer ${config.serviceKey}`,
            Prefer: "resolution=merge-duplicates,return=minimal",
          },
          body: JSON.stringify(batch),
        },
        12_000,
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          ok: false,
          syncedTables: synced,
          error: `HTTP ${res.status}: ${text.slice(0, 240)}`,
        };
      }
      synced += batch.length;
    } catch (err: any) {
      return {
        ok: false,
        syncedTables: synced,
        error: err?.message ?? "Supabase push failed",
      };
    }
  }
  return { ok: true, syncedTables: synced };
}

export async function pullStoreFromSupabase(
  config: PrimarySupabaseConfig,
): Promise<{
  ok: boolean;
  tables: Record<string, Record<string, any>[]>;
  authUsers: Record<string, any> | null;
  tableCount: number;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      `${config.url}/rest/v1/${KV_TABLE}?select=table_name,rows,updated_at&limit=500`,
      {
        headers: {
          apikey: config.serviceKey,
          Authorization: `Bearer ${config.serviceKey}`,
        },
      },
      12_000,
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        tables: {},
        authUsers: null,
        tableCount: 0,
        error: `HTTP ${res.status}: ${text.slice(0, 240)}`,
      };
    }
    const items = (await res.json()) as Array<{
      table_name?: string;
      rows?: unknown;
    }>;
    const tables: Record<string, Record<string, any>[]> = {};
    let authUsers: Record<string, any> | null = null;
    let tableCount = 0;

    for (const item of items ?? []) {
      const name = String(item?.table_name ?? "").trim();
      if (!name) continue;
      if (name === "__auth_users__" && item.rows && typeof item.rows === "object" && !Array.isArray(item.rows)) {
        authUsers = item.rows as Record<string, any>;
        continue;
      }
      if (Array.isArray(item.rows)) {
        tables[name] = item.rows as Record<string, any>[];
        tableCount += 1;
      }
    }

    return { ok: true, tables, authUsers, tableCount };
  } catch (err: any) {
    return {
      ok: false,
      tables: {},
      authUsers: null,
      tableCount: 0,
      error: err?.message ?? "Supabase pull failed",
    };
  }
}

const PROTECTED_CATALOG_TABLES = new Set([
  "products",
  "categories",
  "product_variants",
  "sliders",
]);

const SAFE_KV_TABLE_RE = /^[a-zA-Z0-9_]+$/;
const FORBIDDEN_KV_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Safely merges tables pulled from a primary Supabase `smfta_kv_store` into the local store.
 * - Never wipes existing seeded catalog (products, categories, product_variants, sliders) when
 *   connecting to a brand-new or catalog-empty Supabase database.
 * - Flags `shouldAutoSeedRemote` when Supabase has no tables yet (or no catalog yet while local
 *   has catalog rows) so the app can immediately upload the existing catalog into Supabase.
 */
export function mergePulledSupabaseTables(
  localTables: Record<string, Record<string, any>[]>,
  pulledTables: Record<string, Record<string, any>[]>,
): {
  mergedTables: Record<string, Record<string, any>[]>;
  appliedCount: number;
  preservedCatalog: boolean;
  shouldAutoSeedRemote: boolean;
} {
  const mergedTables: Record<string, Record<string, any>[]> = { ...localTables };
  const pulledEntries = Object.entries(pulledTables ?? {});

  const localHasCatalog =
    (localTables.products?.length ?? 0) > 0 || (localTables.categories?.length ?? 0) > 0;
  const remoteProductsCount = Array.isArray(pulledTables?.products)
    ? pulledTables.products.length
    : 0;
  const remoteCategoriesCount = Array.isArray(pulledTables?.categories)
    ? pulledTables.categories.length
    : 0;
  const remoteCatalogEmpty = remoteProductsCount === 0 && remoteCategoriesCount === 0;

  let appliedCount = 0;
  let preservedCatalog = false;

  for (const [tableName, rows] of pulledEntries) {
    if (!SAFE_KV_TABLE_RE.test(tableName) || FORBIDDEN_KV_KEYS.has(tableName)) continue;
    if (!Array.isArray(rows)) continue;

    // Preserve local db_shards connection config if remote db_shards is empty
    if (tableName === "db_shards" && rows.length === 0 && (localTables.db_shards?.length ?? 0) > 0) {
      continue;
    }

    // Never overwrite existing catalog with empty arrays when connecting to an unseeded Supabase
    if (
      PROTECTED_CATALOG_TABLES.has(tableName) &&
      remoteCatalogEmpty &&
      localHasCatalog &&
      rows.length === 0 &&
      (localTables[tableName]?.length ?? 0) > 0
    ) {
      preservedCatalog = true;
      continue;
    }

    mergedTables[tableName] = rows;
    appliedCount += 1;
  }

  const shouldAutoSeedRemote =
    pulledEntries.length === 0 || (remoteCatalogEmpty && localHasCatalog);

  return {
    mergedTables,
    appliedCount,
    preservedCatalog: preservedCatalog || (pulledEntries.length === 0 && localHasCatalog),
    shouldAutoSeedRemote,
  };
}

export async function uploadImageToSupabaseStorage(
  config: PrimarySupabaseConfig,
  bucket: string,
  objectPath: string,
  bytes: Buffer,
  contentType: string,
): Promise<{ ok: boolean; publicUrl?: string; error?: string }> {
  const safeBucket = bucket.replace(/[^a-z0-9-_]/gi, "");
  const safePath = objectPath.replace(/^\/+/, "").replace(/\.\./g, "");
  if (!safeBucket || !safePath) {
    return { ok: false, error: "Invalid storage bucket or object path." };
  }

  const doUpload = () =>
    fetchWithTimeout(
      `${config.url}/storage/v1/object/${safeBucket}/${safePath}`,
      {
        method: "POST",
        headers: {
          apikey: config.serviceKey,
          Authorization: `Bearer ${config.serviceKey}`,
          "Content-Type": contentType,
          "x-upsert": "true",
        },
        body: new Uint8Array(bytes),
      },
      12_000,
    );

  try {
    let res = await doUpload();
    if (!res.ok && (res.status === 400 || res.status === 404)) {
      // Auto-create public bucket on first upload, then retry once
      await fetchWithTimeout(
        `${config.url}/storage/v1/bucket`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: config.serviceKey,
            Authorization: `Bearer ${config.serviceKey}`,
          },
          body: JSON.stringify({
            id: safeBucket,
            name: safeBucket,
            public: true,
            file_size_limit: 5 * 1024 * 1024,
            allowed_mime_types: ["image/jpeg", "image/png", "image/webp", "image/gif"],
          }),
        },
        8000,
      ).catch(() => null);
      res = await doUpload();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `Storage HTTP ${res.status}: ${text.slice(0, 200)}` };
    }
    return {
      ok: true,
      publicUrl: `${config.url}/storage/v1/object/public/${safeBucket}/${safePath}`,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Supabase Storage upload failed" };
  }
}

export function detectImageMagicBytes(bytes: Buffer): {
  valid: boolean;
  mime?: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  ext?: "jpg" | "png" | "webp" | "gif";
} {
  if (!bytes || bytes.length < 12) return { valid: false };
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { valid: true, mime: "image/png", ext: "png" };
  }
  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { valid: true, mime: "image/gif", ext: "gif" };
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { valid: true, mime: "image/webp", ext: "webp" };
  }
  return { valid: false };
}
