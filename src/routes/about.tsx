import { createFileRoute } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "About MSFTA SHOP — Digital Services & Subscription Marketplace";
const DESC =
  "MSFTA SHOP is a digital services and subscription marketplace. Learn our business model, sourcing, delivery, support, payment and refund process.";

export const Route = createFileRoute("/about")({
  loader: () => getTrustContent(),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/about") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/about") }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(breadcrumbLd("About", "/about")),
      },
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  const c = Route.useLoaderData();
  return (
    <ContentPage eyebrow="Company" title="About MSFTA SHOP" intro={c.business_description}>
      <Section heading="What MSFTA SHOP is">
        <p>{c.business_description}</p>
        <p dir="rtl" lang="ar">
          {c.business_description_ar}
        </p>
      </Section>
      <Section heading="Business model">
        <p>
          We operate an independent online storefront for digital products and online services.
          Customers place an order on our website, and each order is fulfilled through the supplier
          or service channel stated for that product.
        </p>
      </Section>
      <Section heading="Services offered">
        <p>
          Premium subscriptions, digital service top-ups, VPN plans, web services and related
          digital accessories. Availability, duration and region are listed on each product page.
        </p>
      </Section>
      <Section heading="How products are sourced">
        <p>
          Products are supplied through verified suppliers and applicable service channels. Where a
          verified supplier or partnership exists, it is listed on our Official Partners page.
        </p>
      </Section>
      <Section heading="Delivery">
        <p>
          {c.delivery_note ||
            "Delivery method and expected time are shown on each product page. Some orders are delivered automatically, others are processed manually by our support team."}
        </p>
      </Section>
      <Section heading="Customer support">
        <p>
          Support is available through WhatsApp and our support page.
          {c.support_hours ? ` Support hours: ${c.support_hours}.` : ""}
          {c.support_email ? ` Email: ${c.support_email}.` : ""}
        </p>
      </Section>
      <Section heading="Payments">
        <p>
          Wallet balance and supported local payment channels shown at checkout. Every payment is
          reviewed before an order is released.
        </p>
      </Section>
      <Section heading="Refunds">
        <p>{c.refund_note || "Refund rules are published on our Refund Policy page."}</p>
      </Section>
      <Section heading="Family Plan & shared-account policy">
        <p>MSFTA SHOP does not offer unauthorized Family Plan or shared-account products.</p>
      </Section>
      <Section heading="Contact">
        <p>
          WhatsApp: {c.support_whatsapp || "—"}
          {c.company_address ? ` · Address: ${c.company_address}` : ""}
        </p>
      </Section>
    </ContentPage>
  );
}
