import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/ping")({
  server: {
    handlers: {
      OPTIONS: async () => {
        const { preflight } = await import("@/lib/partner-api.server");
        return preflight();
      },
      GET: async ({ request }) => {
        const started = Date.now();
        const { authenticatePartner, apiOk, logApiRequest } = await import(
          "@/lib/partner-api.server"
        );
        const auth = await authenticatePartner(request, { scope: "products" });
        if (!auth.ok) {
          await logApiRequest({
            partnerId: null,
            apiKey: request.headers.get("x-api-key"),
            request,
            path: "/v1/ping",
            status: auth.response.status,
            startedAt: started,
            error: "auth failed",
          });
          return auth.response;
        }
        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path: "/v1/ping",
          status: 200,
          startedAt: started,
        });
        return apiOk({
          status: "ok",
          partner: auth.partner.name,
          plan: auth.partner.subscription_plan,
          wallet_balance: Number(auth.partner.wallet_balance ?? 0),
          server_time: new Date().toISOString(),
        });
      },
    },
  },
});