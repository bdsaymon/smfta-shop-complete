import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";

/**
 * v9 — Maintenance mode (System Update) settings.
 *
 * Single row (id = 1) in `maintenance_settings` — see migration
 * 20261205173000_maintenance_settings.sql. This table (not app_config)
 * is the source of truth: the legacy `maintenance_mode` key in
 * app_config was a dead toggle nothing ever read.
 *
 * Read path (public gate): `getMaintenanceSettingsServer` — no auth,
 * 5s timeout, fail-open (any error/timeout → maintenance OFF, the
 * site stays up), same shape as the v8.1 BUG-2 branding fix. The root
 * loader awaits it in parallel with branding, so a dead Supabase
 * adds no extra SSR latency beyond the shared 5s ceiling.
 *
 * Write path (admin only): `saveMaintenanceSettings` — super-admin
 * only, zod-validated, via the service-role client (no RLS write
 * policy for anon/authenticated on this table).
 */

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

// `maintenance_settings` is not in the generated Database types
// (types.ts is generated; new tables use the `(client as any)` escape
// hatch, same as `payment_methods` in admin/add-money.tsx).
type AnyClient = {
  from: (table: string) => any;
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

const MAINTENANCE_TIMEOUT_MS = 5000;
// Fail cooldown (30s): after a failed read, don't make every SSR
// request wait 5s — same idea as the branding BUG-2 fix. Note the
// trade-off: if Supabase just recovered, the gate can lag up to 30s
// behind an admin turning maintenance ON. Fail-open stays safe either
// way (a stale OFF only delays the block, never blocks wrongly).
const FAILED_COOLDOWN_MS = 30_000;

let failedAt = 0;

async function fetchSettings(): Promise<MaintenanceSettings> {
  const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
  ensureBaselineSupabaseEnv();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as unknown as AnyClient)
    .from("maintenance_settings")
    .select("enabled,image_url,ends_at,note,updated_at")
    .eq("id", 1)
    .maybeSingle()
    .abortSignal(AbortSignal.timeout(MAINTENANCE_TIMEOUT_MS));
  if (error) throw new Error(error.message);
  return normalize(data as Record<string, unknown> | null);
}

/**
 * Public gate read — no auth. Fail-open: any failure returns
 * maintenance OFF so the shop never goes down because Supabase
 * is unreachable.
 */
export const getMaintenanceSettingsServer = createServerFn({ method: "GET" }).handler(
  async (): Promise<MaintenanceSettings> => {
    if (failedAt > 0 && Date.now() - failedAt < FAILED_COOLDOWN_MS) return { ...DEFAULTS };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "timeout" as const }), MAINTENANCE_TIMEOUT_MS);
    });
    try {
      const attempt = fetchSettings().then(
        (settings) => ({ kind: "ok" as const, settings }),
        (error: unknown) => ({ kind: "error" as const, error }),
      );
      const result = await Promise.race([attempt, timeout]);
      if (result.kind === "timeout") {
        failedAt = Date.now();
        console.error(
          `[maintenance] settings read timed out after ${MAINTENANCE_TIMEOUT_MS}ms — continuing with maintenance OFF`,
        );
        return { ...DEFAULTS };
      }
      if (result.kind === "error") {
        failedAt = Date.now();
        console.error(
          "[maintenance] settings read failed — continuing with maintenance OFF",
          result.error,
        );
        return { ...DEFAULTS };
      }
      return result.settings;
    } finally {
      if (timer) clearTimeout(timer);
    }
  },
);

/** Admin page read — super-admin only. No fail-open here: a real error surfaces. */
export const getMaintenanceSettingsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MaintenanceSettings> => {
    await assertSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as unknown as AnyClient)
      .from("maintenance_settings")
      .select("enabled,image_url,ends_at,note,updated_at")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return normalize(data as Record<string, unknown> | null);
  });

const imageUrlSchema = z
  .string()
  .trim()
  .max(500, "Image URL is too long")
  .superRefine((value, ctx) => {
    if (value === "") return; // No image is allowed.
    if (value.startsWith("/")) return; // Site-relative path.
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
  // ISO datetime string, or null for "no end time set".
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
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => saveSchema.parse(d))
  .handler(async ({ data, context }): Promise<MaintenanceSettings> => {
    await assertSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as unknown as AnyClient)
      .from("maintenance_settings")
      .upsert(
        {
          id: 1,
          enabled: data.enabled,
          image_url: data.image_url,
          ends_at: data.ends_at,
          note: data.note,
          updated_at: new Date().toISOString(),
          updated_by: context.userId ?? null,
        },
        { onConflict: "id" },
      );
    if (error) throw new Error(error.message);
    return {
      enabled: data.enabled,
      image_url: data.image_url,
      ends_at: data.ends_at,
      note: data.note,
      updated_at: new Date().toISOString(),
    };
  });
