import "./lib/error-capture";

import { consumeLastCapturedError, isClientAbort } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { buildApiPreflightResponse, withApiCorsHeaders } from "./lib/cors.server";
import { ensureSupabaseColdStartHydrated } from "./lib/app-db.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
// A client disconnect (navigate away / reload mid-render) also lands here as a
// swallowed HTTPError. It is not an app bug: never log it, never render the
// error page (which would flash a blank/error screen on the next request).
function abortedResponse(): Response {
  return new Response(null, { status: 499 });
}

function isApiRequestPath(request: Request): boolean {
  try {
    const pathname = new URL(request.url).pathname;
    return pathname.startsWith("/api/") || pathname.startsWith("/_serverFn");
  } catch {
    return false;
  }
}

async function normalizeCatastrophicSsrResponse(
  response: Response,
  request: Request,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  if (request.signal?.aborted) return abortedResponse();

  const captured = consumeLastCapturedError();
  if (captured === undefined && request.signal?.aborted) return abortedResponse();
  console.error(captured ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function withSecurityHeaders(response: Response, isApi: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (isApi && !headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const isApi = isApiRequestPath(request);
    if (isApi && request.method.toUpperCase() === "OPTIONS") {
      return withSecurityHeaders(buildApiPreflightResponse(request), true);
    }
    try {
      await ensureSupabaseColdStartHydrated().catch(() => {});
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response, request);
      const corsApplied = isApi ? withApiCorsHeaders(request, normalized) : normalized;
      return withSecurityHeaders(corsApplied, isApi);
    } catch (error) {
      if (isClientAbort(error) || request.signal?.aborted) return abortedResponse();
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        false,
      );
    }
  },
};
