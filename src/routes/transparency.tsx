import { createFileRoute, Link } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "MSFTA SHOP Trust & Transparency Center";
const DESC =
  "Who we are, what we sell, how products are sourced and delivered, refund rules, supplier verification, and what MSFTA SHOP does not sell.";

export const Route = createFileRoute("/transparency")({
  loader: () => getTrustContent(),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/transparency") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/transparency") }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(breadcrumbLd("Trust & Transparency Center", "/transparency")),
      },
    ],
  }),
  component: TransparencyPage,
});

function TransparencyPage() {
  const c = Route.useLoaderData();
  return (
    <ContentPage
      eyebrow="Trust"
      title="MSFTA SHOP Trust & Transparency Center"
      intro={c.business_description}
    >
      <Section heading="Key facts">
        <ul className="list-disc space-y-1 ps-5">
          {c.trust_statements.map((s: string) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </Section>
      <Section heading="Who we are">
        <p>{c.business_description}</p>
        <p dir="rtl" lang="ar">
          {c.business_description_ar}
        </p>
      </Section>
      <Section heading="What we sell">
        <p>
          Digital subscriptions, digital service top-ups, VPN plans, web services and digital
          accessories. Each listing states its product type, duration and region.
        </p>
      </Section>
      <Section heading="How products are sourced">
        <p>
          Through verified suppliers and applicable service channels. Verified relationships are
          published on our{" "}
          <Link className="underline" to="/official-partners">
            Verified Suppliers &amp; Partners
          </Link>{" "}
          page. We do not claim official or authorized brand status without verifiable evidence.
        </p>
      </Section>
      <Section heading="How delivery works and what you receive">
        <p>
          {c.delivery_note ||
            "Delivery method, activation method and expected time are disclosed on each product page. Details are also visible in your order history."}
        </p>
      </Section>
      <Section heading="Access model, duration and renewal">
        <p>
          The access model (activation on your own account, credentials issued for the purchased
          plan, code redemption, or top-up) and the subscription duration are stated per product.
          Subscriptions do not renew automatically unless the product page states otherwise; you
          place a new order to continue.
        </p>
      </Section>
      <Section heading="Refunds">
        <p>
          {c.refund_note || "See our Refund Policy for eligible and non-eligible situations."}{" "}
          <Link className="underline" to="/refund-policy">
            Refund Policy
          </Link>
        </p>
      </Section>
      <Section heading="Customer support">
        <p>
          WhatsApp {c.support_whatsapp || ""}
          {c.support_hours ? ` · ${c.support_hours}` : ""}
          {c.support_email ? ` · ${c.support_email}` : ""}
        </p>
      </Section>
      <Section heading="Supplier verification">
        <p>
          A supplier is listed only after we can document the relationship and the products it
          supplies, with a last-verified date.
        </p>
      </Section>
      <Section heading="What we do NOT sell">
        <ul className="list-disc space-y-1 ps-5">
          <li>Unauthorized Family Plan products</li>
          <li>Unauthorized shared-account products</li>
        </ul>
      </Section>
    </ContentPage>
  );
}
