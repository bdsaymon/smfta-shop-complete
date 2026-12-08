import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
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
    const { authenticateOrBootstrapAdmin, buildSessionCookieHeader } = await import(
      "@/lib/admin-session.server"
    );
    const result = authenticateOrBootstrapAdmin(data.email, data.password);
    if (!result.ok || !result.session) {
      return {
        ok: false as const,
        error: result.error ?? "অ্যাডমিন লগইন সফল হয়নি।",
      };
    }
    setResponseHeader("Set-Cookie", buildSessionCookieHeader(result.session.token));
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
    const { getTableRows } = await import("@/lib/app-db.server");
    const orders = getTableRows("orders").slice(0, 500);
    const profiles = getTableRows("profiles");
    const products = getTableRows("products").filter((p) => !p.deleted_at);
    const offers = getTableRows("offers").filter((o) => o.status === "active" && !o.deleted_at);
    const pendingLogs = getTableRows("payment_verification_logs")
      .filter((l) => l.status === "pending")
      .slice(0, 5);
    return {
      orders,
      profiles,
      productCount: products.length,
      activeOffers: offers.length,
      stockRows: products.map((p) => ({
        id: p.id,
        name: p.name,
        stock: p.stock ?? 0,
        low_stock_threshold: p.low_stock_threshold ?? 5,
      })),
      pendingLogs,
    };
  });
