import { createServerFn } from "@tanstack/react-start";

export interface ProductSeo {
  slug: string;
  name: string;
  description: string;
  image: string | null;
  categoryKey: string | null;
  price: number | null;
  deliveryTime: string | null;
}

/**
 * Server-side product lookup used by the /topup/$slug loader so crawlers get a
 * unique, fully rendered title/description/body even for database-only products.
 */
export const getProductSeo = createServerFn({ method: "GET" })
  .validator((data: unknown) => {
    const slug = typeof data === "string" ? data : String((data as { slug?: string })?.slug ?? "");
    if (!slug || slug.length > 200) throw new Error("Invalid slug");
    return { slug };
  })
  .handler(async ({ data }): Promise<ProductSeo | null> => {
    try {
      const { getTableRows } = await import("@/lib/app-db.server");
      const key = data.slug.trim();
      const rows = getTableRows("products");
      const row = rows.find(
        (r) =>
          r.status === "active" &&
          !r.deleted_at &&
          (String(r.slug ?? "").trim() === key || String(r.id ?? "") === key),
      );
      if (!row) return null;

      const pkgs = Array.isArray(row.packages) ? (row.packages as Array<{ price?: number }>) : [];
      const prices = pkgs.map((p) => Number(p?.price) || 0).filter((p) => p > 0);
      const price = prices.length ? Math.min(...prices) : Number(row.price) || null;

      return {
        slug: String(row.slug ?? "").trim() || String(row.id ?? key),
        name: String(row.name ?? "").replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP"),
        description: String(row.description ?? "")
          .trim()
          .replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP"),
        image: row.image ? String(row.image) : null,
        categoryKey: row.category_key ? String(row.category_key) : null,
        price,
        deliveryTime: row.delivery_time ? String(row.delivery_time) : null,
      };
    } catch (error) {
      console.error("[product-seo] lookup failed", error);
      return null;
    }
  });
