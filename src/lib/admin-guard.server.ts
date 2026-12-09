import { createAppDbAdminClient } from "@/lib/app-db.server";
import { isApprovedAdminEmail } from "@/lib/admin-session.server";

export type AdminContext = {
  supabase?: { from: (t: string) => any };
  userId: string;
  claims?: Record<string, unknown>;
};

/**
 * Verifies standard Admin access (Super Admin tier removed).
 * Recognizes approved admin email, `admin_access` table, or `user_roles` ('admin').
 */
export async function assertSuperAdmin(ctx: AdminContext): Promise<void> {
  const email = (ctx.claims?.email as string | undefined) ?? undefined;
  if (isApprovedAdminEmail(email)) return;

  const supabase = ctx.supabase ?? createAppDbAdminClient();

  const { data: access } = await supabase
    .from("admin_access")
    .select("user_id")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (access) return;

  const { data: roleRow } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (roleRow) return;

  throw new Error("Forbidden: admin access required");
}
