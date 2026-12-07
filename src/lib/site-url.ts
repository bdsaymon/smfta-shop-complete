/**
 * Single source of truth for the public site URL — plain helper variant.
 *
 * This is the non-hook variant: use it inside `head()`, loaders,
 * anywhere a string is needed. There is also a `useSiteUrl()` React
 * hook in src/lib/price.ts which reads the URL from app_config — it
 * has a different purpose (admin-configurable override). Do not call
 * this `siteUrl`/`useSiteUrl` interchangeably.
 *
 * Order of precedence:
 *   1. VITE_SITE_URL  (recommended — set in .env / hosting dashboard)
 *   2. window.location.origin (browser fallback)
 *   3. "http://localhost:3000" (server-side dev fallback)
 */
export function absUrl(path = ""): string {
  const fromEnv =
    (import.meta.env.VITE_SITE_URL as string | undefined) ??
    (typeof process !== "undefined" ? process.env?.VITE_SITE_URL : undefined);
  let base = "";
  if (fromEnv && fromEnv.trim()) {
    base = fromEnv.replace(/\/+$/, "");
  } else if (typeof window !== "undefined" && window.location?.origin) {
    base = window.location.origin.replace(/\/+$/, "");
  } else {
    base = "http://localhost:3000";
  }
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Same as absUrl() but for code that reads more naturally with a name
 * that matches what callers were already importing (`siteUrl(...)`).
 * Alias kept for ergonomics; do not remove without updating all
 * call sites.
 */
export const siteUrl = absUrl;
