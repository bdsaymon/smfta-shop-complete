import { describe, test, expect } from "bun:test";
import { normalizeTrx, parsePaymentSms } from "@/lib/payment-sms";

describe("payment-sms", () => {
  test("normalizeTrx uppercases and strips non-alphanumeric", () => {
    expect(normalizeTrx("9a7b-6c5d")).toBe("9A7B6C5D");
    expect(normalizeTrx("  abc123  ")).toBe("ABC123");
    expect(normalizeTrx("")).toBe("");
  });

  test("parsePaymentSms extracts amount, trxId, sender", () => {
    const sms = "You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,200.00. TrxID 9A7B6C5D at 12/08/2026";
    const parsed = parsePaymentSms(sms);
    expect(parsed.amount).toBe(500);
    expect(parsed.trxId).toBe("9A7B6C5D");
    expect(parsed.sender).toBe("01712345678");
  });

  test("parsePaymentSms extracts amount, trxId, sender from nagad SMS", () => {
    const sms = "Cash In Tk 1,000.00 received from 01812345678. TxnID: BC12345678 Balance: Tk 2,000 Nagad";
    const parsed = parsePaymentSms(sms);
    expect(parsed.amount).toBe(1000);
    expect(parsed.trxId).toBe("BC12345678");
    expect(parsed.sender).toBe("01812345678");
    expect(parsed.method).toBe("nagad");
  });
});

describe("api key sha256 hashing", () => {
  test("produces consistent 64-char hex hash", async () => {
    const { createHash } = await import("node:crypto");
    const key = "msfta_pay_test_key_123";
    const hash1 = createHash("sha256").update(key).digest("hex");
    const hash2 = createHash("sha256").update(key).digest("hex");
    expect(hash1).toBe(hash2);
    expect(hash1.length).toBe(64);
  });

  test("different keys produce different hashes", async () => {
    const { createHash } = await import("node:crypto");
    const h1 = createHash("sha256").update("key-one").digest("hex");
    const h2 = createHash("sha256").update("key-two").digest("hex");
    expect(h1).not.toBe(h2);
  });
});

describe("rate limiting", () => {
  test("allows requests within limit", () => {
    const rateMap = new Map<string, number[]>();
    const checkRate = (userId: string, limit: number, windowMs: number) => {
      const now = Date.now();
      const hits = rateMap.get(userId) ?? [];
      const recent = hits.filter((t) => now - t < windowMs);
      rateMap.set(userId, recent);
      return recent.length < limit;
    };
    const recordHit = (userId: string) => {
      const hits = rateMap.get(userId) ?? [];
      hits.push(Date.now());
      rateMap.set(userId, hits);
    };

    const userId = "user-1";
    expect(checkRate(userId, 5, 60000)).toBe(true);
    for (let i = 0; i < 4; i++) {
      recordHit(userId);
      expect(checkRate(userId, 5, 60000)).toBe(true);
    }
    recordHit(userId);
    expect(checkRate(userId, 5, 60000)).toBe(false);
  });
});
