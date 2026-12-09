import { z } from "zod";

const safeId = z.string().min(1).max(120);

/** Creates/updates a product. All fields optional except name. */
export const productSave = z.object({
  id: safeId.optional(),
  name: z.string().min(2).max(200),
  slug: z.string().max(120).optional().nullable(),
  category_id: safeId.optional().nullable(),
  price: z.number().finite().min(0).max(10_000_000).default(0),
  stock: z.number().int().min(0).max(1_000_000).default(0),
  discount_percent: z.number().finite().min(0).max(100).default(0),
  status: z.enum(["active", "inactive", "draft"]).default("active"),
  image: z.string().max(600).optional().nullable(),
  video_url: z.string().max(600).optional().nullable(),
  external_url: z.string().max(600).optional().nullable(),
  description: z.string().max(4000).optional().nullable(),
  rules: z.array(z.string().max(400)).max(60).optional(),
  packages: z
    .array(
      z.object({
        label: z.string().max(160),
        price: z.number().finite().min(0),
      }),
    )
    .max(200)
    .default([]),
});

export const entityId = z.object({ id: safeId });
export const archiveInput = z.object({
  entity: z.enum(["product", "category", "offer"]),
  id: safeId,
});
export const restoreInput = z.object({
  entity: z.enum(["product", "category", "offer"]),
  id: safeId,
});
export const revisionInput = z.object({
  entity: z.enum(["product", "category", "offer"]),
  entityId: safeId,
  limit: z.number().int().min(1).max(100).default(30),
});
export const revertInput = z.object({
  entity: z.enum(["product", "category", "offer"]),
  entityId: safeId,
  revisionId: safeId,
});
export const discountInput = z.object({
  id: safeId,
  discount_percent: z.number().finite().min(0).max(100),
});
export const domainInput = z.object({
  id: safeId.optional(),
  host: z
    .string()
    .min(3)
    .max(200)
    .regex(/^[a-z0-9.-]+$/i, "Host must be a plain domain, without http:// or a path"),
  is_primary: z.boolean().default(false),
  is_active: z.boolean().default(true),
  note: z.string().max(300).optional().nullable(),
});
export const domainId = z.object({ id: safeId });

export type ProductSave = z.infer<typeof productSave>;
export type DiscountInput = z.infer<typeof discountInput>;
export type DomainInput = z.infer<typeof domainInput>;

/** Table + column mapping for the three protected entities. */
export const ENTITY_TABLE = {
  product: "products",
  category: "categories",
  offer: "offers",
} as const;

/** Columns that may be restored from a revision snapshot. */
export const ENTITY_COLUMNS: Record<keyof typeof ENTITY_TABLE, string[]> = {
  product: [
    "name",
    "slug",
    "category_id",
    "price",
    "stock",
    "discount_percent",
    "status",
    "image",
    "video_url",
    "external_url",
    "description",
    "rules",
    "packages",
  ],
  category: ["name", "slug", "icon", "description", "status", "sort_order"],
  offer: ["product_id", "title", "discount", "type", "status", "expires"],
};

/** Final price after the admin-set percentage discount. */
export function priceWithDiscount(price: number, discountPercent: number): number {
  const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const amount = Math.max(0, Number(price) || 0);
  return Math.round(amount * (1 - pct / 100) * 100) / 100;
}