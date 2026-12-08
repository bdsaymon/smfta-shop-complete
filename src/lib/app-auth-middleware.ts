import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { getDbAuthToken } from "@/lib/db";

export const attachAppAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const token = getDbAuthToken();
  return next({
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
});

async function resolveServerToken(): Promise<string | null> {
  const authHeader = getRequestHeader("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const { parseSessionCookie } = await import("@/lib/admin-session.server");
  return parseSessionCookie(getRequestHeader("cookie"));
}

export const requireAppAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const token = await resolveServerToken();
  if (!token) {
    throw new Error("Unauthorized: sign in first");
  }
  const { verifyAnyBearerToken } = await import("@/lib/admin-session.server");
  const verified = verifyAnyBearerToken(token);
  if (!verified.valid || !verified.userId || !verified.email) {
    throw new Error("Unauthorized: session expired or invalid");
  }
  return next({
    context: {
      userId: verified.userId,
      email: verified.email,
      isAdmin: verified.isAdmin,
      accessToken: token,
    },
  });
});

export const requireAppAdminAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const token = await resolveServerToken();
    if (!token) {
      throw new Error("Unauthorized: admin sign in required");
    }
    const { verifyAnyBearerToken } = await import("@/lib/admin-session.server");
    const verified = verifyAnyBearerToken(token);
    if (!verified.valid || !verified.isAdmin || !verified.userId || !verified.email) {
      throw new Error("Forbidden: admin access required");
    }
    return next({
      context: {
        userId: verified.userId,
        email: verified.email,
        isAdmin: true,
        accessToken: token,
      },
    });
  },
);
