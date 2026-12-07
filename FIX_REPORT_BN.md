# MSFTA SHOP — অডিট রিপোর্ট (Phase 1: শুধু রিপোর্ট, কোনো ফিক্স নয়)

**তারিখ:** 2026-11-29
**কোড:** `msfta-shop-merged_0_r7bm.zip` থেকে extract করা কপি (`~/workspace/msfta-shop-inspect`)
**স্ট্যাক:** TanStack Start + Vite + React 19 + TypeScript + Supabase
**পদ্ধতি:** ৬টি আলাদা অডিট — অ্যাডমিন, ইউজার+অথ, ডাটাবেস, কনফিগ/ENV, ইন-অ্যাপ AI, অ্যাডমিন↔ইউজার ইন্টিগ্রেশন। কোনো সোর্স ফাইল বদলানো হয়নি, বিল্ড/ZIP বানানো হয়নি।

**দুটো ভুল ধারণা প্রথমে পরিষ্কার করে নিই:**
- "রাতে" সমস্যা বলে কিছু নেই — কোডে কোনো টাইম/রাত-ভিত্তিক ব্লকিং লজিক নেই (grep করে যাচাই করা)। সমস্যা সব সময়ের, অ্যাডমিন আর ইউজার দুই দিকেই।
- "সব সেকশন একসাথে ভাঙে" — এটার আসল কারণ একটাই কনফিগারেশন, নিচে **S1** দেখো।

**চিহ্ন:** ✅ CONFIRMED = কোডে প্রমাণ আছে। 🔍 NEEDS LIVE CHECK = লাইভ Supabase/Vercel না দেখে নিশ্চিত করা যাবে না।

---

## ০. সিস্টেমিক সমস্যা — সবকিছুর গোড়া (আগে এগুলো পড়ো)

### S1. ✅ লাইভ বিল্ডটা আসল ডাটাবেসের সাথে যুক্তই না (সবচেয়ে বড় সমস্যা)
- `.env.local`-এ `VITE_LOCAL_MODE=true`, আর সব Supabase ভ্যালু placeholder (`https://placeholder.supabase.co`, `placeholder_*`)।
- `src/integrations/supabase/client.ts:33-35` — `VITE_LOCAL_MODE === 'true'` হলে আসল Supabase-এর বদলে নকল localStorage ক্লায়েন্ট (`src/integrations/supabase/local-client.ts`) চলে। তাতে শুধু ৩টা টেবিলের নকল ডেটা (`profiles`, `user_roles`, `admin_access` — `local-client.ts:36-41`), বাকি সব টেবিল খালি। ডেটা শুধু ওই ব্রাউজারের localStorage-এ থাকে — অন্য ডিভাইসে কিছুই মিলবে না।
- আরও খারাপ: নকল সেশনের টোকেন `local-access-token` (`local-client.ts:21`) — এতে ডট (`.`) নেই। কিন্তু সার্ভার ফাংশনের অথ মিডলওয়্যার `src/integrations/supabase/auth-middleware.ts:70-71` টোকেনে ৩ ভাগ (দুটো ডট) চায়। ফলে **গার্ড করা সব সার্ভার ফাংশন "Unauthorized: Invalid token" দিয়ে ফেল করে** — প্রোডাক্ট সেভ, ওয়ালেট approve, পার্টনার, শার্ড, AI key, ENV সেটিংস, পেমেন্ট API key — সব।
- **ইউজার যা দেখবে:** অ্যাডমিনে লগইন হয় (যেকোনো পাসওয়ার্ডে!), কিন্তু সেভ/approve করতে গেলেই এরর; ইউজার দিকে অর্ডার, ওয়ালেট, পেমেন্ট মেথড সব খালি।
- 🔍 NEEDS LIVE CHECK: Vercel-এ `VITE_LOCAL_MODE` সেট আছে কিনা আর Supabase ভ্যারিয়েবলগুলো আসল কিনা — এটা না জানলে বলা যাবে না লাইভ সাইটটা নকল মোডে চলছে নাকি আসল মোডে ভুল URL-এ চলছে।

### S2. ✅ ইউজার লগইন/রেজিস্ট্রেশন বলে কিছু নেই
- `src/routes/index.tsx:5-7` — হোম পেজ `/` সরাসরি `/admin`-এ রিডাইরেক্ট করে। দোকানের হোম পেজই নেই, সব ভিজিটর অ্যাডমিন লগইনে গিয়ে পড়ে।
- `src/routes/auth.tsx:118-119` — "Registration is removed; /auth is now an admin-only login screen." পুরো `src`-তে `signUp` কল **শূন্য**।
- অ্যাডমিন নয় এমন ইউজার লগইন করলে সাথে সাথে সাইন-আউট করে দেওয়া হয় (`src/routes/auth.tsx:183-190`, `217-228`)। তাই আসল কাস্টমার সাইটে লগইন করতেই পারে না — চেকআউট, ওয়ালেট, অর্ডার পেজ, TrxID জমা — সব অসম্ভব।

### S3. ✅ `orders.trx_key` কলাম নেই, অথচ অর্ডার বানানোর ফাংশন ওটাই চায় (চেকআউট-ভাঙা বাগ)
- `supabase/migrations/20261013020000_wallet_topup_sms_matcher_and_status_alignment.sql:130,142-145,306` — `create_user_order` আর `create_wallet_topup` ফাংশন `orders.trx_key` পড়ে/লেখে। কিন্তু কোনো মাইগ্রেশনেই `orders` টেবিলে `trx_key` কলাম যোগ করা হয়নি (`src/integrations/supabase/types.ts`-এও নেই)।
- কলার: `src/lib/orders-api.ts:72-73,96` → `src/routes/payment.tsx:324`, `src/routes/topup.$slug.tsx:413`, `src/routes/wallet.tsx:270`।
- **ইউজার যা দেখবে:** অর্ডার/টপ-আপ করতে গেলে ডাটাবেস এরর — আসল মোডেও চেকআউট চলবে না।
- 🔍 NEEDS LIVE CHECK: লাইভ ডাটাবেসে কেউ হাতে `trx_key` কলাম যোগ করে থাকলে এই বাগ লাইভে নাও থাকতে পারে — Supabase ড্যাশবোর্ডে `orders` টেবিল দেখে নিশ্চিত করতে হবে।

### S4. ✅ "admin" তিন রকম সংজ্ঞা, একে অপরের সাথে মেলে না
- ক্লায়েন্ট লগইন/লেআউট শুধু `admin_access` দেখে (`src/lib/auth.tsx:35,118-119`, `src/routes/admin/route.tsx:139-160`)।
- সার্ভার গার্ড `admin_access` **বা** `super_admins` মানে (`src/lib/admin-guard.server.ts:11-36`)।
- Roles পেজ শুধু `user_roles` লেখে (`src/routes/admin/roles.tsx:63-81`) — অথচ ওই রোল কোথাও অ্যাডমিন হিসেবে ধরা হয় না (শুধু `site-ai`/`ai-discovery`-র `assertAdmin` ওটা দেখে)।
- **ইউজার যা দেখবে:** Roles-এ কাউকে admin দিলেও সে লগইনে "not authorized" খায়; আবার `super_admins`-এ থাকা ইউজার ক্লায়েন্টে আটকে যায়, যদিও সার্ভার ফাংশন তাকে মানতো।

---

## ১. অ্যাডমিন

### A1. ✅ পেমেন্ট ভেরিফিকেশনের Verify/Reject বোতাম কখনোই চলবে না
- `src/routes/admin/payment-verification.tsx:78` — ব্রাউজারের কোড থেকে service-role ক্লায়েন্ট import করা হয়েছে (`@/integrations/supabase/client.server`)। ওই ফাইলের নিজের কমেন্টেই লেখা: route ফাইলে এটা আনা যাবে না, এটা ক্লায়েন্ট বান্ডেলে যায় না।
- **ইউজার যা দেখবে:** Verify/Reject চাপলেই "Action failed…" টোস্ট; লগের স্ট্যাটাস, অর্ডারের `payment_status`, নোটিফিকেশন — কিছুই বদলায় না। অথচ সঠিক সার্ভার-পাথ (`src/lib/payment-verify.server.ts:85,213`) আছেই, এই পেজ সেটা ব্যবহার করে না।

### A2. ✅ ইউজার-অ্যাডের কোডই নেই
- `src/routes/admin/users.tsx` (পুরো ফাইল, ১৬০ লাইন) — শুধু `profiles` লিস্ট, `banned` টগল (`:42-46`), `balance` এডিট (`:47-55`)। কোনো ফর্ম, বোতাম, `insert`, `signUp`, `auth.admin` কোথাও নেই।
- **ইউজার যা দেখবে:** "ইউজার অ্যাড কাজ করে না" — কারণ অ্যাড করার জায়গাই নেই।

### A3. ✅ ডিভাইস ব্যান চেক/রেকর্ড নিঃশব্দে ফেল করে; ব্যানের কারণ দেখায় না
- `src/routes/auth.tsx:126-135,198-203,222-227,233` — `checkDeviceBan`/`recordAdminAttempt`-এর সব কলেই `.catch(() => {})` / `.catch(() => null)`। সার্ভার (placeholder হোস্ট) ফেল করলে কেউ জানতেই পারে না।
- ব্যান UI-তে শুধু খোলার সময় (`banInfo.until`) দেখায়, কারণ (`reason`) দেখায় না (`src/routes/auth.tsx:245-258`)।
- আসল ব্যান নিয়ম (ডাটাবেসে): ১ ঘণ্টায় ৫ বার ভুল পাসওয়ার্ড → ডিভাইস ১ ঘণ্টা ব্যান (`supabase/migrations/20260715075349…` — `record_admin_attempt`)। ভুল পাসওয়ার্ড বারবার চেষ্টা করলে অ্যাডমিন লগইন সঠিক পাসওয়ার্ডেও ১ ঘণ্টা খুলবে না।

### A4. ✅ Security → Banned Devices-এ Add/Edit লাইভে ফেল করবে
- `src/components/dashboard/admin-resource-page.tsx:74` — সব টেবিলে `created_by = user.id` বসায়। কিন্তু `device_bans` টেবিলে `created_by` কলামই নেই (`src/integrations/supabase/types.ts:540-556`)।
- **ইউজার যা দেখবে:** লোকাল মোডে "চলে" (নকল ক্লায়েন্ট যেকোনো কলাম মেনে নেয়), লাইভে "column does not exist" এরর।

### A5. ✅ অনেক পেজে লোড এরর চেক করা হয় না — ফেল করলে শুধু খালি টেবিল দেখায়
- `src/routes/admin/users.tsx:30-38`, `src/routes/admin/index.tsx:64-76` (ড্যাশবোর্ড: ৪টা কুয়েরির এররই উপেক্ষা — স্ট্যাটস নিঃশব্দে ০ হয়ে যায়), `src/routes/admin/orders.tsx:35-46`, `src/routes/admin/payment-verification.tsx:56-65`, `src/routes/admin/activity.tsx:33-59`, `src/routes/admin/knowledge.tsx:70-78`, `src/routes/admin/ai-settings.tsx:177-189` — সব `const { data } = await supabase.from(...)`, কোনো `error` চেক নেই।
- আরও: `src/routes/admin/orders.tsx:61` — পার্টনার webhook ফেল নিঃশব্দে গিলে ফেলা হয়; `src/routes/admin/knowledge.tsx:141-152` — টগল/ডিলিট ফেল করলে কোনো টোস্ট নেই।

### A6. ✅ অ্যাডমিন গার্ড শুধু ক্লায়েন্ট-সাইড; লোডিং আটকে গেলে চিরকাল স্পিনার
- `src/routes/admin/`-এর ৪০টা ফাইলে কোথাও `loader`/`beforeLoad`/`assertSuperAdmin` নেই। একমাত্র গেট `src/routes/admin/route.tsx:94-160` (সেশন না থাকলে `/auth`, `!isSuperAdmin` হলে "Access denied" কার্ড — এটা দেখা যায়, ব্ল্যাঙ্ক স্ক্রিন নয়)।
- কিন্তু `src/lib/auth.tsx:32-40` `loadUserData`-তে `try/catch` নেই — থ্রো করলে `loading` আর শেষ হয় না, অ্যাডমিনে চিরকাল স্পিনার ঘোরে, কোনো মেসেজ নেই।

### A7. ✅ ওয়ালেট টপ-আপে লোকাল-মোডের ব্যবস্থা নেই (রিফান্ডে আছে)
- `src/routes/admin/wallet.tsx:76-79,122-131,143-151` — টপ-আপ লিস্ট/approve/reject/balance সব গার্ড করা সার্ভার ফাংশন দিয়ে (লোকাল মোডে সব ফেল)। অথচ রিফান্ডে (`:82-88,104-112`) `VITE_LOCAL_MODE` চেক করে সরাসরি টেবিল পড়া আছে।
- **ইউজার যা দেখবে:** Top-ups ট্যাবে এরর আর ০ পেন্ডিং; Approve/Reject চাপলে "Could not complete the request"।

### A8. ✅ প্রোডাক্ট সেভ/এডিট/আর্কাইভ সব গার্ড করা সার্ভার ফাংশন দিয়ে — এই ডিপ্লয়মেন্টে সব ফেল
- `src/routes/admin/products.tsx:122-244` → `src/lib/content-protection.functions.ts` (`saveProduct`, `setProductDiscount`, `archiveEntity`, `restoreEntity`, `listRevisions`, `revertEntity`)। এরর দেখায় (`setErr`), কিন্তু S1-এর কারণে প্রতিটা সেভই ফেল করে। লোডে আবার আর্কাইভ/ক্যাটাগরি কুয়েরির এরর চেক করা হয় না (`products.tsx:73-95`)।

### A9. ✅ Settings → Environment লোড/সেভ হতে পারে না; লোকাল-মোডের ব্যানারটাই দেখা যায় না
- `src/routes/admin/settings.tsx:502-548` — `listEnvOverrides`/`saveEnvOverrides`/`envStatus` সব গার্ড করা সার্ভার ফাংশন (S1-এ ফেল)। যে ব্যানারটা বলতো "Local mode is ON — ডেটা ব্রাউজারে থাকে, Supabase ব্যবহার হচ্ছে না" (`settings.tsx:567`), সেটা দেখাতে `envStatus`-ই লাগে — যেটা চলতে পারে না।

### A10. ✅ Reports পেজে মরা (হার্ডকোডেড) কম্পোনেন্ট পড়ে আছে — ফাঁদ
- `src/routes/admin/reports.tsx:17-20` — আসল পেজ `AdminReportsPage` (আসল ডেটা, এরর দেখায়) রেন্ডার হয়। নিচের `ReportsPage` ফাংশনটায় হার্ডকোডেড সংখ্যা (`৳ 48.2 L`, `12,410` অর্ডার) আর Print/Download বোতাম — কোনো হ্যান্ডলার নেই, কখনো রেন্ডার হয় না। পরের এডিটে ভুল করে ওটা ব্যবহার করলে ভুল রিপোর্ট দেখাবে।

### A11. ✅ Realtime লোকাল মোডে কখনো ফায়ার করে না
- `src/integrations/supabase/local-client.ts:236-241` — `channel().on().subscribe()` নো-অপ। `src/hooks/use-admin-realtime.ts` ব্যবহার করে users, orders, products, dashboard, categories, offers, roles, activity, payment-verification, wallet, settings, ai-permissions।
- **ইউজার যা দেখবে:** অন্য ট্যাব/অন্য অ্যাডমিনের বদল নিজে থেকে আসে না; শুধু রিলোডে আপডেট হয়।

### A12. ✅ পেমেন্ট ভেরিফিকেশন ভুল `useAuth` ব্যবহার করে
- `src/routes/admin/payment-verification.tsx:14` — একমাত্র অ্যাডমিন পেজ যেটা `@/hooks/use-auth` (আলাদা সাবস্ক্রিপশন) ব্যবহার করে, বাকিরা `@/lib/auth`। দুটো কখনো না মিললে `handleReview`-এ `if (!reviewLog || !user) return;` (`:75`) — নিঃশব্দে কিছুই করে না, টোস্টও নেই।

---

## ২. ইউজার

### U1. ✅ অর্ডার বানানোই যায় না (লোকাল মোডে)
- `src/routes/payment.tsx:316-330` → `createUserOrder` → `src/lib/orders-api.ts:54-63` `supabase.rpc(...)` থেকে `data` নিয়ে `row.order_id` পড়ে (`:64-78`)। লোকাল `rpc()` স্টাব সবসময় `{data: null}` ফেরায় (`local-client.ts:250`) — তাই `Cannot read properties of null (reading 'order_id')` টোস্ট আসে, অর্ডার হয় না। ওয়ালেট টপ-আপেও একই (`src/routes/wallet.tsx:268-280` → `row.topup_id`)।
- আসল মোডেও S3 (`trx_key`) একই জায়গায় ভাঙবে।

### U2. ✅ ওয়ালেট-পে নকল ৳০ ব্যালেন্সে আটকে যায়
- `src/routes/topup.$slug.tsx:373-410` — `profiles.balance` সিড রো-তে নেই → ৳০ ধরে; `app_config` খালি → পেমেন্ট বাধ্যতামূলক ধরে। ফলে "Balance: ৳0 — required: ৳X. Please top up your wallet." দেখিয়ে অর্ডার আটকে দেয়, যদিও ইউজার "লগইন" করা।

### U3. ✅ পেমেন্ট মেথড একটাও দেখায় না (লোকাল মোডে)
- `src/hooks/use-payment-gateways.ts:13-26` — `payment_gateways` টেবিল খালি → `src/routes/payment.tsx:560-565` "No payment methods available", Pay বোতাম কখনো চালু হয় না (`payment.tsx:306-309`)।

### U4. ✅ লগআউট, পাসওয়ার্ড রিসেট, ইমেইল বদল — সব নকল সাকসেস (লোকাল মোডে)
- লগআউট নো-অপ (`local-client.ts:269-270` — লিসেনারকে জানায়ই না) — "লগআউট" চাপলেও লগইন থেকে যায় (`src/components/site/Header.tsx:93-96`, `src/routes/profile.tsx:289-292`)।
- পাসওয়ার্ড ভুলে গেলে: আসল ফাংশন কল হয় (`src/routes/auth.tsx:166-169`) কিন্তু স্টাব কিছু পাঠায় না (`local-client.ts:271`), অথচ UI-তে "reset link has been sent" টোস্ট (`:172-178`) — মেইল কখনো আসে না।
- রিসেট-পাসওয়ার্ড পেজ: লোকাল মোডে সেশন আগে থেকেই আছে বলে মেইলের লিংক ছাড়াই ফর্ম খুলে যায় (`src/routes/reset-password.tsx:36-44`), সাবমিটে `updateUser` কিছু বদলায় না, তবু "Password updated" টোস্ট (`:54-67`)।
- প্রোফাইলে পাসওয়ার্ড বদল: বর্তমান পাসওয়ার্ড যাচাই যেকোনো পাসওয়ার্ডে পাস হয়, তারপর কিছু বদলায় না (`src/routes/profile.tsx:224-245`); ইমেইল বদলেও কিছু বদলায় না (`:248-262`)।

### U5. ✅ প্রোফাইল ছবি আপলোড "সাকসেস" দেখায়, কিন্তু কখনো দেখা যায় না
- `src/routes/profile.tsx:198-215` — `storage.upload` নকল-সাকসেস, তারপর `createSignedUrl` খালি স্ট্রিং ফেরায় (`local-client.ts:251-259`) → `setAvatarUrl("")` → সবসময় placeholder আইকন।

### U6. ✅ ক্যাটালগ/পেমেন্ট পেজ খালি (লোকাল মোডে)
- `products`/`categories` খালি → টপ-আপ পেজে প্রোডাক্ট নেই, `/topup/<slug>`-এ "Product not found" (`src/routes/topup.$slug.tsx:312-320`), ক্যাটাগরি পেজ খালি, `/payment`-এ "Product not found" (`src/routes/payment.tsx:427-437`)।

### U7. ✅ Env ভ্যারিয়েবল না থাকলে পুরো সাইটে এরর পেজ (আসল মোডে)
- `src/integrations/supabase/client.ts:44-54` — প্রথম `supabase` ব্যবহারেই `Missing Supabase environment variable(s)…` থ্রো করে; `AuthProvider` (`src/lib/auth.tsx:50-52`) পুরো অ্যাপ ঘিরে আছে বলে **সব রুটে** "Something went wrong" আসে (`__root.tsx:174`)। তবে placeholder ভ্যালু truthy বলে এই থ্রো ফায়ার করে না — বদলে `placeholder.supabase.co`-তে নেটওয়ার্ক এরর হয়।

### U8. ✅ সাপোর্ট/কন্টাক্ট পেজে যোগাযোগের তথ্য নেই (লোকাল মোডে)
- `support_links`/`app_config` খালি → `/support`-এ WhatsApp/Telegram লিংক খালি `href` (`src/routes/support.tsx:101-110`); `/contact`-এ প্রতিটা সারিতে "not published yet" (`src/routes/contact.tsx:36-44`)।

---

## ৩. অ্যাডমিন ↔ ইউজার ইন্টিগ্রেশন (৭টা ফ্লো — একটাও পুরো ঠিক নেই)

### I1. ✅ অর্ডার: পেমেন্ট ভেরিফাই করলে অর্ডার এগোয় না
- অ্যাডমিন `/admin/orders` শুধু `status` বদলায় (`src/routes/admin/orders.tsx:50-52`), `payment_status` ছোঁয় না, নোটিফিকেশন দেয় না। পেমেন্ট ভেরিফিকেশন শুধু `payment_status` বদলায় (`src/routes/admin/payment-verification.tsx:99-113`), `status` ছোঁয় না। ইউজার পেজ শুধু `status` দেখায় (`src/routes/orders.tsx`)।
- **ইউজার যা দেখবে:** পেমেন্ট ভেরিফাই হওয়ার পরও অর্ডার `processing`-এ পড়ে থাকে, যতক্ষণ না অ্যাডমিন আলাদা করে ড্রপডাউন বদলায়। নোটিফিকেশনও যায় না।
- Reject পথ আরও খারাপ: শুধু লগ `failed` হয়, অর্ডার `unpaid`/`processing`-এই পড়ে থাকে, ইউজারকে কিছু জানানো হয় না (`payment-verification.tsx:114-126`)।

### I2. ✅ ডিসকাউন্ট শুধু দেখায়, চার্জ হয় ফুল প্রাইস
- দোকানে ডিসকাউন্ট করা দাম দেখায় (`src/hooks/use-live-catalog.ts:96-104`), ওয়ালেট ব্যালেন্স চেকও ওই দামে হয় (`src/routes/topup.$slug.tsx:335,338,401,666`)। কিন্তু অর্ডারের দাম হিসাব (`create_user_order`, মাইগ্রেশন `20261013…:123-136`) আর প্রাইস ট্রিগার (`20260724…:47-66`) `discount_percent` পড়েই না।
- **ইউজার যা দেখবে:** ২০% ছাড়ের প্রোডাক্টে ব্যালেন্স যথেষ্ট দেখিয়ে অর্ডার করতে গেলে ফুল প্রাইস কাটে — Wallet Pay-তে ট্রিগার "Insufficient wallet balance" বলে ফেল করে, যদিও UI বলেছিল টাকা আছে।

### I3. ✅ স্টক কেনাবেচায় কখনো কমে না
- কোনো অর্ডার পথ `products.stock` ছোঁয় না। স্টক শুধু অ্যাডমিনের হাতে বদলায় (`src/routes/admin/inventory.tsx:62,95`)। ইউজারকে দেখানো স্টক বিক্রির সাথে মেলে না।

### I4. ✅ রেফারেল: `?ref=` কোড কেউ পড়ে না
- শেয়ার লিংক `/?ref=CODE` বানায় (`src/components/site/ReferralCard.tsx:65`), ডাটাবেসের `handle_new_user()` + রিওয়ার্ড ট্রিগারও তৈরি আছে (মাইগ্রেশন `20260704222437…:57-171`)। কিন্তু `src/routes/auth.tsx:22`-এ `ref` পার্স করা হলেও কম্পোনেন্ট শুধু `from` পড়ে (`:124`), `ref` কোথাও যায় না। আর সাইনআপই নেই (S2), তাই `raw_user_meta_data->>'ref_code'` কখনো সেট হয় না।
- **ফল:** রেফারেল রো কখনো তৈরি হয় না, রিওয়ার্ড কখনো আসে না।

### I5. ✅ কুপন: অ্যাডমিনে বানানো যায়, চেকআউটে ব্যবহারের জায়গাই নেই
- অ্যাডমিন `coupons` বানাতে পারে (`src/routes/admin/coupons.tsx`)। কিন্তু `payment.tsx`, `topup.$slug.tsx`, `wallet.tsx`, `src/lib/*`-এ `coupon` শব্দটাই নেই; `create_user_order`-এ কুপন প্যারামিটার নেই; `coupon_redemptions` টেবিলে কোথাও লেখা/পড়া হয় না।

### I6. ✅ সাপোর্ট টিকিট: ইউজার দিকে খোলার ফর্মই নেই
- অ্যাডমিনের ইনবক্স পুরো তৈরি (`src/routes/admin/support-tickets.tsx:25,52-64`)। কিন্তু `src/routes/support.tsx`-এ কোনো ফর্ম/ইনসার্ট নেই — শুধু WhatsApp/Telegram লিংক। `src`-তে কোথাও `support_tickets`-এ ইনসার্ট নেই। রিপ্লাই দেখার ইউজার-পেজও নেই।
- **ফল:** অ্যাডমিন ইনবক্স চিরকাল খালি থাকবে। (নোট: `/admin/support.tsx` শুধু `support_links` CRUD, টিকিট নয় — নামে ধোঁকা।)

### I7. ✅ অর্ডার `processing` দিয়ে শুরু হয়, `pending` কখনো আসে না
- `create_user_order` `status='processing'` লেখে (মাইগ্রেশন `20261013…:150`), অথচ অ্যাডমিন ফিল্টারে `pending` আছে (`src/routes/admin/orders.tsx:27`)। ছোট অমিল, কিন্তু `pending` অর্ডার দোকান থেকে কখনো আসবে না।

---

## ৪. ইন-অ্যাপ AI — আসল, কিন্তু key ছাড়া কিছুই চলে না

### AI1. ✅ AI নকল নয় — আসল প্রোভাইডার কল; key না থাকলে পরিষ্কার এরর দেয়
- সব চ্যাট পাথ আসল Vercel AI SDK (`streamText`/`generateText`/`generateImage`/`transcribe`) বা প্রোভাইডারে raw `fetch`। কোডে কোনো mock/fake উত্তর নেই। key না থাকলে অ্যালার্ট / 402 / 503 আসে, বানানো উত্তর নয়।
- অ্যাডমিন চ্যাট: `src/routes/api/chat.ts:545-555` — 402, "কোনো verified API key কাজ করেনি…"; পাবলিক অ্যাসিস্ট্যান্ট: `src/routes/api/public/site-assistant.ts:122-132` — 503 `ai_not_configured`; অ্যাডমিন-মোড উইজেট: `src/routes/api/admin-assistant.ts:102-111` — 503।
- **সবচেয়ে সম্ভাব্য কারণ "AI চলে না":** চেইনে কোনো verified key নেই (সব `is_active=false`/`chain_status=broken`/cooldown-এ), অথবা শুধু Groq key আছে যার মডেল মরা llama নাম (নিচে AI5)।

### AI2. ✅ অ্যাডমিন চ্যাট (`/api/chat`) শেয়ার্ড চেইন ব্যবহার করে না — আলাদা লজিক, ফাঁক আছে
- `src/routes/api/chat.ts:561` — নিজের `resolveModel` (`src/lib/ai-gateway.server.ts`) ব্যবহার করে; শেয়ার্ড `ai-chain.server.ts` import-ই করে না।
- Mistral পুরো বাদ: `chat.ts:27-35` `AI_PROVIDER_KINDS` — Mistral key নিঃশব্দে স্কিপ হয় (`:504-506`); `ai-gateway.server.ts:64-68` Mistral-এ `Unsupported AI provider` থ্রো করে।
- `AI_API_KEY`/`AI_PROVIDER` env fallback এখানে ধরে না (শুধু সাইট অ্যাসিস্ট্যান্টের চেইন ধরে)।
- প্রতি মেসেজে ১২০০-টোকেনের probe চালায়, কোনো ক্যাশ নেই (চেইনে ১০ মিনিটের ক্যাশ আছে) — প্রতিটা টার্নে বাড়তি খরচ।
- confirmation/audit wrapper লাগানো হয় না (`wrapAdminAssistantTools` শুধু `api/admin-assistant.ts`-এ); বরং সিস্টেম প্রম্পটে "কখনো confirmation চাইবে না" লেখা — এক মেসেজেই destructive টুল চলতে পারে (permission guard তবু লাগে, AI6 দেখো)।

### AI3. ✅ ভয়েস ট্রান্সক্রিপশন শুধু OpenAI key-এ, শুধু অ্যাডমিনের জন্য
- `src/routes/api/public/voice-assistant.ts:44-56` — চেইনে OpenAI key না থাকলে 503; পাবলিক পাথে থাকলেও `authenticateAdminRequest` দিয়ে ভিজিটরকে 401/403 দেয়। Gemini-শুধু সেটআপে ভয়েস ট্রান্সক্রিপশন নেই। সার্ভার ফেল করলে ব্রাউজারের নিজের লাইভ ট্রান্সক্রিপ্টে ফলব্যাক আছে (`src/hooks/use-voice-review.ts:102-112`)।
- অ্যাডমিন প্যানেলের ভয়েস ইনপুট key ছাড়াই চলে — ব্রাউজারের SpeechRecognition (`src/hooks/use-voice-input.ts:20,36`)।
- ভয়েস ট্রান্সলেশন ব্রাঞ্চ (`voice-assistant.ts:75-95`) আছে কিন্তু কোনো UI কল করে না — মরা পথ।

### AI4. ✅ AI key প্লেইনটেক্সটে জমা থাকে; অ্যাডমিন RLS দিয়ে সব key পড়তে পারে (সিকিউরিটি)
- `public.ai_api_keys.api_key` — কোনো এনক্রিপশন নেই (মাইগ্রেশন `20260715183838…:38-48` — `api_key text NOT NULL`)। RLS পলিসি (`:54-61`) যেকোনো অ্যাডমিনকে পুরো রো SELECT করতে দেয় — UI কখনো key দেখায় না, কিন্তু সরাসরি Supabase কুয়েরি দিয়ে যেকোনো অ্যাডমিন সব key পড়তে পারে।
- Google key probe-এ URL-এ যায়: `src/lib/ai-chain.server.ts:279` — `:generateContent?key=...` (URL লগে যেতে পারে)। OpenAI/Anthropic হেডার ব্যবহার করে — ঠিক আছে।

### AI5. ✅ Groq-এর fallback-এ এখনও মরা llama মডেলের নাম
- `src/lib/ai-verify.server.ts:37`, `src/lib/ai-discovery.functions.ts:119`, `src/lib/ai-chain.server.ts:60` — `fallbackModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]` (Groq ১৬ আগস্ট ২০২৬ বন্ধ করে দিয়েছে)। লাইভ discovery/probe পথে বেঁচে যায় (আগে discovered মডেল চেষ্টা করে), কিন্তু discoverable মডেল না থাকলে Groq key ভেরিফিকেশন ওই নামেই ফেল করবে।

### AI6. ✅ AI permission: রো না থাকলে non-super-admin-এর জন্য deny
- `src/lib/ai-permissions.server.ts:8-15` — `isAllowed` রো না থাকলে `false` ফেরায়; super-admin বাইপাস পায়, তাই Saymon নিজে এটা দেখতে পাবেন না। ৬১টা টুলই `guardedTool` দিয়ে মোড়ানো (`src/lib/ai-tools.server.ts:282,2529-2531`)।

### AI7. ✅ `AiAssistantBubble` মরা কোড
- `src/components/dashboard/ai-assistant-bubble.tsx` — ডিফাইন করা আছে, কোথাও import/ব্যবহার নেই। অ্যাডমিন রুট `AiChatPanel` সরাসরি রেন্ডার করে (`src/routes/admin/ai-assistant.tsx:19`)। ইউজারে প্রভাব নেই।

### AI8. ✅ `/admin/api-gateway` AI নয়
- `src/routes/admin/api-gateway.tsx` — শুধু পার্টনার API লগ/webhook (`partners.functions`)। নামে "gateway" থাকলেও `ai-gateway.server.ts`-এর সাথে সম্পর্ক নেই।

---

## ৫. Env / ডিপ্লয় / Supabase

### E1. ✅ `.gitignore`-এ শুধু `*.local` আছে — plain `.env` কমিট হয়ে যেতে পারে
- `.gitignore:16` — `*.local` (`.env.local` কভার করে)। কিন্তু `.env` লেখা নেই। আর `SUPABASE_SETUP.md` বারবার `.env`-এ ভ্যালু বসাতে বলে, অথচ `AGENTS.md:10` আর README বলে `.env.local`। ডক নিজেরাই পরস্পরবিরোধী।

### E2. ✅ DEPLOY.md-তে ভুল চাহিদা: `VITE_SUPABASE_PROJECT_ID`
- `DEPLOY.md:20` ওটা চায়, কিন্তু `src/`, `vite.config.ts`, `vercel.json`, `.env.local` — কোথাও ওটা পড়া হয় না।

### E3. ✅ `VITE_LOCAL_MODE` কোনো ডকেই নেই
- README, DEPLOY, SUPABASE_SETUP — কোথাও `VITE_LOCAL_MODE` লেখা নেই, অথচ এটাই localStorage মোড আর Supabase মোডের সুইচ। প্রোডাকশনে `false`/অনুপস্থিত রাখতে হবে — এটা কোথাও বলা নেই। একমাত্র নির্দেশ অ্যাডমিন UI-র ভেতরে (`src/routes/admin/settings.tsx:567`)।

### E4. 🔍 Vercel সেটআপে গরমিল — লাইভ চেক দরকার
- lockfile **নেই** (package-lock/bun.lock/yarn/pnpm — কিছুই না) — প্রতিবার `^` রেঞ্জ নতুন করে resolve হয়, বিল্ড reproducible নয়।
- `vercel.json:4-6` বলে `bun run build` / `bun install`, অথচ `AGENTS.md:8` আর README বলে npm।
- `vercel.json:5` — `outputDirectory: ".output/public"`, `framework: null`; README/AGENTS বলে আউটপুট `dist/`। TanStack Start/Nitro আসলে `.output/` দেয়, তাই `vercel.json`-ই ফ্রেমওয়ার্ক-ডিফল্টের সাথে মেলে — কিন্তু `framework: null` মানে Vercel এটাকে স্ট্যাটিক সাইট ভাবতে পারে, তখন SSR সার্ভার এন্ট্রি (`src/server.ts`) নাও চলতে পারে। লাইভ ডিপ্লয় না দেখে নিশ্চিত হওয়া যাবে না।

### E5. ✅ অ্যাডমিনের Environment প্যানেল: সার্ভারে কাজ করে, ব্রাউজারে নয়
- ভ্যালু Supabase `app_config`-এ `env:<NAME>` রো হিসেবে জমা হয় (`src/lib/runtime-env.server.ts:127-148`), সার্ভার রিকোয়েস্টে `process.env`-এ বসে — তবে **শুধু খালি ভ্যারিয়েবলের ক্ষেত্রে** ("আসল env var সবসময় জেতে")। `VITE_*` ভ্যালু Vite বিল্ডের সময় বান্ডেলে ঢুকে যায় — প্যানেল থেকে বদলালে ব্রাউজারে বদলায় না, রিবিল্ড লাগে। অথচ প্যানেলে লেখা "Changes apply immediately / No restart needed" (`src/routes/admin/settings.tsx:563,580-583`)। `envStatus` সার্ভারের `process.env.VITE_LOCAL_MODE` পড়ে, তাই স্ট্যাটাস ব্যানার ব্রাউজারের আসল মোডের থেকে আলাদা বলতে পারে।

### E6. ✅ হার্ডকোডেড সিক্রেট পাওয়া যায়নি
- `sk-`, `sb_secret_`, `AIza`, `sk-proj-`, `ghp_`, JWT খুঁজে কোনো আসল key মেলেনি। শুধু প্রিফিক্স চেক আর একটা পাবলিক `google-site-verification` টোকেন (`src/routes/__root.tsx:104`)।

### E7. ✅ প্রজেক্ট ref-এ অমিল (ছোট)
- `supabase/config.toml` — প্রজেক্ট ref `yafqdernublglhicmmzj`। কিন্তু `src/integrations/supabase/client.ts:61` storageKey-তে পুরনো ref `kwmglxcplwtnulqnftzz` হার্ডকোড করা। সিক্রেট নয়, শুধু localStorage key-র নাম — প্রজেক্ট বদলেছে বোঝায়।

### E8. ✅ `src/routeTree.gen.ts` ঠিক আছে
- ১,৮৮১ লাইন, ৮৭টা রুট ফাইল বনাম ৮৭টা import — কোনো ফাইল বাদ নেই।

---

## ৬. ডাটাবেস (মাইগ্রেশন বনাম কোড)

- **মাইগ্রেশন:** ৮৪টা ফাইল, ৬১টা টেবিল, ৪০টা ফাংশন। পুরো ইনভেন্টরি: `~/workspace/msfta-shop-db-inventory.md` (অডিটের সময় বানানো রেফারেন্স ফাইল)।
- **D1. ✅ `orders.trx_key` নেই** — উপরে S3 দেখো (সবচেয়ে গুরুতর)।
- **D2. 🔍 `avatars` storage bucket মাইগ্রেশনে তৈরি হয়নি** — শুধু ৪টা policy আছে (`20260620052238:2-16`), `storage.buckets`-এ INSERT নেই (শুধু `product-images` আছে)। `src/routes/profile.tsx:164,209,223` `storage.from("avatars")` ব্যবহার করে। ড্যাশবোর্ডে হাতে বানানো থাকলে চলবে — লাইভ চেক দরকার। `ai-chat-uploads`-ও একই অবস্থা।
- **D3. ✅ `exec_migration_sql` RPC মাইগ্রেশনে নেই** — `src/lib/shards.functions.ts:281` কল করে, ডিফিনিশন শুধু SQL স্ট্রিং হিসেবে `src/lib/shard/schema-bundle.server.ts:33-51`-এ। রিমোট শার্ডে মাইগ্রেশন চলবে না।
- **D4. ✅ `get_my_referrals` ভুল গ্রান্ট** — শুধু service_role-কে দেওয়া (`20260801222023:29`), কিন্তু `src/lib/site-assistant-tools.server.ts:231` ইউজারের ক্লায়েন্ট (`asUser`) দিয়ে কল করে → permission error। `src/lib/referrals.functions.ts:22`-এর service_role কল ঠিক আছে।
- **D5. ✅ `rate_limit_hits`: RLS চালু, policy শূন্য** — এখন ক্ষতি নেই (৪টা কলই `supabaseAdmin` দিয়ে), তবে ভবিষ্যতে anon/auth কল নিঃশব্দে খালি ফিরবে।
- **D6. ✅ `types.ts` পুরনো** — ২০টা মাইগ্রেশন টেবিল এতে নেই (content_revisions, site_domains, support_tickets, coupons, wallet_refunds ইত্যাদি) — তাই কোডে `(supabase as any)` কাস্ট লাগে।
- **অন্যান্য:** `payments` টেবিল বলে কিছু নেই (পেমেন্ট payment_gateways/api_keys/sms_inbox/verification_logs + wallet_topups + orders.payment_status-এ থাকে); `_topup_test` স্ক্র্যাচ টেবিল মাইগ্রেশন হিসেবে রয়ে গেছে; `ai_workspace` টেবিল দুই মাইগ্রেশনে দুই রকম শেপে ডিফাইন করা।

---

## ৭. লাইভে যা যা চেক করতে হবে (কোড থেকে জানা যাবে না)

1. **Vercel → Project → Settings → Environment Variables** — এই ৫টা আসল ভ্যালু আছে কিনা: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`। আর `VITE_LOCAL_MODE` **যেন না থাকে বা `false` থাকে** (প্রোডাকশনে `true` হলে S1-এর সব সমস্যা লাইভে চলবে)।
2. **Supabase ড্যাশবোর্ড** — প্রজেক্ট `yafqdernublglhicmmzj` চালু আছে কিনা (ফ্রি প্রজেক্ট ৭ দিন নিষ্ক্রিয় থাকলে pause হয়), `orders` টেবিলে `trx_key` কলাম আছে কিনা, `avatars` bucket আছে কিনা।
3. **অ্যাডমিন অ্যাক্সেস** — তোমার ইউজার `admin_access` বা `super_admins` টেবিলে আছে কিনা (ইমেইল বা user_id দিয়ে)। না থাকলে অ্যাডমিন কখনো খুলবে না।
4. **AI** — AI Settings-এ কোনো verified key আছে কিনা (Test assistant দিয়ে দেখো); Groq key থাকলে তার মডেল মরা llama নাম কিনা।
5. **লাইভ বিল্ড** — Vercel-এ শেষ ডিপ্লয় সবুজ কিনা, SSR চলছে কিনা (framework `null` সমস্যা, E4)।

---

## ৮. ঠিক করার ক্রম (Phase 2-এর জন্য প্রস্তাব — অনুমোদন ছাড়া করবো না)

1. **S1:** প্রোডাকশনে `VITE_LOCAL_MODE=false` + আসল Supabase env — নইলে বাকি সব ফিক্সের কোনো মানে নেই।
2. **S3:** `orders`-এ `trx_key` কলাম যোগ করা (মাইগ্রেশন) — নইলে চেকআউট চলবে না।
3. **S2:** ইউজার রেজিস্ট্রেশন/লগইন ফেরানো + হোম পেজের রিডাইরেক্ট সরানো; অ্যাডমিনে ইউজার-অ্যাড বানানো।
4. **A1:** পেমেন্ট ভেরিফিকেশনকে `payment-verify.server.ts` সার্ভার ফাংশন দিয়ে লেখা।
5. **I1/I2:** `status`/`payment_status` এক করা; ডিসকাউন্ট প্রাইসিংয়ে ঢোকানো।
6. **I4/I5/I6:** রেফারেল `ref` পড়া, চেকআউটে কুপন, ইউজার দিকে সাপোর্ট টিকিট ফর্ম।
7. **A3/A4/A5:** ব্যানের কারণ দেখানো, `device_bans`-এর `created_by` সরানো, সাইলেন্ট লোডারগুলোতে এরর দেখানো।
8. **AI2/AI4/AI5:** `/api/chat`-কে শেয়ার্ড চেইনে আনা (Mistral সহ), AI key এনক্রিপ্ট করা, Groq fallback মডেল বদলানো।
9. **E1/E3/E4:** `.gitignore`-এ `.env` যোগ করা, ডক ঠিক করা, lockfile + প্যাকেজ ম্যানেজার এক করা।
