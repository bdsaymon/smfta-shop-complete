import type { ProductField } from "@/lib/product-fields";

export type Package = { label: string; price: number; originalPrice?: number };

/** Category slug exactly as stored in the database — admins create categories dynamically. */
export type CategoryKey = string;

export type Product = {
  slug: string;
  name: string;
  category: CategoryKey;
  icon: string;
  image?: string;
  /** Original legacy-CDN URL, used only if the bucket copy fails to load. */
  imageFallback?: string;
  gradient: string;
  packages: Package[];
  /** Admin-set discount. 0 means no discount. */
  discountPercent?: number;
  /**
   * Tracked stock for the product (`products.stock`). `null` when the
   * source did not report it; 0 means out of stock — the shop must
   * show that honestly instead of letting the customer order anyway.
   */
  stock?: number | null;
  inputLabel: string;
  inputPlaceholder: string;
  inputFields?: ProductField[];
  rules: string[];
  description?: string;
  deliveryTime?: string;
  videoUrl?: string;
  externalUrl?: string;
};

export type CatalogCategory = { key: CategoryKey; title: string; subtitle?: string };

/**
 * Single source of truth for the product shape.
 *
 * `lib/catalog.ts` re-exports these, so the legacy static catalog and the
 * live `use-live-catalog` hook can never drift apart again.
 */
export type { Product as CatalogProduct, Package as CatalogPackage };
