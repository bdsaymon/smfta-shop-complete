// Server-only bridge that makes admin-managed env overrides visible to every
// existing `process.env.X` read in the codebase.
//
// Why this exists: client.server.ts, api/chat.ts and friends read process.env
// directly. Rewriting all of them would mean touching auto-generated files and
// a dozen call sites. Instead we load the overrides from `app_config` once and
// inject them into process.env, so those reads keep working unchanged.
//
// Chicken-and-egg: reading overrides needs a Supabase client, which itself
// reads process.env. So the bootstrap read uses the raw process.env values,
// and the cache is refreshed in the background until it succeeds.

import { envValue } from "@/lib/runtime-env.server";

const OVERRIDE_PREFIX = "env:";

const BOOTSTRAP_TIMEOUT_MS = 5000;
const FAILED_COOLDOWN_MS = 60_000;

let cache: Record<string, string> | null = null;
let inflight: Promise<void> | null = null;
let failedAt: number | null = null;
const SYNCED = new Set<string>();
const FALLBACK_INJECTED = new Set<string>();

/**
 * Ensures baseline Supabase environment variables exist in `process.env`
 * before `client.server.ts` is accessed. In Lovable Cloud, only
 * `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` (and `VITE_*` equivalents)
 * are injected by default; falling back `SUPABASE_SERVICE_ROLE_KEY` to the
 * publishable key lets public server reads (branding, maintenance, trust,
 * catalog SEO) succeed without throwing missing-env errors.
 */
export function ensureBaselineSupabaseEnv(
  env: Record<string, string | undefined> = process.env,
): void {
  if (!env["SUPABASE_URL"]?.trim() && env["VITE_SUPABASE_URL"]?.trim()) {
    env["SUPABASE_URL"] = env["VITE_SUPABASE_URL"]!.trim();
    FALLBACK_INJECTED.add("SUPABASE_URL");
  }
  if (!env["SUPABASE_PUBLISHABLE_KEY"]?.trim()) {
    const pub = (env["VITE_SUPABASE_PUBLISHABLE_KEY"] || env["SUPABASE_ANON_KEY"] || "").trim();
    if (pub) {
      env["SUPABASE_PUBLISHABLE_KEY"] = pub;
      FALLBACK_INJECTED.add("SUPABASE_PUBLISHABLE_KEY");
    }
  }
  if (!env["SUPABASE_SERVICE_ROLE_KEY"]?.trim()) {
    const fallbackKey = (
      env["SUPABASE_SECRET_KEY"] ||
      env["SUPABASE_PUBLISHABLE_KEY"] ||
      env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
      env["SUPABASE_ANON_KEY"] ||
      ""
    ).trim();
    if (fallbackKey) {
      env["SUPABASE_SERVICE_ROLE_KEY"] = fallbackKey;
      FALLBACK_INJECTED.add("SUPABASE_SERVICE_ROLE_KEY");
    }
  }
}

export function isFallbackProcessEnv(key: string): boolean {
  return FALLBACK_INJECTED.has(key);
}

export function isRpcPermissionDenied(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : String(error);
  return code === "42501" || /permission denied for function/i.test(message);
}

ensureBaselineSupabaseEnv();

function inject() {
  if (!cache) return;
  for (const [key, value] of Object.entries(cache)) {
    const current = process.env[key];
    // A real env var always wins — the panel must never clobber a deployed
    // secret that came from the hosting dashboard. Fallback-injected values
    // can be replaced by an explicit admin override.
    if (current && current.trim() && !FALLBACK_INJECTED.has(key)) continue;
    if (SYNCED.has(key) && process.env[key] === value) continue;
    process.env[key] = value;
    FALLBACK_INJECTED.delete(key);
    SYNCED.add(key);
  }
}

async function load(): Promise<void> {
  ensureBaselineSupabaseEnv();
  if (!process.env["SUPABASE_URL"]?.trim() || !process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim()) {
    cache = {};
    return;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_config")
    .select("key,value")
    .like("key", `${OVERRIDE_PREFIX}%`)
    .abortSignal(AbortSignal.timeout(BOOTSTRAP_TIMEOUT_MS));

  const next: Record<string, string> = {};
  for (const row of data ?? []) {
    const r = row as Record<string, unknown>;
    const name = String(r.key).slice(OVERRIDE_PREFIX.length);
    const raw = r.value;
    const text =
      typeof raw === "object" && raw && "value" in (raw as object)
        ? String((raw as { value: unknown }).value ?? "")
        : String(raw ?? "");
    if (name && text.trim()) next[name] = text;
  }

  cache = next;
  failedAt = null;
  inject();
  // NOTE: inflight is cleared by ensureRuntimeEnv, not here — load() may
  // finish in the background after a timeout, and must not clobber a
  // newer in-flight attempt.
}

/** Bootstrap read with a hard timeout — never hangs the request forever. */
async function loadWithTimeout(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), BOOTSTRAP_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([load().then(() => "ok" as const), timeout]);
    if (result === "timeout") {
      // Mark the failure so later requests don't queue behind the same
      // hanging read; the timed-out load() may still finish in the
      // background and populate the cache then.
      failedAt = Date.now();
      console.error(
        `[runtime-env] bootstrap timed out after ${BOOTSTRAP_TIMEOUT_MS}ms — continuing without admin env overrides`,
      );
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Loads overrides if needed and injects them into process.env. */
export async function ensureRuntimeEnv(): Promise<void> {
  ensureBaselineSupabaseEnv();
  if (cache) {
    inject();
    return;
  }
  // BUG-2: শেষ ফেলের পর কুলডাউন চলছে — আর আটকাবে না, সাথে সাথে ফেরো।
  if (failedAt !== null && Date.now() - failedAt < FAILED_COOLDOWN_MS) return;
  if (inflight) return inflight;
  inflight = loadWithTimeout()
    .catch((e) => {
      failedAt = Date.now();
      console.error("[runtime-env] bootstrap failed", e);
    })
    .then(() => {
      inflight = null;
    });
  return inflight;
}

/** Forces a re-read. Called after the admin saves new values. */
export async function reloadRuntimeEnv(): Promise<void> {
  cache = null;
  failedAt = null;
  SYNCED.clear();
  await ensureRuntimeEnv();
}

/** Single-value read for callers that want the override directly. */
export async function readEnv(key: string): Promise<string | undefined> {
  await ensureRuntimeEnv();
  return cache?.[key] ?? process.env[key];
}

export { envValue };
