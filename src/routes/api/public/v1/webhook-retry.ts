import { createFileRoute } from "@tanstack/react-router";

/** Cron endpoint: retries webhook deliveries that are due. Protected by PARTNER_CRON_SECRET. */
export const Route = createFileRoute("/api/public/v1/webhook-retry")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["PARTNER_CRON_SECRET"] ?? "";
        const provided = request.headers.get("x-cron-secret") ?? "";
        if (!secret || provided !== secret) {
          return new Response("Unauthorized", { status: 401 });
        }
        const { retryDueWebhooks } = await import("@/lib/partner-api.server");
        const result = await retryDueWebhooks(50);
        return Response.json({ success: true, ...result });
      },
    },
  },
});