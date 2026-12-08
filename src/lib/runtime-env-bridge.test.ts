import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureBaselineSupabaseEnv,
  isFallbackProcessEnv,
  isRpcPermissionDenied,
} from "./runtime-env-bridge.server";

test("ensureBaselineSupabaseEnv populates missing SUPABASE_SERVICE_ROLE_KEY from publishable key", () => {
  const savedUrl = process.env["SUPABASE_URL"];
  const savedPub = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const savedSrv = process.env["SUPABASE_SERVICE_ROLE_KEY"];

  try {
    delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
    process.env["SUPABASE_URL"] = "https://example.supabase.co";
    process.env["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_test_key";

    ensureBaselineSupabaseEnv(process.env);

    assert.equal(process.env["SUPABASE_SERVICE_ROLE_KEY"], "sb_publishable_test_key");
    assert.equal(isFallbackProcessEnv("SUPABASE_SERVICE_ROLE_KEY"), true);
  } finally {
    if (savedUrl === undefined) delete process.env["SUPABASE_URL"];
    else process.env["SUPABASE_URL"] = savedUrl;
    if (savedPub === undefined) delete process.env["SUPABASE_PUBLISHABLE_KEY"];
    else process.env["SUPABASE_PUBLISHABLE_KEY"] = savedPub;
    if (savedSrv === undefined) delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
    else process.env["SUPABASE_SERVICE_ROLE_KEY"] = savedSrv;
    ensureBaselineSupabaseEnv(process.env);
  }
});

test("ensureBaselineSupabaseEnv preserves existing SUPABASE_SERVICE_ROLE_KEY", () => {
  const customEnv: Record<string, string | undefined> = {
    VITE_SUPABASE_URL: "https://vite.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vite",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_real_service_role",
  };

  ensureBaselineSupabaseEnv(customEnv);

  assert.equal(customEnv["SUPABASE_URL"], "https://vite.supabase.co");
  assert.equal(customEnv["SUPABASE_PUBLISHABLE_KEY"], "sb_publishable_vite");
  assert.equal(customEnv["SUPABASE_SERVICE_ROLE_KEY"], "sb_secret_real_service_role");
});

test("isRpcPermissionDenied detects Postgres 42501 and check_device_ban permission errors", () => {
  assert.equal(
    isRpcPermissionDenied(new Error("permission denied for function check_device_ban")),
    true,
  );
  assert.equal(isRpcPermissionDenied({ code: "42501", message: "permission denied" }), true);
  assert.equal(isRpcPermissionDenied(new Error("network timeout")), false);
});

test("admin-session.server authenticates bdsaymon2645@gmail.com with scrypt bootstrap lock and verifies HMAC Bearer tokens", async () => {
  const {
    authenticateOrBootstrapAdmin,
    verifyAdminBearerToken,
    isApprovedAdminEmail,
    getConfiguredAdminEmail,
    isBootstrapAvailable,
    resetClaimedAdminHashForTest,
  } = await import("./admin-session.server");

  resetClaimedAdminHashForTest();
  assert.equal(isApprovedAdminEmail("bdsaymon2645@gmail.com"), true);
  assert.equal(isApprovedAdminEmail("BDSAYMON2645@GMAIL.COM"), true);
  assert.equal(isApprovedAdminEmail("other@example.com"), false);

  const nonAdminRes = authenticateOrBootstrapAdmin("other@example.com", "anypass123");
  assert.equal(nonAdminRes.ok, false);

  assert.equal(getConfiguredAdminEmail({}), "bdsaymon2645@gmail.com");
  assert.equal(isBootstrapAvailable({}), true);

  const claimRes = authenticateOrBootstrapAdmin("bdsaymon2645@gmail.com", "TestPass123!", {});
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.claimedOnFirstRun, true);
  if (claimRes.ok && claimRes.session) {
    assert.equal(claimRes.session.email, "bdsaymon2645@gmail.com");
    const verified = verifyAdminBearerToken(claimRes.session.token);
    assert.equal(verified.valid, true);
    assert.equal(verified.email, "bdsaymon2645@gmail.com");
  }

  // Subsequent login with wrong password must fail once locked
  const wrongRes = authenticateOrBootstrapAdmin("bdsaymon2645@gmail.com", "WrongPass999", {});
  assert.equal(wrongRes.ok, false);

  // Subsequent login with claimed password must succeed
  const okRes = authenticateOrBootstrapAdmin("bdsaymon2645@gmail.com", "TestPass123!", {});
  assert.equal(okRes.ok, true);

  // Invalid token must fail verification
  assert.equal(verifyAdminBearerToken("invalid.token").valid, false);
  resetClaimedAdminHashForTest();
});

