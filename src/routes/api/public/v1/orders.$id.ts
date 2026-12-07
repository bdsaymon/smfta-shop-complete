import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/orders/$id")({
  server: {
    handlers: {
      OPTIONS: async () => {
        const { preflight } = await import("@/lib/partner-api.server");
        return preflight();
      },
      GET: async ({ request, params }) => {
        const started = Date.now();
        const { authenticatePartner, apiOk, apiError, logApiRequest } = await import(
          "@/lib/partner-api.server"
        );
        const path = `/v1/orders/${params.id}`;
        const auth = await authenticatePartner(request, { scope: "orders" });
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
        const isUuid = /^[0-9a-f-]{36}$/i.test(params.id);
        let query = auth.admin
          .from("orders")
          .select(
            "id,product_slug,product_name,package_label,price,account_link,status,external_ref,delivery_payload,created_at",
          )
          .eq("partner_id", auth.partner.id);
        query = isUuid ? query.eq("id", params.id) : query.eq("external_ref", params.id);
        const { data } = await query.maybeSingle();
        if (!data) {
          await logApiRequest({
            partnerId: auth.partner.id,
            apiKey: auth.partner.api_key,
            request,
            path,
            status: 404,
            startedAt: started,
            error: "order_not_found",
          });
          return apiError("order_not_found", "No order matches that id or external reference", 404);
        }
        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path,
          status: 200,
          startedAt: started,
        });
        return apiOk({ ...(data as Record<string, unknown>), currency: "BDT" });
      },
    },
  },
});