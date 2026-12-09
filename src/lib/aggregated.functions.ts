import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth, requireAppAuth } from "@/lib/app-auth-middleware";

/** Admin-only: merged view of a table from local DB (+ shards if configured). */
export const listAcrossShards = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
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
  .handler(async ({ data }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const col = data.orderColumn ?? "created_at";
    const asc = data.ascending ?? false;
    const rows = [...getTableRows(data.table)].sort((a, b) => {
      const av = String(a[col] ?? "");
      const bv = String(b[col] ?? "");
      return asc ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    return {
      rows: rows.slice(0, data.limit ?? 100),
      sources: ["primary-local"],
    };
  });

/** Current-user's own rows (orders, notifications). */
export const myRowsAcrossShards = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAuth])
  .validator((d: { table: string; limit?: number }) =>
    z
      .object({
        table: z.enum(["orders", "notifications"]),
        limit: z.number().int().positive().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const rows = getTableRows(data.table)
      .filter((r) => r.user_id === context.userId)
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
    return {
      rows: rows.slice(0, data.limit ?? 100),
      sources: ["primary-local"],
    };
  });
