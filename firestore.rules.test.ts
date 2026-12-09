import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const rulesPath = path.resolve(process.cwd(), "firestore.rules");
const storageRulesPath = path.resolve(process.cwd(), "storage.rules");
const rulesContent = fs.readFileSync(rulesPath, "utf8");
const storageRulesContent = fs.readFileSync(storageRulesPath, "utf8");

test("Firestore rules cover all 28 required SMFTA SHOP collection groups", () => {
  const requiredMatches = [
    "/profiles/{profileId}",
    "/user_roles/{roleId}",
    "/products/{productId}",
    "/categories/{categoryId}",
    "/product_variants/{variantId}",
    "/product_images/{imageId}",
    "/offers/{offerId}",
    "/orders/{orderId}",
    "/payment_methods/{paymentId}",
    "/payments/{paymentRecordId}",
    "/wallet_transactions/{txId}",
    "/notifications/{notificationId}",
    "/chat_conversations/{convId}",
    "/chat_messages/{msgId}",
    "/reviews/{reviewId}",
    "/redeem_codes/{codeId}",
    "/vouchers/{voucherId}",
    "/partners/{partnerId}",
    "/partner_applications/{appId}",
    "/ai_api_keys/{providerId}",
    "/ai_model_configs/{configId}",
    "/ai_chats/{chatId}",
    "/ai_conversations/{convId}",
    "/ai_messages/{msgId}",
    "/ai_tools/{toolId}",
    "/ai_audit_logs/{logId}",
    "/ai_knowledge_base/{kbId}",
    "/copyright_policies/{policyId}",
    "/site_settings/{settingId}",
    "/import_history/{importId}",
    "/image_approval_queue/{queueId}",
    "/image_approval_history/{historyId}",
    "/admin_activity_logs/{activityId}",
    "/system_config/{configId}",
  ];

  for (const collectionMatch of requiredMatches) {
    assert.ok(
      rulesContent.includes(`match ${collectionMatch}`),
      `Missing Firestore security rule match for ${collectionMatch}`,
    );
  }
});

test("Firestore rules protect financial balances, admin RBAC, and plain-text API keys", () => {
  assert.ok(rulesContent.includes('request.resource.data.balance == resource.data.balance'));
  assert.ok(rulesContent.includes('!("api_key_plain" in request.resource.data)'));
  assert.ok(rulesContent.includes('resource.data.ai_scope == "website"'));
  assert.ok(rulesContent.includes('msftashop@gmail.com'));
});

test("Firebase Storage rules cover all 7 required directory namespaces", () => {
  const requiredFolders = [
    "/products/{allPaths=**}",
    "/categories/{allPaths=**}",
    "/banners/{allPaths=**}",
    "/offers/{allPaths=**}",
    "/branding/{allPaths=**}",
    "/user-uploads/{userId}/{allPaths=**}",
    "/support-attachments/{userId}/{allPaths=**}",
  ];
  for (const folder of requiredFolders) {
    assert.ok(
      storageRulesContent.includes(`match ${folder}`),
      `Missing Firebase Storage security rule match for ${folder}`,
    );
  }
});
