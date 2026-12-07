import { createFileRoute, Link } from "@tanstack/react-router";
import { siteUrl } from "@/lib/site-url";
import { PublishedContentLinks } from "@/components/site/ContentLinks";

const TITLE = "ChatGPT Plus Subscription Guide (Saudi Arabia)";
const DESCRIPTION =
  "What ChatGPT Plus includes, who it is worth it for, and how to activate a ChatGPT Plus subscription in Saudi Arabia paying in SAR through MSFTA SHOP.";
const URL = siteUrl("/blog/chatgpt-plus-guide");

export const Route = createFileRoute("/blog/chatgpt-plus-guide")({
  head: () => ({
    meta: [
      { title: TITLE },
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
  component: GuidePage,
});

const FEATURES: Array<{ title: string; body: string }> = [
  {
    title: "Priority access during peak hours",
    body: "Free accounts get throttled when demand spikes. Plus keeps the model responsive during working hours, which matters most if you rely on it for daily work.",
  },
  {
    title: "The latest reasoning models",
    body: "Plus unlocks the newest flagship models with stronger reasoning, longer context and better code output than the free tier.",
  },
  {
    title: "File, image and data analysis",
    body: "Upload spreadsheets, PDFs and screenshots and get summaries, extraction and charts back — useful for invoices, reports and study material.",
  },
  {
    title: "Image generation and voice",
    body: "Generate images and use natural voice conversations from the mobile app, included in the same subscription.",
  },
  {
    title: "Custom GPTs",
    body: "Build and use task-specific assistants (support replies, product descriptions, tutoring) without any coding.",
  },
];

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: "1. Create or sign in to your account",
    body: "Register on MSFTA SHOP with your email so your order and delivery details stay in one place.",
  },
  {
    title: "2. Open the ChatGPT Plus package",
    body: "Pick the ChatGPT Plus package from the subscriptions category and choose the duration you want.",
  },
  {
    title: "3. Pay in SAR",
    body: "Pay with STC Pay, Barq, bank transfer or your MSFTA wallet balance — no international card and no currency conversion needed.",
  },
  {
    title: "4. Share your account link",
    body: "Enter the account email or link requested on the order form so the subscription can be applied to the right account.",
  },
  {
    title: "5. Activation and confirmation",
    body: "Orders are processed quickly after payment review, and you can follow the status any time on the My Orders page.",
  },
];

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Do I need an international credit card?",
    a: "No. That is the main reason people in Saudi Arabia get stuck. On MSFTA SHOP you pay in SAR with local methods such as STC Pay, Barq or a bank transfer.",
  },
  {
    q: "Is ChatGPT Plus worth it?",
    a: "If you use ChatGPT several times a week for work, study or content, the faster responses and stronger models pay for themselves. For occasional questions, the free tier is usually enough.",
  },
  {
    q: "Can I cancel later?",
    a: "Yes. A subscription period runs to its end date and you simply do not renew it — nothing is locked in beyond the period you bought.",
  },
];

function GuidePage() {
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <article className="space-y-8">
        <header className="space-y-3">
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">
            ChatGPT Plus Subscription: Benefits and How to Activate It in Saudi Arabia
          </h1>
          <p className="text-muted-foreground">
            A practical guide to what a ChatGPT Plus subscription actually gives you, and how to
            activate it locally in SAR without an international card.
          </p>
        </header>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">What you get with ChatGPT Plus</h2>
          <div className="grid gap-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border bg-card p-4 shadow-sm">
                <h3 className="font-semibold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">How to activate it, step by step</h2>
          <ol className="space-y-3">
            {STEPS.map((s) => (
              <li key={s.title} className="rounded-2xl border bg-card p-4 shadow-sm">
                <h3 className="font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.body}</p>
              </li>
            ))}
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
          <h2 className="text-lg font-bold">Ready to subscribe?</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse the subscription packages and pay in SAR with local methods.
          </p>
          <Link
            to="/category/$key"
            params={{ key: "subscription" }}
            className="mt-4 inline-flex rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            View subscription packages
          </Link>
          <p className="mt-4 text-sm text-muted-foreground">
            Also read:{" "}
            <Link to="/blog/netflix-plans-saudi-arabia" className="font-semibold underline">
              Netflix plans &amp; pricing in Saudi Arabia
            </Link>
          </p>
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
