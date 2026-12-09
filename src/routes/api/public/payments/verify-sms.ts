import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ingestSmsRecord } from "@/lib/payment-verify.server";

const schema = z.object({
  rawSms: z.string().optional(),
  trxId: z.string().optional(),
  amount: z.number().optional(),
  sender: z.string().optional(),
  method: z.string().optional(),
  receivedAt: z.string().optional(),
  platform: z.string().optional(),
  trx_id: z.string().optional(),
  raw_message: z.string().optional(),
  datetime: z.string().optional(),
  timestamp: z.number().optional(),
  fee: z.number().optional(),
  balance: z.number().optional(),
});

export const Route = createFileRoute("/api/public/payments/verify-sms")({
  server: {
    handlers: {
      OPTIONS: async () => {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "authorization, x-api-key, content-type",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
          },
        });
      },
      POST: async ({ request }) => {
        const { createAppDbAdminClient } = await import("@/lib/app-db.server");
        const supabaseAdmin = createAppDbAdminClient();
        const { createHash } = await import("node:crypto");

        const apiKeyHeader =
          request.headers.get("x-api-key") || request.headers.get("authorization") || "";
        const apiKey = apiKeyHeader.startsWith("Bearer ") ? apiKeyHeader.slice(7) : apiKeyHeader;

        if (!apiKey) {
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 401,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const keyHash = createHash("sha256").update(apiKey).digest("hex");

        const { data: keyRow } = await supabaseAdmin
          .from("payment_api_keys")
          .select("id, status, revoked_at")
          .eq("key_hash", keyHash)
          .maybeSingle();

        if (!keyRow || keyRow.status !== "active" || keyRow.revoked_at) {
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 401,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const windowStart = new Date(Date.now() - 60_000).toISOString();
        const { count, error: rateError } = await supabaseAdmin
          .from("rate_limit_hits")
          .select("*", { count: "exact", head: true })
          .eq("key_id", keyRow.id)
          .gte("created_at", windowStart);

        if (rateError) {
          console.error("Rate limit check failed:", rateError);
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 500,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        if ((count ?? 0) >= 60) {
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 429,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const { error: updateError } = await supabaseAdmin
          .from("payment_api_keys")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", keyRow.id);

        if (updateError) {
          console.error("API key update failed:", updateError);
        }

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 400,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const parsed = schema.safeParse(body);
        if (!parsed.success) {
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 422,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const { error: rateInsertError } = await supabaseAdmin.from("rate_limit_hits").insert({ key_id: keyRow.id });

        if (rateInsertError) {
          console.error("Rate limit record insert failed:", rateInsertError);
          return new Response(JSON.stringify({ ok: false, matched: false, status: "failed" }), {
            status: 500,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        const mapped = {
          rawSms: parsed.data.rawSms ?? parsed.data.raw_message,
          trxId: parsed.data.trxId ?? parsed.data.trx_id,
          amount: parsed.data.amount,
          sender: parsed.data.sender,
          method: parsed.data.method ?? parsed.data.platform?.toLowerCase(),
          receivedAt: parsed.data.receivedAt ?? parsed.data.datetime,
          apiKeyId: keyRow.id,
        };

        const result = await ingestSmsRecord(mapped);

        return new Response(
          JSON.stringify({ ok: result.ok, matched: result.matched, status: result.status }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          },
        );
      },
    },
  },
});
