import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const createSchema = z.object({
  product_slug: z.string().min(1).max(200),
  package_label: z.string().min(1).max(200),
  account: z.string().min(1).max(500),
  external_ref: z.string().max(200).optional(),
  fields: z.record(z.string(), z.string().max(500)).optional(),
  note: z.string().max(500).optional(),
});

export const Route = createFileRoute("/api/public/v1/orders")({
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
        const path = "/v1/orders";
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
        const url = new URL(request.url);
        const status = (url.searchParams.get("status") ?? "").trim();
        const limit = Math.min(
          200,
          Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50),
        );
        let query = auth.admin
          .from("orders")
          .select(
            "id,product_slug,product_name,package_label,price,account_link,status,external_ref,delivery_payload,created_at",
          )
          .eq("partner_id", auth.partner.id)
          .order("created_at", { ascending: false })
          .limit(limit);
        if (status) query = query.eq("status", status);
        const { data } = await query;
        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path,
          status: 200,
          startedAt: started,
        });
        return apiOk(data ?? [], { count: (data ?? []).length });
      },
      POST: async ({ request }) => {
        const started = Date.now();
        const { authenticatePartner, apiOk, apiError, logApiRequest, dispatchWebhook } =
          await import("@/lib/partner-api.server");
        const path = "/v1/orders";
        const rawBody = await request.text();
        const auth = await authenticatePartner(request, {
          scope: "orders",
          write: true,
          rawBody,
        });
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

        const fail = async (res: Response, message: string) => {
          await logApiRequest({
            partnerId: auth.partner.id,
            apiKey: auth.partner.api_key,
            request,
            path,
            status: res.status,
            startedAt: started,
            error: message,
          });
          return res;
        };

        let parsed: z.infer<typeof createSchema>;
        try {
          parsed = createSchema.parse(JSON.parse(rawBody || "{}"));
        } catch (e) {
          return fail(
            apiError("invalid_request", "Request body failed validation", 422, String(e)),
            "validation",
          );
        }

        // Idempotency: same partner + external_ref returns the original order.
        if (parsed.external_ref) {
          const { data: dup } = await auth.admin
            .from("orders")
            .select("id,product_slug,package_label,price,status,external_ref,created_at")
            .eq("partner_id", auth.partner.id)
            .eq("external_ref", parsed.external_ref)
            .maybeSingle();
          if (dup) {
            await logApiRequest({
              partnerId: auth.partner.id,
              apiKey: auth.partner.api_key,
              request,
              path,
              status: 200,
              startedAt: started,
            });
            return apiOk({ ...(dup as Record<string, unknown>), duplicate: true });
          }
        }

        const { data: product } = await auth.admin
          .from("products")
          .select("slug,name,status,stock,packages")
          .eq("slug", parsed.product_slug)
          .maybeSingle();
        if (!product) {
          return fail(
            apiError("product_not_found", `Unknown product '${parsed.product_slug}'`, 404),
            "product_not_found",
          );
        }
        const prod = product as Record<string, unknown>;
        if (String(prod.status ?? "") !== "active" || Number(prod.stock ?? 0) === 0) {
          return fail(apiError("out_of_stock", "This product is not available", 409), "out_of_stock");
        }
        const packages = Array.isArray(prod.packages)
          ? (prod.packages as Record<string, unknown>[])
          : [];
        const pkg = packages.find((k) => String(k.label ?? "") === parsed.package_label);
        if (!pkg) {
          return fail(
            apiError("package_not_found", `Unknown package '${parsed.package_label}'`, 404, {
              available: packages.map((k) => k.label),
            }),
            "package_not_found",
          );
        }

        const { data: adj } = await auth.admin
          .from("app_settings")
          .select("value")
          .eq("key", "price_adjustment_sar")
          .maybeSingle();
        const adjust = Number((adj as Record<string, unknown> | null)?.value ?? 0);
        const price = Math.round((Number(pkg.price ?? 0) + adjust) * 100) / 100;

        // Debit the partner wallet atomically before creating the order.
        const { error: debitError } = await auth.admin.rpc("partner_wallet_debit", {
          _partner_id: auth.partner.id,
          _amount: price,
          _reference: parsed.external_ref ?? null,
        } as never);
        if (debitError) {
          const insufficient = String(debitError.message ?? "").includes("insufficient_balance");
          return fail(
            apiError(
              insufficient ? "insufficient_balance" : "wallet_error",
              insufficient
                ? `Partner wallet balance is too low for this order (৳${price} required)`
                : debitError.message,
              insufficient ? 402 : 500,
            ),
            debitError.message,
          );
        }

        const { data: order, error: orderError } = await auth.admin
          .from("orders")
          .insert({
            partner_id: auth.partner.id,
            user_id: null,
            product_slug: String(prod.slug),
            product_name: String(prod.name),
            package_label: parsed.package_label,
            price,
            account_link: parsed.account,
            payment_method: `Partner API • ${auth.partner.name}`,
            status: "processing",
            external_ref: parsed.external_ref ?? null,
            delivery_payload: parsed.fields ? { fields: parsed.fields, note: parsed.note ?? null } : null,
          } as never)
          .select("id,product_slug,product_name,package_label,price,status,external_ref,created_at")
          .single();

        if (orderError || !order) {
          // Refund the debit so the partner is never charged for a failed order.
          const { data: p } = await auth.admin
            .from("partners")
            .select("wallet_balance")
            .eq("id", auth.partner.id)
            .maybeSingle();
          const balance =
            Number((p as Record<string, unknown> | null)?.wallet_balance ?? 0) + price;
          await auth.admin
            .from("partners")
            .update({ wallet_balance: balance } as never)
            .eq("id", auth.partner.id);
          await auth.admin.from("partner_wallet_transactions").insert({
            partner_id: auth.partner.id,
            kind: "credit",
            amount: price,
            balance_after: balance,
            reference: parsed.external_ref ?? null,
            note: "Auto refund — order creation failed",
          } as never);
          return fail(
            apiError("order_failed", orderError?.message ?? "Order could not be created", 500),
            orderError?.message ?? "order_failed",
          );
        }

        const row = order as Record<string, unknown>;
        await dispatchWebhook({
          partnerId: auth.partner.id,
          orderId: String(row.id),
          event: "order.created",
          payload: { ...row, currency: "BDT" },
        }).catch(() => {});

        await logApiRequest({
          partnerId: auth.partner.id,
          apiKey: auth.partner.api_key,
          request,
          path,
          status: 201,
          startedAt: started,
        });
        return apiOk({ ...row, currency: "BDT" });
      },
    },
  },
});