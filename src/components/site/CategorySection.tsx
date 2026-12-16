import { ProductCard } from "./ProductCard";
import type { Product } from "@/lib/catalog";

// JineShop section heading + 3-col (mobile) / 6-7-col (desktop) product card grid.
export function CategorySection({
  id,
  title,
  subtitle,
  products,
  as = "h2",
  eager = false,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  products: Product[];
  as?: "h1" | "h2";
  eager?: boolean;
}) {
  if (!products.length) return null;
  const Heading = as;
  return (
    <section
      id={id}
      className="mx-auto w-full max-w-[1200px] scroll-mt-20 px-3 py-3.5 sm:px-4 sm:py-5 [content-visibility:auto] [contain-intrinsic-size:auto_320px]"
    >
      <div className="mb-3 flex flex-col items-center text-center sm:mb-4">
        <Heading className="text-sm font-black uppercase tracking-wider text-[#1E1B4B] sm:text-lg">
          {title}
        </Heading>
        {subtitle && (
          <p className="mt-0.5 max-w-xl text-xs text-[#6B7280] sm:mt-1 sm:text-sm">{subtitle}</p>
        )}
      </div>
      <div className="grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-7">
        {products.map((p, idx) => (
          <ProductCard key={p.slug} product={p} eager={eager && idx < 4} />
        ))}
      </div>
    </section>
  );
}
