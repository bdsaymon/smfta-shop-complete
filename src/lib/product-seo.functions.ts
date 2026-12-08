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
      const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
      ensureBaselineSupabaseEnv();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        data.slug,
      );
      const query = supabaseAdmin
        .from("products")
        .select("id,slug,name,description,image,category_key,price,packages,delivery_time,status")
        .eq("status", "active")
        .limit(1)
        .abortSignal(AbortSignal.timeout(5000));
      const { data: rows, error } = await (isUuid
        ? query.eq("id", data.slug)
        : query.eq("slug", data.slug));
      if (error) throw error;
      const row = rows?.[0];
      if (!row) return null;

      const pkgs = Array.isArray(row.packages) ? (row.packages as Array<{ price?: number }>) : [];
      const prices = pkgs.map((p) => Number(p?.price) || 0).filter((p) => p > 0);
      const price = prices.length ? Math.min(...prices) : Number(row.price) || null;

      return {
        slug: row.slug?.trim() || row.id,
        name: row.name,
        description: (row.description ?? "").trim(),
        image: row.image ?? null,
        categoryKey: row.category_key ?? null,
        price,
        deliveryTime: row.delivery_time ?? null,
      };
    } catch (error) {
      console.error("[product-seo] lookup failed", error);
      return null;
    }
  });
