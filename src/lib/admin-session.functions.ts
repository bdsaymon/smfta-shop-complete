import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getAdminAuthStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { getConfiguredAdminEmail, isBootstrapAvailable } = await import(
    "@/lib/admin-session.server"
  );
  return {
    adminEmail: getConfiguredAdminEmail(),
    needsBootstrap: isBootstrapAvailable(),
  };
});

export const verifyAdminLogin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().email().max(320),
      password: z.string().min(6).max(128),
    }),
  )
  .handler(async ({ data }) => {
    const { authenticateOrBootstrapAdmin } = await import("@/lib/admin-session.server");
    const result = authenticateOrBootstrapAdmin(data.email, data.password);
    if (!result.ok || !result.session) {
      return {
        ok: false as const,
        error: result.error ?? "অ্যাডমিন লগইন সফল হয়নি।",
      };
    }
    return {
      ok: true as const,
      bootstrapped: Boolean(result.claimedOnFirstRun),
      claimedOnFirstRun: Boolean(result.claimedOnFirstRun),
      session: result.session,
    };
  });

export const getAdminDashboardData = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(10).max(2048) }))
  .handler(async ({ data }) => {
    const { verifyAdminBearerToken } = await import("@/lib/admin-session.server");
    const verified = verifyAdminBearerToken(data.token);
    if (!verified.valid) {
      throw new Error("Unauthorized admin session");
    }
    const { JINESHOP_PRODUCTS } = await import("@/lib/jineshop-catalog");
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return {
        orders: [] as any[],
        profiles: [] as any[],
        productCount: JINESHOP_PRODUCTS.length,
        activeOffers: 2,
        stockRows: [] as any[],
        pendingLogs: [] as any[],
      };
    }
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [ordersRes, profilesRes, productsRes, offersRes, stockRes, logsRes] =
        await Promise.all([
          supabaseAdmin
            .from("orders")
            .select("id,user_id,product_name,package_label,price,status,created_at")
            .order("created_at", { ascending: false })
            .limit(500),
          supabaseAdmin.from("profiles").select("id,name,email,created_at"),
          supabaseAdmin.from("products").select("id", { count: "exact", head: true }),
          supabaseAdmin
            .from("offers")
            .select("id", { count: "exact", head: true })
            .eq("status", "active"),
          supabaseAdmin.from("products").select("id,name,stock,low_stock_threshold").limit(1000),
          supabaseAdmin
            .from("payment_verification_logs")
            .select("id,amount,payment_method,customer_submitted_trx_id,sms_trx_id,status,created_at")
            .eq("status", "pending")
            .order("created_at", { ascending: false })
            .limit(5),
        ]);
      return {
        orders: (ordersRes.data ?? []) as any[],
        profiles: (profilesRes.data ?? []) as any[],
        productCount: Math.max(productsRes.count ?? 0, JINESHOP_PRODUCTS.length),
        activeOffers: offersRes.count ?? 0,
        stockRows: (stockRes.data ?? []) as any[],
        pendingLogs: (logsRes.data ?? []) as any[],
      };
    } catch {
      return {
        orders: [] as any[],
        profiles: [] as any[],
        productCount: JINESHOP_PRODUCTS.length,
        activeOffers: 2,
        stockRows: [] as any[],
        pendingLogs: [] as any[],
      };
    }
  });
