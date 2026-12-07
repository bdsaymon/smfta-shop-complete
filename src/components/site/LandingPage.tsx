import { Link } from "@tanstack/react-router";
import { ContentPage, Section, breadcrumbLd } from "@/components/site/ContentPage";
import { ProductCard } from "@/components/site/ProductCard";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import type { LandingPageData } from "@/lib/landing-pages";
import { siteUrl } from "@/lib/site-url";

/** Head metadata for a keyword landing page. */
export function landingHead(data: LandingPageData) {
  const url = siteUrl(data.path);
  return {
    meta: [
      { title: data.title },
      { name: "description", content: data.description },
      { property: "og:title", content: data.title },
      { property: "og:description", content: data.description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: url },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(breadcrumbLd(data.h1, data.path)),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: data.faq.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
    ],
  };
}

export function LandingPage({ data }: { data: LandingPageData }) {
  const { getByCategory } = useLiveCatalog();
  const products = getByCategory(data.category).slice(0, 10);

  return (
    <ContentPage eyebrow={data.eyebrow} title={data.h1} intro={data.intro}>
      {data.sections.map((s) => (
        <Section key={s.heading} heading={s.heading}>
          {s.paragraphs.map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
        </Section>
      ))}

      {products.length > 0 && (
        <Section heading={data.categoryLabel}>
          <div className="site-stagger grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-4">
            {products.map((p) => (
              <ProductCard key={p.slug} product={p} />
            ))}
          </div>
          <p className="pt-3">
            <Link
              to={"/category/$key" as any}
              params={{ key: data.category } as any}
              className="font-semibold text-primary hover:underline"
            >
              Browse all {data.categoryLabel.toLowerCase()} →
            </Link>
          </p>
        </Section>
      )}

      <Section heading="Frequently asked questions">
        <dl className="space-y-3">
          {data.faq.map((f) => (
            <div key={f.q}>
              <dt className="font-bold text-foreground">{f.q}</dt>
              <dd>{f.a}</dd>
            </div>
          ))}
        </dl>
        <p className="pt-3">
          Still unsure?{" "}
          <Link to={"/support" as any} className="font-semibold text-primary hover:underline">
            Contact support
          </Link>{" "}
          — we reply between 9:00 AM and 12:00 AM Bangladesh time.
        </p>
      </Section>
    </ContentPage>
  );
}