import test from "node:test";
import assert from "node:assert/strict";
import { ensureBaselineSupabaseEnv, isFallbackProcessEnv } from "./runtime-env-bridge.server";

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
