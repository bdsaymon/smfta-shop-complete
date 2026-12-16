import { createFileRoute, notFound } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { catalogQueries } from "@/lib/catalog-api";
import type { CatalogCategory } from "@/lib/catalog.types";
import { CatalogError, CatalogSkeleton } from "@/components/site/CatalogState";
import { CategorySection } from "@/components/site/CategorySection";
import { Breadcrumbs } from "@/components/site/Breadcrumbs";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { siteUrl } from "@/lib/site-url";

import { JINESHOP_CATEGORIES, JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";
import type { Product } from "@/lib/catalog.types";

export const Route = createFileRoute("/category/$key")({
  staleTime: 3 * 60 * 1000,
  gcTime: 10 * 60 * 1000,
  shouldReload: false,
  loader: async ({ params, context }) => {
    const key = params.key?.trim().toLowerCase();
    if (!key) throw notFound();
    const fallbackMeta: CatalogCategory = {
      key,
      title: key.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
      subtitle: undefined,
    };

    if (typeof window !== "undefined") {
      const cachedCats =
        context.queryClient.getQueryData<CatalogCategory[]>(["live-catalog-categories"]) ??
        JINESHOP_CATEGORIES;
      const cachedProducts =
        context.queryClient.getQueryData<Product[]>(["live-catalog-products"]) ??
        JINESHOP_PRODUCTS;
      const found = cachedCats.find((c) => c.key === key);
      if (found) {
        return {
          meta: found,
          items: cachedProducts
            .filter((p) => p.category === key)
            .map((p) => ({ name: p.name, slug: p.slug })),
        };
      }
    }

    let cats: CatalogCategory[] = [];
    let products: { category: string; name: string; slug: string }[] = [];
    let catalogOk = false;
    try {
      [cats, products] = await Promise.race([
        Promise.all([
          context.queryClient.ensureQueryData(catalogQueries.categories),
          context.queryClient.ensureQueryData(catalogQueries.products),
        ]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Catalog load timed out")), 3500),
        ),
      ]);
      catalogOk = true;
    } catch {
      return { meta: fallbackMeta, items: [] as { name: string; slug: string }[] };
    }
    const found = cats.find((c) => c.key === key);
    if (catalogOk && !found) throw notFound();
    const meta = found ?? fallbackMeta;
    const items = products
      .filter((p) => p.category === key)
      .map((p) => ({ name: p.name, slug: p.slug }));
    return { meta, items };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.meta.title} — SMFTA SHOP` },
          {
            name: "description",
            content: `${loaderData.meta.title} at SMFTA SHOP${loaderData.meta.subtitle ? ` — ${loaderData.meta.subtitle}` : ""}. Instant delivery, secure wallet payment and 24/7 support for every order.`.slice(
              0,
              158,
            ),
          },
          { property: "og:title", content: `${loaderData.meta.title} — SMFTA SHOP` },
          {
            property: "og:description",
            content: `Browse ${loaderData.meta.title} on SMFTA SHOP with instant delivery and secure payment.`,
          },
          { property: "og:type", content: "website" },
          {
            property: "og:url",
            content: siteUrl(`/category/${loaderData.meta.key}`),
          },
          { property: "og:image", content: siteUrl("/logo.png") },
          { name: "twitter:card", content: "summary_large_image" },
        ]
      : [],
    links: loaderData
      ? [
          {
            rel: "canonical",
            href: siteUrl(`/category/${loaderData.meta.key}`),
          },
        ]
      : [],
    scripts: loaderData
      ? [
          {
            type: "application/ld+json",
            children: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "CollectionPage",
              name: `${loaderData.meta.title} — SMFTA SHOP`,
              description: `Browse ${loaderData.meta.title} on SMFTA SHOP with instant delivery and secure payment.`,
              url: siteUrl(`/category/${loaderData.meta.key}`),
              isPartOf: { "@id": siteUrl("/#website") },
              mainEntity: {
                "@type": "ItemList",
                numberOfItems: loaderData.items.length,
                itemListElement: loaderData.items.map((item, i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  name: item.name,
                  url: siteUrl(`/topup/${item.slug}`),
                })),
              },
            }),
          },
          {
            type: "application/ld+json",
            children: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: loaderData.meta.title,
                  item: siteUrl(`/category/${loaderData.meta.key}`),
                },
              ],
            }),
          },
        ]
      : [],
  }),
  component: CategoryPage,
});

function CategoryPage() {
  const { meta } = Route.useLoaderData();
  const { getByCategory, isLoading, isError, refetch } = useLiveCatalog();
  const products = getByCategory(meta.key);
  const { t } = useTranslation();
  return (
    <div className="py-4">
      <div className="container mx-auto px-4">
        <Breadcrumbs
          items={[
            { label: t("common.home", { defaultValue: "Home" }), to: "/" },
            { label: t(`categories.${meta.key}`, { defaultValue: meta.title }) },
          ]}
        />
      </div>
      {isLoading ? (
        <CatalogSkeleton rows={1} />
      ) : isError && products.length === 0 ? (
        <CatalogError onRetry={refetch} />
      ) : (
        <CategorySection
          as="h1"
          title={t(`categories.${meta.key}`, { defaultValue: meta.title })}
          subtitle={t(`categories.${meta.key}Sub`, { defaultValue: meta.subtitle ?? "" })}
          products={products}
        />
      )}
    </div>
  );
}
