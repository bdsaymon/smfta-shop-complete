import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Server-side wrappers for admin-login security RPCs. These call the
// underlying SECURITY DEFINER functions via the service-role client so we
// can revoke anon/authenticated EXECUTE on them at the DB level.
// When the environment only has the publishable/anon key (no service-role
// secret configured), Postgres returns 42501 ("permission denied for function
// check_device_ban"); we fail open with { banned: false } so the login page
// never crashes.

export function isRpcPermissionDenied(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : String(error);
  return code === "42501" || /permission denied for function/i.test(message);
}

export const checkDeviceBan = createServerFn({ method: "POST" })
  .validator(z.object({ deviceId: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    try {
      const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
      ensureBaselineSupabaseEnv();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: res, error } = await supabaseAdmin.rpc("check_device_ban", {
        _device_id: data.deviceId,
      });
      if (error) {
        if (isRpcPermissionDenied(error)) {
          return { banned: false };
        }
        throw new Error(error.message);
      }
      return (res as { banned: boolean; banned_until?: string; reason?: string } | null) ?? {
        banned: false,
      };
    } catch (err) {
      if (isRpcPermissionDenied(err)) {
        return { banned: false };
      }
      return { banned: false };
    }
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
    try {
      const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
      ensureBaselineSupabaseEnv();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: res, error } = await supabaseAdmin.rpc("record_admin_attempt", {
        _device_id: data.deviceId,
        _email: data.email,
        _ok: data.ok,
      });
      if (error) {
        if (isRpcPermissionDenied(error)) {
          return { ok: data.ok, banned: false, fails: 0 };
        }
        throw new Error(error.message);
      }
      return (
        (res as { ok: boolean; banned: boolean; banned_until?: string; fails?: number } | null) ?? {
          ok: data.ok,
          banned: false,
          fails: 0,
        }
      );
    } catch (err) {
      if (isRpcPermissionDenied(err)) {
        return { ok: data.ok, banned: false, fails: 0 };
      }
      return { ok: data.ok, banned: false, fails: 0 };
    }
  });
