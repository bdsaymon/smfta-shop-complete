import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/wallet")({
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
        const path = "/v1/wallet";
        const auth = await authenticatePartner(request, { scope: "wallet" });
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

        const { data: fresh } = await auth.admin
          .from("partners")
          .select("wallet_balance,subscription_plan,subscription_expires_at")
          .eq("id", auth.partner.id)
          .maybeSingle();
        const { data: txns } = await auth.admin
          .from("partner_wallet_transactions")
          .select("kind,amount,balance_after,reference,note,created_at")
          .eq("partner_id", auth.partner.id)
          .order("created_at", { ascending: false })
          .limit(50);

        const row = (fresh ?? {}) as Record<string, unknown>;
        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path,
          status: 200,
          startedAt: started,
        });
        return apiOk({
          balance: Number(row.wallet_balance ?? 0),
          currency: "BDT",
          plan: row.subscription_plan ?? "free",
          expires_at: row.subscription_expires_at ?? null,
          transactions: txns ?? [],
        });
      },
    },
  },
});