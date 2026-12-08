// Server-only helpers for "Admin mode" inside the public storefront assistant.
// Admin identity is proven exactly like /admin does it: a Supabase bearer token
// plus a row in public.admin_access or public.super_admins.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Lockout policy for repeated failed attempts to enter Admin mode. */
const ATTEMPT_WINDOW_MIN = 10;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MIN = 15;

export type AdminIdentity = {
  userId: string;
  email: string | null;
  isSuperAdmin: boolean;
};

export type AdminAuthResult =
  | { ok: true; identity: AdminIdentity }
  | { ok: false; status: number; message: string };

async function recordAttempt(
  identifier: string,
  ok: boolean,
  reason: string | null,
  actorId: string | null,
) {
  try {
    await supabaseAdmin
      .from("admin_mode_attempts")
      .insert({ identifier, ok, reason, actor_id: actorId });
  } catch {
    /* auditing must never break the request */
  }
}

async function lockedOut(identifier: string) {
  const since = new Date(Date.now() - LOCKOUT_MIN * 60_000).toISOString();
  const { data } = await supabaseAdmin
    .from("admin_mode_attempts")
    .select("created_at,ok")
    .eq("identifier", identifier)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = Array.isArray(data) ? data : [];
  const windowStart = Date.now() - ATTEMPT_WINDOW_MIN * 60_000;
  const recentFails = rows.filter(
    (r: any) => !r.ok && new Date(r.created_at).getTime() >= windowStart,
  );
  if (recentFails.length >= MAX_FAILED_ATTEMPTS) {
    const lastSuccessAfter = rows.some(
      (r: any) =>
        r.ok && new Date(r.created_at).getTime() > new Date(recentFails[0].created_at).getTime(),
    );
    if (!lastSuccessAfter) return true;
  }
  return false;
}

/**
 * Verify that the caller is an approved admin. Rate-limits repeated failures per
 * caller fingerprint (IP + token prefix) so the public widget cannot be used to
 * brute-force Admin mode.
 */
export async function authenticateAdminRequest(request: Request): Promise<AdminAuthResult> {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const identifier = `${ip}:${token ? token.slice(0, 12) : "anon"}`;

  if (await lockedOut(identifier)) {
    return {
      ok: false,
      status: 429,
      message: `Too many failed Admin mode attempts. Try again in ${LOCKOUT_MIN} minutes.`,
    };
  }

  if (!token) {
    await recordAttempt(identifier, false, "missing_token", null);
    return { ok: false, status: 401, message: "Admin session required." };
  }

  const { verifyAdminBearerToken, isApprovedAdminEmail } = await import(
    "@/lib/admin-session.server"
  );
  const bearerSession = verifyAdminBearerToken(token);
  if (bearerSession.valid && bearerSession.userId) {
    await recordAttempt(identifier, true, null, bearerSession.userId);
    return {
      ok: true,
      identity: {
        userId: bearerSession.userId,
        email: bearerSession.email ?? null,
        isSuperAdmin: true,
      },
    };
  }

  const { createClient } = await import("@supabase/supabase-js");
  const authClient = createClient(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"]!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: userData, error } = await authClient.auth.getUser(token);
  if (error || !userData?.user) {
    await recordAttempt(identifier, false, "invalid_session", null);
    return { ok: false, status: 401, message: "Admin session invalid or expired." };
  }

  const user = userData.user;
  const email = (user.email ?? "").trim().toLowerCase() || null;
  const { data: access } = await supabaseAdmin
    .from("admin_access")
    .select("user_id,email")
    .eq("user_id", user.id)
    .maybeSingle();
  const isSuperAdmin = !!access || isApprovedAdminEmail(email);
  if (!isSuperAdmin) {
    await recordAttempt(identifier, false, "not_admin", user.id);
    return { ok: false, status: 403, message: "This account is not an approved admin." };
  }

  await recordAttempt(identifier, true, null, user.id);
  return { ok: true, identity: { userId: user.id, email, isSuperAdmin } };
}

/** Tools whose effects are destructive or hard to reverse — confirmation first. */
const DESTRUCTIVE_TOOLS = new Set([
  "delete_any_row",
  "bulk_import",
  "delete_product",
  "delete_category",
  "delete_offer",
  "delete_slider",
  "delete_notice",
  "delete_order",
  "ban_user",
  "grant_role",
  "revoke_role",
  "set_user_balance",
  "adjust_user_balance",
  "remove_shard",
  "add_shard",
  "set_primary_shard",
  "bulk_create_products",
  "update_any_row",
  "match_prices_from_reference_site",
  "verify_payment_sms",
]);

const CONFIRM_RE =
  /^\s*(yes|y|confirm|confirmed|apply|proceed|do it|go ahead|ok|okay|হ্যাঁ|হ্যা|নিশ্চিত|করো|করুন|এগিয়ে যাও)\b/i;

/** True when the admin's latest message is an explicit confirmation. */
export function isConfirmation(text: string) {
  return CONFIRM_RE.test(String(text ?? "").trim());
}

function summarize(name: string, args: unknown) {
  let detail = "";
  try {
    detail = JSON.stringify(args ?? {});
  } catch {
    detail = "";
  }
  if (detail.length > 400) detail = `${detail.slice(0, 400)}…`;
  return `${name}${detail && detail !== "{}" ? ` ${detail}` : ""}`;
}

/** Re-read what was just written so success can be *verified*, not assumed. */
async function verifyChange(name: string, args: any) {
  try {
    if (name === "update_setting" && args?.key) {
      const { data } = await supabaseAdmin
        .from("app_config")
        .select("key,value,is_public,updated_at")
        .eq("key", args.key)
        .maybeSingle();
      if (!data) return { verified: false, verification: { reason: "key not found after write" } };
      const stored = (data as any).value;
      const scalar =
        stored && typeof stored === "object" && "value" in stored ? stored.value : stored;
      const expected =
        args.value && typeof args.value === "object" && "value" in args.value
          ? args.value.value
          : args.value;
      return {
        verified: String(scalar) === String(expected),
        verification: { key: args.key, live_value: scalar, expected },
      };
    }
    if (name === "update_branding") {
      const keys = Object.keys(args ?? {});
      const { data } = await supabaseAdmin
        .from("app_config")
        .select("key,value")
        .in("key", keys.length ? keys : ["site_name"]);
      return { verified: Array.isArray(data) && data.length > 0, verification: { rows: data } };
    }
    if (name === "update_product" && (args?.id || args?.name_match)) {
      // Customer-facing prices live in `packages` (duration variants), so verify THOSE.
      let query = supabaseAdmin
        .from("products")
        .select("id,name,status,price,packages,external_url,image");
      query = args.id
        ? query.eq("id", args.id)
        : query.ilike("name", `%${String(args.name_match)}%`);
      const { data: rows } = await query.limit(1);
      const data = rows?.[0];
      if (!data) return { verified: false, verification: { reason: "product not found" } };
      const live = Array.isArray(data.packages) ? data.packages : [];
      const livePrices = live.map((p: any) => ({
        label: p?.label || "default",
        price: Number(p?.price ?? 0),
      }));
      const set = args?.set ?? {};
      const wanted: Array<{ label: string; price: number }> = Array.isArray(set.packages)
        ? set.packages
        : Array.isArray(set.variant_prices)
          ? set.variant_prices
          : [];
      const key = (s: string) => String(s ?? "").trim().toLowerCase();
      let verified = true;
      if (wanted.length) {
        verified = wanted.every((w) =>
          livePrices.some(
            (l) => key(l.label) === key(w.label) && Math.abs(l.price - Number(w.price)) < 1,
          ),
        );
      } else if (Number.isFinite(set.price) && live.length > 1) {
        // A single top-level price cannot represent multiple variant prices.
        verified = false;
      }
      return {
        verified,
        verification: {
          id: data.id,
          name: data.name,
          status: data.status,
          live_variant_prices: livePrices,
          legacy_top_level_price: Number(data.price ?? 0),
          note: live.length
            ? "live_variant_prices are what customers see and pay."
            : "product has no duration variants; top-level price is used.",
        },
      };
    }
    if (name === "update_order_status" && args?.id) {
      const { data } = await supabaseAdmin
        .from("orders")
        .select("id,status")
        .eq("id", args.id)
        .maybeSingle();
      return {
        verified: !!data && (!args.status || data.status === args.status),
        verification: data,
      };
    }
  } catch (e: any) {
    return { verified: false, verification: { error: e?.message ?? String(e) } };
  }
  return { verified: null as boolean | null, verification: null };
}

const READ_ONLY = /^(list_|get_|read_|query_|recent_)/;

/**
 * Wrap admin tools for this entry point: confirmation gate for destructive
 * actions, persistent audit log, and post-write verification.
 */
export function wrapAdminAssistantTools(
  tools: Record<string, any>,
  ctx: { identity: AdminIdentity; confirmed: boolean },
) {
  const out: Record<string, any> = {};
  for (const [name, def] of Object.entries(tools)) {
    if (typeof def?.execute !== "function") {
      out[name] = def;
      continue;
    }
    const orig = def.execute.bind(def);
    const destructive = DESTRUCTIVE_TOOLS.has(name);
    out[name] = {
      ...def,
      execute: async (args: any, options: any) => {
        const summary = summarize(name, args);

        if (destructive && !ctx.confirmed) {
          await logAudit({
            identity: ctx.identity,
            tool_name: name,
            summary,
            args,
            destructive: true,
            confirmed: false,
            success: false,
            error: "awaiting_confirmation",
          });
          return {
            success: false,
            needs_confirmation: true,
            message:
              "This change is destructive or hard to reverse. Show the admin a plain-language summary of exactly what will happen and ask them to reply \"yes\" or \"confirm\". Do not retry this tool until they confirm.",
            planned: { tool: name, args },
          };
        }

        try {
          const result = await orig(args, options);
          const success = result?.success !== false;
          const { verified, verification } =
            success && !READ_ONLY.test(name) ? await verifyChange(name, args) : {
              verified: null,
              verification: null,
            };
          if (!READ_ONLY.test(name)) {
            await logAudit({
              identity: ctx.identity,
              tool_name: name,
              summary,
              args,
              destructive,
              confirmed: ctx.confirmed,
              success,
              verified,
              verification,
              error: success ? null : String(result?.message ?? "failed"),
            });
          }
          if (verified === null) return result;
          return { ...result, verified, verification };
        } catch (e: any) {
          await logAudit({
            identity: ctx.identity,
            tool_name: name,
            summary,
            args,
            destructive,
            confirmed: ctx.confirmed,
            success: false,
            error: e?.message ?? String(e),
          });
          return { success: false, message: e?.message ?? String(e) };
        }
      },
    };
  }
  return out;
}

async function logAudit(entry: {
  identity: AdminIdentity;
  tool_name: string;
  summary: string;
  args: unknown;
  destructive: boolean;
  confirmed: boolean;
  success: boolean;
  verified?: boolean | null;
  verification?: unknown;
  error?: string | null;
}) {
  try {
    let args: unknown = {};
    try {
      args = JSON.parse(JSON.stringify(entry.args ?? {}));
    } catch {
      args = {};
    }
    await supabaseAdmin.from("admin_assistant_audit").insert({
      actor_id: entry.identity.userId,
      actor_email: entry.identity.email,
      tool_name: entry.tool_name,
      summary: entry.summary,
      args: args as never,
      destructive: entry.destructive,
      confirmed: entry.confirmed,
      success: entry.success,
      verified: entry.verified ?? null,
      verification: (entry.verification ?? null) as never,
      error: entry.error ?? null,
    });
  } catch {
    /* never break the chat because auditing failed */
  }
}
