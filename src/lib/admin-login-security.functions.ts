import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Server-side wrappers for admin-login security RPCs. These call the
// underlying SECURITY DEFINER functions via the service-role client so we
// can revoke anon/authenticated EXECUTE on them at the DB level.

export const checkDeviceBan = createServerFn({ method: "POST" })
  .validator(z.object({ deviceId: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await supabaseAdmin.rpc("check_device_ban", {
      _device_id: data.deviceId,
    });
    if (error) throw new Error(error.message);
    return res as { banned: boolean; banned_until?: string; reason?: string } | null;
  });

export const recordAdminAttempt = createServerFn({ method: "POST" })
  .validator(
    z.object({
      deviceId: z.string().min(1).max(200),
      email: z.string().email().max(320),
      ok: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await supabaseAdmin.rpc("record_admin_attempt", {
      _device_id: data.deviceId,
      _email: data.email,
      _ok: data.ok,
    });
    if (error) throw new Error(error.message);
    return res as { ok: boolean; banned: boolean; banned_until?: string; fails?: number };
  });
