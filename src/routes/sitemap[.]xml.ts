import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { LANDING_PAGES } from "@/lib/landing-pages";
import { siteUrl as getSiteUrl } from "@/lib/site-url";

interface SitemapEntry {
  path: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

/** Live product slugs and category keys straight from the database. */
async function liveCatalogEntries(): Promise<{ slugs: string[]; categoryKeys: string[] }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("products")
      .select("id,slug,status")
      .eq("status", "active");
    if (error) throw error;
    const slugs = (data ?? [])
      .map((row) => (row.slug?.trim() ? row.slug.trim() : row.id))
      .filter(Boolean);
    const { data: cats, error: catError } = await supabaseAdmin
      .from("categories")
      .select("slug,status")
      .eq("status", "active");
    if (catError) throw catError;
    const categoryKeys = (cats ?? []).map((c) => c.slug?.trim() ?? "").filter(Boolean);
    return { slugs, categoryKeys };
  } catch (error) {
    console.error("[sitemap] live catalog unavailable", error);
    return { slugs: [], categoryKeys: [] };
  }
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const { slugs, categoryKeys } = await liveCatalogEntries();
        const baseUrl = getSiteUrl();
        const entries: SitemapEntry[] = [
          { path: "/", changefreq: "daily", priority: "1.0" },
          { path: "/about", changefreq: "monthly", priority: "0.8" },
          { path: "/transparency", changefreq: "monthly", priority: "0.8" },
          { path: "/official-partners", changefreq: "monthly", priority: "0.7" },
          { path: "/faq", changefreq: "monthly", priority: "0.7" },
          { path: "/delivery", changefreq: "monthly", priority: "0.7" },
          { path: "/contact", changefreq: "monthly", priority: "0.6" },
          { path: "/support", changefreq: "monthly", priority: "0.6" },
          { path: "/blog/chatgpt-plus-guide", changefreq: "monthly", priority: "0.7" },
          { path: "/blog/netflix-plans-saudi-arabia", changefreq: "monthly", priority: "0.7" },
          ...LANDING_PAGES.map((p) => ({
            path: p.path,
            changefreq: "weekly" as const,
            priority: "0.9",
          })),
          { path: "/refund-policy", changefreq: "yearly", priority: "0.3" },
          { path: "/terms-of-service", changefreq: "yearly", priority: "0.3" },
          { path: "/privacy-policy", changefreq: "yearly", priority: "0.3" },
          ...categoryKeys.map((key) => ({
            path: `/category/${key}`,
            changefreq: "weekly" as const,
            priority: "0.8",
          })),
          ...slugs.map((slug) => ({
            path: `/topup/${encodeURIComponent(slug)}`,
            changefreq: "weekly" as const,
            priority: "0.7",
          })),
        ];

        const urls = entries.map((e) =>
          [
            `  <url>`,
            `    <loc>${baseUrl}${e.path}</loc>`,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
