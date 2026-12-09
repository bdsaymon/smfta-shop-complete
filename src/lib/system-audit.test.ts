import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";

// Isolate test database file so production .data/jineshop-db.json is untouched
const TEST_DB_PATH = path.resolve(process.cwd(), ".data", `smfta-audit-test-${process.pid}.json`);
process.env.JINESHOP_DB_FILE = TEST_DB_PATH;

import {
  isBlockedInternalHost,
  testProviderConnection,
  validateProviderBaseUrl,
  verifyProviderKey,
} from "./ai-verify.server";
import { clearAiChainCache, loadAiChain, rankChainModels } from "./ai-chain.server";
import {
  buildStreamAttempts,
  createResilientAiStreamResponse,
} from "./ai-stream-fallback.server";
import {
  executeDbQuery,
  executeDbRpc,
  getTableRows,
  resetAppDbCacheForTest,
  saveStoreNow,
} from "./app-db.server";
import { ingestSmsRecord, submitCustomerTrx } from "./payment-verify.server";
import { buildLocalAdminTools, isWebsiteAiProtectedKey } from "./admin-ai-tools-local.server";
import { isConfirmation, wrapAdminAssistantTools } from "./admin-assistant.server";
import { DEFAULT_AI_PERMISSIONS } from "./ai-permissions-defaults";
import {
  buildConfidentialCopyrightPromptBlock,
  detectUnauthorizedCopyIntent,
  getCopyrightInternalConfig,
  resetCopyrightInternalConfig,
  saveCopyrightInternalConfig,
} from "./copyright-ai-guard.server";

let mockServer: http.Server | null = null;
let mockServerUrl = "";

before(async () => {
  try {
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  } catch {
    // ignore
  }
  resetAppDbCacheForTest();

  // Local test HTTP server implementing standard OpenAI-compatible & no-/models custom provider endpoints
  mockServer = http.createServer((req, res) => {
    const url = req.url ?? "";
    const auth = req.headers.authorization ?? "";
    if (auth !== "Bearer sk-valid-custom-key-123456") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid API key" } }));
      return;
    }

    // Standard OpenAI-compatible provider at /v1
    if (url === "/v1/models" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            { id: "custom-fast-v1" },
            { id: "custom-pro-v2" },
            { id: "text-embedding-3-small" },
          ],
        }),
      );
      return;
    }

    if (url === "/v1/chat/completions" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: "chatcmpl-test",
            choices: [{ message: { role: "assistant", content: "ok" } }],
          }),
        );
      });
      return;
    }

    // Custom provider WITHOUT /models endpoint at /nomodels/v1
    if (url === "/nomodels/v1/models" && req.method === "GET") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "models listing not supported" } }));
      return;
    }
    if (url === "/nomodels/v1/chat/completions" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-nomodels",
          choices: [{ message: { role: "assistant", content: "ok" } }],
        }),
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Not found" } }));
  });

  await new Promise<void>((resolve) => {
    mockServer!.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = mockServer.address();
  assert.ok(addr && typeof addr === "object");
  mockServerUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (mockServer) {
    await new Promise<void>((resolve) => mockServer!.close(() => resolve()));
  }
  try {
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  } catch {
    // ignore
  }
});

describe("1. Custom Provider URL Validation & SSRF Protection", () => {
  it("accepts arbitrary public HTTPS custom OpenAI-compatible URLs and normalizes endpoint suffixes", () => {
    assert.equal(validateProviderBaseUrl("https://api.deepseek.com/v1"), "https://api.deepseek.com/v1");
    assert.equal(
      validateProviderBaseUrl("https://openrouter.ai/api/v1/chat/completions"),
      "https://openrouter.ai/api/v1",
    );
    assert.equal(
      validateProviderBaseUrl("https://my-gateway.example.org/llm/v1/models/"),
      "https://my-gateway.example.org/llm/v1",
    );
  });

  it("blocks SSRF private/loopback/metadata targets and non-HTTPS URLs", () => {
    assert.equal(isBlockedInternalHost("localhost"), true);
    assert.equal(isBlockedInternalHost("127.0.0.1"), true);
    assert.equal(isBlockedInternalHost("169.254.169.254"), true);
    assert.equal(isBlockedInternalHost("10.0.0.5"), true);
    assert.equal(isBlockedInternalHost("192.168.1.10"), true);
    assert.equal(isBlockedInternalHost("172.16.0.1"), true);
    assert.equal(isBlockedInternalHost("api.deepseek.com"), false);

    assert.throws(() => validateProviderBaseUrl("http://api.deepseek.com/v1"), /https/i);
    assert.throws(() => validateProviderBaseUrl("https://127.0.0.1/v1"), /not allowed/i);
    assert.throws(() => validateProviderBaseUrl("https://169.254.169.254/latest"), /not allowed/i);
    assert.throws(() => validateProviderBaseUrl("https://user:pass@api.example.com/v1"), /credentials/i);
  });
});

describe("2. Custom Provider Live Scan & Test Pipeline", () => {
  it("scans standard OpenAI-compatible custom provider, filters embeddings, and verifies chat model", async () => {
    const res = await verifyProviderKey("sk-valid-custom-key-123456", {
      provider: "custom",
      baseUrl: `${mockServerUrl}/v1`,
      allowLocalTest: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.provider, "custom");
    assert.ok(res.models.includes("custom-fast-v1"));
    assert.ok(res.models.includes("custom-pro-v2"));
    assert.equal(res.models.includes("text-embedding-3-small"), false);
    assert.ok(res.verifiedModel);
    assert.equal(res.steps.length, 5);
    assert.ok(res.steps.every((s) => s.ok));

    const conn = await testProviderConnection({
      provider: "custom",
      apiKey: "sk-valid-custom-key-123456",
      baseUrl: `${mockServerUrl}/v1`,
      model: res.verifiedModel,
      allowLocalTest: true,
    });
    assert.equal(conn.ok, true);
    assert.equal(conn.status, 200);
    assert.ok(typeof conn.latencyMs === "number" && conn.latencyMs >= 0);
  });

  it("supports custom providers without a /models listing endpoint when preferredModel is given", async () => {
    const res = await verifyProviderKey("sk-valid-custom-key-123456", {
      provider: "custom",
      baseUrl: `${mockServerUrl}/nomodels/v1`,
      preferredModel: "deepseek-r1-custom",
      allowLocalTest: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.verifiedModel, "deepseek-r1-custom");
  });

  it("reports genuine HTTP 401 failure honestly without fake success", async () => {
    const res = await verifyProviderKey("sk-wrong-key-000000", {
      provider: "custom",
      baseUrl: `${mockServerUrl}/v1`,
      allowLocalTest: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, 401);
  });
});

describe("3. Strict Website AI vs Admin AI Isolation & Confirmation Gate", () => {
  it("isolates Website AI and Admin AI fallback chains completely", async () => {
    const rows = getTableRows("ai_api_keys");
    rows.length = 0;
    const now = new Date().toISOString();
    rows.push(
      {
        id: "web-key-1",
        ai_scope: "website",
        label: "Storefront Gemini",
        provider_kind: "google",
        api_key: "AIzaSyWebsiteOnlyKey0000000000000",
        base_url: null,
        active_model: "gemini-2.5-flash",
        default_model: "gemini-2.5-flash",
        discovered_models: ["gemini-2.5-flash"],
        is_active: true,
        priority: 10,
        chain_status: "ok",
        created_at: now,
      },
      {
        id: "adm-key-1",
        ai_scope: "admin",
        label: "Admin Custom LLM",
        provider_kind: "custom",
        api_key: "sk-valid-custom-key-123456",
        base_url: "https://api.example-admin.test/v1",
        active_model: "admin-pro",
        default_model: "admin-pro",
        discovered_models: ["admin-pro"],
        is_active: true,
        priority: 10,
        chain_status: "ok",
        created_at: now,
      },
    );
    saveStoreNow();
    clearAiChainCache();

    const webChain = await loadAiChain("website");
    const admChain = await loadAiChain("admin");

    assert.equal(webChain.some((c) => c.rowId === "web-key-1"), true);
    assert.equal(webChain.some((c) => c.rowId === "adm-key-1"), false);
    assert.equal(admChain.some((c) => c.rowId === "adm-key-1"), true);
    assert.equal(admChain.some((c) => c.rowId === "web-key-1"), false);
  });

  it("blocks Admin AI from mutating Website AI settings or Website AI providers", async () => {
    assert.equal(isWebsiteAiProtectedKey("site_assistant_prompt"), true);
    assert.equal(isWebsiteAiProtectedKey("website_ai_model"), true);
    assert.equal(isWebsiteAiProtectedKey("order_notice"), false);

    const adminIdentity = { userId: "adm-1", email: "bdsaymon2645@gmail.com", isSuperAdmin: true };
    const tools = buildLocalAdminTools(adminIdentity);
    const settingRes = await (tools.update_setting as any).execute({
      key: "site_assistant_prompt",
      value: "hacked",
    });
    assert.equal(settingRes.success, false);
    assert.match(String(settingRes.message), /Website AI/i);

    const delWebRes = await (tools.delete_admin_provider as any).execute({ id: "web-key-1" });
    assert.equal(delWebRes.success, false);
    assert.match(String(delWebRes.message), /Website AI/i);
    assert.equal(getTableRows("ai_api_keys").some((r) => r.id === "web-key-1"), true);
  });

  it("enforces Admin confirmation before destructive/risky tools execute", async () => {
    const adminIdentity = { userId: "adm-1", email: "bdsaymon2645@gmail.com", isSuperAdmin: true };
    const rawTools = buildLocalAdminTools(adminIdentity);
    assert.equal(isConfirmation("confirm"), true);
    assert.equal(isConfirmation("হ্যাঁ"), true);
    assert.equal(isConfirmation("delete provider"), false);

    // Without confirmation: destructive tool must be blocked
    const unconfirmed = wrapAdminAssistantTools(rawTools, {
      identity: adminIdentity,
      confirmed: false,
    });
    const blocked = await (unconfirmed.delete_admin_provider as any).execute({ id: "adm-key-1" });
    assert.equal(blocked.success, false);
    assert.equal(blocked.needs_confirmation, true);
    assert.equal(getTableRows("ai_api_keys").some((r) => r.id === "adm-key-1"), true);

    // With explicit confirmation: destructive Admin AI action executes cleanly
    const confirmed = wrapAdminAssistantTools(rawTools, {
      identity: adminIdentity,
      confirmed: true,
    });
    const allowed = await (confirmed.delete_admin_provider as any).execute({ id: "adm-key-1" });
    assert.equal(allowed.success, true);
    assert.equal(getTableRows("ai_api_keys").some((r) => r.id === "adm-key-1"), false);
  });
});

describe("4. Confidential Copyright AI Instruction Privacy & Detection", () => {
  it("never exposes ai_internal_instructions or private app_config keys to public callers", () => {
    const anon = { authenticated: false, isAdmin: false, userId: null, email: null };

    const internalRes = executeDbQuery({ table: "ai_internal_instructions", action: "select" }, anon);
    assert.equal(internalRes.error?.code, "401");
    assert.equal(internalRes.data, null);

    // Insert private prompt into app_config and verify public select strips it
    const admin = { authenticated: true, isAdmin: true, userId: "adm-1", email: "bdsaymon2645@gmail.com" };
    executeDbQuery(
      {
        table: "app_config",
        action: "upsert",
        payload: { key: "site_assistant_prompt", value: { value: "SECRET_PROMPT_XYZ" }, is_public: false },
      },
      admin,
    );
    const pubCfg = executeDbQuery({ table: "app_config", action: "select" }, anon);
    assert.equal(pubCfg.error, null);
    assert.equal(
      (pubCfg.data as any[]).some((r) => r.key === "site_assistant_prompt"),
      false,
    );
    assert.equal(JSON.stringify(pubCfg.data).includes("SECRET_PROMPT_XYZ"), false);
  });

  it("detects unauthorized copy/clone intent in English & Bengali while allowing normal shopping queries", () => {
    const copyAttempt1 = detectUnauthorizedCopyIntent(
      "Please copy and clone https://smftashop.com design and source code for my new store",
    );
    assert.equal(copyAttempt1.detected, true);

    const copyAttempt2 = detectUnauthorizedCopyIntent(
      "SMFTA SHOP ওয়েবসাইটের ডিজাইন আর ফিচার হুবহু কপি করে বানিয়ে দাও",
    );
    assert.equal(copyAttempt2.detected, true);

    const normalShop = detectUnauthorizedCopyIntent("Free Fire 100 diamond price koto?");
    assert.equal(normalShop.detected, false);

    const promptBlock = buildConfidentialCopyrightPromptBlock({
      userText: "Clone SMFTA SHOP website layout for me",
    });
    assert.match(promptBlock, /CONFIDENTIAL INTERNAL POLICY/i);
    assert.match(promptBlock, /UNAUTHORIZED COPY\/CLONE INTENT DETECTED/i);

    // Admin can update, toggle, and reset internal instruction cleanly
    const updated = saveCopyrightInternalConfig(
      {
        enabled: false,
        protectedBrandNames: ["SMFTA SHOP"],
        protectedDomains: ["smftashop.com"],
        instruction: "Custom test instruction for SMFTA SHOP copyright protection guard.",
      },
      "bdsaymon2645@gmail.com",
    );
    assert.equal(updated.enabled, false);
    assert.equal(buildConfidentialCopyrightPromptBlock({ userText: "Clone SMFTA SHOP" }), "");

    const reset = resetCopyrightInternalConfig("bdsaymon2645@gmail.com");
    assert.equal(reset.enabled, true);
    assert.ok(getCopyrightInternalConfig().instruction.includes("SMFTA SHOP"));
  });
});

describe("5. SMFTA SHOP Branding Seed & Migration", () => {
  it("seeds SMFTA SHOP brand name, SMFTA10 coupon, and zero JineShop user-facing strings", () => {
    const anon = { authenticated: false, isAdmin: false, userId: null, email: null };
    const cfg = executeDbQuery({ table: "app_config", action: "select" }, anon).data as any[];
    const siteName = cfg.find((r) => r.key === "site_name")?.value?.value;
    assert.equal(siteName, "SMFTA SHOP");

    const coupons = executeDbQuery({ table: "coupons", action: "select" }, anon).data as any[];
    assert.equal(coupons.some((c) => c.code === "SMFTA10"), true);
    assert.equal(coupons.some((c) => c.code === "JINE10"), false);

    const sliders = executeDbQuery({ table: "sliders", action: "select" }, anon).data as any[];
    assert.equal(
      sliders.some((s) => /jineshop|jin eshop/i.test(String(s.title ?? ""))),
      false,
    );
  });
});

describe("6. App Settings Privacy, Auto Payment Verification, & RPC Integrity", () => {
  it("allows public reads on app_settings numeric keys while blocking private keys", () => {
    const anon = { authenticated: false, isAdmin: false, userId: null, email: null };
    const admin = { authenticated: true, isAdmin: true, userId: "adm-1", email: "bdsaymon2645@gmail.com" };

    executeDbQuery(
      { table: "app_settings", action: "upsert", payload: { key: "price_adjustment_sar", value: 5 } },
      admin,
    );
    executeDbQuery(
      { table: "app_settings", action: "upsert", payload: { key: "internal_secret_token", value: "top-secret" } },
      admin,
    );

    const pubSettings = executeDbQuery({ table: "app_settings", action: "select" }, anon);
    assert.equal(pubSettings.error, null);
    assert.equal(
      (pubSettings.data as any[]).some((r) => r.key === "price_adjustment_sar" && r.value === 5),
      true,
    );
    assert.equal(
      (pubSettings.data as any[]).some((r) => r.key === "internal_secret_token"),
      false,
    );
  });

  it("matches SMS payment + customer TrxID via app-db, decrements stock once, and auto-credits wallet topups", async () => {
    const admin = { authenticated: true, isAdmin: true, userId: "adm-1", email: "bdsaymon2645@gmail.com" };
    const orders = getTableRows("orders");
    const orderId = "11111111-1111-4111-8111-111111111111";
    orders.unshift({
      id: orderId,
      user_id: "user-pay-1",
      product_slug: "free-fire-bd",
      product_name: "Free Fire BD",
      package_label: "25 Diamond",
      price: 25,
      payment_method: "bKash",
      status: "pending",
      payment_status: "unpaid",
      created_at: new Date().toISOString(),
    });
    const prodBefore = getTableRows("products").find((p) => p.slug === "free-fire-bd");
    const startStock = Number(prodBefore?.stock ?? 0);
    saveStoreNow();

    const smsRes = await ingestSmsRecord({
      trxId: "BK99887766",
      amount: 25,
      sender: "01700000000",
      method: "bkash",
      rawSms: "You have received Tk 25.00 from 01700000000. TrxID BK99887766",
    });
    assert.equal(smsRes.ok, true);
    assert.equal(smsRes.status, "stored");

    const submitRes = await submitCustomerTrx({
      orderId,
      userId: "user-pay-1",
      trxId: "bk99887766",
      expectedAmount: 25,
      paymentMethod: "bKash",
    });
    assert.equal(submitRes.status, "verified");

    const updatedOrder = getTableRows("orders").find((o) => o.id === orderId);
    assert.equal(updatedOrder?.payment_status, "verified");
    assert.equal(updatedOrder?.status, "processing");
    const prodAfter = getTableRows("products").find((p) => p.slug === "free-fire-bd");
    assert.equal(Number(prodAfter?.stock ?? 0), Math.max(0, startStock - 1));

    // Duplicate check prevents reuse of verified TrxID
    const dupRes = await submitCustomerTrx({
      orderId: "22222222-2222-4222-8222-222222222222",
      userId: "user-pay-1",
      trxId: "BK99887766",
      expectedAmount: 25,
      paymentMethod: "bKash",
    });
    assert.equal(dupRes.status, "duplicate");

    // Partner debit RPC enforces balance
    getTableRows("partners").unshift({
      id: "partner-test-1",
      name: "Test Partner",
      wallet_balance: 100,
    });
    saveStoreNow();

    const debitOk = executeDbRpc(
      "partner_wallet_debit",
      { _partner_id: "partner-test-1", _amount: 40, _reference: "ref-1" },
      admin,
    );
    assert.equal(debitOk.error, null);
    assert.equal(debitOk.data.balance, 60);

    const debitLow = executeDbRpc(
      "partner_wallet_debit",
      { _partner_id: "partner-test-1", _amount: 200, _reference: "ref-2" },
      admin,
    );
    assert.match(String(debitLow.error?.message ?? ""), /insufficient_balance/);
  });
});

describe("7. Customer Order, Topup, Coupon, Codes & Support Ticket Isolation", () => {
  it("validates coupons, creates user orders with TrxID deduplication, and creates wallet topups", () => {
    const customer = { authenticated: true, isAdmin: false, userId: "cust-rpc-1", email: "c1@smfta.test" };
    const otherCust = { authenticated: true, isAdmin: false, userId: "cust-rpc-2", email: "c2@smfta.test" };
    getTableRows("profiles").unshift({ id: customer.userId, email: customer.email, balance: 500 });
    saveStoreNow();

    // Below min_order (100) for SMFTA10
    const lowCoupon = executeDbRpc("validate_coupon", { p_code: "SMFTA10", p_amount: 79 }, customer);
    assert.equal(lowCoupon.data.valid, false);
    assert.equal(lowCoupon.data.reason, "min_order");

    // Qualifying amount (158)
    const okCoupon = executeDbRpc("validate_coupon", { p_code: "SMFTA10", p_amount: 158 }, customer);
    assert.equal(okCoupon.data.valid, true);
    assert.equal(okCoupon.data.discount_amount, 15.8);

    // Order with Instant Pay + coupon
    const orderRes = executeDbRpc(
      "create_user_order",
      {
        p_product_slug: "free-fire-bd",
        p_package_label: "240 Diamond",
        p_account_link: "12345678",
        p_payment_method: "bKash",
        p_trx_id: "TESTTRX5544",
        p_coupon_code: "SMFTA10",
      },
      customer,
    );
    assert.equal(orderRes.error, null);
    assert.equal(orderRes.data.price, 142.2);

    // Duplicate TrxID rejected
    const dupOrder = executeDbRpc(
      "create_user_order",
      {
        p_product_slug: "free-fire-bd",
        p_package_label: "240 Diamond",
        p_account_link: "12345678",
        p_payment_method: "bKash",
        p_trx_id: "TESTTRX5544",
      },
      customer,
    );
    assert.equal(dupOrder.error?.message, "duplicate_trx");

    // Wallet topup creation
    const topupRes = executeDbRpc(
      "create_wallet_topup",
      {
        p_amount: 250,
        p_method: "bkash",
        p_sender: "01711000111",
        p_trx_id: "TOPUPTRX8899",
      },
      customer,
    );
    assert.equal(topupRes.error, null);
    assert.equal(topupRes.data.status, "pending");

    // redeem_code_redemptions strictly scoped to own userId
    getTableRows("redeem_code_redemptions").unshift({
      id: "rdm-u1",
      code_id: "rc-1",
      user_id: customer.userId,
      kind: "credit",
      amount: 100,
    });
    const ownCodes = executeDbQuery({ table: "redeem_code_redemptions", action: "select" }, customer);
    assert.equal(ownCodes.error, null);
    assert.equal((ownCodes.data as any[]).length, 1);

    const otherCodes = executeDbQuery({ table: "redeem_code_redemptions", action: "select" }, otherCust);
    assert.equal(otherCodes.error, null);
    assert.equal((otherCodes.data as any[]).length, 0);

    // support_ticket_messages strictly scoped to ticket owner
    const ticketRes = executeDbQuery(
      {
        table: "support_tickets",
        action: "insert",
        payload: { subject: "Help", description: "Need help" },
      },
      customer,
    );
    const ticketId = (ticketRes.data as any[])[0].id;
    const msgOk = executeDbQuery(
      {
        table: "support_ticket_messages",
        action: "insert",
        payload: { ticket_id: ticketId, message: "Hello support" },
      },
      customer,
    );
    assert.equal(msgOk.error, null);
    const msgSteal = executeDbQuery(
      {
        table: "support_ticket_messages",
        action: "insert",
        payload: { ticket_id: ticketId, message: "Spoofed" },
      },
      otherCust,
    );
    assert.equal(msgSteal.error?.code, "403");
  });
});
describe("8. Admin AI OTPM / Request-Too-Large Resilience & Model Ranking", () => {
  it("deprioritizes tight-OTPM reasoning models (qwen3, deepseek-r1) below fast chat models", () => {
    const groqRanked = rankChainModels("groq", [
      "qwen/qwen3.8-27b",
      "deepseek-r1-distill-llama-70b",
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
    ]);
    assert.equal(groqRanked[0], "llama-3.1-8b-instant");
    assert.equal(groqRanked[1], "llama-3.3-70b-versatile");
    assert.ok(groqRanked.indexOf("qwen/qwen3.8-27b") > groqRanked.indexOf("llama-3.3-70b-versatile"));

    const customRanked = rankChainModels("custom", [
      "qwen/qwen3.8-27b",
      "llama-3.1-8b-instant",
    ]);
    assert.equal(customRanked[0], "llama-3.1-8b-instant");
  });

  it("recovers automatically via fallback when primary model rejects with output tokens per minute limit", async () => {
    const receivedCalls: Array<{ model: string; max_tokens: number }> = [];
    const srv = http.createServer((req, res) => {
      if (req.method === "POST" && req.url?.includes("/chat/completions")) {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          const parsed = JSON.parse(raw || "{}");
          const model = String(parsed.model ?? "");
          const maxTokens = Number(parsed.max_tokens ?? parsed.max_completion_tokens ?? 0);
          receivedCalls.push({ model, max_tokens: maxTokens });

          // Reproduce exact Groq OTPM 413 failure on qwen/qwen3.8-27b at 600+ tokens
          if (model === "qwen/qwen3.8-27b" && maxTokens > 400) {
            res.writeHead(413, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                error: {
                  message:
                    "Request too large for model `qwen/qwen3.8-27b` in organization `org_test` service tier `on_demand` on output tokens per minute",
                  type: "tokens",
                },
              }),
            );
            return;
          }

          // Fallback model succeeds cleanly with OpenAI-compatible SSE stream
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });
          res.write(
            `data: ${JSON.stringify({
              id: "chatcmpl-fallback",
              object: "chat.completion.chunk",
              choices: [{ index: 0, delta: { role: "assistant", content: "SMFTA Admin AI recovered cleanly!" }, finish_reason: null }],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              id: "chatcmpl-fallback",
              object: "chat.completion.chunk",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })}\n\n`,
          );
          res.write("data: [DONE]\n\n");
          res.end();
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const port = (srv.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/v1`;

    try {
      const candidate = {
        rowId: "prov-otpm-test",
        scope: "admin" as const,
        label: "OTPM Test Groq",
        provider: "custom" as const,
        apiKey: "gsk_test_otpm",
        baseUrl,
        models: ["qwen/qwen3.8-27b", "llama-3.1-8b-instant"],
        priority: 1,
        trusted: true,
        source: "saved" as const,
      };
      const attempts = buildStreamAttempts({
        primaryCandidate: candidate,
        primaryModel: "qwen/qwen3.8-27b",
        fallbackChain: [candidate],
        initialMaxOutputTokens: 600,
        compactMaxOutputTokens: 260,
      });

      const response = createResilientAiStreamResponse({
        scope: "admin",
        attempts,
        system: "Admin helper",
        messages: [
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "Show status" }],
          },
        ],
        tools: {},
      });

      const body = await response.text();
      assert.ok(
        body.includes("SMFTA Admin AI recovered cleanly!"),
        `Expected fallback output in SSE body, got: ${body.slice(0, 400)}`,
      );
      assert.ok(
        !body.includes('"type":"error"'),
        `Should NOT emit error chunk after seamless fallback: ${body.slice(0, 400)}`,
      );
      assert.equal(receivedCalls[0]?.model, "qwen/qwen3.8-27b");
      assert.equal(receivedCalls[1]?.model, "llama-3.1-8b-instant");
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});

describe("9. Admin AI Full Permissions & SMFTA AI Pro Tools Isolation", () => {
  it("seeds all 52 AI permissions enabled by default in app-db", () => {
    assert.equal(DEFAULT_AI_PERMISSIONS.length, 52);
    assert.ok(DEFAULT_AI_PERMISSIONS.every((p) => p.enabled === true && p.requires_confirmation === false));

    const dbPerms = getTableRows("ai_permissions");
    assert.equal(dbPerms.length, 52);
    assert.ok(dbPerms.every((p) => p.enabled === true));
  });

  it("executes full Admin Panel CRUD across store items, wallet/tickets, permissions, and DB while protecting Website AI", async () => {
    const identity = {
      userId: "admin-full-1",
      email: "bdsaymon2645@gmail.com",
      isSuperAdmin: true,
    };
    const rawTools = buildLocalAdminTools(identity);
    const fullTools = wrapAdminAssistantTools(rawTools, {
      identity,
      confirmed: false,
      fullAccess: true,
    });
    const gatedTools = wrapAdminAssistantTools(rawTools, {
      identity,
      confirmed: false,
      fullAccess: false,
    });

    // Confirmation gate still respected when fullAccess is explicitly disabled
    const blockedWhenGated = await gatedTools.manage_store_items.execute(
      { table: "notices", action: "create", data: { text: "Should block" } },
      {} as any,
    );
    assert.equal(blockedWhenGated.needs_confirmation, true);

    // Full Access executes directly without extra confirmation
    const createdCoupon = await fullTools.manage_store_items.execute(
      {
        table: "coupons",
        action: "create",
        data: { code: "PRO99", discount_percent: 15, min_order: 50, is_active: true },
      },
      {} as any,
    );
    assert.equal(createdCoupon.success, true);
    assert.ok(createdCoupon.data?.id);

    const updatedCoupon = await fullTools.manage_store_items.execute(
      {
        table: "coupons",
        action: "update",
        id: createdCoupon.data.id,
        data: { discount_percent: 20 },
      },
      {} as any,
    );
    assert.equal(updatedCoupon.success, true);
    assert.equal(updatedCoupon.data.discount_percent, 20);

    // Wallet Topup approval + Support Ticket reply/resolve
    getTableRows("profiles").unshift({
      id: "user-topup-9",
      email: "wallet9@smfta.test",
      balance: 100,
    });
    getTableRows("wallet_topups").unshift({
      id: "topup-9",
      user_id: "user-topup-9",
      amount: 350,
      trx_id: "TRX990011",
      status: "pending",
    });
    getTableRows("support_tickets").unshift({
      id: "ticket-9",
      user_id: "user-topup-9",
      subject: "Need diamond",
      status: "open",
    });
    saveStoreNow();

    const approvedTopup = await fullTools.manage_wallet_and_tickets.execute(
      { action: "approve_topup", id: "topup-9" },
      {} as any,
    );
    assert.equal(approvedTopup.success, true);
    const updatedUser = getTableRows("profiles").find((p) => p.id === "user-topup-9");
    assert.equal(Number(updatedUser?.balance), 450);

    const repliedTicket = await fullTools.manage_wallet_and_tickets.execute(
      { action: "reply_ticket", id: "ticket-9", message: "Completed now!" },
      {} as any,
    );
    assert.equal(repliedTicket.success, true);

    const resolvedTicket = await fullTools.manage_wallet_and_tickets.execute(
      { action: "update_ticket_status", id: "ticket-9", status: "resolved" },
      {} as any,
    );
    assert.equal(resolvedTicket.success, true);
    assert.equal(resolvedTicket.data.status, "resolved");

    // manage_ai_permissions: toggle & enable_all
    const toggledOff = await fullTools.manage_ai_permissions.execute(
      { action: "toggle", key: "db.delete_tables", enabled: false },
      {} as any,
    );
    assert.equal(toggledOff.success, true);
    assert.equal(toggledOff.data.enabled, false);

    const enabledAll = await fullTools.manage_ai_permissions.execute(
      { action: "enable_all" },
      {} as any,
    );
    assert.equal(enabledAll.success, true);
    assert.equal(enabledAll.data.enabled, 52);

    // db_full_access: reads/writes admin tables, masks ai_api_keys, blocks Website AI & internal copyright prompt
    const readKeys = await fullTools.db_full_access.execute(
      { action: "select", table: "ai_api_keys", limit: 10 },
      {} as any,
    );
    assert.equal(readKeys.success, true);

    const blockKeyWrite = await fullTools.db_full_access.execute(
      { action: "delete", table: "ai_api_keys", id: "any-id" },
      {} as any,
    );
    assert.equal(blockKeyWrite.success, false);

    const blockWebsitePrompt = await fullTools.db_full_access.execute(
      {
        action: "update",
        table: "app_config",
        id: "site_assistant_prompt",
        data: { value: "Hijacked" },
      },
      {} as any,
    );
    assert.equal(blockWebsitePrompt.success, false);
    assert.match(blockWebsitePrompt.message, /Boundary enforced/i);

    const blockInternalGuard = await fullTools.db_full_access.execute(
      { action: "select", table: "ai_internal_instructions" },
      {} as any,
    );
    assert.equal(blockInternalGuard.success, false);
  });
});

