# Security hardening — MSFTA SHOP admin

Date: 2026-10-12
Scope: findings from the two-repo admin audit (msfta-admin ↔ msfta-user).

**Status: nothing has been applied to any database.** There is no Supabase
connection configured right now (`.env.local` holds placeholders). Everything
below is prepared locally and is ready to run when credentials are available.

---

## One correction to the audit report

The audit report I gave earlier said `orders.payment_status` defaults to
`'pending'`. That was wrong. It defaults to **`'unpaid'`**:

```sql
-- supabase/migrations/20260819212033_30ca1ebd-70e9-4c0a-865b-2daa205baa58.sql:78
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
```

The value set `pending | verified | manual_review | duplicate | failed` I
quoted belongs to `payment_verification_logs.status`, not to
`orders.payment_status`.

The real domain of `orders.payment_status` is the three values the code
actually writes:

| Value | Written by | File |
|---|---|---|
| `unpaid` | column default | migration above |
| `verified` | auto-verifier, admin review | `src/lib/payment-verify.server.ts:50`, `src/routes/admin/payment-verification.tsx:93` |
| `manual_review` | auto-verifier | `src/lib/payment-verify.server.ts:67` |

The migration below uses these three, not the five.

---

## The vulnerability

`public.orders` grants insert to every signed-in user:

```sql
-- supabase/migrations/20260620000231_000c5c18-5506-4880-b3a3-cd215749b58.sql:28-32
GRANT SELECT, INSERT ON public.orders TO authenticated;
CREATE POLICY "own orders insert" ON public.orders FOR INSERT
  WITH CHECK (auth.uid() = user_id);
```

The policy constrains exactly one column — `user_id`. Every other column is
attacker-controlled on insert, including:

| Column | What a customer could do |
|---|---|
| `status` | self-set to `complete` and show a "delivered" order |
| `payment_status` | self-set to `verified` — **skips manual review entirely** |
| `verified_at` | forge the verification timestamp |

`price` was **not** a hole: the existing BEFORE INSERT trigger
`trg_enforce_order_price_and_debit` overwrites `NEW.price` unconditionally.
`status` and `payment_status` were the gap.

Note the store is not exposed to arbitrary INSERT from outside — the trigger
raising `'Unknown package ...'` still applies — but a customer placing a real
order can ride along with whatever status they like.

---

## What is prepared

### 1. `supabase/migrations/20261012010000_harden_orders_status_and_payment.sql`

Two changes, both idempotent (safe to re-run):

**a. BEFORE INSERT trigger** `trg_force_orders_initial_state`

Forces `status='pending'`, `payment_status='unpaid'`, `verified_at=NULL` on
insert — for every caller **except** `service_role`. Service role is what the
admin app, the payment verifier, the partner API, wallet top-ups and the AI
tools all use, so they keep full control.

**b. CHECK constraints** on both columns, added `NOT VALID` on purpose.

`NOT VALID` means existing bad rows will not block the migration. New rows are
still fully constrained. That is the safe default: the migration cannot fail
because of data written before this fix existed.

The migration ends with a report `DO` block that raises NOTICE/WARNING counts
for:
- orders with an out-of-domain `status`
- orders with an out-of-domain `payment_status`
- `verified` orders with a NULL `verified_at`

**Read that output before going further.**

### 2. `src/routes/api/public/cleanup-uploads.ts`

Was callable by anyone, GET or POST, no auth:

```ts
GET: async () => Response.json(await purgeExpiredChatUploads()),
POST: async () => Response.json(await purgeExpiredChatUploads()),
```

Anyone could trigger a 200-row storage purge, and the `{removed: n}` response
was a row-count oracle.

Now it requires a shared secret in `CLEANUP_UPLOAD_SECRET`, compared with
`timingSafeEqual`. **If the env var is unset the endpoint fails closed with 503**
— it refuses to run rather than silently reverting to open.

Call it with either header:

```bash
curl -X POST "$APP_URL/api/public/cleanup-uploads" \
     -H "x-cleanup-secret: $CLEANUP_UPLOAD_SECRET"
```

Type check passes (`npx tsc --noEmit`, exit 0).

---

## How to apply, when you have credentials

Do these in order.

### Step 1 — back up first

```bash
# Supabase Dashboard → your project → Database → Backups → restore point,
# or pg_dump. Do this before any DDL.
```

### Step 2 — run the migration

**Option A — Dashboard:** SQL Editor → paste the migration file → Run.
Option B — CLI:** `supabase db push` (if linked), or `supabase migration up`.

### Step 3 — read the report

The migration prints three counts. If the two "out-of-domain" counts are
non-zero, inspect before continuing:

```sql
SELECT id, status, payment_status, verified_at, created_at
  FROM public.orders
 WHERE status NOT IN ('pending','processing','complete','cancelled')
    OR payment_status NOT IN ('unpaid','verified','manual_review')
 ORDER BY created_at DESC
 LIMIT 100;
```

Decide per row what the correct value is, then repair (the statements are
commented out at the bottom of the migration file):

```sql
UPDATE public.orders SET status = 'pending'
 WHERE status NOT IN ('pending','processing','complete','cancelled');

UPDATE public.orders SET payment_status = 'unpaid'
 WHERE payment_status NOT IN ('unpaid','verified','manual_review');
```

### Step 4 — enforce fully

Only once both counts are 0:

```sql
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_status_check;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_payment_status_check;
```

### Step 5 — set the cleanup secret

Generate one:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Put it in `.env.local` and in your host's secret store, then point a scheduler
at the endpoint. Until you do, the endpoint returns 503 and nothing purges —
which is the intended fail-closed behaviour, not a break.

Note: `/api/chat` and `/api/admin-assistant` each call the purge function
fire-and-forget on every POST, so uploads still get cleaned during normal
traffic even with no scheduler configured.

---

## Verify it worked

```sql
-- Should return 0 rows.
SELECT id, status, payment_status FROM public.orders
 WHERE status NOT IN ('pending','processing','complete','cancelled')
    OR payment_status NOT IN ('unpaid','verified','manual_review');
```

```sql
-- Should list both constraints.
SELECT conname, convalidated FROM pg_constraint
 WHERE conrelid = 'public.orders'::regclass
   AND conname IN ('orders_status_check','orders_payment_status_check');
```

`convalidated = false` means still `NOT VALID` — step 4 has not run yet.

Endpoint behaviour with no header, with a wrong secret, and with the right one:

| Call | Result |
|---|---|
| secret unset | `503` |
| wrong secret | `403` |
| correct secret | `200 {"removed":N}` |

---

## Still open — not addressed here

These came out of the audit and need a decision, not just code.

| # | Issue | Note |
|---|---|---|
| 1 | **No refund path anywhere.** A cancelled Wallet Pay order leaves the balance debited. | `src/routes/admin/orders.tsx:52-64` only writes `status` and fires the partner webhook. No credit, no notification, no `verified_at`. Needs a design decision: who refunds, from where. |
| 2 | **Shard keys in plaintext.** `db_shards.service_key` / `anon_key` stored in the DB and read by `src/lib/shards.functions.ts:114,322`. `SHARD_PUBLIC_COLUMNS` correctly keeps them out of list responses. | Moving them to a secret manager is a larger refactor. |
| 3 | **`applyShardSchema` runs raw SQL against a remote shard** (`src/lib/shards.functions.ts:315`), gated only by `admin_access`. | Any allow-listed admin can execute arbitrary SQL on another Supabase project. Recommend narrowing that role. |
| 4 | **`assertSuperAdmin` treats any `admin_access` row as super-admin** (`src/lib/ai-permissions.server.ts:26` → `isSuperAdmin: true`). | So the AI permission system and the destructive-tool list are bypassed for every allow-listed admin, not one. |
| 5 | **`/api/chat` rate limit fails open** (`src/routes/api/chat.ts:424-435`) — logs a warning and proceeds if `rate_limit_logs` errors. | `/api/public/payments/verify-sms` fails closed on the same kind of error. Make chat match. |
| 6 | **welfir references removed (v9.1, 2026-12-05)** — `grep -rni welfir src/` = 0; `src/lib/ai-tools.server.ts`-এর ৬টি ছবি URL এখন `/logo.png`, `src/lib/product-images.server.ts`-এর `CDN_BASE` মোছা, `src/lib/storage-url.ts` এখন path-ভিত্তিক নিয়মে `product-images` বাকেটে ম্যাপ করে; `src/routes/__root.tsx`-এ welfir preconnect নেই (শুধু Google Fonts + Supabase host)। | লাইভ Supabase ছাড়া ছবির বাইট যাচাই করা যায়নি — আসল ছবি এখনো শুধু Storage বাকেটে থাকে। |
| 7 | **Pending migration** `20261011010000_content_protection_and_live_domains.sql` has not been applied. | Apply before or alongside the others. |
| 8 | **Verify the live project ref.** `supabase/config.toml` says `yafqdernublglhicmmzj`, but nothing local can confirm which project the app actually points at. | UNSURE — checked `supabase/config.toml` and `.env.local` only. |