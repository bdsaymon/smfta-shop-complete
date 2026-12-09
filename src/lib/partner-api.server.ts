// Server-only core for the Partner (Reseller) API Gateway.
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

export type Partner = {
  id: string;
  name: string;
  api_key: string;
  api_secret: string;
  is_enabled: boolean;
  can_read: boolean;
  can_write: boolean;
  scopes: string[] | null;
  rate_limit_per_min: number;
  webhook_url: string | null;
  wallet_balance: number;
  subscription_plan: string;
  subscription_expires_at: string | null;
};

export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "content-type, x-api-key, x-api-secret, x-signature, x-timestamp, authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

export function jsonRes(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS, ...extra },
  });
}

export function apiError(code: string, message: string, status = 400, extra?: unknown) {
  return jsonRes({ success: false, error: { code, message, details: extra ?? null } }, status);
}

export function apiOk(data: unknown, meta?: unknown) {
  return jsonRes({ success: true, data, meta: meta ?? null });
}

export function preflight() {
  return new Response(null, { status: 204, headers: CORS });
}

export function newApiKey() {
  return `msfta_live_${randomBytes(18).toString("hex")}`;
}

export function newApiSecret() {
  return `sk_${randomBytes(24).toString("hex")}`;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function adminClient() {
  const { createAppDbAdminClient } = await import("@/lib/app-db.server");
  return createAppDbAdminClient();
}

export type AuthResult =
  | { ok: true; partner: Partner; admin: Awaited<ReturnType<typeof adminClient>> }
  | { ok: false; response: Response };

function clientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ||
    "unknown"
  );
}

/**
 * Authenticates a partner request.
 * Accepts `x-api-key` + `x-api-secret`, or `x-api-key` + HMAC `x-signature`
 * (sha256 of `timestamp.body` with the partner secret) plus `x-timestamp`.
 */
export async function authenticatePartner(
  request: Request,
  opts: { scope: string; write?: boolean; rawBody?: string },
): Promise<AuthResult> {
  const admin = await adminClient();
  const apiKey = (request.headers.get("x-api-key") ?? "").trim();
  if (!apiKey) {
    return {
      ok: false,
      response: apiError("missing_api_key", "x-api-key header is required", 401),
    };
  }

  const { data: partner } = await admin
    .from("partners")
    .select(
      "id,name,api_key,api_secret,is_enabled,can_read,can_write,scopes,rate_limit_per_min,webhook_url,wallet_balance,subscription_plan,subscription_expires_at",
    )
    .eq("api_key", apiKey)
    .maybeSingle();

  if (!partner) {
    return { ok: false, response: apiError("invalid_api_key", "Unknown API key", 401) };
  }
  const p = partner as unknown as Partner;

  const secret = (request.headers.get("x-api-secret") ?? "").trim();
  const signature = (request.headers.get("x-signature") ?? "").trim();
  let authed = false;
  if (secret) {
    authed = safeEqual(secret, p.api_secret);
  } else if (signature) {
    const ts = (request.headers.get("x-timestamp") ?? "").trim();
    const drift = Math.abs(Date.now() - Number(ts));
    if (!ts || Number.isNaN(drift) || drift > 5 * 60 * 1000) {
      return {
        ok: false,
        response: apiError("stale_signature", "x-timestamp missing or expired", 401),
      };
    }
    const expected = createHmac("sha256", p.api_secret)
      .update(`${ts}.${opts.rawBody ?? ""}`)
      .digest("hex");
    authed = safeEqual(signature.toLowerCase(), expected);
  }
  if (!authed) {
    return {
      ok: false,
      response: apiError("invalid_credentials", "Provide a valid x-api-secret or x-signature", 401),
    };
  }

  if (!p.is_enabled) {
    return {
      ok: false,
      response: apiError("partner_disabled", "This partner account is disabled", 403),
    };
  }
  if (p.subscription_expires_at && new Date(p.subscription_expires_at) < new Date()) {
    return {
      ok: false,
      response: apiError("subscription_expired", "Your API subscription has expired", 402),
    };
  }
  const scopes = Array.isArray(p.scopes) ? p.scopes : [];
  if (scopes.length && !scopes.includes(opts.scope)) {
    return {
      ok: false,
      response: apiError("scope_denied", `Scope '${opts.scope}' is not enabled`, 403),
    };
  }
  if (opts.write ? !p.can_write : !p.can_read) {
    return {
      ok: false,
      response: apiError(
        "permission_denied",
        opts.write ? "Write access is disabled for this partner" : "Read access is disabled",
        403,
      ),
    };
  }

  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await admin
    .from("partner_api_logs")
    .select("id", { count: "exact", head: true })
    .eq("partner_id", p.id)
    .gte("created_at", since);
  if ((count ?? 0) >= (p.rate_limit_per_min || 60)) {
    return {
      ok: false,
      response: apiError("rate_limited", `Rate limit of ${p.rate_limit_per_min}/min exceeded`, 429),
    };
  }

  return { ok: true, partner: p, admin };
}

/** Writes an access-log row and rolls up partner health counters. */
export async function logApiRequest(args: {
  partnerId: string | null;
  apiKey?: string | null;
  request: Request;
  path: string;
  status: number;
  startedAt: number;
  error?: string | null;
}) {
  try {
    const admin = await adminClient();
    const ms = Math.max(0, Date.now() - args.startedAt);
    await admin.from("partner_api_logs").insert({
      partner_id: args.partnerId,
      api_key_prefix: args.apiKey ? args.apiKey.slice(0, 16) : null,
      method: args.request.method,
      path: args.path,
      status_code: args.status,
      response_ms: ms,
      ip: clientIp(args.request),
      error: args.error ?? null,
    } as never);
    if (!args.partnerId) return;
    const { data: cur } = await admin
      .from("partners")
      .select("request_count,error_count,avg_response_ms")
      .eq("id", args.partnerId)
      .maybeSingle();
    const row = (cur ?? {}) as Record<string, unknown>;
    const reqs = Number(row.request_count ?? 0) + 1;
    const errs = Number(row.error_count ?? 0) + (args.status >= 400 ? 1 : 0);
    const avgPrev = Number(row.avg_response_ms ?? 0);
    const avg = Math.round(((avgPrev * (reqs - 1) + ms) / reqs) * 100) / 100;
    await admin
      .from("partners")
      .update({
        request_count: reqs,
        error_count: errs,
        avg_response_ms: avg,
        last_request_at: new Date().toISOString(),
        ...(args.error ? { last_error: args.error, last_error_at: new Date().toISOString() } : {}),
      } as never)
      .eq("id", args.partnerId);
  } catch (e) {
    console.error("[partner-api] log failed", e);
  }
}

/** Queues a webhook delivery and attempts it immediately. */
export async function dispatchWebhook(args: {
  partnerId: string;
  orderId?: string | null;
  event: string;
  payload: Record<string, unknown>;
}) {
  const admin = await adminClient();
  const { data: partner } = await admin
    .from("partners")
    .select("webhook_url,api_secret")
    .eq("id", args.partnerId)
    .maybeSingle();
  const p = (partner ?? {}) as Record<string, unknown>;
  const url = String(p.webhook_url ?? "").trim();
  if (!url) return { skipped: true as const };

  const { data: row } = await admin
    .from("partner_webhook_deliveries")
    .insert({
      partner_id: args.partnerId,
      order_id: args.orderId ?? null,
      event: args.event,
      url,
      payload: args.payload,
      status: "pending",
    } as never)
    .select("id")
    .single();

  await attemptDelivery(String((row as Record<string, unknown>)?.id), String(p.api_secret ?? ""));
  return { queued: true as const };
}

/** Sends (or retries) one queued webhook with exponential backoff. */
export async function attemptDelivery(deliveryId: string, secretHint?: string) {
  const admin = await adminClient();
  const { data: d } = await admin
    .from("partner_webhook_deliveries")
    .select("id,partner_id,event,url,payload,attempts")
    .eq("id", deliveryId)
    .maybeSingle();
  if (!d) return;
  const row = d as Record<string, unknown>;

  let secret = secretHint;
  if (!secret) {
    const { data: p } = await admin
      .from("partners")
      .select("api_secret")
      .eq("id", String(row.partner_id))
      .maybeSingle();
    secret = String((p as Record<string, unknown> | null)?.api_secret ?? "");
  }

  const body = JSON.stringify({
    event: row.event,
    data: row.payload,
    sent_at: new Date().toISOString(),
  });
  const ts = String(Date.now());
  const signature = createHmac("sha256", secret ?? "")
    .update(`${ts}.${body}`)
    .digest("hex");
  const attempts = Number(row.attempts ?? 0) + 1;

  try {
    const res = await fetch(String(row.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-msfta-event": String(row.event),
        "x-msfta-timestamp": ts,
        "x-msfta-signature": signature,
      },
      body,
    });
    if (res.ok) {
      await admin
        .from("partner_webhook_deliveries")
        .update({
          status: "delivered",
          attempts,
          response_code: res.status,
          delivered_at: new Date().toISOString(),
          next_retry_at: null,
          last_error: null,
        } as never)
        .eq("id", String(row.id));
      return;
    }
    throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  } catch (e) {
    const failed = attempts >= 6;
    const backoffMin = Math.min(60, 2 ** attempts);
    await admin
      .from("partner_webhook_deliveries")
      .update({
        status: failed ? "failed" : "pending",
        attempts,
        last_error: String((e as Error).message ?? e).slice(0, 500),
        next_retry_at: failed ? null : new Date(Date.now() + backoffMin * 60_000).toISOString(),
      } as never)
      .eq("id", String(row.id));
  }
}

/** Retries every due webhook. Called by the public retry endpoint. */
export async function retryDueWebhooks(limit = 25) {
  const admin = await adminClient();
  const { data } = await admin
    .from("partner_webhook_deliveries")
    .select("id")
    .eq("status", "pending")
    .lte("next_retry_at", new Date().toISOString())
    .order("next_retry_at", { ascending: true })
    .limit(limit);
  for (const row of data ?? []) {
    await attemptDelivery(String((row as Record<string, unknown>).id));
  }
  return { retried: (data ?? []).length };
}