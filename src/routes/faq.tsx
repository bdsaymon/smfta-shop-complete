import { createFileRoute } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent, type FaqEntry } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "FAQ — MSFTA SHOP Digital Services";
const DESC =
  "Answers about MSFTA SHOP: what we sell, how products are supplied, delivery times, refunds, support and our Family Plan / shared-account policy.";

const DEFAULT_FAQ: FaqEntry[] = [
  {
    q: "What is MSFTA SHOP?",
    a: "MSFTA SHOP is a digital services and subscription marketplace providing customers with access to digital products and online services through verified suppliers and applicable service channels.",
  },
  {
    q: "Is MSFTA SHOP an official brand website?",
    a: "No. MSFTA SHOP is an independent marketplace and is not the official website of any brand we list.",
  },
  {
    q: "How are products supplied?",
    a: "Each product is supplied through the supplier or service channel stated for that product on its product page.",
  },
  {
    q: "Does MSFTA SHOP sell unauthorized Family Plans?",
    a: "No. MSFTA SHOP does not offer unauthorized Family Plan products.",
  },
  {
    q: "Does MSFTA SHOP sell shared accounts?",
    a: "No. MSFTA SHOP does not offer unauthorized shared-account products. The access model for each product is disclosed on its product page.",
  },
  {
    q: "How does delivery work?",
    a: "Some products are delivered automatically after the order is processed; others are processed manually by our support team. The method and expected time are shown on the product page.",
  },
  {
    q: "How long does delivery take?",
    a: "The expected processing window is stated on each product page. Manual orders are completed by our support team during support hours.",
  },
  {
    q: "What happens if there is a delivery problem?",
    a: "Contact support with your order number. We retry the order, credit your wallet, or issue a refund according to the Refund Policy.",
  },
  {
    q: "What is the refund policy?",
    a: "Refunds are available before processing starts and when we cannot deliver a service from our side. Orders placed with incorrect details supplied by the customer are not eligible. Full rules are on the Refund Policy page.",
  },
  {
    q: "How can customers contact support?",
    a: "Through WhatsApp and the support page listed in our contact information.",
  },
  {
    q: "What information is provided before purchase?",
    a: "Product name, service, type, duration, region, delivery method, activation method, what you receive, and refund eligibility are shown before you order.",
  },
];

export const Route = createFileRoute("/faq")({
  loader: async () => {
    const c = await getTrustContent();
    return { faq: c.faq.length > 0 ? c.faq : DEFAULT_FAQ };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/faq") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/faq") }],
    scripts: [
      { type: "application/ld+json", children: JSON.stringify(breadcrumbLd("FAQ", "/faq")) },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: (loaderData?.faq ?? DEFAULT_FAQ).map((f: FaqEntry) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
    ],
  }),
  component: FaqPage,
});

function FaqPage() {
  const { faq } = Route.useLoaderData();
  return (
    <ContentPage
      eyebrow="Help"
      title="Frequently Asked Questions"
      intro="Factual answers about how MSFTA SHOP works."
    >
      {faq.map((f: FaqEntry) => (
        <Section key={f.q} heading={f.q}>
          <p>{f.a}</p>
        </Section>
      ))}
    </ContentPage>
  );
}
