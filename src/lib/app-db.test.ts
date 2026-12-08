import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  executeDbQuery,
  executeDbRpc,
  authSignUp,
  authSignIn,
  resetAppDbCacheForTest,
  type AuthActor,
} from "./app-db.server";

const TEST_DB_PATH = path.resolve(process.cwd(), ".data", `jineshop-test-${process.pid}.json`);
process.env.JINESHOP_DB_FILE = TEST_DB_PATH;
resetAppDbCacheForTest();

after(() => {
  try {
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  } catch {
    // ignore cleanup errors
  }
});

const anonActor: AuthActor = { authenticated: false, isAdmin: false, userId: null, email: null };
const adminActor: AuthActor = {
  authenticated: true,
  isAdmin: true,
  userId: "admin-bdsaymon",
  email: "bdsaymon2645@gmail.com",
};

describe("Unified JineShop Server DB & RBAC", () => {
  it("seeds canonical JineShop categories, products, sliders, notice, and payment methods", () => {
    const cats = executeDbQuery({ table: "categories", action: "select" }, anonActor);
    const prods = executeDbQuery({ table: "products", action: "select" }, anonActor);
    const sliders = executeDbQuery({ table: "sliders", action: "select" }, anonActor);
    const notices = executeDbQuery({ table: "notices", action: "select" }, anonActor);
    const payments = executeDbQuery({ table: "payment_methods", action: "select" }, anonActor);

    assert.equal(cats.error, null);
    assert.equal(prods.error, null);
    assert.equal(cats.data.length, 7);
    assert.ok(prods.data.length >= 30, "expected seeded JineShop products");
    assert.ok(sliders.data.length >= 2, "expected seeded sliders");
    assert.ok(notices.data.length >= 1, "expected seeded notice");
    assert.ok(payments.data.length >= 3, "expected bKash/Nagad/Rocket payment methods");
  });

  it("blocks anonymous and non-admin mutations on catalog & settings", () => {
    const anonInsert = executeDbQuery(
      { table: "products", action: "insert", payload: { name: "Hacked", slug: "hacked" } },
      anonActor,
    );
    assert.ok(anonInsert.error, "anon insert on products must be denied");

    const anonOrders = executeDbQuery({ table: "orders", action: "select" }, anonActor);
    assert.ok(anonOrders.error, "anon select on orders must be denied");

    const anonSettings = executeDbQuery(
      { table: "app_config", action: "upsert", payload: { key: "site_name", value: { value: "Evil" } } },
      anonActor,
    );
    assert.ok(anonSettings.error, "anon upsert on app_config must be denied");
  });

  it("supports full Admin CRUD on products, sliders, and settings with disk persistence", () => {
    const created = executeDbQuery(
      {
        table: "products",
        action: "insert",
        payload: {
          name: "Test Diamond Pack",
          slug: "test-diamond-pack",
          category_id: "cat-ff-top-up",
          category_key: "ff-top-up",
          price: 150,
          stock: 50,
          status: "active",
        },
        single: true,
      },
      adminActor,
    );
    assert.equal(created.error, null);
    assert.equal(created.data.name, "Test Diamond Pack");

    const updated = executeDbQuery(
      {
        table: "products",
        action: "update",
        payload: { name: "Test Diamond Pack Edited", discount_percent: 10 },
        filters: [{ op: "eq", col: "id", val: created.data.id }],
        single: true,
      },
      adminActor,
    );
    assert.equal(updated.error, null);
    assert.equal(updated.data.name, "Test Diamond Pack Edited");

    // Reset memory cache to prove changes survive disk reload
    resetAppDbCacheForTest();

    const reloaded = executeDbQuery(
      {
        table: "products",
        action: "select",
        filters: [{ op: "eq", col: "id", val: created.data.id }],
        single: true,
      },
      anonActor,
    );
    assert.equal(reloaded.error, null);
    assert.equal(reloaded.data.name, "Test Diamond Pack Edited");

    const deleted = executeDbQuery(
      {
        table: "products",
        action: "delete",
        filters: [{ op: "eq", col: "id", val: created.data.id }],
      },
      adminActor,
    );
    assert.equal(deleted.error, null);
  });

  it("supports customer sign up, sign in, own order creation, blocks self-balance tampering, and supports admin wallet approval", () => {
    const signup = authSignUp({
      email: "buyer1@example.com",
      password: "BuyerPass123",
      name: "Buyer One",
      phone: "01711000001",
    });
    assert.equal(signup.ok, true);
    assert.ok(signup.session?.access_token.startsWith("jineshop_usr."));

    const signin = authSignIn({ email: "buyer1@example.com", password: "BuyerPass123" });
    assert.equal(signin.ok, true);
    const userId = signin.user!.id;

    const customerActor: AuthActor = {
      authenticated: true,
      isAdmin: false,
      userId,
      email: "buyer1@example.com",
    };

    // Customer cannot tamper with own wallet balance
    const tamper = executeDbQuery(
      {
        table: "profiles",
        action: "update",
        payload: { balance: 999999, full_name: "Buyer Updated" },
        filters: [{ op: "eq", col: "id", val: userId }],
        single: true,
      },
      customerActor,
    );
    assert.equal(tamper.error, null);
    assert.equal(Number(tamper.data.balance ?? 0), 0, "balance must not be self-editable");
    assert.equal(tamper.data.full_name, "Buyer Updated");

    // Customer requests wallet top-up, admin approves via RPC
    const topup = executeDbQuery(
      {
        table: "wallet_topups",
        action: "insert",
        payload: {
          user_id: userId,
          amount: 500,
          method: "bKash",
          sender_number: "01711000001",
          trx_id: "TRXTEST500",
          status: "pending",
        },
        single: true,
      },
      customerActor,
    );
    assert.equal(topup.error, null);

    // Customer cannot approve own topup
    const custApprove = executeDbRpc(
      "approve_wallet_topup",
      { _topup_id: topup.data.id },
      customerActor,
    );
    assert.ok(custApprove.error, "customer cannot invoke admin approve_wallet_topup RPC");

    // Admin approves topup
    const admApprove = executeDbRpc(
      "approve_wallet_topup",
      { _topup_id: topup.data.id },
      adminActor,
    );
    assert.equal(admApprove.error, null);
    assert.equal(Number(admApprove.data.balance), 500);

    // Customer places order and pays with wallet
    const order = executeDbQuery(
      {
        table: "orders",
        action: "insert",
        payload: {
          user_id: userId,
          product_name: "Free Fire BD",
          package_label: "25 Diamond",
          price: 23,
          player_id: "123456789",
          payment_method: "wallet",
          status: "pending",
        },
        single: true,
      },
      customerActor,
    );
    assert.equal(order.error, null);

    const paid = executeDbRpc(
      "pay_order_with_wallet",
      { _order_id: order.data.id, _amount: 23 },
      customerActor,
    );
    assert.equal(paid.error, null);
    assert.equal(Number(paid.data.balance), 477);
  });
});
