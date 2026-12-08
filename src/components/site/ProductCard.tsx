// JineShop product card: white bordered card frame with rounded square artwork
// inside and centered bold uppercase navy product name underneath.
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Product } from "@/lib/catalog";
import { BrandTile, localFallbackFor, resolveProductImage } from "./product-art";

export function ProductCard({
  product,
  badgeLabel,
  eager = false,
}: {
  product: Product;
  torn?: boolean;
  badgeLabel?: string;
  eager?: boolean;
}) {
  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);
  const primaryArt = resolveProductImage(product);
  const fallbackArt = localFallbackFor(product.slug);
  const activeArt = !failedPrimary ? primaryArt : !failedFallback ? fallbackArt : undefined;
  const showImage = Boolean(activeArt);
  const title = (product.name || product.slug || "Service").trim();
  const outOfStock = product.stock === 0;

  const externalRaw = (product.externalUrl || "").trim();
  const externalHref = externalRaw
    ? /^https?:\/\//i.test(externalRaw)
      ? externalRaw
      : `https://${externalRaw.replace(/^\/+/, "")}`
    : "";

  const body = (
    <div className="flex h-full flex-col rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-2xs transition duration-200 group-hover:-translate-y-0.5 group-hover:border-indigo-300 group-hover:shadow-md sm:rounded-2xl sm:p-2">
      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#F3F4F6] sm:rounded-xl">
        {showImage ? (
          <img
            src={activeArt}
            alt={title}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            width={400}
            height={400}
            onError={() => {
              if (!failedPrimary) setFailedPrimary(true);
              else setFailedFallback(true);
            }}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <BrandTile slug={product.slug} name={title} />
        )}
        {badgeLabel && (
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#22C55E] px-1.5 py-0.5 text-[8.5px] font-black text-white shadow sm:bottom-1.5 sm:px-2 sm:text-[10px]">
            {badgeLabel}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-1 flex-col items-center justify-center px-0.5 pb-0.5 text-center sm:mt-2">
        <div className="line-clamp-2 text-[10px] font-extrabold uppercase leading-tight tracking-tight text-[#1E1B4B] sm:text-xs">
          {title}
        </div>
        {outOfStock && (
          <span className="mt-0.5 inline-flex rounded-full bg-[#F3F4F6] px-1.5 py-0.5 text-[9px] font-bold text-[#6B7280] sm:px-2 sm:text-[10px]">
            স্টক শেষ
          </span>
        )}
      </div>
    </div>
  );

  if (externalHref) {
    return (
      <a
        href={externalHref}
        target="_blank"
        rel="noopener noreferrer"
        className="shop-card-in group block h-full min-w-0 rounded-xl focus-visible:outline-none"
      >
        {body}
      </a>
    );
  }

  return (
    <Link
      to={"/topup/$slug" as any}
      params={{ slug: product.slug } as any}
      className="shop-card-in group block h-full min-w-0 rounded-xl focus-visible:outline-none"
    >
      {body}
    </Link>
  );
}
