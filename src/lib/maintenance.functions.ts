import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

export type MaintenanceSettings = {
  enabled: boolean;
  image_url: string;
  ends_at: string | null;
  note: string;
  updated_at: string | null;
};

const DEFAULTS: MaintenanceSettings = {
  enabled: false,
  image_url: "",
  ends_at: null,
  note: "",
  updated_at: null,
};

function normalize(row: Record<string, unknown> | null | undefined): MaintenanceSettings {
  if (!row) return { ...DEFAULTS };
  return {
    enabled: row.enabled === true,
    image_url: typeof row.image_url === "string" ? row.image_url : "",
    ends_at: typeof row.ends_at === "string" ? row.ends_at : null,
    note: typeof row.note === "string" ? row.note : "",
    updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

export const getMaintenanceSettingsServer = createServerFn({ method: "GET" }).handler(
  async (): Promise<MaintenanceSettings> => {
    try {
      const { getTableRows } = await import("@/lib/app-db.server");
      const row = getTableRows("maintenance_settings").find((r) => Number(r.id) === 1);
      return normalize(row);
    } catch {
      return { ...DEFAULTS };
    }
  },
);

export const getMaintenanceSettingsAdmin = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async (): Promise<MaintenanceSettings> => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const row = getTableRows("maintenance_settings").find((r) => Number(r.id) === 1);
    return normalize(row);
  });

const imageUrlSchema = z
  .string()
  .trim()
  .max(500, "Image URL is too long")
  .superRefine((value, ctx) => {
    if (value === "") return;
    if (value.startsWith("/")) return;
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "Image URL must be a valid https:// URL or a /path",
      });
      return;
    }
    if (parsed.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "Image URL must start with https://" });
    }
  });

const saveSchema = z.object({
  enabled: z.boolean(),
  image_url: imageUrlSchema,
  ends_at: z
    .string()
    .nullable()
    .refine(
      (v) => v === null || v === "" || !Number.isNaN(Date.parse(v)),
      "End time must be a valid date and time",
    )
    .transform((v) => (v === "" ? null : v)),
  note: z.string().trim().max(500, "Note must be 500 characters or fewer"),
});

export const saveMaintenanceSettings = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => saveSchema.parse(d))
  .handler(async ({ data, context }): Promise<MaintenanceSettings> => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const now = new Date().toISOString();
    executeDbQuery(
      {
        table: "maintenance_settings",
        action: "upsert",
        onConflict: "id",
        payload: {
          id: 1,
          enabled: data.enabled,
          image_url: data.image_url,
          ends_at: data.ends_at,
          note: data.note,
          updated_at: now,
          updated_by: context.userId ?? null,
        },
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    return {
      enabled: data.enabled,
      image_url: data.image_url,
      ends_at: data.ends_at,
      note: data.note,
      updated_at: now,
    };
  });
