import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

const CONFIG_KEY = "public_site_url";

const urlSchema = z
  .string()
  .trim()
  .max(300, "URL is too long")
  .superRefine((value, ctx) => {
    const raw = value.trim();
    if (raw === "") return;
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
    if (parsed.pathname && parsed.pathname !== "/") {
      ctx.addIssue({
        code: "custom",
        message: "Enter the origin only, without a path (e.g. https://smftashop.com)",
      });
      return;
    }
    if (parsed.search || parsed.hash) {
      ctx.addIssue({ code: "custom", message: "Remove the query string and hash" });
      return;
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      ctx.addIssue({ code: "custom", message: "Enter a full domain, e.g. https://smftashop.com" });
    }
  });

export function validatePublicSiteUrl(value: string): string | null {
  const result = urlSchema.safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? "Invalid URL");
}

export const getPublicSiteUrl = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const row = getTableRows("app_config").find((r) => r.key === CONFIG_KEY);
    const raw = (row?.value ?? null) as { value?: unknown } | string | null;
    const value =
      raw && typeof raw === "object" && "value" in raw
        ? String((raw as { value: unknown }).value ?? "")
        : String(raw ?? "");
    return { publicSiteUrl: value };
  });

export const savePublicSiteUrl = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => z.object({ value: z.string() }).parse(d))
  .handler(async ({ data, context }) => {
    const value = data.value.trim();
    const problem = validatePublicSiteUrl(value);
    if (problem) throw new Error(problem);

    const { executeDbQuery } = await import("@/lib/app-db.server");
    executeDbQuery(
      {
        table: "app_config",
        action: "upsert",
        onConflict: "key",
        payload: { key: CONFIG_KEY, value: { value }, is_public: false },
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    return { publicSiteUrl: value };
  });