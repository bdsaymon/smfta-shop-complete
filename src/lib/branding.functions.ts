import { createServerFn } from "@tanstack/react-start";

export type ServerBranding = {
  site_name?: string;
  site_tagline?: string;
  logo_url?: string;
  favicon_url?: string;
  primary_color?: string;
};

const KEYS = new Set(["site_name", "site_tagline", "logo_url", "favicon_url", "primary_color"]);

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

/** SSR branding read from unified app-db.server.ts (instant, zero external timeout). */
export const getSiteBrandingServer = createServerFn({ method: "GET" }).handler(
  async (): Promise<ServerBranding> => {
    try {
      const { getTableRows } = await import("@/lib/app-db.server");
      const rows = getTableRows("app_config");
      const out: ServerBranding = {};
      for (const row of rows) {
        if (!KEYS.has(String(row.key))) continue;
        const v = unwrap(row.value);
        if (typeof v === "string" && v.trim()) {
          (out as Record<string, string>)[String(row.key)] = v.trim();
        }
      }
      if (!out.site_name || /jineshop|jin\s*eshop|msfta/i.test(out.site_name)) {
        out.site_name = "SMFTA SHOP";
      }
      return out;
    } catch {
      return { site_name: "SMFTA SHOP" };
    }
  },
);
