import type { ReactNode } from "react";
import { Copy, CheckCircle2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { PaymentGateway } from "@/hooks/use-payment-gateways";

/* ------------------------------------------------------------------------- */
/* Logo tile                                                                 */
/* ------------------------------------------------------------------------- */

/** Gateway logo tile used across payment + wallet wizards. */
export function GatewayLogo({ gateway }: { gateway: PaymentGateway }) {
  if (gateway.logo_url)
    return (
      <img
        src={gateway.logo_url}
        alt={gateway.name}
        className="h-full w-full rounded-md bg-white object-contain p-0.5"
        loading="lazy"
      />
    );
  const kind = detectGatewayKind(gateway);
  const badgeStyle =
    kind === "bkash"
      ? "bg-[#E2136E] text-white"
      : kind === "nagad"
        ? "bg-[#F37021] text-white"
        : kind === "rocket"
          ? "bg-[#8C3494] text-white"
          : kind === "upay"
            ? "bg-[#0A8A3A] text-white"
            : "bg-[#1E1B4B] text-white";
  return (
    <span className={`grid h-full w-full place-items-center rounded-md text-xs font-black tracking-wide ${badgeStyle}`}>
      {gateway.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/* ------------------------------------------------------------------------- */
/* Gateway type detection                                                   */
/* ------------------------------------------------------------------------- */

export type GatewayKind = "bkash" | "nagad" | "rocket" | "upay" | "stc" | "barq" | "bank" | "card" | "crypto" | "other";

/**
 * Returns a normalized kind for a gateway based on its name + type. Order
 * matters: name-based detection wins over type-based fallback so that, for
 * example, a bank-transfer gateway named "bKash Bank" still surfaces as bKash.
 */
export function detectGatewayKind(gateway?: Pick<PaymentGateway, "name" | "type"> | null): GatewayKind {
  if (!gateway) return "other";
  const n = String(gateway.name ?? "").toLowerCase();
  const t = String(gateway.type ?? "").toLowerCase();
  if (n.includes("bkash") || n.includes("bikash")) return "bkash";
  if (n.includes("nagad")) return "nagad";
  if (n.includes("rocket")) return "rocket";
  if (n.includes("upay")) return "upay";
  if (n.includes("stc")) return "stc";
  if (n.includes("barq")) return "barq";
  if (t.includes("crypto") || t.includes("bitcoin") || t.includes("usdt")) return "crypto";
  if (t.includes("bank")) return "bank";
  if (t.includes("card") || t.includes("visa") || t.includes("master")) return "card";
  return "other";
}

/* ------------------------------------------------------------------------- */
/* Gateway-specific copy                                                     */
/* ------------------------------------------------------------------------- */

export type GatewayCopy = {
  /** Localized USSD short-code shown to the user. Empty string = not applicable. */
  ussd: string;
  /** Whether the user is asked to dial a USSD code. */
  hasUssd: boolean;
  /** Localized step label, e.g. "Send Money", "Transfer", "Pay". */
  actionLabel: string;
  /** Where to find the TrxID, in localized copy. */
  trxHint: string;
  /** Whether the gateway expects a phone number (most MFS) vs an account ID. */
  expectsPhone: boolean;
};

const GATEWAY_COPY: Record<GatewayKind, GatewayCopy> = {
  bkash: {
    ussd: "*247#",
    hasUssd: true,
    actionLabel: "Send Money",
    trxHint: "bKash confirmation SMS-এর TrxID কপি করে এখানে পেস্ট করুন।",
    expectsPhone: true,
  },
  nagad: {
    ussd: "*167#",
    hasUssd: true,
    actionLabel: "Send Money",
    trxHint: "Nagad confirmation SMS থেকে Transaction ID কপি করুন।",
    expectsPhone: true,
  },
  rocket: {
    ussd: "*322#",
    hasUssd: true,
    actionLabel: "Send Money",
    trxHint: "Rocket confirmation-এ দেওয়া TrxID কপি করুন।",
    expectsPhone: true,
  },
  upay: {
    ussd: "*568#",
    hasUssd: true,
    actionLabel: "Send Money",
    trxHint: "Upay confirmation-এ দেওয়া TrxID কপি করুন।",
    expectsPhone: true,
  },
  stc: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Transfer",
    trxHint: "STC Pay অ্যাপের transaction history থেকে TrxID কপি করুন।",
    expectsPhone: true,
  },
  barq: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Transfer",
    trxHint: "Barq অ্যাপের transaction history থেকে TrxID কপি করুন।",
    expectsPhone: true,
  },
  bank: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Transfer",
    trxHint: "ব্যাংক transfer receipt-এর TrxID / Reference no. কপি করুন।",
    expectsPhone: false,
  },
  card: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Pay",
    trxHint: "কার্ড স্টেটমেন্ট বা ইমেইল confirmation-এর TrxID কপি করুন।",
    expectsPhone: false,
  },
  crypto: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Send",
    trxHint: "Wallet-এর transaction hash (TxID) কপি করুন।",
    expectsPhone: false,
  },
  other: {
    ussd: "",
    hasUssd: false,
    actionLabel: "Pay",
    trxHint: "Confirmation-এ দেওয়া TrxID কপি করুন।",
    expectsPhone: true,
  },
};

export function copyForKind(kind: GatewayKind): GatewayCopy {
  return GATEWAY_COPY[kind] ?? GATEWAY_COPY.other;
}

export function copyForGateway(
  gateway?: Pick<PaymentGateway, "name" | "type"> | null,
): GatewayCopy {
  return copyForKind(detectGatewayKind(gateway));
}

/* ------------------------------------------------------------------------- */
/* Gateway-specific colors                                                   */
/* ------------------------------------------------------------------------- */

const GATEWAY_INSTRUCTION: Record<GatewayKind, string> = {
  bkash: "bg-[#e2136e] border-[#e2136e] text-white",
  nagad: "bg-[#f37021] border-[#f37021] text-white",
  rocket: "bg-[#8c3494] border-[#8c3494] text-white",
  upay: "bg-[#0a8a3a] border-[#0a8a3a] text-white",
  stc: "bg-[#4f2d7f] border-[#4f2d7f] text-white",
  barq: "bg-[#0c2340] border-[#0c2340] text-white",
  bank: "bg-sky-700 border-sky-700 text-white",
  card: "bg-slate-800 border-slate-800 text-white",
  crypto: "bg-amber-600 border-amber-600 text-white",
  other: "bg-primary border-primary text-primary-foreground",
};

const GATEWAY_BUTTON: Record<GatewayKind, string> = {
  bkash: "bg-[#b30b56] hover:bg-[#8f0945] text-white",
  nagad: "bg-[#c45615] hover:bg-[#9c4411] text-white",
  rocket: "bg-[#6a2570] hover:bg-[#4d1b52] text-white",
  upay: "bg-[#076a2c] hover:bg-[#054e20] text-white",
  stc: "bg-[#3b215e] hover:bg-[#2a1745] text-white",
  barq: "bg-[#091a30] hover:bg-[#050f1c] text-white",
  bank: "bg-sky-800 hover:bg-sky-900 text-white",
  card: "bg-slate-900 hover:bg-black text-white",
  crypto: "bg-amber-600 hover:bg-amber-700 text-white",
  other: "bg-primary/90 hover:bg-primary text-primary-foreground",
};

const GATEWAY_GRADIENT: Record<GatewayKind, string> = {
  bkash: "from-[#e2136e] to-[#7a0a3d]",
  nagad: "from-[#f37021] to-[#a14414]",
  rocket: "from-[#8c3494] to-[#4d1b52]",
  upay: "from-[#0a8a3a] to-[#054e20]",
  stc: "from-[#4f2d7f] to-[#2a1745]",
  barq: "from-[#0c2340] to-[#050f1c]",
  bank: "from-sky-500 to-blue-800",
  card: "from-slate-700 to-slate-900",
  crypto: "from-amber-500 to-amber-800",
  other: "from-orange-400 to-orange-600",
};

export function gatewayInstructionTone(
  type?: string,
  name?: string,
): string {
  return GATEWAY_INSTRUCTION[detectGatewayKind({ type, name } as PaymentGateway)];
}

export function gatewayButtonTone(
  type?: string,
  name?: string,
): string {
  return GATEWAY_BUTTON[detectGatewayKind({ type, name } as PaymentGateway)];
}

/* ------------------------------------------------------------------------- */
/* Reusable instruction sub-blocks                                           */
/* ------------------------------------------------------------------------- */

/** A row that shows a label, a value, and a copy button. Used inside the
 * gateway-specific instruction card for "recipient number" + "amount". */
export function CopyableRow({
  label,
  value,
  copiedText = "কপি হয়েছে",
  tone = "light",
}: {
  label: string;
  value: string;
  copiedText?: string;
  tone?: "light" | "solid";
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Fallback for non-secure contexts
      const ta = document.createElement("textarea");
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* ignore */
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const valueClass =
    tone === "solid"
      ? "bg-white/15 text-white border border-white/20"
      : "bg-white text-black";

  const btnClass =
    tone === "solid"
      ? "bg-white text-black hover:bg-white/90"
      : "bg-black text-white hover:bg-black/85";

  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-bold uppercase tracking-wider opacity-90">
        {label}
      </div>
      <div className={`flex items-center gap-2 rounded-xl px-3 py-2.5 ${valueClass}`}>
        <span className="min-w-0 flex-1 truncate text-sm font-extrabold tracking-tight">
          {value}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label="Copy"
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${btnClass}`}
        >
          {copied ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {copiedText}
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              কপি
            </>
          )}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Step indicator                                                            */
/* ------------------------------------------------------------------------- */

/** Compact 3-step indicator. Replaces the duplicated inline indicator that
 * used to live in both `payment.tsx` and `wallet.tsx`. */
export function StepIndicator({
  step,
  total = 3,
  labels,
}: {
  step: number;
  total?: number;
  labels?: string[];
}) {
  return (
    <div className="mb-5 flex items-center justify-center gap-2">
      {Array.from({ length: total }).map((_, i) => {
        const s = i + 1;
        const active = step >= s;
        return (
          <div key={s} className="flex items-center gap-2">
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-black transition-all ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {s}
            </div>
            {labels?.[i] && active && (
              <span className="hidden text-[11px] font-bold tracking-wide text-foreground sm:inline">
                {labels[i]}
              </span>
            )}
            {s < total && (
              <div
                className={`h-0.5 w-6 transition-all ${
                  step > s ? "bg-primary" : "bg-muted"
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Trust banner                                                              */
/* ------------------------------------------------------------------------- */

/** Small "verified by SMS, secured by Supabase" banner used at the bottom of
 * the payment verification step. */
export function PaymentTrustBanner({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div
      className={`mt-4 flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800 ${className}`}
    >
      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="text-[11px] font-medium leading-snug">
        পেমেন্ট SMS-এর মাধ্যমে স্বয়ংক্রিয়ভাবে যাচাই হয়। আপনার TrxID পাওয়ার পর সাধারণত
        ৩০ সেকেন্ডের মধ্যে কনফার্মেশন দেওয়া হয়।
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Export of internal gradient helper (kept for back-compat)                 */
/* ------------------------------------------------------------------------- */

export function gatewayTone(type?: string): string {
  const t = String(type ?? "").toLowerCase();
  if (t.includes("crypto")) return GATEWAY_GRADIENT.crypto;
  if (t.includes("bank")) return GATEWAY_GRADIENT.bank;
  if (t.includes("mobile") || t.includes("stc") || t.includes("barq"))
    return GATEWAY_GRADIENT.barq;
  return GATEWAY_GRADIENT.other;
}

/** Higher-resolution helper used by the payment header. */
export function gatewayGradient(
  type?: string,
  name?: string,
): string {
  return GATEWAY_GRADIENT[detectGatewayKind({ type, name } as PaymentGateway)];
}

export function gatewayLabel(
  type?: string,
  name?: string,
): string {
  return detectGatewayKind({ type, name } as PaymentGateway);
}

/* ------------------------------------------------------------------------- */
/* Polling backoff helper                                                    */
/* ------------------------------------------------------------------------- */

/**
 * Returns the next poll delay in ms given the attempt count.
 * 0 → 3s, 1 → 5s, 2 → 8s, 3+ → 12s. Capped at 15s. After 10 attempts (~90s)
 * the caller should typically switch to a manual-retry UI.
 */
export function nextPollDelay(attempt: number): number {
  if (attempt <= 0) return 3000;
  if (attempt === 1) return 5000;
  if (attempt === 2) return 8000;
  if (attempt === 3) return 12000;
  return 15000;
}

/* ------------------------------------------------------------------------- */
/* TrxID normalizer                                                         */
/* ------------------------------------------------------------------------- */

/**
 * Trims, uppercases, and strips accidental whitespace from a TrxID pasted
 * from an SMS. Keeps only A-Z, 0-9, and dashes so the database index stays
 * consistent across users.
 */
export function normalizeTrxId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9-]/g, "");
}

/** Validates a TrxID based on its expected length (6-30 chars). */
export function isLikelyTrxId(raw: string): boolean {
  const v = normalizeTrxId(raw);
  return v.length >= 6 && v.length <= 30;
}

/** Validates a phone-like sender number (8-15 digits, optional +). */
export function isLikelyPhone(raw: string): boolean {
  const v = raw.replace(/[^\d+]/g, "");
  return v.length >= 8 && v.length <= 15;
}

/* ------------------------------------------------------------------------- */
/* Misc helpers                                                              */
/* ------------------------------------------------------------------------- */

export type GatewaySectionsProps = {
  gateway: PaymentGateway;
  amount: string; // already formatted with money.amount()
  symbol: string;
  /** Optional extra rows to render at the bottom of the instruction card. */
  extra?: ReactNode;
};

/**
 * Renders the full instructional card for a given gateway: header, recipient,
 * amount, USSD hint, then any extra rows supplied by the caller. The card
 * is self-contained — paste it into a payment or wallet step and it works.
 */
export function GatewayInstructionCard({
  gateway,
  amount,
  symbol,
  extra,
}: GatewaySectionsProps) {
  const kind = detectGatewayKind(gateway);
  const copy = copyForKind(kind);
  const account = gateway.account_value?.trim() || gateway.network?.trim() || "";

  return (
    <div
      className={`rounded-2xl border-2 p-4 ${gatewayInstructionTone(gateway.type, gateway.name)}`}
    >
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-12 w-16 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm">
          <GatewayLogo gateway={gateway} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            নিরাপদ পেমেন্ট • Secure
          </div>
          <div className="truncate text-sm font-extrabold">{gateway.name}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            প্রদেয়
          </div>
          <div className="text-base font-black">
            {amount} {symbol}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {account && (
          <CopyableRow label="প্রাপক নম্বর / একাউন্ট" value={account} tone="solid" />
        )}
        <CopyableRow label="পরিমাণ" value={`${amount} ${symbol}`} tone="solid" />

        {copy.hasUssd && copy.ussd && (
          <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[12px] font-medium">
            <span>অথবা ডায়াল করুনঃ</span>
            <code className="rounded-md bg-white/20 px-2 py-0.5 font-extrabold tracking-wider">
              {copy.ussd}
            </code>
          </div>
        )}

        {extra}
      </div>
    </div>
  );
}
