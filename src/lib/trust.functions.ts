import { createServerFn } from "@tanstack/react-start";

export type PartnerEntry = {
  name: string;
  relationship: string;
  products: string;
  evidence?: string;
  website?: string;
  verified_at?: string;
};

export type FaqEntry = { q: string; a: string };

export type TrustContent = {
  business_description: string;
  business_description_ar: string;
  support_email: string;
  support_whatsapp: string;
  support_hours: string;
  company_address: string;
  delivery_note: string;
  refund_note: string;
  trust_statements: string[];
  partners: PartnerEntry[];
  faq: FaqEntry[];
};

const TEXT_KEYS = [
  "business_description",
  "business_description_ar",
  "support_email",
  "support_whatsapp",
  "support_hours",
  "company_address",
  "delivery_note",
  "refund_note",
] as const;

const JSON_KEYS = ["trust_statements", "partners", "faq"] as const;

export const TRUST_KEYS = [...TEXT_KEYS, ...JSON_KEYS];

export const DEFAULT_TRUST: TrustContent = {
  business_description:
    "SMFTA SHOP is a digital services and gaming top-up marketplace providing customers with instant access to game diamonds, gift cards, and premium subscriptions through verified suppliers.",
  business_description_ar:
    "متجر SMFTA SHOP هو سوق للخدمات الرقمية وشحن الألعاب والاشتراكات يوفر للعملاء إمكانية الوصول الفوري إلى المنتجات الرقمية من خلال موردين موثوقين.",
  support_email: "bdsaymon2645@gmail.com",
  support_whatsapp: "https://wa.me/8801612316678",
  support_hours: "সকাল ৮টা থেকে রাত ১২টা",
  company_address: "",
  delivery_note: "",
  refund_note: "",
  trust_statements: [
    "SMFTA SHOP is an independent digital services and gaming top-up marketplace.",
    "Products are supplied through the applicable supplier or service channel stated for the product.",
    "SMFTA SHOP does not offer unauthorized Family Plan or shared-account products.",
    "Product delivery and activation methods are disclosed on individual product pages.",
    "Customers can review applicable delivery and refund terms before purchasing.",
  ],
  partners: [],
  faq: [],
};

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

export const getTrustContent = createServerFn({ method: "GET" }).handler(
  async (): Promise<TrustContent> => {
    const out: TrustContent = { ...DEFAULT_TRUST };
    try {
      const { getTableRows } = await import("@/lib/app-db.server");
      const keySet = new Set<string>(TRUST_KEYS);
      for (const row of getTableRows("app_config")) {
        const key = String(row.key);
        if (!keySet.has(key)) continue;
        const raw = unwrap(row.value);
        if (raw === null || raw === undefined || raw === "") continue;
        if ((JSON_KEYS as readonly string[]).includes(key)) {
          let parsed: unknown = raw;
          if (typeof raw === "string") {
            try {
              parsed = JSON.parse(raw);
            } catch {
              continue;
            }
          }
          if (Array.isArray(parsed) && parsed.length > 0) {
            (out as unknown as Record<string, unknown>)[key] = parsed;
          }
        } else if (typeof raw === "string") {
          (out as unknown as Record<string, string>)[key] = raw;
        }
      }
    } catch {
      // fall back to DEFAULT_TRUST
    }
    return out;
  },
);
