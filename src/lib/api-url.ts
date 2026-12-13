/**
 * Origin-aware API URL resolver for SMFTA SHOP.
 *
 * Firebase Hosting on the Spark (Free) plan serves static assets (.output/public)
 * only and cannot execute server-side /api/* routes directly.
 *
 * When the frontend is built or hosted statically (e.g. vigilant-star-gc70r.web.app)
 * with VITE_API_BASE_URL set to a full-stack server runtime (e.g. Vercel Hobby Free
 * or another Node/TanStack Start host), all /api/* calls automatically target that
 * production runtime. When served from the full-stack server itself (same origin),
 * relative /api/* paths are used directly.
 */

function sanitizeOrigin(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
}

export function getApiBaseUrl(): string {
  // 1. Optional runtime injection from hosting index.html
  if (typeof window !== "undefined") {
    const runtimeOverride = sanitizeOrigin(
      (window as unknown as { __SMFTA_API_BASE_URL__?: string }).__SMFTA_API_BASE_URL__,
    );
    if (runtimeOverride) {
      return runtimeOverride === window.location.origin ? "" : runtimeOverride;
    }
  }

  // 2. Build-time Vite env (VITE_API_BASE_URL)
  const buildBase = sanitizeOrigin(
    typeof import.meta !== "undefined"
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
          ?.VITE_API_BASE_URL
      : "",
  );
  if (!buildBase) return "";
  if (typeof window !== "undefined" && buildBase === window.location.origin) {
    return "";
  }
  return buildBase;
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function isStaticFirebaseHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith(".web.app") || host.endsWith(".firebaseapp.com");
}

export function isStaticHostingMissingApiRuntime(): boolean {
  return isStaticFirebaseHost() && !getApiBaseUrl();
}
