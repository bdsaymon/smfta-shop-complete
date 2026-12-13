import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { buildApiCorsHeaders, buildApiPreflightResponse } from "@/lib/cors.server";
import { submitCustomerTrx } from "@/lib/payment-verify.server";

const schema = z.object({
  orderId: z.string().uuid(),
  trxId: z.string().min(6).max(30),
  sender: z.string().optional(),
});

function jsonWithCors(request: Request, body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...buildApiCorsHeaders(request),
    },
  });
}

export const Route = createFileRoute("/api/payments/submit-transaction-id")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => buildApiPreflightResponse(request),
      POST: async ({ request }) => {
        const { parseSessionCookie, verifyAnyBearerToken } = await import(
          "@/lib/admin-session.server"
        );
        const { createAppDbAdminClient } = await import("@/lib/app-db.server");
        const supabaseAdmin = createAppDbAdminClient();

        const authHeader = request.headers.get("authorization");
        const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const token = bearer || parseSessionCookie(request.headers.get("cookie")) || "";
        const verified = token ? verifyAnyBearerToken(token) : { valid: false, userId: undefined, email: undefined };

        if (!verified.valid || !verified.userId) {
          return jsonWithCors(request, { error: "Unauthorized" }, 401);
        }

        const user = { id: verified.userId, email: verified.email ?? "" };

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonWithCors(request, { error: "Invalid JSON body" }, 400);
        }

        const parsed = schema.safeParse(body);
        if (!parsed.success) {
          return jsonWithCors(
            request,
            {
              error: "Validation failed",
              details: parsed.error.flatten(),
            },
            422,
          );
        }

        const { orderId, trxId, sender } = parsed.data;

        const { data: order } = await supabaseAdmin
          .from("orders")
          .select("id, user_id, price")
          .eq("id", orderId)
          .maybeSingle();

        if (!order || order.user_id !== user.id) {
          return jsonWithCors(request, { error: "Forbidden: order does not belong to user" }, 403);
        }

        const windowStart = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const { count, error: rateError } = await supabaseAdmin
          .from("rate_limit_hits")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user.id)
          .gte("created_at", windowStart);

        if (rateError) {
          console.error("Rate limit check failed:", rateError);
          return jsonWithCors(request, { error: "Rate limit check failed. Try again later." }, 500);
        }

        if ((count ?? 0) >= 5) {
          return jsonWithCors(request, { error: "Rate limit exceeded. Try again later." }, 429);
        }

        const { error: insertError } = await supabaseAdmin.from("rate_limit_hits").insert({ user_id: user.id });

        if (insertError) {
          console.error("Rate limit record insert failed:", insertError);
          return jsonWithCors(request, { error: "Rate limit recording failed. Try again later." }, 500);
        }

        const result = await submitCustomerTrx({
          orderId,
          userId: user.id,
          trxId,
          expectedAmount: order.price ?? null,
          paymentMethod: null,
          senderNumber: sender ?? null,
        });

        return jsonWithCors(request, result, 200);
      },
    },
  },
});
