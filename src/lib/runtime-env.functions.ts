import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin, type AdminContext } from "@/lib/admin-guard.server";

const saveInput = z.object({
  values: z.record(z.string(), z.string().max(4000)),
});

/** Managed env variables with secrets masked. Super-admin only. */
export const listEnvOverrides = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context as unknown as AdminContext);
    const { listRuntimeEnv } = await import("@/lib/runtime-env.server");
    return listRuntimeEnv();
  });

/** Persists env overrides and refreshes process.env immediately. */
export const saveEnvOverrides = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => saveInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context as unknown as AdminContext);
    const { saveRuntimeEnv } = await import("@/lib/runtime-env.server");
    const { reloadRuntimeEnv } = await import("@/lib/runtime-env-bridge.server");
    const result = await saveRuntimeEnv(data.values);
    await reloadRuntimeEnv();
    return result;
  });

/**
 * আসল Supabase সংযোগের অবস্থা। The panel uses it to tell the admin
 * exactly what will happen on save. v9: লোকাল মোড নেই — সংযোগ না থাকলে
 * `connected: false`, কোনো নকল মোড নয়।
 */
export const envStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context as unknown as AdminContext);
    await import("@/lib/runtime-env-bridge.server").then((m) => m.ensureRuntimeEnv());
    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
    const publishable =
      process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
    const placeholder = !url || url.includes("placeholder");
    return {
      connected: !placeholder && !!url && !!publishable,
      usingPlaceholder: placeholder,
      siteUrl: process.env.VITE_SITE_URL ?? "",
    };
  });