import { ProductCard } from "./ProductCard";
import type { Product } from "@/lib/catalog";

// JineShop section heading + 3-col (mobile) / 6-7-col (desktop) product card grid.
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
    <section className="mx-auto w-full max-w-[1200px] px-3 py-3.5 sm:px-4 sm:py-5">
      <div className="site-page-in mb-2.5 text-center sm:mb-4">
        <Heading className="text-sm font-black uppercase tracking-wider text-[#1E1B4B] sm:text-lg">
          {title}
        </Heading>
        {subtitle && <p className="mt-0.5 text-xs text-[#6B7280] sm:mt-1 sm:text-sm">{subtitle}</p>}
      </div>
      <div className="site-stagger grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-7">
        {products.map((p) => (
          <ProductCard key={p.slug} product={p} />
        ))}
      </div>
    </section>
  );
}
