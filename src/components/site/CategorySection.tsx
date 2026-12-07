import { ProductCard } from "./ProductCard";
import type { Product } from "@/lib/catalog";

// v5 — centred uppercase section heading, 7 artwork cards per row on desktop.
export function CategorySection({
  title,
  subtitle,
  products,
  as = "h2",
}: {
  title: string;
  subtitle?: string;
  products: Product[];
  as?: "h1" | "h2";
}) {
  if (!products.length) return null;
  const Heading = as;
  return (
    <section className="mx-auto w-full max-w-[1200px] px-4 py-8">
      <div className="site-page-in mb-6 text-center">
        <Heading className="text-xl font-black uppercase tracking-wide text-[#111827] sm:text-2xl">
          {title}
        </Heading>
        {subtitle && <p className="mt-1 text-sm text-[#6B7280]">{subtitle}</p>}
      </div>
      <div className="site-stagger grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-4 lg:grid-cols-7">
        {products.map((p) => (
          <ProductCard key={p.slug} product={p} />
        ))}
      </div>
    </section>
  );
}
