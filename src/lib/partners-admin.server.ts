// Server-only guards and helpers for partner administration.
import { assertSuperAdmin, type AdminContext } from "@/lib/admin-guard.server";

export type AdminCtx = AdminContext;

export async function assertAdmin(ctx: AdminCtx) {
  await assertSuperAdmin(ctx);
}