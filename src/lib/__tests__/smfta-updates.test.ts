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
