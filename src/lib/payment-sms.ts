/**
 * Parser for raw bKash / Nagad / Rocket confirmation SMS text that an admin
 * pastes into the Admin Assistant chat.
 *
 * Typical shapes:
 *  "You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,200.00. TrxID 9A7B6C5D at 12/08/2026"
 *  "Cash In Tk 1,000.00 received from 01812345678. TxnID: BC12345678 Balance: Tk 2,000"
 */
export type ParsedPaymentSms = {
  amount: number | null;
  trxId: string | null;
  sender: string | null;
  method: "bkash" | "nagad" | "rocket" | "unknown";
};

export function normalizeTrx(value: string | null | undefined) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function parsePaymentSms(raw: string): ParsedPaymentSms {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();

  const method: ParsedPaymentSms["method"] = lower.includes("bkash")
    ? "bkash"
    : lower.includes("nagad")
      ? "nagad"
      : lower.includes("rocket")
        ? "rocket"
        : "unknown";

  // Transaction id: explicit label first, else a standalone alphanumeric code.
  let trxId: string | null = null;
  const labelled = text.match(
    /(?:trx\s*id|trxid|txn\s*id|txnid|transaction\s*id|trx|টিআরএক্স)\s*[:#-]?\s*([A-Za-z0-9]{6,20})/i,
  );
  if (labelled) trxId = labelled[1]!;
  if (!trxId) {
    const codes = text.match(/\b(?=[A-Za-z0-9]{8,12}\b)(?=[^\s]*[A-Za-z])(?=[^\s]*\d)[A-Za-z0-9]+\b/g);
    if (codes?.length) trxId = codes[codes.length - 1]!;
  }

  // Amount: prefer the amount next to received/cash in, ignore Fee/Balance.
  let amount: number | null = null;
  const num = (s: string) => Number(s.replace(/,/g, ""));
  // Amount written BEFORE the verb ("Tk 250 received"), which is the common shape.
  const before = text.match(
    /(?:tk|৳|bdt)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:\w+\s+){0,3}?(?:received|recieved|credited|deposited|added)/i,
  );
  // Amount written AFTER the verb ("received Tk 500", "Cash In Tk 1,000").
  const after = text.match(
    /(?:received|recieved|cash\s*in|deposit(?:ed)?|payment\s*of|amount)\D{0,20}?(?:tk|৳|bdt)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  );
  const leading = text.match(/(?:tk|৳|bdt)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  for (const m of [before, after, leading]) {
    if (!m) continue;
    const value = num(m[1]!);
    // Never mistake a mobile number for an amount.
    if (!Number.isFinite(value) || value <= 0 || /^\d{10,}$/.test(m[1]!.replace(/,/g, ""))) continue;
    amount = value;
    break;
  }
  if (amount !== null && !Number.isFinite(amount)) amount = null;

  // Sender: a Bangladeshi mobile number (11 digits starting 01, optional +88).
  const senderMatch = text.match(/(?:\+?88)?(01[0-9]{9})/);
  const sender = senderMatch ? senderMatch[1]! : null;

  return { amount, trxId: trxId ? trxId.toUpperCase() : null, sender, method };
}