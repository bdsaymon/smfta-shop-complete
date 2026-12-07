import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const CONFIG_KEY = "public_site_url";

/**
 * The storefront's public origin, used to build the Android gateway URL.
 *
 * Rules (enforced here, not just in the UI):
 *  - must start with https://
 *  - no whitespace anywhere
 *  - no path, query or fragment — origin only
 *  - no trailing slash
 *
 * Stored in app_config, NOT app_settings: app_settings has a public
 * anon-readable policy for price_adjustment_sar / instant_pay_extra_percent
 * and this value has no reason to be public.
 */
const urlSchema = z
  .string()
  .trim()
  .max(300, "URL is too long")
  .superRefine((value, ctx) => {
    const raw = value.trim();
    if (raw === "") {
      // Clearing the setting is allowed.
      return;
    }
    if (/\s/.test(raw)) {
      ctx.addIssue({ code: "custom", message: "URL must not contain spaces" });
      return;
    }
    if (!raw.startsWith("https://")) {
      ctx.addIssue({ code: "custom", message: "URL must start with https://" });
      return;
    }
    if (raw.endsWith("/")) {
      ctx.addIssue({ code: "custom", message: "Remove the trailing slash" });
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      ctx.addIssue({ code: "custom", message: "That is not a valid URL" });
      return;
    }
    if (parsed.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "URL must start with https://" });
      return;
    }
    // pathname is always "/" for an origin-only URL.
    if (parsed.pathname && parsed.pathname !== "/") {
      ctx.addIssue({
        code: "custom",
        message: "Enter the origin only, without a path (e.g. https://msfta.shop)",
      });
      return;
    }
    if (parsed.search || parsed.hash) {
      ctx.addIssue({ code: "custom", message: "Remove the query string and hash" });
      return;
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      ctx.addIssue({ code: "custom", message: "Enter a full domain, e.g. https://msfta.shop" });
    }
  });

export function validatePublicSiteUrl(value: string): string | null {
  const result = urlSchema.safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? "Invalid URL");
}

export const getPublicSiteUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context);
    const { data, error } = await supabaseAdmin
      .from("app_config")
      .select("value")
      .eq("key", CONFIG_KEY)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const raw = (data?.value ?? null) as { value?: unknown } | string | null;
    const value =
      raw && typeof raw === "object" && "value" in raw
        ? String((raw as { value: unknown }).value ?? "")
        : String(raw ?? "");
    return { publicSiteUrl: value };
  });

export const savePublicSiteUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ value: z.string() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const value = data.value.trim();
    // Validate again server-side — the UI check is a convenience only.
    const problem = validatePublicSiteUrl(value);
    if (problem) throw new Error(problem);

    const { error } = await supabaseAdmin
      .from("app_config")
      .upsert(
        { key: CONFIG_KEY, value: { value }, is_public: false },
        { onConflict: "key" },
      );
    if (error) throw new Error(error.message);
    return { publicSiteUrl: value };
  });