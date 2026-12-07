import { tool as aiTool } from "ai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type PermCtx = { userId: string | null; isSuperAdmin: boolean; email?: string | null };

/** Check whether the given user is allowed to perform `key`. Super admin bypasses everything. */
export async function isAllowed(key: string, ctx: PermCtx): Promise<boolean> {
  if (ctx.isSuperAdmin) return true;
  const { data } = await supabaseAdmin
    .from("ai_permissions")
    .select("enabled")
    .eq("key", key)
    .maybeSingle();
  return !!data?.enabled;
}

/** Resolve super-admin status from the locked admin allow-list. */
export async function resolveSuperAdmin(
  userId: string,
): Promise<{ isSuperAdmin: boolean; email: string | null }> {
  const { data: admin } = await supabaseAdmin
    .from("admin_access")
    .select("email")
    .eq("user_id", userId)
    .maybeSingle();
  if (admin) return { isSuperAdmin: true, email: admin.email ?? null };

  const { data: superAdmin } = await supabaseAdmin
    .from("super_admins")
    .select("identifier")
    .eq("identifier", userId)
    .maybeSingle();
  if (superAdmin) return { isSuperAdmin: true, email: superAdmin.identifier ?? null };

  return { isSuperAdmin: false, email: null };
}

/**
 * Wrap an AI SDK tool with a permission check. When denied, the tool returns a
 * structured `permission_denied` response — never silently executes.
 */
export function guardedTool<T extends { execute: (args: any) => Promise<any> }>(
  permissionKey: string,
  ctx: PermCtx,
  def: T,
): T {
  const orig = def.execute.bind(def);
  const wrapped = async (args: any) => {
    const allowed = await isAllowed(permissionKey, ctx);
    if (!allowed) {
      return {
        success: false,
        permission_denied: true,
        permission_key: permissionKey,
        message: `Permission denied: "${permissionKey}" বন্ধ আছে। /ai-permissions-এ গিয়ে চালু করুন।`,
      };
    }
    try {
      const result = await orig(args);
      // fire-and-forget audit
      supabaseAdmin
        .from("ai_permission_audit")
        .insert({
          actor_id: ctx.userId,
          actor_email: ctx.email ?? null,
          permission_key: permissionKey,
          action: "tool.execute",
          after_value: { args_summary: safeSummary(args), ok: result?.success !== false },
        })
        .then(
          () => {},
          () => {},
        );
      return result;
    } catch (e: any) {
      return { success: false, message: e?.message ?? String(e) };
    }
  };
  return { ...def, execute: wrapped };
}

function safeSummary(args: any) {
  try {
    const s = JSON.stringify(args);
    return s.length > 500 ? s.slice(0, 500) + "…" : JSON.parse(s);
  } catch {
    return null;
  }
}
