/**
 * Public (browser-safe) Supabase settings — the ONLY Supabase variables the
 * storefront needs:
 *
 *   VITE_SUPABASE_URL
 *   VITE_SUPABASE_PUBLISHABLE_KEY
 *
 * `import.meta.env.*` is replaced at build time (client + SSR bundles). The
 * `process.env` fallbacks only exist so SSR still works when a host injects the
 * same public variables at runtime. No secret is ever read here.
 */
export function getSupabasePublicEnv(): { url?: string; anonKey?: string } {
  const proc = typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  const url =
    (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
    proc["VITE_SUPABASE_URL"] ||
    proc["SUPABASE_URL"];
  const anonKey =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
    proc["VITE_SUPABASE_PUBLISHABLE_KEY"];
  return { url, anonKey };
}

/** Project ref derived from the public URL (https://<ref>.supabase.co). */
export function supabaseProjectRef(url?: string): string {
  try {
    return new URL(url ?? getSupabasePublicEnv().url ?? "").hostname.split(".")[0] ?? "";
  } catch {
    return "";
  }
}

/** Public Storage URL for a file inside a bucket. */
export function supabasePublicObjectUrl(bucket: string, path: string): string {
  const base = (getSupabasePublicEnv().url ?? "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${bucket}/${path.replace(/^\/+/, "")}`;
}

/** Lovable Cloud is always configured, so there is no connection-setup error to show. */
export const supabaseConfigError: string | null = null;
