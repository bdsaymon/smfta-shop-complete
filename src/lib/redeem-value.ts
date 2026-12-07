// v9.1 (L-14) — রিডিম কোডের `value` (ফ্রি-টেক্সট) থেকে ওয়ালেট
// ক্রেডিট / ডিসকাউন্টের ম্যাপিং।
//
// সমস্যা ছিল: `redeem_codes.value` ছিল ফ্রি-টেক্সট ("৳ ৫০০ বা ২৫%") —
// ওয়ালেটে কত ক্রেডিট দেবে তার কোনো ম্যাপিং ছিল না। ইউজার-সাইডে রিডিম
// করার ফ্লো এখনো নেই (`/codes` চিরতরে খালি — L-14-এর বাকি অংশ);
// তাই এই ম্যাপিংটাই একমাত্র জায়গা যেখানে value-র মানে ঠিক হয়, আর
// অ্যাডমিনের redeem পেজ (create/update) এটা দিয়ে যাচাই করে — বোঝা
// না গেলে কোড সেভই হয় না, ভুল ক্রেডিট দেওয়ার পথ বন্ধ। ভবিষ্যতে
// ইউজার-সাইড রিডিম ফ্লো বানালে সেটাও এই `parseRedeemValue`-ই
// ব্যবহার করবে — দ্বিতীয় কোনো পার্সার বানানো যাবে না।
//
// নিয়ম:
//   - টাকার অঙ্ক ("৳ ৫০০", "500", "500 টাকা", "BDT 500") → ওই অঙ্ক
//     ওয়ালেটে ক্রেডিট (`{ kind: "credit", amount }`)।
//   - শতাংশ ("২৫%", "25%") → ডিসকাউন্ট, ওয়ালেট ক্রেডিট নয়
//     (`{ kind: "discount", percent }`) — রিডিম ফ্লোতে ডিসকাউন্ট
//     হিসেবে প্রয়োগ করতে হবে; ডিসকাউন্ট প্রয়োগের পথ না থাকলে
//     পরিষ্কার বার্তা দেখাতে হবে যে এটা ডিসকাউন্ট কোড, ক্রেডিট নয়।
//   - একসাথে টাকা ও শতাংশ ("৳ ৫০০ বা ২৫%") → অস্পষ্ট, `unknown` —
//     আন্দাজে একটাকে বেছে নেওয়া হয় না।
//   - বোঝা না গেলে → `unknown`, কখনো ০ ক্রেডিট বা আন্দাজে অঙ্ক নয়।
// বাংলা সংখ্যা (০-৯) ও ইংরেজি সংখ্যা দুটোই পার্স করা হয়; "৳",
// "টাকা", "BDT", "%" চিহ্ন সামলানো হয়।

export type RedeemValue =
  | { kind: "credit"; amount: number; label: string }
  | { kind: "discount"; percent: number; label: string }
  | { kind: "unknown"; reason: string };

const BN_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

/** বাংলা সংখ্যাকে ইংরেজি সংখ্যায় বদলায় ("৫০০" → "500")। */
export function toEnglishDigits(value: string): string {
  return value.replace(/[০-৯]/g, (ch) => BN_DIGITS[ch] ?? ch);
}

// ক্রেডিটের সর্বোচ্চ অঙ্ক — ম্যানুয়াল টপ-আপের সীমার (১০,০০,০০০)
// সাথে মিলিয়ে রাখা হয়েছে; এর বেশি অঙ্ক ভুল-টাইপ ধরে নেওয়া হয়।
export const MAX_REDEEM_CREDIT = 1_000_000;

function isDiscountMarker(value: string): boolean {
  return value.includes("%") || value.includes("শতাংশ") || /percent/i.test(value);
}

export function parseRedeemValue(raw: string | null | undefined): RedeemValue {
  const normalized = toEnglishDigits(String(raw ?? "")).trim();
  if (!normalized) {
    return { kind: "unknown", reason: "মূল্য লেখা হয়নি — টাকার অঙ্ক (যেমন ৳ ৫০০) অথবা শতাংশ (যেমন ২৫%) লিখুন।" };
  }

  if (isDiscountMarker(normalized)) {
    // শতাংশের পাশে টাকার অঙ্কও থাকলে অস্পষ্ট — যেমন "৳ ৫০০ বা ২৫%"।
    // শতাংশের অংশটুকু সরিয়ে দেখো আর কোনো সংখ্যা পড়ে আছে কি না।
    const withoutPercent = normalized
      .replace(/\d+(?:\.\d+)?\s*(%|শতাংশ|percent)/gi, "")
      .replace(/[৳,]/g, "")
      .replace(/টাকা|bdt|tk/i, "");
    if (/\d/.test(withoutPercent)) {
      return {
        kind: "unknown",
        reason: "একসাথে টাকা ও শতাংশ লেখা আছে — একটাই লিখুন: টাকার অঙ্ক (যেমন ৳ ৫০০) অথবা শতাংশ (যেমন ২৫%)।",
      };
    }
    const match = normalized.match(/(\d+(?:\.\d+)?)\s*(?:%|শতাংশ|percent)/i);
    const percent = match ? Number(match[1]) : NaN;
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return { kind: "unknown", reason: "শতাংশ বোঝা যায়নি — ১ থেকে ১০০-এর মধ্যে লিখুন (যেমন ২৫%)।" };
    }
    return {
      kind: "discount",
      percent,
      label: `${percent}% ডিসকাউন্ট (ওয়ালেট ক্রেডিট নয়)`,
    };
  }

  // টাকার অঙ্ক: মুদ্রা-চিহ্ন/শব্দ ও কমা সরিয়ে শুধু সংখ্যাটা নাও।
  const cleaned = normalized
    .replace(/[৳,]/g, "")
    .replace(/টাকা|bdt|tk/i, "")
    .trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return {
      kind: "unknown",
      reason: "মূল্য বোঝা যায়নি — টাকার অঙ্ক (যেমন ৳ ৫০০) অথবা শতাংশ (যেমন ২৫%) লিখুন।",
    };
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { kind: "unknown", reason: "অঙ্কটি ০-এর বেশি হতে হবে।" };
  }
  if (amount > MAX_REDEEM_CREDIT) {
    return { kind: "unknown", reason: `অঙ্কটি অনেক বড় — সর্বোচ্চ ৳ ${MAX_REDEEM_CREDIT.toLocaleString("en-IN")} পর্যন্ত।` };
  }
  return { kind: "credit", amount, label: `৳ ${amount.toLocaleString("en-IN")} ওয়ালেট ক্রেডিট` };
}

/** টেবিল/টোস্টে দেখানোর মতো এক লাইনের বাংলা ব্যাখ্যা। */
export function describeRedeemValue(raw: string | null | undefined): string {
  const parsed = parseRedeemValue(raw);
  if (parsed.kind === "unknown") return `বোঝা যায়নি — ${parsed.reason}`;
  return parsed.label;
}
