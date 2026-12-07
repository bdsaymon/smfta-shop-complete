import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";

/** Admin-only: merged view of a table across every registered shard + primary. */
export const listAcrossShards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (d: { table: string; limit?: number; orderColumn?: string; ascending?: boolean }) =>
      z
        .object({
          table: z.enum([
            "orders",
            "profiles",
            "notifications",
            "products",
            "categories",
            "offers",
          ]),
          limit: z.number().int().positive().max(500).optional(),
          orderColumn: z.string().optional(),
          ascending: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { readAcrossShards } = await import("@/lib/shard-router.server");
    return readAcrossShards(data.table, {
      limit: data.limit ?? 100,
      orderBy: { column: data.orderColumn ?? "created_at", ascending: data.ascending ?? false },
    });
  });

/** Current-user's own rows across every shard (orders, notifications, etc.). */
export const myRowsAcrossShards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { table: string; limit?: number }) =>
    z
      .object({
        table: z.enum(["orders", "notifications"]),
        limit: z.number().int().positive().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { readAcrossShards } = await import("@/lib/shard-router.server");
    return readAcrossShards(data.table, {
      limit: data.limit ?? 100,
      orderBy: { column: "created_at", ascending: false },
      filters: [{ column: "user_id", op: "eq", value: context.userId }],
    });
  });
