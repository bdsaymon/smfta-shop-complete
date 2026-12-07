// v7 — reference-style card: square art fills the WHOLE card (rounded
// ~12px, no white padding), product name BELOW the image in small black
// text, centred, max 2 lines. Free Fire cards get the delivery badge.
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Product } from "@/lib/catalog";
import { BrandTile, isFreeFireProduct, resolveProductImage } from "./product-art";

export function ProductCard({
  product,
  torn = false,
  badgeLabel,
  eager = false,
}: {
  product: Product;
  torn?: boolean;
  badgeLabel?: string;
  /** Load the art immediately (below-the-fold grids like Related Items),
   * otherwise lazy images render as blank white squares in screenshots
   * and until the user scrolls to them. */
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const art = resolveProductImage(product);
  const showImage = Boolean(art) && !failed;
  const title = (product.name || product.slug || "Service").trim();
  const outOfStock = product.stock === 0;
  const freeFire = isFreeFireProduct(product);

  const externalRaw = (product.externalUrl || "").trim();
  const externalHref = externalRaw
    ? /^https?:\/\//i.test(externalRaw)
      ? externalRaw
      : `https://${externalRaw.replace(/^\/+/, "")}`
    : "";

  const body = (
    <>
      <div
        className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#F3F4F6] shadow-sm"
        style={
          torn
            ? {
                clipPath:
                  "polygon(0% 3%, 6% 0%, 12% 3%, 18% 0%, 24% 3%, 30% 0%, 36% 3%, 42% 0%, 48% 3%, 54% 0%, 60% 3%, 66% 0%, 72% 3%, 78% 0%, 84% 3%, 90% 0%, 96% 3%, 100% 0%, 100% 97%, 94% 100%, 88% 97%, 82% 100%, 76% 97%, 70% 100%, 64% 97%, 58% 100%, 52% 97%, 46% 100%, 40% 97%, 34% 100%, 28% 97%, 22% 100%, 16% 97%, 10% 100%, 4% 97%, 0% 100%)",
              }
            : undefined
        }
      >
        {showImage ? (
          <img
            src={art}
            alt={title}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            width={400}
            height={400}
            onError={() => setFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <BrandTile slug={product.slug} name={title} />
        )}
        {freeFire && (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-[#111827]/85 px-1.5 py-0.5 text-[9px] font-bold leading-tight text-white sm:text-[10px]">
            10 সেকেন্ডে ডেলিভারি
          </span>
        )}
        {badgeLabel && (
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#22C55E] px-2 py-0.5 text-[10px] font-black text-white shadow">
            {badgeLabel}
          </span>
        )}
      </div>
      <div className="mt-1.5 px-0.5 pb-1 text-center">
        <div className="line-clamp-2 min-h-[2.1rem] text-[13px] font-medium leading-snug text-[#111827]">
          {title}
        </div>
        {outOfStock && (
          <span className="mt-0.5 inline-flex rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-bold text-[#6B7280]">
            স্টক শেষ
          </span>
        )}
      </div>
    </>
  );

  if (externalHref) {
    return (
      <a href={externalHref} target="_blank" rel="noopener noreferrer" className="shop-card-in shop-lift group block min-w-0 rounded-xl focus-visible:outline-none">
        {body}
      </a>
    );
  }

  return (
    <Link to={"/topup/$slug" as any} params={{ slug: product.slug } as any} className="shop-card-in shop-lift group block min-w-0 rounded-xl focus-visible:outline-none">
      {body}
    </Link>
  );
}
