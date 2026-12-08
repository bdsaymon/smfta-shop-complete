import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

const roleSchema = z.enum(["customer", "admin", "moderator", "viewer"]);

export const createAdminUser = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator(
    z.object({
      name: z.string().trim().min(1).max(80),
      email: z.string().trim().toLowerCase().email().max(320),
      password: z.string().min(6).max(128),
      role: roleSchema,
    }),
  )
  .handler(async ({ data }) => {
    const { authSignUp, executeDbQuery } = await import("@/lib/app-db.server");
    const res = authSignUp({
      email: data.email,
      password: data.password,
      name: data.name,
      role: data.role === "admin" ? "admin" : "customer",
    });
    if (!res.ok || !res.user) {
      throw new Error(res.error || "ইউজার তৈরি হয়নি — আবার চেষ্টা করুন।");
    }
    if (data.role === "moderator" || data.role === "viewer") {
      executeDbQuery(
        {
          table: "user_roles",
          action: "insert",
          payload: { user_id: res.user.id, role: data.role },
        },
        { authenticated: true, isAdmin: true, userId: res.user.id, email: res.user.email },
      );
    }
    return { id: res.user.id, email: data.email, role: data.role };
  });

export const setAdminRole = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator(
    z.object({
      userId: z.string().min(1),
      email: z.string().trim().toLowerCase().email().max(320),
      grant: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = {
      authenticated: true,
      isAdmin: true,
      userId: context.userId,
      email: context.email,
    };

    if (data.grant) {
      executeDbQuery(
        {
          table: "admin_access",
          action: "upsert",
          onConflict: "user_id",
          payload: { user_id: data.userId, email: data.email, note: "Granted from Admin → Roles" },
        },
        actor,
      );
      executeDbQuery(
        {
          table: "user_roles",
          action: "upsert",
          onConflict: "user_id",
          payload: { user_id: data.userId, role: "admin" },
        },
        actor,
      );
    } else {
      executeDbQuery(
        {
          table: "user_roles",
          action: "delete",
          filters: [
            { op: "eq", col: "user_id", val: data.userId },
            { op: "eq", col: "role", val: "admin" },
          ],
        },
        actor,
      );
      executeDbQuery(
        {
          table: "admin_access",
          action: "delete",
          filters: [{ op: "eq", col: "user_id", val: data.userId }],
        },
        actor,
      );
    }
    return { ok: true, granted: data.grant };
  });
