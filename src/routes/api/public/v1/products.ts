import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/products")({
  server: {
    handlers: {
      OPTIONS: async () => {
        const { preflight } = await import("@/lib/partner-api.server");
        return preflight();
      },
      GET: async ({ request }) => {
        const started = Date.now();
        const { authenticatePartner, apiOk, apiError, logApiRequest } = await import(
          "@/lib/partner-api.server"
        );
        const path = "/v1/products";
        const auth = await authenticatePartner(request, { scope: "products" });
        if (!auth.ok) {
          await logApiRequest({
            partnerId: null,
            apiKey: request.headers.get("x-api-key"),
            request,
            path,
            status: auth.response.status,
            startedAt: started,
            error: "auth failed",
          });
          return auth.response;
        }
        const url = new URL(request.url);
        const category = (url.searchParams.get("category") ?? "").trim();
        const slug = (url.searchParams.get("slug") ?? "").trim();
        const limit = Math.min(
          200,
          Math.max(1, Number(url.searchParams.get("limit") ?? 100) || 100),
        );

        let query = auth.admin
          .from("products")
          .select(
            "slug,name,description,delivery_time,status,stock,category_key,packages,input_label,input_fields",
          )
          .eq("status", "active")
          .limit(limit);
        if (category) query = query.eq("category_key", category);
        if (slug) query = query.eq("slug", slug);

        const { data, error } = await query;
        if (error) {
          await logApiRequest({
            partnerId: auth.partner.id,
            apiKey: auth.partner.api_key,
            request,
            path,
            status: 500,
            startedAt: started,
            error: error.message,
          });
          return apiError("database_error", error.message, 500);
        }

        const { data: adj } = await auth.admin
          .from("app_settings")
          .select("value")
          .eq("key", "price_adjustment_sar")
          .maybeSingle();
        const adjust = Number((adj as Record<string, unknown> | null)?.value ?? 0);

        const products = (data ?? []).map((p: Record<string, unknown>) => {
          const row = p as Record<string, unknown>;
          const packages = Array.isArray(row.packages) ? row.packages : [];
          return {
            slug: row.slug,
            name: row.name,
            description: row.description,
            delivery_time: row.delivery_time,
            category: row.category_key,
            in_stock: Number(row.stock ?? 0) !== 0,
            required_fields: row.input_fields ?? [],
            input_label: row.input_label,
            packages: packages.map((pkg) => {
              const k = pkg as Record<string, unknown>;
              return {
                label: k.label,
                price: Math.round((Number(k.price ?? 0) + adjust) * 100) / 100,
                currency: "BDT",
              };
            }),
          };
        });

        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path,
          status: 200,
          startedAt: started,
        });
        return apiOk(products, { count: products.length, currency: "BDT" });
      },
    },
  },
});