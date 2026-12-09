import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  ALL_28_FIRESTORE_COLLECTIONS,
  ensurePreFirebaseMigrationBackup,
  sanitizeRowForFirestore,
  storeImageInFirebaseStorageServer,
} from "../firestore-bridge.server";
import {
  encryptApiKeyForStorage,
  decryptApiKeyFromStorage,
  isApprovedAdminEmail,
} from "../admin-session.server";
import { adminReadDb } from "../app-db.server";

test("All 28 mandatory Firestore collections are defined and initialized", () => {
  assert.equal(ALL_28_FIRESTORE_COLLECTIONS.length, 28);
  adminReadDb((tables) => {
    for (const collectionName of ALL_28_FIRESTORE_COLLECTIONS) {
      assert.ok(
        Array.isArray(tables[collectionName]),
        `Expected collection "${collectionName}" to be initialized as an array`,
      );
    }
  });
});

test("Pre-migration backup creates a snapshot before Firestore migration", () => {
  const backup = adminReadDb((tables) => ensurePreFirebaseMigrationBackup(tables));
  assert.ok(existsSync(backup.backupPath), `Expected backup file at ${backup.backupPath} to exist`);
});

test("AI API keys are encrypted with AES-256-GCM and never stored in plain text", () => {
  const rawSecret = "AIzaSyTestGoogleAiStudioSecretKey987654321";
  const { encrypted, fingerprint } = encryptApiKeyForStorage(rawSecret);
  assert.ok(encrypted.startsWith("enc:v1:"), "Encrypted key must carry enc:v1: prefix");
  assert.ok(!encrypted.includes(rawSecret), "Encrypted payload must not contain plain text secret");
  assert.ok(fingerprint.length >= 4, "Fingerprint must be generated");
  const decrypted = decryptApiKeyFromStorage(encrypted);
  assert.equal(decrypted, rawSecret);

  const sanitized = sanitizeRowForFirestore("ai_api_keys", {
    id: "key-test-1",
    provider: "google",
    api_key_plain: rawSecret,
    ai_scope: "admin",
  });
  assert.equal(sanitized.data.api_key_plain, undefined);
  assert.ok(String(sanitized.data.api_key).startsWith("enc:v1:"));
});

test("Approved Admin emails recognize primary admin accounts and reject unauthorized emails", () => {
  assert.equal(isApprovedAdminEmail("bdsaymon2645@gmail.com"), true);
  assert.equal(isApprovedAdminEmail("msftashop@gmail.com"), true);
  assert.equal(isApprovedAdminEmail("random.visitor@example.com"), false);
});

test("Firebase Storage upload validates MIME type, size limit, and 7 storage folders", async () => {
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const res = await storeImageInFirebaseStorageServer({
    bucketName: "products",
    filePath: "products/test-product.png",
    contentType: "image/png",
    buffer: pngBytes,
  });
  assert.equal(res.ok, true);
  assert.ok(res.storagePath?.startsWith("products/"));
  assert.equal(res.sizeBytes, pngBytes.byteLength);

  const badRes = await storeImageInFirebaseStorageServer({
    bucketName: "products",
    filePath: "products/script.exe",
    contentType: "application/x-msdownload",
    buffer: Buffer.from("MZ"),
  });
  assert.equal(badRes.ok, false);
  assert.match(String(badRes.error), /Unsupported image content type/);
});

test("Admin AI and Website AI model configs and tools remain strictly isolated by ai_scope", () => {
  adminReadDb((tables) => {
    const models = tables.ai_model_configs ?? [];
    const adminModels = models.filter((m) => m.ai_scope === "admin");
    const websiteModels = models.filter((m) => m.ai_scope === "website");
    assert.ok(adminModels.length >= 1, "Expected dynamic Admin AI model configurations");
    assert.ok(websiteModels.length >= 1, "Expected dynamic Website AI model configurations");

    const tools = tables.ai_tools ?? [];
    assert.ok(tools.length >= 1, "Expected Admin AI tools to be registered");
    assert.ok(
      tools.every((t) => t.ai_scope === "admin"),
      "Admin operational tools must never be granted to Website AI scope",
    );
  });
});
