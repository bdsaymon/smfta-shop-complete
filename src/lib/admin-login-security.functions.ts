import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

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
    const { executeDbRpc } = await import("@/lib/app-db.server");
    const res = executeDbRpc(
      "check_device_ban",
      { _device_id: data.deviceId },
      { authenticated: false, isAdmin: false, userId: null, email: null },
    );
    return (
      (res.data as { banned: boolean; banned_until?: string; reason?: string } | null) ?? {
        banned: false,
      }
    );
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
    const { executeDbRpc } = await import("@/lib/app-db.server");
    const res = executeDbRpc(
      "record_admin_login_attempt",
      { _device_id: data.deviceId, _email: data.email, _ok: data.ok },
      { authenticated: false, isAdmin: false, userId: null, email: null },
    );
    return (
      (res.data as { ok: boolean; banned: boolean; banned_until?: string; fails?: number } | null) ?? {
        ok: data.ok,
        banned: false,
        fails: 0,
      }
    );
  });
