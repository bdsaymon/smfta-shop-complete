// Idempotent janitor: deletes admin-chat uploads whose 1-hour lifetime has
// expired.
//
// Was previously callable by anyone. Now it requires a shared secret so it
// cannot be used as a free purge trigger or a row-count oracle.
// Point a scheduler (Supabase Cron / GitHub Actions / any cron host) at it:
//
//   curl -X POST "$APP_URL/api/public/cleanup-uploads" \
//        -H "x-cleanup-secret: $CLEANUP_UPLOAD_SECRET"
//
// If the env var is unset the endpoint fails closed — it refuses to run
// rather than silently serving an open endpoint.
import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { purgeExpiredChatUploads } from "@/lib/upload-cleanup.server";

function secretMatches(provided: string | null): boolean {
  const expected = process.env.CLEANUP_UPLOAD_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // timingSafeEqual throws on length mismatch, so compare lengths first.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function handle(ctx: { request: Request }): Promise<Response> {
  if (!process.env.CLEANUP_UPLOAD_SECRET) {
    return Response.json(
      { error: "cleanup endpoint is not configured" },
      { status: 503 },
    );
  }
  const provided =
    ctx.request.headers.get("x-cleanup-secret") ??
    ctx.request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    null;
  if (!secretMatches(provided)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  return Response.json(await purgeExpiredChatUploads());
}

export const Route = createFileRoute("/api/public/cleanup-uploads")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
    },
  },
});