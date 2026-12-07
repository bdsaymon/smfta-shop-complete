import { createFileRoute } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "Contact MSFTA SHOP — Support & Business Information";
const DESC =
  "Contact details for MSFTA SHOP: WhatsApp support, support email, support hours and how customer requests are handled.";

export const Route = createFileRoute("/contact")({
  loader: () => getTrustContent(),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/contact") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/contact") }],
    scripts: [
      { type: "application/ld+json", children: JSON.stringify(breadcrumbLd("Contact", "/contact")) },
    ],
  }),
  component: ContactPage,
});

function ContactPage() {
  const c = Route.useLoaderData();
  const rows: Array<[string, string]> = [
    ["Business name", "MSFTA SHOP"],
    ["Website", siteUrl("/")],
    ["WhatsApp", c.support_whatsapp],
    ["Support email", c.support_email],
    ["Support hours", c.support_hours],
    ["Address", c.company_address],
  ];
  return (
    <ContentPage
      eyebrow="Contact"
      title="Contact MSFTA SHOP"
      intro="Reach our support team for orders, payments, delivery or refund questions."
    >
      <Section heading="Business information">
        <ul className="space-y-1">
          {rows.map(([k, v]) => (
            <li key={k}>
              <span className="font-semibold text-foreground">{k}:</span>{" "}
              {v ? v : <span className="italic">not published yet</span>}
            </li>
          ))}
        </ul>
      </Section>
      <Section heading="How support works">
        <p>
          Send your order number and a short description of the issue. Payment and delivery
          questions are reviewed manually, and we reply through the same channel you contacted us
          on.
        </p>
      </Section>
    </ContentPage>
  );
}
