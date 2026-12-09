import { randomUUID } from "node:crypto";
import { adminMutateDb, adminReadDb } from "@/lib/app-db.server";
import { isApprovedAdminEmail } from "@/lib/admin-session.server";

export type PermCtx = { userId: string | null; isSuperAdmin: boolean; email?: string | null };

/** Check whether the given user is allowed to perform `key`. Admin bypasses everything. */
export async function isAllowed(key: string, ctx: PermCtx): Promise<boolean> {
  if (ctx.isSuperAdmin) return true;
  const row = adminReadDb((db) => (db.ai_permissions ?? []).find((p) => p.key === key));
  return !!row?.enabled;
}

/** Resolve admin status from the locked admin allow-list. */
export async function resolveSuperAdmin(
  userId: string,
  userEmail?: string | null,
): Promise<{ isSuperAdmin: boolean; email: string | null }> {
  if (isApprovedAdminEmail(userEmail)) {
    return { isSuperAdmin: true, email: userEmail ?? null };
  }

  const found = adminReadDb((db) => {
    const admin = (db.admin_access ?? []).find((a) => a.user_id === userId);
    if (admin) return { isSuperAdmin: true, email: String(admin.email ?? userEmail ?? "") || null };
    const role = (db.user_roles ?? []).find((r) => r.user_id === userId && r.role === "admin");
    if (role) return { isSuperAdmin: true, email: userEmail ?? null };
    return null;
  });
  if (found) return found;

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
        message: `Permission denied: "${permissionKey}" বন্ধ আছে। /admin/ai-permissions-এ গিয়ে চালু করুন।`,
      };
    }
    try {
      const result = await orig(args);
      try {
        adminMutateDb((db) => {
          db.ai_permission_audit = db.ai_permission_audit ?? [];
          db.ai_permission_audit.push({
            id: randomUUID(),
            actor_id: ctx.userId,
            actor_email: ctx.email ?? null,
            permission_key: permissionKey,
            action: "tool.execute",
            after_value: { args_summary: safeSummary(args), ok: result?.success !== false },
            created_at: new Date().toISOString(),
          });
        });
      } catch {
        // audit best-effort
      }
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
