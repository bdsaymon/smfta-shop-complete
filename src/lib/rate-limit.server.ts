import { randomUUID } from "node:crypto";
import { adminMutateDb, adminReadDb } from "@/lib/app-db.server";

const RATE_LIMIT_PER_MIN = 10;

function getIdentifier(request: Request): string {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return `${ip}:${token ? token.slice(0, 8) : "anon"}`;
}

export async function checkRateLimit(request: Request): Promise<{
  ok: boolean;
  remaining: number;
  reset: number;
  message: string;
}> {
  const identifier = getIdentifier(request);
  const windowMs = 60_000;
  const nowMs = Date.now();
  const cutoffMs = nowMs - windowMs;

  try {
    const recent = adminReadDb((db) =>
      (db.rate_limit_logs ?? [])
        .filter(
          (r) =>
            r.identifier === identifier &&
            new Date(String(r.created_at ?? 0)).getTime() > cutoffMs,
        )
        .sort(
          (a, b) =>
            new Date(String(b.created_at ?? 0)).getTime() -
            new Date(String(a.created_at ?? 0)).getTime(),
        ),
    );

    if (recent.length >= RATE_LIMIT_PER_MIN) {
      const oldest = recent[recent.length - 1];
      const resetTime = new Date(
        new Date(String(oldest?.created_at || nowMs)).getTime() + windowMs,
      ).getTime();
      return {
        ok: false,
        remaining: 0,
        reset: Math.floor(resetTime / 1000),
        message: `Rate limited: ${RATE_LIMIT_PER_MIN} messages per minute. Try again in less than a minute.`,
      };
    }

    adminMutateDb((db) => {
      db.rate_limit_logs = (db.rate_limit_logs ?? []).filter(
        (r) => new Date(String(r.created_at ?? 0)).getTime() > nowMs - 10 * 60_000,
      );
      db.rate_limit_logs.push({
        id: randomUUID(),
        identifier,
        created_at: new Date(nowMs).toISOString(),
      });
    });

    const remaining = RATE_LIMIT_PER_MIN - recent.length - 1;
    return {
      ok: true,
      remaining: Math.max(0, remaining),
      reset: Math.floor((nowMs + windowMs) / 1000),
      message: "",
    };
  } catch (e) {
    console.warn("[rate-limit] unavailable — failing open:", e instanceof Error ? e.message : String(e));
    return {
      ok: true,
      remaining: RATE_LIMIT_PER_MIN - 1,
      reset: Math.floor((nowMs + windowMs) / 1000),
      message: "",
    };
  }
}

export function rateLimitResponse(
  ok: boolean,
  remaining: number,
  reset: number,
  message: string,
): Response | null {
  if (!ok) {
    return new Response(
      JSON.stringify({ error: "rate_limited", message }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "X-RateLimit-Limit": RATE_LIMIT_PER_MIN.toString(),
          "X-RateLimit-Remaining": remaining.toString(),
          "X-RateLimit-Reset": reset.toString(),
          "Retry-After": "60",
        },
      },
    );
  }
  return null;
}
