// Server-only helpers for Admin AI authentication, confirmation gates,
// post-write verification, and audit logging on the live local app-db.
import { randomUUID } from "node:crypto";
import { getTableRows, saveStoreNow } from "@/lib/app-db.server";
import { parseSessionCookie, verifyAnyBearerToken } from "@/lib/admin-session.server";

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

function recordAttempt(
  identifier: string,
  ok: boolean,
  reason: string | null,
  actorId: string | null,
) {
  try {
    const rows = getTableRows("admin_mode_attempts");
    rows.unshift({
      id: randomUUID(),
      identifier,
      ok,
      reason,
      actor_id: actorId,
      created_at: new Date().toISOString(),
    });
    if (rows.length > 500) rows.length = 500;
    saveStoreNow();
  } catch {
    /* auditing must never break the request */
  }
}

function lockedOut(identifier: string): boolean {
  const sinceMs = Date.now() - LOCKOUT_MIN * 60_000;
  const rows = getTableRows("admin_mode_attempts")
    .filter((r) => r.identifier === identifier && new Date(r.created_at).getTime() >= sinceMs)
    .slice(0, 50);
  const windowStart = Date.now() - ATTEMPT_WINDOW_MIN * 60_000;
  const recentFails = rows.filter(
    (r) => !r.ok && new Date(r.created_at).getTime() >= windowStart,
  );
  if (recentFails.length >= MAX_FAILED_ATTEMPTS) {
    const lastSuccessAfter = rows.some(
      (r) =>
        r.ok && new Date(r.created_at).getTime() > new Date(recentFails[0]!.created_at).getTime(),
    );
    if (!lastSuccessAfter) return true;
  }
  return false;
}

/** Verify that the caller holds a valid admin Bearer token or admin session cookie. */
export async function authenticateAdminRequest(request: Request): Promise<AdminAuthResult> {
  const auth = request.headers.get("authorization") ?? "";
  let token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) {
    token = parseSessionCookie(request.headers.get("cookie")) ?? "";
  }
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const identifier = `${ip}:${token ? token.slice(0, 12) : "anon"}`;

  if (lockedOut(identifier)) {
    return {
      ok: false,
      status: 429,
      message: `Too many failed Admin mode attempts. Try again in ${LOCKOUT_MIN} minutes.`,
    };
  }

  if (!token) {
    recordAttempt(identifier, false, "missing_token", null);
    return { ok: false, status: 401, message: "Admin session required." };
  }

  const verified = verifyAnyBearerToken(token);
  if (verified.valid && verified.isAdmin && verified.userId) {
    recordAttempt(identifier, true, null, verified.userId);
    return {
      ok: true,
      identity: {
        userId: verified.userId,
        email: verified.email ?? null,
        isSuperAdmin: true,
      },
    };
  }

  recordAttempt(identifier, false, "invalid_or_not_admin", verified.userId ?? null);
  return {
    ok: false,
    status: verified.valid ? 403 : 401,
    message: verified.valid
      ? "This account is not an approved admin."
      : "Admin session invalid or expired.",
  };
}

/** Important, risky, or hard-to-reverse tools — MUST require explicit Admin confirmation first. */
export const DESTRUCTIVE_TOOLS = new Set([
  "delete_any_row",
  "update_any_row",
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
  "match_prices_from_reference_site",
  "verify_payment_sms",
  "add_admin_provider",
  "delete_admin_provider",
  "update_setting",
  "update_branding",
  "db_full_access",
  "manage_store_items",
  "manage_wallet_and_tickets",
  "manage_ai_permissions",
]);

const CONFIRM_RE =
  /^\s*(yes|y|confirm|confirmed|apply|proceed|do it|go ahead|ok|okay|হ্যাঁ|হ্যা|নিশ্চিত|করো|করুন|এগিয়ে যাও)(?=$|[\s.,!?—-])/i;

export function isConfirmation(text: string) {
  return CONFIRM_RE.test(String(text ?? "").trim());
}

function summarize(name: string, args: unknown) {
  let detail = "";
  try {
    // Redact api_key before writing to audit log
    const safe =
      args && typeof args === "object"
        ? Object.fromEntries(
            Object.entries(args as Record<string, unknown>).map(([k, v]) =>
              /api_key|secret|token|password/i.test(k) ? [k, "***REDACTED***"] : [k, v],
            ),
          )
        : args;
    detail = JSON.stringify(safe ?? {});
  } catch {
    detail = "";
  }
  if (detail.length > 400) detail = `${detail.slice(0, 400)}…`;
  return `${name}${detail && detail !== "{}" ? ` ${detail}` : ""}`;
}

async function verifyChange(name: string, args: any) {
  try {
    if (name === "update_setting" && args?.key) {
      const row = getTableRows("app_config").find((r) => r.key === args.key);
      if (!row) return { verified: false, verification: { reason: "key not found after write" } };
      const scalar =
        row.value && typeof row.value === "object" && "value" in row.value
          ? row.value.value
          : row.value;
      return {
        verified: String(scalar) === String(args.value),
        verification: { key: args.key, live_value: scalar },
      };
    }
    if (name === "update_product" && (args?.id || args?.name_match)) {
      const rows = getTableRows("products");
      const data = args.id
        ? rows.find((p) => p.id === args.id)
        : rows.find((p) =>
            String(p.name ?? "").toLowerCase().includes(String(args.name_match ?? "").toLowerCase()),
          );
      if (!data) return { verified: false, verification: { reason: "product not found" } };
      return {
        verified: true,
        verification: { id: data.id, name: data.name, price: data.price, status: data.status },
      };
    }
    if (name === "update_order_status" && args?.id) {
      const data = getTableRows("orders").find((o) => o.id === args.id);
      return {
        verified: !!data && (!args.status || data.status === args.status),
        verification: data ? { id: data.id, status: data.status } : null,
      };
    }
  } catch (e: any) {
    return { verified: false, verification: { error: e?.message ?? String(e) } };
  }
  return { verified: null as boolean | null, verification: null };
}

const READ_ONLY = /^(list_|get_|read_|query_|recent_|scan_|test_)/;

export function wrapAdminAssistantTools(
  tools: Record<string, any>,
  ctx: { identity: AdminIdentity; confirmed: boolean; fullAccess?: boolean },
) {
  const out: Record<string, any> = {};
  for (const [name, def] of Object.entries(tools)) {
    if (typeof def?.execute !== "function") {
      out[name] = def;
      continue;
    }
    const orig = def.execute.bind(def);
    const destructive = DESTRUCTIVE_TOOLS.has(name);
    const isReadAction = (args: any) => {
      if (READ_ONLY.test(name)) return true;
      const act = String(args?.action ?? "").toLowerCase();
      return act === "list" || act === "select" || act === "list_tables" || act === "list_topups" || act === "list_tickets";
    };
    out[name] = {
      ...def,
      execute: async (args: any, options: any) => {
        const summary = summarize(name, args);
        const bypassConfirm = Boolean(ctx.fullAccess && ctx.identity.isSuperAdmin) || isReadAction(args);

        if (destructive && !ctx.confirmed && !bypassConfirm) {
          logAudit({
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
              'এই কাজটি গুরুত্বপূর্ণ বা ঝুঁকিপূর্ণ। অনুগ্রহ করে অ্যাডমিনকে সংক্ষেপে জানান কী পরিবর্তন হবে এবং "হ্যাঁ" বা "confirm" লিখে নিশ্চিত করতে বলুন। নিশ্চিত না করা পর্যন্ত এই অ্যাকশন চালানো হবে না।',
            planned: { tool: name },
          };
        }

        try {
          const result = await orig(args, options);
          const success = result?.success !== false;
          const { verified, verification } =
            success && !READ_ONLY.test(name)
              ? await verifyChange(name, args)
              : { verified: null, verification: null };
          if (!READ_ONLY.test(name)) {
            logAudit({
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
          logAudit({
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

function logAudit(entry: {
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
    const rows = getTableRows("admin_assistant_audit");
    rows.unshift({
      id: randomUUID(),
      actor_id: entry.identity.userId,
      actor_email: entry.identity.email,
      tool_name: entry.tool_name,
      summary: entry.summary,
      destructive: entry.destructive,
      confirmed: entry.confirmed,
      success: entry.success,
      verified: entry.verified ?? null,
      verification: entry.verification ?? null,
      error: entry.error ?? null,
      created_at: new Date().toISOString(),
    });
    if (rows.length > 500) rows.length = 500;
    saveStoreNow();
  } catch {
    /* never break chat on audit failure */
  }
}
