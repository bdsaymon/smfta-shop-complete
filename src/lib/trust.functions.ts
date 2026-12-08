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
    "SMFTA SHOP is a digital services and subscription marketplace providing customers with access to digital products and online services through verified suppliers and applicable service channels.",
  business_description_ar:
    "متجر SMFTA هو سوق للخدمات الرقمية والاشتراكات يوفر للعملاء إمكانية الوصول إلى المنتجات الرقمية والخدمات عبر الإنترنت من خلال موردين موثوقين وقنوات الخدمة المعمول بها.",
  support_email: "",
  // v9.2 — হার্ডকোড নম্বর ডিফল্ট তুলে দেওয়া হয়েছে: অ্যাডমিন
  // support_whatsapp মুছলে/না বসালে আর পুরনো নম্বর দেখাবে না —
  // JSON-LD-তে ফোন নম্বর তখন বাদ যাবে, ভুল নম্বর যাবে না।
  support_whatsapp: "",
  support_hours: "",
  company_address: "",
  delivery_note: "",
  refund_note: "",
  trust_statements: [
    "SMFTA SHOP is an independent digital services marketplace.",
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

/** Public, SSR-safe read of admin-editable trust / SEO business content. */
const TRUST_TIMEOUT_MS = 5000;
const FAILED_COOLDOWN_MS = 60_000;

let failedAt = 0;

async function fetchTrustContent(): Promise<TrustContent> {
  const out: TrustContent = { ...DEFAULT_TRUST };
  const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
  ensureBaselineSupabaseEnv();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_config")
    .select("key,value")
    .in("key", TRUST_KEYS)
    .abortSignal(AbortSignal.timeout(TRUST_TIMEOUT_MS));
  for (const row of data ?? []) {
    const key = (row as { key: string }).key;
    const raw = unwrap((row as { value: unknown }).value);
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
  return out;
}

export const getTrustContent = createServerFn({ method: "GET" }).handler(
  async (): Promise<TrustContent> => {
    // H-2 — BUG-2 ফিক্সের প্যাটার্ন (branding/maintenance-এর মতো): ৫s
    // টাইমআউট + ফেল-ক্যাশ/কুলডাউন। Supabase না পৌঁছালে ডিফল্ট কন্টেন্ট
    // ফেরে — /about, /faq-সহ ৬টি ট্রাস্ট পেজ আর ঝুলে থাকে না।
    if (failedAt > 0 && Date.now() - failedAt < FAILED_COOLDOWN_MS) {
      return { ...DEFAULT_TRUST };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "timeout" as const }), TRUST_TIMEOUT_MS);
    });
    try {
      const attempt = fetchTrustContent().then(
        (content) => ({ kind: "ok" as const, content }),
        (error: unknown) => ({ kind: "error" as const, error }),
      );
      const result = await Promise.race([attempt, timeout]);
      if (result.kind === "timeout") {
        failedAt = Date.now();
        console.error(
          `[trust] app_config read timed out after ${TRUST_TIMEOUT_MS}ms — continuing with default trust content`,
        );
        return { ...DEFAULT_TRUST };
      }
      if (result.kind === "error") {
        failedAt = Date.now();
        console.error(
          "[trust] app_config read failed — continuing with default trust content",
          result.error,
        );
        return { ...DEFAULT_TRUST };
      }
      return result.content;
    } finally {
      if (timer) clearTimeout(timer);
    }
  },
);
