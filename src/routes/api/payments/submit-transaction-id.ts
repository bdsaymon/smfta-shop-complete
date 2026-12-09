import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { submitCustomerTrx } from "@/lib/payment-verify.server";

const schema = z.object({
  orderId: z.string().uuid(),
  trxId: z.string().min(6).max(30),
  sender: z.string().optional(),
});

export const Route = createFileRoute("/api/payments/submit-transaction-id")({
  server: {
    handlers: {
      OPTIONS: async () => {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "authorization, content-type",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
          },
        });
      },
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
          return new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const user = { id: verified.userId, email: verified.email ?? "" };

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
            status: 400,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const parsed = schema.safeParse(body);
        if (!parsed.success) {
          return new Response(
            JSON.stringify({
              error: "Validation failed",
              details: parsed.error.flatten(),
            }),
            {
              status: 422,
              headers: {
                "content-type": "application/json",
                "Access-Control-Allow-Origin": "*",
              },
            },
          );
        }

        const { orderId, trxId, sender } = parsed.data;

        const { data: order } = await supabaseAdmin
          .from("orders")
          .select("id, user_id, price")
          .eq("id", orderId)
          .maybeSingle();

        if (!order || order.user_id !== user.id) {
          return new Response(
            JSON.stringify({ error: "Forbidden: order does not belong to user" }),
            {
              status: 403,
              headers: {
                "content-type": "application/json",
                "Access-Control-Allow-Origin": "*",
              },
            },
          );
        }

        const windowStart = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const { count, error: rateError } = await supabaseAdmin
          .from("rate_limit_hits")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user.id)
          .gte("created_at", windowStart);

        if (rateError) {
          console.error("Rate limit check failed:", rateError);
          return new Response(JSON.stringify({ error: "Rate limit check failed. Try again later." }), {
            status: 500,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        if ((count ?? 0) >= 5) {
          return new Response(JSON.stringify({ error: "Rate limit exceeded. Try again later." }), {
            status: 429,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const { error: insertError } = await supabaseAdmin.from("rate_limit_hits").insert({ user_id: user.id });

        if (insertError) {
          console.error("Rate limit record insert failed:", insertError);
          return new Response(JSON.stringify({ error: "Rate limit recording failed. Try again later." }), {
            status: 500,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const result = await submitCustomerTrx({
          orderId,
          userId: user.id,
          trxId,
          expectedAmount: order.price ?? null,
          paymentMethod: null,
          senderNumber: sender ?? null,
        });

        return new Response(JSON.stringify(result), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      },
    },
  },
});
