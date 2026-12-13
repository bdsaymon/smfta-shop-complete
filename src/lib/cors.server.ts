/**
 * Strict origin-allowlisted CORS helper for SMFTA SHOP server API routes.
 *
 * Allows authenticated cross-origin requests strictly from SMFTA SHOP's
 * known frontend origins (Firebase Hosting, production custom domain, local dev,
 * and optional ALLOWED_ORIGINS / VITE_SITE_URL / APP_URL env entries).
 * Never emits `Access-Control-Allow-Origin: *` on authenticated endpoints.
 */

const STATIC_ALLOWED_ORIGINS = [
  "https://vigilant-star-gc70r.web.app",
  "https://vigilant-star-gc70r.firebaseapp.com",
  "https://smftashop.com",
  "https://www.smftashop.com",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function getAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>(STATIC_ALLOWED_ORIGINS.map((o) => o.toLowerCase()));
  for (const envKey of ["VITE_SITE_URL", "APP_URL", "VITE_API_BASE_URL"]) {
    const origin = normalizeOrigin(process.env[envKey]);
    if (origin) allowed.add(origin);
  }
  const extra = (process.env.ALLOWED_ORIGINS ?? "").split(",");
  for (const entry of extra) {
    const origin = normalizeOrigin(entry);
    if (origin) allowed.add(origin);
  }
  return allowed;
}

export function resolveAllowedOrigin(request: Request): string | null {
  const originHeader = request.headers.get("origin");
  if (!originHeader) return null;
  const normalized = normalizeOrigin(originHeader);
  if (!normalized) return null;

  // Same-origin requests are always allowed.
  try {
    const reqUrl = new URL(request.url);
    const selfOrigin = `${reqUrl.protocol}//${reqUrl.host}`.toLowerCase();
    if (normalized === selfOrigin) return originHeader.trim();
  } catch {
    /* ignore malformed URL */
  }

  return getAllowedCorsOrigins().has(normalized) ? originHeader.trim() : null;
}

export function buildApiCorsHeaders(request: Request): Record<string, string> {
  const allowedOrigin = resolveAllowedOrigin(request);
  if (!allowedOrigin) {
    return { Vary: "Origin" };
  }
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, X-Requested-With, X-Api-Key, X-Telegram-Bot-Api-Secret-Token",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function buildApiPreflightResponse(request: Request): Response {
  const allowedOrigin = resolveAllowedOrigin(request);
  if (request.headers.get("origin") && !allowedOrigin) {
    return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  }
  return new Response(null, {
    status: 204,
    headers: buildApiCorsHeaders(request),
  });
}

export function withApiCorsHeaders(request: Request, response: Response): Response {
  const allowedOrigin = resolveAllowedOrigin(request);
  if (!allowedOrigin) return response;

  const headers = new Headers(response.headers);
  // Replace any accidental wildcard CORS header with the strict matched origin.
  const cors = buildApiCorsHeaders(request);
  for (const [k, v] of Object.entries(cors)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
