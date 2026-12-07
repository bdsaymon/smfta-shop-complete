import { createFileRoute, Link } from "@tanstack/react-router";
import { siteUrl } from "@/lib/site-url";
import { PublishedContentLinks } from "@/components/site/ContentLinks";

const TITLE = "Netflix Plans & Pricing in Saudi Arabia: Which Subscription is Best?";
const DESCRIPTION =
  "Compare Netflix plans in Saudi Arabia — Mobile, Basic, Standard and Premium — with SAR prices, video quality, screen limits and cheaper MSFTA SHOP rates.";
const URL = siteUrl("/blog/netflix-plans-saudi-arabia");

const PLANS: Array<{
  name: string;
  official: string;
  quality: string;
  screens: string;
  downloads: string;
  best: string;
}> = [
  {
    name: "Mobile",
    official: "≈ SAR 22 / month",
    quality: "480p (SD)",
    screens: "1 phone or tablet",
    downloads: "1 device",
    best: "Watching on a phone during commutes only.",
  },
  {
    name: "Basic",
    official: "≈ SAR 29 / month",
    quality: "720p (HD)",
    screens: "1 screen at a time",
    downloads: "1 device",
    best: "One person, any device, casual viewing.",
  },
  {
    name: "Standard",
    official: "≈ SAR 46 / month",
    quality: "1080p (Full HD)",
    screens: "2 screens at a time",
    downloads: "2 devices",
    best: "Couples or two-person households — the most popular pick.",
  },
  {
    name: "Premium",
    official: "≈ SAR 69 / month",
    quality: "4K + HDR, spatial audio",
    screens: "4 screens at a time",
    downloads: "6 devices",
    best: "Families, big TVs and anyone sharing with friends.",
  },
];

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Which Netflix plan is best in Saudi Arabia?",
    a: "Standard is the sweet spot for most people: Full HD on any device and two simultaneous screens. Go Premium only if you have a 4K TV or share with a family, and take Mobile or Basic if you watch alone on a phone.",
  },
  {
    q: "How much does a Netflix subscription cost per month?",
    a: "Official Netflix pricing in Saudi Arabia runs from roughly SAR 22 for the Mobile plan up to about SAR 69 for Premium. Prices are set by Netflix and can change; MSFTA SHOP subscription packages are usually below those rates.",
  },
  {
    q: "Do I need an international credit card?",
    a: "No. On MSFTA SHOP you pay in SAR with local methods such as STC Pay, Barq, bank transfer or your wallet balance — no currency conversion and no foreign card required.",
  },
  {
    q: "Can I upgrade or downgrade my plan later?",
    a: "Yes. A subscription period runs to its end date, and when you renew you can simply choose a different plan.",
  },
  {
    q: "Is 4K worth it?",
    a: "Only if your TV and internet support it. On a phone or a 1080p TV you will not see a difference, so Standard saves money with no visible downside.",
  },
];

export const Route = createFileRoute("/blog/netflix-plans-saudi-arabia")({
  head: () => ({
    meta: [
      { title: "Netflix Plans & Pricing in Saudi Arabia (SAR) | MSFTA SHOP" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "article" },
      { property: "og:url", content: URL },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: URL }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: TITLE,
          description: DESCRIPTION,
          mainEntityOfPage: URL,
          publisher: { "@type": "Organization", name: "MSFTA SHOP" },
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQ.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
            { "@type": "ListItem", position: 2, name: TITLE, item: URL },
          ],
        }),
      },
    ],
  }),
  component: NetflixPlansPage,
});

function NetflixPlansPage() {
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <article className="space-y-8">
        <header className="space-y-3">
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{TITLE}</h1>
          <p className="text-muted-foreground">
            Every Netflix plan available in Saudi Arabia, what each one really gives you, and how
            the official SAR prices compare with a discounted Netflix subscription from MSFTA SHOP.
          </p>
        </header>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">Netflix plans compared</h2>
          <div className="grid gap-3">
            {PLANS.map((p) => (
              <div key={p.name} className="rounded-2xl border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{p.name} plan</h3>
                  <span className="text-sm font-semibold text-primary">{p.official}</span>
                </div>
                <dl className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-3">
                  <div>
                    <dt className="font-medium text-foreground">Quality</dt>
                    <dd>{p.quality}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-foreground">Screens</dt>
                    <dd>{p.screens}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-foreground">Downloads</dt>
                    <dd>{p.downloads}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-sm text-muted-foreground">Best for: {p.best}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Official prices are indicative and set by Netflix; they can change at any time. Always
            check the live price on the product page before ordering.
          </p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">Official price vs MSFTA SHOP price</h2>
          <p className="text-sm text-muted-foreground">
            Paying Netflix directly in Saudi Arabia usually needs an international card, and the
            billing renews automatically at the full rate. MSFTA SHOP sells the same subscription
            durations at a discounted rate in SAR, paid once with a local method — no auto-renewal
            and no card surprises. The longer the duration you buy, the lower the effective monthly
            cost compared with the official plan.
          </p>
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Pay in SAR with STC Pay, Barq, bank transfer or wallet balance.</li>
            <li>Discounted rates against the official monthly plan price.</li>
            <li>Fast manual verification and order tracking on the My Orders page.</li>
            <li>No recurring charge — you renew only when you want to.</li>
          </ul>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">How to pick the right plan</h2>
          <ol className="space-y-3">
            <li className="rounded-2xl border bg-card p-4 shadow-sm">
              <h3 className="font-semibold">1. Count the screens</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                One viewer at a time is Basic; two is Standard; a family is Premium.
              </p>
            </li>
            <li className="rounded-2xl border bg-card p-4 shadow-sm">
              <h3 className="font-semibold">2. Check your display</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                4K only pays off on a 4K TV with fast internet. Otherwise Standard looks identical.
              </p>
            </li>
            <li className="rounded-2xl border bg-card p-4 shadow-sm">
              <h3 className="font-semibold">3. Pick the duration</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Longer durations bring the monthly cost down the most on MSFTA SHOP.
              </p>
            </li>
          </ol>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">Frequently asked questions</h2>
          <div className="space-y-3">
            {FAQ.map((f) => (
              <div key={f.q} className="rounded-2xl border bg-card p-4 shadow-sm">
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border bg-card p-6 text-center shadow-sm">
          <h2 className="text-lg font-bold">Get your Netflix subscription in SAR</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose your plan duration and pay with a local method.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link
              to="/topup/$slug"
              params={{ slug: "netflix-subscription" }}
              className="inline-flex rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              View Netflix packages
            </Link>
            <Link
              to="/blog/chatgpt-plus-guide"
              className="inline-flex rounded-full border px-5 py-2.5 text-sm font-semibold hover:bg-muted"
            >
              Read the ChatGPT Plus guide
            </Link>
          </div>
        </section>

        {/* v9.3 — Content Manager-এ প্রকাশিত ব্লগ থাকলে রিডার
            (/content/$slug) লিংক দেখায়; না থাকলে কিছুই দেখায় না। */}
        <PublishedContentLinks
          contentType="blog"
          title="MSFTA SHOP ব্লগ থেকে আরও পড়ুন"
        />
      </article>
    </div>
  );
}
