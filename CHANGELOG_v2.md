# Payment System Upgrade — v2.0

> **Version:** 2.0  
> **Date:** 2026-09-19  
> **Scope:** payment.tsx, wallet.tsx, GatewayVisuals.tsx, i18n locales (bn/en/ar)

This release upgrades the entire payment verification + wallet top-up flow. It
adds new gateway support, fixes long-standing UX rough edges, and brings the
flow closer to parity with production-grade Stripe/Razorpay-style checkouts.

---

## 1. New gateway types

The system used to only render proper colors for **bKash / Nagad / Rocket**.
Everything else fell back to the same generic primary color, which felt
broken on gateways like Upay, STC Pay, Barq, Bank Transfer, Card, and Crypto.

| Gateway    | Instruction tone              | Button tone                       |
|------------|-------------------------------|-----------------------------------|
| bKash      | deep pink `#e2136e`           | darker pink `#b30b56`             |
| Nagad      | orange `#f37021`              | darker orange `#c45615`           |
| Rocket     | purple `#8c3494`              | darker purple `#6a2570`           |
| **Upay**   | **green `#0a8a3a`** (NEW)     | **darker green `#076a2c`** (NEW)  |
| **STC Pay**| **purple `#4f2d7f`** (NEW)    | **darker purple `#3b215e`** (NEW) |
| **Barq**   | **navy `#0c2340`** (NEW)      | **darker navy `#091a30`** (NEW)   |
| **Bank**   | sky-700 (NEW)                 | sky-800 (NEW)                     |
| **Card**   | slate-800 (NEW)               | slate-900 (NEW)                   |
| **Crypto** | amber-600                     | amber-700                         |
| Other      | primary                       | primary/90                        |

The detection lives in `detectGatewayKind()` — it matches against both
`gateway.name` (so e.g. "bKash Bank Transfer" still picks bKash) and
`gateway.type` (so `type="bank"` falls back to bank colors).

---

## 2. Gateway-specific copy

Each gateway now has its own USSD code, action label, and TrxID-hint string.
Previously, the instruction card hardcoded `*247#` (bKash's USSD) for *every*
gateway — bKash, Nagad, Rocket, and any custom gateway all told the user to
dial `*247#`. That is fixed.

| Gateway | USSD   | Action label | Expects phone? |
|---------|--------|--------------|----------------|
| bKash   | `*247#`| Send Money   | yes            |
| Nagad   | `*167#`| Send Money   | yes            |
| Rocket  | `*322#`| Send Money   | yes            |
| Upay    | `*568#`| Send Money   | yes            |
| STC Pay | —      | Transfer     | yes            |
| Barq    | —      | Transfer     | yes            |
| Bank    | —      | Transfer     | no             |
| Card    | —      | Pay          | no             |
| Crypto  | —      | Send         | no             |

The form's "sender" input label now adapts: MFS gateways ask for "আপনার
মোবাইল নম্বর" while bank/card/crypto ask for "আপনার একাউন্ট / রেফারেন্স".
The phone validator only fires when the gateway expects a phone number.

---

## 3. Reusable `GatewayInstructionCard`

The instruction block used to be hand-rolled inside both `payment.tsx` and
`wallet.tsx`. They both had subtle differences and the wallet one was missing
the `<Select>` colors that payment.tsx had. They've been unified into a
single component:

```tsx
import { GatewayInstructionCard } from "@/components/site/GatewayVisuals";

<GatewayInstructionCard
  gateway={active}
  amount={money.amount(finalPrice)}
  symbol={money.symbol}
  extra={<MyExtraRows />}
/>
```

It renders the gateway header, two `<CopyableRow>` slots (recipient number +
amount), and the USSD hint when applicable. `extra` is a slot for caller-
specific content like the step-by-step instructions.

---

## 4. `CopyableRow` (with solid + light tones)

A new micro-component for "label + value + copy button" rows. Used in two
tones so it works on both light backgrounds (white card) and the colored
gateway instruction card (deep pink/orange/etc.).

- Has a clipboard fallback for non-secure contexts (older WebViews).
- Shows "কপি হয়েছে ✅" for 1.8s after copy.
- Has proper `aria-label` for screen readers.

---

## 5. TrxID normalization

SMS TrxIDs come in messy: spaces, lower-case, accidental punctuation. The new
`normalizeTrxId()` helper trims, uppercases, strips spaces, and keeps only
`A-Z0-9-`. Both the input field's `onChange` and `onPaste` apply it, so the
data hitting the database is always consistent. The same helper is used by
both the wallet top-up and the payment retry flow.

`isLikelyTrxId()` and `isLikelyPhone()` are also exported and used in the
"Submit" button's `disabled` prop — the button greys out until the input is
plausible, instead of the user clicking "Verify" and seeing a toast.

---

## 6. Live verification status improvements

**Timer.** A live `mm:ss` clock now ticks while we wait for verification.
A second 10-minute countdown warns the user when to escalate to WhatsApp.

**Backoff polling.** The old code polled `payment_verification_logs` every
3 seconds for the entire 10 minutes — that's 200 requests. The new code
uses exponential backoff via `nextPollDelay()`:

```
attempt 0 → 3s
attempt 1 → 5s
attempt 2 → 8s
attempt 3 → 12s
attempt 4+ → 15s (capped)
```

Five requests in the first 30 seconds (when SMS arrives fastest) and then
slowing down. Total ≈ 40 requests over 10 min instead of 200.

**Cancel & change gateway.** If a user realizes they sent money via the
wrong gateway, they can now click "Cancel & change gateway" and go back to
step 2 without abandoning the order.

**Manual "Check now" button.** Adds a small "Check now ↻" link that fires
`checkStatus()` on demand — useful when the SMS just arrived but the next
poll is still 12s away.

**Mobile-responsive retry form.** The retry block shows a separate
"sender mobile" input (only when the gateway expects a phone), and labels
the TrxID field with a copy-friendly placeholder.

---

## 7. Wallet: persistence, history, and safety

- **localStorage persistence** — last amount, method, and sender are saved.
  Next visit picks them up automatically.
- **Recent top-ups** — the balance card now shows the last 3 top-ups with
  status icons (verified / pending).
- **High-value warning** — amounts above 10,000 BDT show an amber warning.
  Common fraud amount, and the policy says these go to manual review.
- **Strict input validation** — sender number is checked with
  `isLikelyPhone()`; TrxID is normalized + length-checked.

---

## 8. Status banners

Replaced the tiny text banners with full visual states:

- ✅ **verified** — emerald banner with checkmark, link to /orders
- ⚠️ **manual_review** — amber banner explaining the team will check
- ❌ **duplicate** — rose banner explaining the TrxID was used
- ⏳ **pending / unpaid / failed** — blue banner with spinner showing
  remaining countdown

---

## 9. i18n

Added two keys (`payment.errProduct`, `payment.pageHeading`) to all three
locales (bn, en, ar). Existing keys reused; no breaking changes.

---

## 10. Files touched

| File                                          | Status   |
|-----------------------------------------------|----------|
| `src/components/site/GatewayVisuals.tsx`      | rewritten |
| `src/routes/payment.tsx`                      | rewritten |
| `src/routes/wallet.tsx`                       | rewritten |
| `src/i18n/locales/bn.json`                    | +2 keys  |
| `src/i18n/locales/en.json`                    | +2 keys  |
| `src/i18n/locales/ar.json`                    | +2 keys  |

## 11. Backwards compatibility

- All Supabase queries use the same columns and same payload shapes.
- The `/api/payments/submit-transaction-id` endpoint contract is unchanged
  (request body: `{ orderId, trxId, sender? }`).
- `wallet_topups` insert payload unchanged.
- `orders` insert payload unchanged.

No DB migrations required for this release.

---

## 12. Known limitations / next steps

- **Cross-shard realtime**: gateway config changes still go through Supabase
  realtime, but cross-shard (e.g. if you use the multi-shard DB scale in
  DEPLOY.md) is not yet propagated. Single-shard setups are unaffected.
- **Crypto confirmation**: the crypto path shows a generic "send to this
  address" card; we could later show a QR code per-gateway if
  `logo_url` is replaced with a per-gateway QR image stored in Supabase.
- **TrxID autocorrect**: We don't yet auto-strip leading non-alphanumerics
  like "TrxID 9A7B6C5D" → "9A7B6C5D". Easy follow-up if needed.
