# Improvements Roadmap — MSFTA SHOP

> Honest, prioritized list of what could be better. Fix the **MUST**
> items before you bring real traffic; the **NICE** items can wait until
> you have paying customers.

Legend: 🔴 MUST  🟠 SHOULD  🟢 NICE

---

## 🔴 Critical (do this week)

### I2. Rotate every secret that has ever been shared in chat
The "old" Supabase key that pointed at lovebel needs to be **revoked
and recreated**, because it has lived in this codebase, in chat
transcripts, and possibly in your shell history. From your real
Supabase dashboard:

- **Project Settings → API → Publishable key** → regenerate.
- **Project Settings → API → anon / service_role JWT** → rotate.
  (New keys take effect immediately; old ones stop working
  instantly.)
- **Project Settings → Database → Database password** → reset.
- Re-pull all environment variables after rotation and update
  `.env` + hosting platform.

### I3. Move all secrets out of `.env` into a real secret manager
Right now `.env` carries the service_role JWT, the database password
and the JWT secret. Anyone who clones the repo (or anyone with access
to your hosting dashboard) can read them. Use:

- **Vercel/Netlify Environment Variables** for the values that ship
  with the build.
- **Supabase Vault** for the database password used by Edge Functions.

Treat `.env` as a *checklist of which keys exist*, not as a secrets
store. The committed template should only contain the *names*:

```
VITE_SITE_URL=
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_JWT_SECRET=
POSTGRES_PASSWORD=
```

### I4. Set up rate-limiting on auth + payment endpoints
You already have `rate_limit_logs` / `rate_limit_hits` tables and a
helper `src/lib/rate-limit.server.ts`, but they are wired into only a
small subset of handlers. Supabase Auth has built-in brute-force
protection, but the custom `/api/public/*` partner endpoints (used
by the snippet generator) do **not**. Add a per-IP+per-key rate limit
on every public endpoint (suggest: 60 req/min for read, 10 req/min
for write).

### I5. Add server-side input validation everywhere a non-admin posts data
Form handlers like `handleSubmit` in `auth.tsx` and the wallet top-up
flow accept free-form strings. Add a small schema (zod is already a
dep):

```ts
const TopUpInput = z.object({
  product_slug: z.string().min(1).max(64).regex(/^[a-z0-9-]+$/),
  package_label: z.string().min(1).max(64),
  account: z.string().min(3).max(128),
});
```

Reject anything that does not match before it touches the database.
This blocks 90 % of "injection-ish" attempts against a Supabase
PostgREST backend.

---

## 🟠 Should-haves (next two weeks)

### I6. Add a real test runner
The repo has `test.py`, `test2.py`, `test3.py`, `test_plan.sh`,
`payment-sms.test.ts`. None of these are wired into a CI pipeline.
Pick one: **Vitest** for unit, **Playwright** for the auth flow you
just fixed. The single most valuable test is:

```
"sign up with email + password → lands on /"
```

If you wrote only this one test and added it to GitHub Actions, you
would catch 80 % of future "login broke again" regressions.

### I7. Set up monitoring + error reporting
There is no error-reporting transport wired up today. Add a real
service: **Sentry** is the obvious choice (free tier covers everything
you need). Hook it on both:

- The browser (`window.onerror`, unhandled promise rejection)
- The server (`createServerFn` handlers throw → log + send)

Without this you will only learn about bugs from angry users.

### I8. Add an uptime check + status page
Use [UptimeRobot](https://uptimerobot.com) (free) or
[BetterStack](https://betterstack.com) (nicer). One HTTP monitor
pointed at `https://msfta.shop/` and one at
`https://msfta.shop/sitemap.xml`. Alert to a Telegram bot so you
hear about downtime at 3 AM instead of from a customer at 9 AM.

### I9. Backups that you have actually tested
Supabase does daily backups but restoring them is on you. Schedule
a monthly "restore backup into a scratch project" drill. If you've
never run the drill, your backup doesn't exist.

### I10. Replace the `msfta-shop-auth-v1` storage key naming with the Supabase default
The localStorage key was renamed to
`sb-kwmglxcplwtnulqnftzz-auth-token` which is good. But migrate
*existing* users in one step: if you detect the old key on page
load, run `supabase.auth.setSession(refreshedSession)` once and
delete the old key. Otherwise returning users will be silently
logged out on next deploy.

---

## 🟢 Nice-to-haves (do when you can)

### I11. SEO: register Search Console + Bing Webmaster
The Google site-verification tag is already in `__root.tsx`. Submit
`sitemap.xml` and request indexing of the top 20 URLs the moment you
go live. Without this step Google can take 4–6 weeks to crawl you.

### I12. Switch the favicon assets from `/favicon.png` to a real, sized SVG sprite
You currently list seven PNG files of different sizes. A single
`<link rel="icon" href="/favicon.svg" type="image/svg+xml">` plus
the PNG fallbacks is faster AND looks better on modern browsers.

### I13. Add a sitemap `<lastmod>` per URL
`src/routes/sitemap[.]xml.ts` emits the same date for every URL.
Use `loaderData.updated_at` (or pull it from the products table) so
search engines re-crawl changed pages promptly.

### I15. Add a "data export" + "delete my account" endpoint
Bangladesh DPDP Act 2023 (and most other privacy laws) require both.
The Supabase admin SDK already gives you `deleteUser`. Wrap it in
a `createServerFn` that also wipes `orders`, `wallet`,
`payment_verification_logs` for that user.

### I16. Move heavy PDF generation off the request thread
`statement-pdf.ts` is server-side, good — but if two customers
download statements simultaneously you will block on CPU. Move it
to a Cloudflare Worker / queue. Even at low traffic this matters
because PDF gen can take 2-5 s for a long statement.

### I17. Add CSP + security headers
You serve no `Content-Security-Policy`, no `Strict-Transport-Security`,
no `X-Frame-Options`. That is fine for a brochure site, not for a
site that handles wallet balance and partner API keys. Add at minimum:

```
Content-Security-Policy: default-src 'self'; img-src 'self' https://*.supabase.co data:; script-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co wss://*.supabase.co;
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
```

TanStack Start supports these in `vercel.json` /
`netlify.toml` / Cloudflare's `_headers`.

### I18. Document the deploy flow
`DEPLOY.md` covers the Vercel + Supabase path. Keep it current when the
host or the env-var list changes. Stale docs are worse than no docs.

---

## TL;DR priority list

| # | Item | Effort | Impact |
|---|---|---|---|
| I2 | Rotate every Supabase secret | 15 min | Critical |
| I3 | Move secrets to a real manager | 1 h | High |
| I4 | Rate-limit public endpoints | 2 h | High |
| I5 | Validate every POST body | 3 h | High |
| I6 | One test in CI | 1 h | High |
| I7 | Error monitoring (Sentry) | 30 min | High |
| I8 | Uptime monitor + alert | 15 min | High |
| I9 | Backup restore drill | 30 min/month | Medium |
| I10 | Migrate old auth storage key | 1 h | Medium |

If you do **only** I2, I4 and I7 this week, you have already eliminated
the most likely ways this site is going to bite you later.
