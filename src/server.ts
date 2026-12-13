import "./lib/error-capture";

import { consumeLastCapturedError, isClientAbort } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { buildApiPreflightResponse, withApiCorsHeaders } from "./lib/cors.server";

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

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const isApi = isApiRequestPath(request);
    if (isApi && request.method.toUpperCase() === "OPTIONS") {
      return buildApiPreflightResponse(request);
    }
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response, request);
      return isApi ? withApiCorsHeaders(request, normalized) : normalized;
    } catch (error) {
      if (isClientAbort(error) || request.signal?.aborted) return abortedResponse();
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
