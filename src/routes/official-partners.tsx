import { createFileRoute } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { getTrustContent, type PartnerEntry } from "@/lib/trust.functions";
import { siteUrl } from "@/lib/site-url";

const TITLE = "Verified Suppliers & Partners — MSFTA SHOP";
const DESC =
  "Verified supplier and partner relationships used by MSFTA SHOP, including relationship type, supplied products and last verification date.";

export const Route = createFileRoute("/official-partners")({
  loader: () => getTrustContent(),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/official-partners") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/official-partners") }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(breadcrumbLd("Verified Suppliers & Partners", "/official-partners")),
      },
    ],
  }),
  component: PartnersPage,
});

function PartnersPage() {
  const { partners } = Route.useLoaderData();
  return (
    <ContentPage
      eyebrow="Transparency"
      title="Verified Suppliers & Partners"
      intro="This page lists only supplier or partner relationships that MSFTA SHOP can verify. We do not describe any brand relationship as official or authorized without verifiable evidence."
    >
      {partners.length === 0 ? (
        <Section heading="No verified partnerships published">
          <p>
            MSFTA SHOP is an independent marketplace. No brand is described here as an official or
            authorized partner. Verified supplier relationships will be published on this page once
            documented.
          </p>
        </Section>
      ) : (
        partners.map((p: PartnerEntry) => (
          <Section key={p.name} heading={p.name}>
            <ul className="space-y-1">
              <li>
                <span className="font-semibold text-foreground">Relationship:</span> {p.relationship}
              </li>
              <li>
                <span className="font-semibold text-foreground">Products / services:</span>{" "}
                {p.products}
              </li>
              {p.evidence ? (
                <li>
                  <span className="font-semibold text-foreground">Verification:</span> {p.evidence}
                </li>
              ) : null}
              {p.website ? (
                <li>
                  <span className="font-semibold text-foreground">Website:</span>{" "}
                  <a className="underline" href={p.website} target="_blank" rel="noreferrer nofollow">
                    {p.website}
                  </a>
                </li>
              ) : null}
              {p.verified_at ? (
                <li>
                  <span className="font-semibold text-foreground">Last verified:</span>{" "}
                  {p.verified_at}
                </li>
              ) : null}
            </ul>
          </Section>
        ))
      )}
    </ContentPage>
  );
}
