import { createFileRoute } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "Delivery Process — MSFTA SHOP";
const DESC =
  "How MSFTA SHOP delivers digital orders: automated and manual delivery, what customers receive, activation and what to do if delivery fails.";

export const Route = createFileRoute("/delivery")({
  loader: () => getTrustContent(),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/delivery") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/delivery") }],
    scripts: [
      { type: "application/ld+json", children: JSON.stringify(breadcrumbLd("Delivery", "/delivery")) },
    ],
  }),
  component: DeliveryPage,
});

function DeliveryPage() {
  const c = Route.useLoaderData();
  return (
    <ContentPage
      eyebrow="Policies"
      title="Delivery"
      intro="Delivery method and expected time are disclosed on each product page before purchase."
    >
      {c.delivery_note ? <Section heading="Delivery notice">{c.delivery_note}</Section> : null}
      <Section heading="Automated delivery">
        <p>
          When a product supports automated delivery, the order is processed by our system and the
          code, credentials or activation detail appears in your order history once completed.
        </p>
      </Section>
      <Section heading="Manual delivery">
        <p>
          Products that require manual processing are handled by our support team. The product page
          states the expected processing window for that product.
        </p>
      </Section>
      <Section heading="What you receive">
        <p>
          Exactly what is listed on the product page: a subscription activation, a top-up on the
          account detail you provided, a redeem code, or account access where that is the stated
          delivery model.
        </p>
      </Section>
      <Section heading="Activation">
        <p>
          Activation steps are shown on the product page and in your order details. If a product
          needs information from you (email, username, ID, phone number), provide it accurately —
          orders placed with incorrect details cannot be recovered.
        </p>
      </Section>
      <Section heading="If delivery fails">
        <p>
          Contact support with your order number. We retry the order, credit your wallet, or issue a
          refund according to the Refund Policy.
        </p>
      </Section>
    </ContentPage>
  );
}
