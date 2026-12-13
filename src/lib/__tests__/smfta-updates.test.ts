import test from "node:test";
import assert from "node:assert/strict";
import {
  adminMutateDb,
  adminReadDb,
  authGoogleSignIn,
  authSignUp,
  authSignIn,
} from "../app-db.server";
import {
  hydrateServerRowFromStorage,
  sanitizeRowForFirestore,
} from "../firestore-bridge.server";
import { loadAiChain } from "../ai-chain.server";
import { parseAssistantActions } from "../site-assistant-actions";
import { bengaliRule } from "../../components/site/product-art";

test("Admin AI key encryption/decryption round-trip preserves active status in loadAiChain", async () => {
  const plainKey = "AIzaSyTestPersistentAdminKey1234567890";
  const testId = "test-persistent-ai-key-1";

  try {
    adminMutateDb((tables) => {
      const sanitized = sanitizeRowForFirestore("ai_api_keys", {
        id: testId,
        label: "Persistent Test Gemini Key",
        provider_kind: "google",
        api_key: plainKey,
        api_key_plain: plainKey,
        base_url: null,
        active_model: "gemini-2.5-flash",
        default_model: "gemini-2.5-flash",
        discovered_models: ["gemini-2.5-flash"],
        chain_status: "ok",
        last_error: null,
        priority: 1,
        is_active: true,
        ai_scope: "admin",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).data;
      tables.ai_api_keys = (tables.ai_api_keys ?? []).filter((r) => r.id !== testId);
      tables.ai_api_keys.push(sanitized);
    });

    const chain = await loadAiChain("admin");
    const found = chain.find((entry) => entry.rowId === testId);
    assert.ok(found, "Expected encrypted AI key to be hydrated and present in loadAiChain");
    assert.equal(found.apiKey, plainKey, "Decrypted API key in chain must match original plain key");
    assert.ok(found.models.includes("gemini-2.5-flash"));

    adminReadDb((tables) => {
      const storedRow = (tables.ai_api_keys ?? []).find((r) => r.id === testId);
      assert.ok(storedRow);
      assert.ok(
        String(storedRow.api_key).startsWith("enc:v1:"),
        "Stored row on disk must remain encrypted with enc:v1:",
      );
      const hydrated = hydrateServerRowFromStorage("ai_api_keys", storedRow);
      assert.equal(hydrated.api_key, plainKey);
    });
  } finally {
    adminMutateDb((tables) => {
      tables.ai_api_keys = (tables.ai_api_keys ?? []).filter((r) => r.id !== testId);
    });
  }
});

test("Google Direct Login creates user profile and prevents duplicate accounts on repeat logins", () => {
  const googleEmail = `google.tester.${Date.now()}@example.com`;
  const googleUid = `google-uid-${Date.now()}`;

  try {
    const first = authGoogleSignIn({
      email: googleEmail,
      name: "SMFTA Google User",
      avatar_url: "https://example.com/avatar.png",
      google_uid: googleUid,
    });
    assert.equal(first.ok, true);
    assert.equal(first.error, undefined);
    assert.ok(first.user?.id);
    assert.equal(first.user?.email, googleEmail);

    const second = authGoogleSignIn({
      email: googleEmail.toUpperCase(),
      name: "SMFTA Google User Updated",
      avatar_url: "https://example.com/avatar2.png",
      google_uid: googleUid,
    });
    assert.equal(second.ok, true);
    assert.equal(second.error, undefined);
    assert.equal(
      second.user?.id,
      first.user?.id,
      "Repeat Google login with same email/UID must reuse existing user ID without creating duplicates",
    );

    adminReadDb((tables) => {
      const matchingProfiles = (tables.profiles ?? []).filter(
        (p) => String(p.email ?? "").toLowerCase() === googleEmail,
      );
      assert.equal(
        matchingProfiles.length,
        1,
        "Only 1 profile record should exist for the Google account",
      );
    });
  } finally {
    adminMutateDb((tables) => {
      tables.profiles = (tables.profiles ?? []).filter(
        (p) => String(p.email ?? "").toLowerCase() !== googleEmail,
      );
    });
  }
});

test("Customer registration and login persist profile and authenticate accurately", () => {
  const email = `customer.persist.${Date.now()}@example.com`;
  try {
    const reg = authSignUp({
      email,
      password: "SecurePass123!",
      name: "Test Customer",
      phone: "01711223344",
    });
    assert.equal(reg.ok, true);
    assert.equal(reg.error, undefined);
    assert.ok(reg.user?.id);

    const login = authSignIn({
      email,
      password: "SecurePass123!",
    });
    assert.equal(login.ok, true);
    assert.equal(login.error, undefined);
    assert.equal(login.user?.id, reg.user?.id);
  } finally {
    adminMutateDb((tables) => {
      tables.profiles = (tables.profiles ?? []).filter(
        (p) => String(p.email ?? "").toLowerCase() !== email,
      );
    });
  }
});

test("bengaliRule removes legacy brand names and prefixes appearing before SMFTA SHOP", () => {
  const cleaned1 = bengaliRule("JineShop বা MSFTA SHOP থেকে অর্ডার করার নিয়ম");
  assert.ok(!cleaned1.includes("JineShop"));
  assert.ok(!cleaned1.includes("MSFTA"));
  assert.ok(cleaned1.includes("SMFTA SHOP"));

  const cleaned2 = bengaliRule("Rule 1: OldBrand - SMFTA SHOP এ শুধুমাত্র Bangladesh Server এ ID Code দিয়ে টপ আপ হবে।");
  assert.ok(cleaned2.startsWith("SMFTA SHOP"));
  assert.ok(!cleaned2.includes("OldBrand"));

  const cleaned3 = bengaliRule("JineShop is not responsible if diamonds are lost by entering a wrong Player ID Code.");
  assert.equal(cleaned3, "Player ID Code ভুল দিয়ে Diamond না পেলে SMFTA SHOP কর্তৃপক্ষ দায়ী নয়।");
});

test("parseAssistantActions parses escalate_admin action and strips internal marker from customer reply", () => {
  const raw = `আপনার সমস্যাটি সমাধানের জন্য অ্যাডমিনের সহায়তা প্রয়োজন। নিচের ফর্মে আপনার WhatsApp নম্বর দিন।
[[actions:escalate_admin]]`;
  const parsed = parseAssistantActions(raw);
  assert.ok(!parsed.text.includes("[[actions:"));
  assert.equal(parsed.actions.length, 1);
  assert.equal(parsed.actions[0]?.id, "escalate_admin");
  assert.equal(parsed.actions[0]?.kind, "escalate");
});

test("Encrypted Telegram credential store encrypts secrets at rest and never exposes raw tokens", async () => {
  const {
    getResolvedTelegramConfig,
    getSafeTelegramStatus,
    saveEncryptedTelegramConfig,
  } = await import("../telegram-config.server");

  const sampleToken = "9988776655:AAHTestEncryptedTelegramTokenValue123456";
  const sampleChatId = "987654321";
  const sampleSecret = "smfta_webhook_secret_2026";

  try {
    const safeAfterSave = saveEncryptedTelegramConfig({
      botToken: sampleToken,
      adminChatId: sampleChatId,
      webhookSecret: sampleSecret,
    });
    assert.equal(safeAfterSave.configured, true);
    assert.equal(safeAfterSave.hasToken, true);
    assert.equal(safeAfterSave.hasAdminChatId, true);
    assert.equal(safeAfterSave.hasSecret, true);
    assert.ok(
      !JSON.stringify(safeAfterSave).includes(sampleToken),
      "Safe status must never contain raw Telegram bot token",
    );
    assert.ok(
      !JSON.stringify(safeAfterSave).includes(sampleSecret),
      "Safe status must never contain raw Telegram webhook secret",
    );

    const resolved = getResolvedTelegramConfig();
    assert.equal(resolved.token, sampleToken);
    assert.equal(resolved.adminChatId, sampleChatId);
    assert.equal(resolved.webhookSecret, sampleSecret);

    adminReadDb((tables) => {
      const tokenRow = (tables.app_config ?? []).find(
        (r) => r.key === "telegram_secret:bot_token",
      );
      assert.ok(tokenRow, "Encrypted token row must exist in app_config");
      const rawStored = String((tokenRow.value as any)?.value ?? "");
      assert.ok(
        rawStored.startsWith("enc:v1:"),
        "Stored Telegram bot token must be encrypted with enc:v1:",
      );
      assert.ok(!rawStored.includes(sampleToken));
    });
  } finally {
    saveEncryptedTelegramConfig({
      clearBotToken: true,
      clearAdminChatId: true,
      clearWebhookSecret: true,
    });
    const afterClear = getSafeTelegramStatus();
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      assert.equal(afterClear.hasToken, false);
    }
  }
});

test("verifyFirebaseGoogleIdToken rejects malformed or forged unsigned tokens", async () => {
  const { verifyFirebaseGoogleIdToken } = await import("../firebase-id-token.server");
  const bad1 = await verifyFirebaseGoogleIdToken("not-a-jwt");
  assert.equal(bad1.ok, false);

  const fakeHeader = Buffer.from(JSON.stringify({ alg: "none", kid: "fake" })).toString("base64url");
  const fakePayload = Buffer.from(
    JSON.stringify({
      aud: "vigilant-star-gc70r",
      iss: "https://securetoken.google.com/vigilant-star-gc70r",
      sub: "spoofed-uid",
      email: "msftashop@gmail.com",
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    }),
  ).toString("base64url");
  const bad2 = await verifyFirebaseGoogleIdToken(`${fakeHeader}.${fakePayload}.fakesig`);
  assert.equal(bad2.ok, false);
});

test("Firestore rules, Storage rules, and firebase.json satisfy Spark & security audit invariants", async () => {
  const fs = await import("node:fs");
  const firestoreRules = fs.readFileSync("firestore.rules", "utf8");
  const storageRules = fs.readFileSync("storage.rules", "utf8");
  const firebaseJson = JSON.parse(fs.readFileSync("firebase.json", "utf8"));

  assert.ok(
    firestoreRules.includes("match /{document=**}") && firestoreRules.includes("allow read, write: if false;"),
    "firestore.rules must include default-deny global safety net",
  );
  assert.ok(
    !firestoreRules.includes("match /chat_messages/{msgId} {\n      allow get, list: if isAuthenticated();"),
    "chat_messages must not allow blanket authenticated reads",
  );
  assert.ok(
    storageRules.includes("match /{allPaths=**}") && !storageRules.includes("svg\\+xml"),
    "storage.rules must include default-deny catch-all and block SVG uploads",
  );
  assert.equal(firebaseJson.functions, undefined, "firebase.json must not include Blaze-only Cloud Functions");
  assert.equal(firebaseJson.hosting?.public, ".output/public", "firebase.json hosting public dir must point to .output/public");
});

test("CORS helper allows Firebase Hosting origin without wildcards and blocks untrusted origins", async () => {
  const { buildApiCorsHeaders, buildApiPreflightResponse } = await import("../cors.server");

  const allowedReq = new Request("https://api.example.com/api/db", {
    method: "OPTIONS",
    headers: { Origin: "https://vigilant-star-gc70r.web.app" },
  });
  const allowedHeaders = buildApiCorsHeaders(allowedReq);
  assert.equal(allowedHeaders["Access-Control-Allow-Origin"], "https://vigilant-star-gc70r.web.app");
  assert.equal(allowedHeaders["Access-Control-Allow-Credentials"], "true");
  assert.notEqual(allowedHeaders["Access-Control-Allow-Origin"], "*");

  const preflightOk = buildApiPreflightResponse(allowedReq);
  assert.equal(preflightOk.status, 204);

  const evilReq = new Request("https://api.example.com/api/db", {
    method: "OPTIONS",
    headers: { Origin: "https://evil-attacker.example" },
  });
  const evilHeaders = buildApiCorsHeaders(evilReq);
  assert.equal(evilHeaders["Access-Control-Allow-Origin"], undefined);
  const preflightBlocked = buildApiPreflightResponse(evilReq);
  assert.equal(preflightBlocked.status, 403);
});

test("Server image validator blocks SVG uploads and enforces 5MB customer cap", async () => {
  const { validateImageMimeAndSize } = await import("../firestore-bridge.server");

  const svgResult = validateImageMimeAndSize("image/svg+xml", 256);
  assert.equal(svgResult.ok, false, "SVG uploads must be rejected to prevent Stored XSS");

  const validPng = validateImageMimeAndSize("image/png", 1024, 5 * 1024 * 1024);
  assert.equal(validPng.ok, true);

  const oversizedCustomer = validateImageMimeAndSize("image/png", 6 * 1024 * 1024, 5 * 1024 * 1024);
  assert.equal(oversizedCustomer.ok, false, "Customer uploads over 5MB must be rejected");
});

test("ensureEncryptedTelegramWebhookSecret auto-provisions an encrypted secret when bot token exists", async () => {
  const {
    ensureEncryptedTelegramWebhookSecret,
    getResolvedTelegramConfig,
    saveEncryptedTelegramConfig,
  } = await import("../telegram-config.server");

  const sampleToken = "999111222:AAH9zSampleTestToken1234567890abcd";
  try {
    saveEncryptedTelegramConfig({
      botToken: sampleToken,
      clearWebhookSecret: true,
    });
    const secret = ensureEncryptedTelegramWebhookSecret();
    assert.ok(secret.length >= 24, "Auto-provisioned webhook secret must be at least 24 chars");
    const resolved = getResolvedTelegramConfig();
    assert.equal(resolved.webhookSecret, secret);
    assert.equal(resolved.sources.webhookSecret, "encrypted_db");
  } finally {
    saveEncryptedTelegramConfig({
      clearBotToken: true,
      clearAdminChatId: true,
      clearWebhookSecret: true,
    });
  }
});

test("Website AI provider persists across server cache reload and decrypts into loadAiChain('website')", async () => {
  const { getTableRows, resetAppDbCacheForTest, saveStoreNow } = await import("../app-db.server");
  const { clearAiChainCache } = await import("../ai-chain.server");
  const { encryptApiKeyForStorage } = await import("../admin-session.server");

  const testId = `test-website-ai-persist-${Date.now()}`;
  const plainKey = "sk-test-website-ai-persistent-key-987654321";

  try {
    const { encrypted, fingerprint } = encryptApiKeyForStorage(plainKey);
    const rows = getTableRows("ai_api_keys");
    rows.unshift({
      id: testId,
      ai_scope: "website",
      label: "Persistent Website AI Provider",
      provider_kind: "custom",
      api_key: encrypted,
      api_key_encrypted: encrypted,
      key_fingerprint: fingerprint,
      base_url: "https://api.example.com/v1",
      active_model: "test-chat-v1",
      default_model: "test-chat-v1",
      discovered_models: ["test-chat-v1"],
      is_active: true,
      priority: 1,
      chain_status: "ok",
      last_ok_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    saveStoreNow();
    clearAiChainCache("website");

    // Simulate full SSR worker restart / cache clear
    resetAppDbCacheForTest();

    const reloadedRows = getTableRows("ai_api_keys");
    const persisted = reloadedRows.find((r) => r.id === testId);
    assert.ok(persisted, "Website AI provider must survive full DB cache reload");
    assert.equal(persisted.ai_scope, "website");
    assert.ok(String(persisted.api_key).startsWith("enc:v1:"));

    const chain = await loadAiChain("website");
    const candidate = chain.find((c) => c.rowId === testId);
    assert.ok(candidate, "Persisted Website AI provider must decrypt and appear in loadAiChain('website')");
    assert.equal(candidate.apiKey, plainKey);
    assert.equal(candidate.models[0], "test-chat-v1");
  } finally {
    const rows = getTableRows("ai_api_keys");
    const idx = rows.findIndex((r) => r.id === testId);
    if (idx >= 0) {
      rows.splice(idx, 1);
      saveStoreNow();
    }
    clearAiChainCache("website");
  }
});

test("Admin tokens and encrypted AI keys stay valid even if SUPABASE_SERVICE_ROLE_KEY changes at runtime", async () => {
  const {
    decryptApiKeyFromStorage,
    encryptApiKeyForStorage,
    signUserBearerToken,
    verifyAnyBearerToken,
  } = await import("../admin-session.server");

  const envBefore: Record<string, string | undefined> = {};
  const envAfter: Record<string, string | undefined> = {
    SUPABASE_SERVICE_ROLE_KEY: "sb_publishable_runtime_injected_key_1234567890",
  };

  const token = signUserBearerToken(
    "f52753b6-5dd9-4c4a-9bc1-753bc8281579",
    "msftashop@gmail.com",
    "admin",
    Date.now() + 60_000,
    envBefore,
  );
  const verified = verifyAnyBearerToken(token, envAfter);
  assert.equal(verified.valid, true, "Admin token must stay valid even after runtime-env-bridge injects SUPABASE_SERVICE_ROLE_KEY");
  assert.equal(verified.isAdmin, true);

  const plain = "sk-stable-encryption-key-check-999";
  const { encrypted } = encryptApiKeyForStorage(plain, envBefore);
  assert.equal(decryptApiKeyFromStorage(encrypted, envAfter), plain);
});



