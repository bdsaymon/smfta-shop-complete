# MSFTA SHOP — হ্যান্ডওভার (Phase 2, 2026-11-29; v9 আপডেট 2026-12-05)

> নিরাপত্তা: এই হ্যান্ডওভার ফাইলে কোনো আসল পাসওয়ার্ড, API key বা token রাখা যাবে না।

> **v9 (2026-12-05): লোকাল মোড সম্পূর্ণ তুলে দেওয়া হয়েছে।** `VITE_LOCAL_MODE`
> আর কোথাও কাজ করে না — `src/integrations/supabase/local-client.ts` মুছে দেওয়া
> হয়েছে, সব ডেটা কল আসল Supabase দিয়েই যায়। Supabase সংযোগ না থাকলে অ্যাপ
> পরিষ্কার বাংলা ব্যানার দেখায়, নকল ডেটায় চলে না। নিচের ধাপগুলো সেই অনুযায়ী
> আপডেট করা হয়েছে।

## ১. লগইন তথ্য ও নিরাপত্তা

এই ZIP-এ কোনো default admin/customer password রাখা হয়নি। প্রথম Admin তৈরি করতে `/admin/setup` ব্যবহার করুন। Seed script ব্যবহার করলে `SEED_ADMIN_PASSWORD` ও `SEED_CUSTOMER_PASSWORD` শুধু নিজের local environment-এ দিন; command history, chat, GitHub বা ZIP-এ password লিখবেন না। আগে প্রকাশিত কোনো credential থাকলে সেটি অবিলম্বে rotate করুন।

## ২. প্রথমবার চালু করা — দুটো পথ (যেকোনো একটা)

### পথ ক — First-run setup পেজ (ব্রাউজারে, সুপারিশকৃত)
- সাইটে `/admin/setup` খুলুন। কোনো অ্যাডমিন না থাকলে এই পেজে নিজে ইমেইল+পাসওয়ার্ড
  দিয়ে অ্যাডমিন বানাতে পারবেন — সার্ভার service-role দিয়ে আসল Supabase Auth-এ
  ইউজার বানায়, তারপর `profiles` + `admin_access` + `user_roles`-এ রো লেখে।
- একজন অ্যাডমিন হয়ে গেলে এই পেজ নিজে থেকে বন্ধ হয়ে যাবে (আর অ্যাডমিন বানাতে দেবে না)।
- Supabase সংযোগ না থাকলে পেজটি পরিষ্কার বার্তা দেখায় — ভুয়া সফল দেখায় না।

### পথ খ — Seed স্ক্রিপ্ট (ঐচ্ছিক, কমান্ড লাইনে)
প্রজেক্ট রুটে `.env.local`-এ আসল `SUPABASE_URL` আর `SUPABASE_SERVICE_ROLE_KEY`
বসানো থাকতে হবে। তারপর:

```bash
# Set these values in your local shell or private environment manager first.
# Never paste real passwords into this file or shell history.
npx tsx scripts/seed-users.ts
```

- ইউজার না থাকলে তবেই বানাবে; থাকলে কিছু করবে না।
- `tsx` রেপোতে dependency নয় — `npx` প্রয়োজনে ডাউনলোড করে নেয়।
- Vercel-এ চালাতে হলে প্রয়োজনের সময় Vercel Environment Variables-এ নতুন, অনন্য seed password দিন; কাজ শেষে seed variables সরিয়ে ফেলুন।
- অ্যাপ চালু হতে seed লাগে না — seed শুধু প্রথম অ্যাডমিন/ডেমো কাস্টমার
  বানানোর একটা ঐচ্ছিক পথ। `/admin/setup` দিয়েও একই কাজ হয়।

## ৩. Vercel-এ যে env var গুলো বসাতেই হবে

| নাম | কোথা থেকে |
|---|---|
| `VITE_SUPABASE_URL` | Supabase → Project Settings → API |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase → API (anon/publishable key) |
| `SUPABASE_URL` | `VITE_SUPABASE_URL`-এর মতোই |
| `SUPABASE_PUBLISHABLE_KEY` | `VITE_SUPABASE_PUBLISHABLE_KEY`-এর মতোই |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API → service_role (শুধু সার্ভারে) |
| `TELEGRAM_BOT_TOKEN` | Telegram → @BotFather → নতুন বট |
| `TELEGRAM_ADMIN_CHAT_ID` | নিজের Telegram chat id (শুধু সংখ্যা, @userinfobot দিয়ে জানা যায়) |
| `SEED_ADMIN_PASSWORD` | উপরের অ্যাডমিন পাসওয়ার্ড (শুধু seed চালানোর জন্য) |
| `SEED_CUSTOMER_PASSWORD` | উপরের ডেমো পাসওয়ার্ড (শুধু seed চালানোর জন্য) |

**সবচেয়ে জরুরি (v9):** লোকাল মোড আর নেই — `VITE_LOCAL_MODE` বসালেও কিছু হবে না,
কোডে তার কোনো শাখা নেই। Supabase-এর আসল ভ্যালু না থাকলে সাইট নকল ডেটায় চলবে না —
হোম/লগইন/`/admin/setup` পেজে পরিষ্কার বাংলা ব্যানার দেখাবে। লোকাল ডেভেও আসল
Supabase লাগবে (`.env.example` দেখে `.env.local` বানান — আসল key কখনো কমিট করবেন না)।

## ৪. Supabase-এ যা করতে হবে (ড্যাশবোর্ড থেকে)

1. নতুন Supabase প্রজেক্ট বানান (https://supabase.com/dashboard → New project)।
   ফ্রি প্রজেক্ট ৭ দিন নিষ্ক্রিয় থাকলে pause হয় — প্রজেক্ট চালু আছে কিনা দেখুন।
2. প্রজেক্টের **API সেটিংস** থেকে `Project URL`, `publishable key`, `service_role
   key` নিন — এগুলোই `.env.example`-এর ভ্যালু (Vercel env-এও এগুলোই বসবে)।
3. **সব মাইগ্রেশন ক্রমানুসারে প্রয়োগ করুন** — `supabase/migrations/` ফোল্ডারের
   সব `.sql` ফাইল, নামের তারিখ-ক্রমে (পুরনো থেকে নতুন)। দুটো উপায়:
   - Supabase CLI: প্রজেক্ট লিংক করে `supabase db push`, অথবা
   - Dashboard → SQL Editor → প্রতিটা ফাইলের SQL কপি করে চালান (পুরনো → নতুন ক্রমে)।
   এতে সব টেবিল তৈরি হবে: `profiles`, `orders` (`trx_key` সহ), `admin_access`,
   `user_roles`, `payment_methods`, `payment_gateways`, `wallet_topups`,
   `wallet_refunds`, `app_config`, `inventory_movements`, `products`, `coupons`,
   অর্ডার/ওয়ালেট RPC ফাংশন আর RLS পলিসিসহ। সর্বশেষ দুটো মাইগ্রেশন:
   `20261129000000_orders_trx_key_discount_stock_coupon.sql` আর
   `20261130000000_payment_methods.sql`।
   - ক্যাটালগ সিড মাইগ্রেশন (`20260818071400_a4_catalog_seed.sql`) শুধু তখনই
     ডেটা বসায় যখন `products` টেবিল একদম খালি — লাইভ ডেটা থাকলে কিছু করে না।
     অ্যাপ চালু হতে সিড লাগে না; ক্যাটালগ অ্যাডমিন প্যানেল থেকেও বানানো যায়।
4. প্রয়োগের আগে একবার দেখে নিন: `SELECT slug, stock FROM products WHERE stock <= 0;`
   — মাইগ্রেশনে যে প্রোডাক্ট কখনো হাতে বদলানো হয়নি সেটাকে স্টক 999 দেওয়া হয়।
   আপনি ইচ্ছা করে কোনো প্রোডাক্টের স্টক 0 করে থাকলে সেটা আগেই নোট করে রাখুন।
5. Storage: `product-images` আর `avatars` bucket আছে কিনা দেখুন (মাইগ্রেশনে
   পলিসি আছে; bucket না থাকলে Dashboard → Storage থেকে বানান)।

## ৫. Telegram বট — কীভাবে কাজ করে

- **সেটআপ:** @BotFather থেকে বট বানিয়ে `TELEGRAM_BOT_TOKEN` বসান। তারপর webhook সেট করুন:
  `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<আপনার-ডোমেইন>/api/telegram-webhook`
  (ঐচ্ছিকভাবে `TELEGRAM_WEBHOOK_SECRET` দিলে আরও নিরাপদ)।
- **পেমেন্ট নোটিফিকেশন:** কাস্টমার TrxID জমা দিলে আপনার Telegram-এ মেসেজ আসবে —
  অর্ডার, কাস্টমারের নাম, টাকা, TrxID, মেথডসহ, Approve / Reject বোতামসহ।
- **Approve/Reject:** বোতাম চাপলেই অ্যাডমিন প্যানেলের মতোই কাজ হবে —
  Approve-তে অর্ডার verified + স্ট্যাটাস এগোবে + কাস্টমার নোটিফিকেশন যাবে;
  Reject-তে পেমেন্ট failed + অর্ডার cancelled + কাস্টমারকে জানানো হবে।
- **নাম্বার দিয়ে খোঁজা (শুধু আপনি):** বটকে লিখুন `/user 017XXXXXXXX`
  অথবা `#017XXXXXXXX` অথবা শুধু নাম্বারটা — বট ওই ইউজারের নাম, নাম্বার,
  ব্যালেন্স, শেষ ৫টা অর্ডার আর শেষ ৫টা পেমেন্টের তথ্য দেবে।
- **শুধু আপনার চ্যাটই বট ব্যবহার করতে পারবে** (`TELEGRAM_ADMIN_CHAT_ID`)।
  অন্য কেউ মেসেজ দিলে ভদ্রভাবে না করে দেওয়া হবে (আর তার chat id-টা দেখিয়ে
  দেওয়া হবে, যাতে আপনি সেটা কপি করে env-এ বসাতে পারেন)।
- **টোকেন না থাকলে** বট বন্ধ থাকবে, কিন্তু অ্যাডমিন প্যানেল থেকে ম্যানুয়াল
  Approve/Reject তখনো চলবে।

> **পরিষ্কার কথা:** সরাসরি bKash/Nagad মার্চেন্ট API ইন্টিগ্রেশন এখানে নেই —
> মার্চেন্ট অ্যাকাউন্ট ছাড়া সরাসরি পেমেন্ট নেওয়া যায় না। পেমেন্টের পদ্ধতি
> ম্যানুয়াল + Telegram ভেরিফিকেশন (কাস্টমার টাকা পাঠায় → TrxID জমা দেয় →
> আপনি Telegram বা প্যানেল থেকে Approve করেন)।

## ৬. ২৪ ঘণ্টা AI সাপোর্ট

- দোকানের পেজে "AI সহকারী" চ্যাট আছে — কাস্টমার যেকোনো সময় প্রশ্ন করলে AI
  উত্তর দেবে। AI না পারলে বা কাস্টমার মানুষ চাইলে সাপোর্ট টিকিট খোলার,
  WhatsApp/Telegram-এ যাওয়ার পথ দেখাবে।
- **AI-এর জন্য key লাগবে:** Admin → AI Settings → Add key (Gemini/OpenAI/
  Anthropic/Groq — যেকোনো একটা verified key)। Key না থাকলে AI বানানো উত্তর
  দেবে না — পরিষ্কার বাংলায় জানিয়ে দেবে key সেট করতে হবে।
- Groq key থাকলে তার মডেল এখন `gpt-oss-20b` / `gpt-oss-120b` (মরা llama
  মডেলের নাম সরিয়ে দেওয়া হয়েছে)।

## ৭. যা যাচাই করা হয়নি — লাইভে আপনাকেই দেখতে হবে

- `npx tsc --noEmit` ✅ 0 error, `npm run build` ✅ পাস (এই মেশিনে, 2026-12-05, v9)।
- লোকাল মোড v9-এ সম্পূর্ণ তুলে দেওয়া হয়েছে — `VITE_LOCAL_MODE=true` বসালেও
  আর নকল ডেটা চলবে না; Supabase ছাড়া সাইট বাংলা ব্যানার দেখিয়ে থেমে থাকবে।
- কিন্তু লাইভ Supabase, লাইভ Telegram বট, লাইভ AI key — এগুলো এখানে টেস্ট করা
  হয়নি (লাইভ অ্যাকসেস এই মেশিনে নেই)। প্রথমবার লাইভে গিয়ে এগুলো একটা একটা করে টেস্ট করুন:
  1. ডেমো কাস্টমার দিয়ে রেজিস্ট্রেশন → লগইন → একটা অর্ডার → TrxID জমা।
  2. Telegram-এ নোটিফিকেশন আসে কিনা → Approve চাপুন → অর্ডার verified হয় কিনা।
  3. অ্যাডমিন লগইন → Users-এ নতুন ইউজার অ্যাড।
  4. AI চ্যাটে প্রশ্ন করুন (key বসানোর পর)।
  5. ৫ বার ভুল পাসওয়ার্ড দেবেন না — দিলে ডিভাইস ১ ঘণ্টা ব্যান হবে (ডাটাবেসের নিয়ম)।
- Vercel deploy-এর আগে `vercel.json` যাচাই বাকি: এই মেশিনে `npm run build`
  আউটপুট দেয় `dist/`-এ (`dist/client` + `dist/server/server.js`), কিন্তু
  `vercel.json`-এ `outputDirectory: ".output/public"` লেখা — লোকাল বিল্ডে
  `.output/` তৈরি হয় না। Vercel-এ প্রথম deploy-এর সময় এটা মিলছে কিনা দেখে
  নিন; না মিললে deploy লগে আউটপুট ডিরেক্টরি খুঁজে পাওয়া যাবে না বলে ফেল করবে।
- মাইগ্রেশন লাইভ ডাটাবেসে প্রয়োগ করার আগে উপরের ৪ নম্বর ধাপের স্টক চেকটা
  করে নিন।

## ৮. "আসছে / Coming soon" — এবার কিছু যোগ করা হয়নি

- এবার কোনো "আসছে" প্লেসহোল্ডার যোগ করা হয়নি — যা বানানো হয়েছে তা সব আসল,
  নকল সাকসেস মেসেজ, ভুয়া ডেটা বা ডেমো-অনলি বোতাম রাখা হয়নি।
- এখনো বানানো হয়নি এমন জিনিস (যেমন সরাসরি bKash/Nagad মার্চেন্ট API,
  cross-shard order-history মার্জ) — এগুলো `UPDATES_BN.md`-এর "এখনো হয়নি"
  অংশে লেখা আছে, "আসছে" বলে সাজানো হয়নি।
