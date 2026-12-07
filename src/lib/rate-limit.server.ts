import { supabaseAdmin } from "@/integrations/supabase/client.server";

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
  const windowMs = RATE_LIMIT_PER_MIN * 60_000;
  const windowStart = new Date(Date.now() - windowMs).toISOString();

  try {
    const { data, error } = await supabaseAdmin
      .from("rate_limit_logs" as never)
      .select("id, created_at")
      .eq("identifier", identifier)
      .gte("created_at", windowStart)
      .order("created_at", { ascending: false })
      .limit(100)
      // v9.2 — a dead Supabase must fail open in 5s, not hang the
      // assistant request forever (the route's honest 503 never fires
      // while this await is stuck). Matches the 5s ceiling elsewhere.
      .abortSignal(AbortSignal.timeout(5000));

    if (error) {
      console.warn("[rate-limit] rate_limit_logs query failed — failing open:", error.message);
      return {
        ok: true,
        remaining: RATE_LIMIT_PER_MIN - 1,
        reset: Math.floor(Date.now() / 1000) + RATE_LIMIT_PER_MIN,
        message: "",
      };
    }
    const rows = (Array.isArray(data) ? data : []) as Array<{
      id: string;
      created_at: string;
    }>;

    const recentCount = rows.filter(
      (r) => new Date(r.created_at).getTime() > Date.now() - windowMs,
    ).length;

    if (recentCount >= RATE_LIMIT_PER_MIN) {
      const oldest = rows[rows.length - 1];
      const resetTime = new Date(
        new Date(oldest?.created_at || Date.now()).getTime() + windowMs,
      ).getTime();
      return {
        ok: false,
        remaining: 0,
        reset: Math.floor(resetTime / 1000),
        message: `Rate limited: ${RATE_LIMIT_PER_MIN} messages per minute. Try again in less than a minute.`,
      };
    }

    await supabaseAdmin
      .from("rate_limit_logs" as never)
      .insert({
        identifier,
        created_at: new Date().toISOString(),
      } as any)
      .abortSignal(AbortSignal.timeout(5000));

    const remaining = RATE_LIMIT_PER_MIN - recentCount - 1;
    return {
      ok: true,
      remaining: Math.max(0, remaining),
      reset: Math.floor(Date.now() / 1000) + RATE_LIMIT_PER_MIN,
      message: "",
    };
   } catch (e) {
    console.warn("[rate-limit] rate_limit_logs unavailable — failing open:", e instanceof Error ? e.message : String(e));
    return {
      ok: true,
      remaining: RATE_LIMIT_PER_MIN - 1,
      reset: Math.floor(Date.now() / 1000) + RATE_LIMIT_PER_MIN,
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
