import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/db";

/**
 * Global price adjustment (in BDT ৳, decimals supported).
 * Stored in `app_settings` row `price_adjustment_sar`. Admin can update this
 * later — every displayed product price reflects the offset automatically.
 */
export function usePriceAdjustment() {
  const { data } = useQuery({
    queryKey: ["price-adjustment"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "price_adjustment_sar")
        .maybeSingle();
      if (error) return 0;
      return Number(data?.value ?? 0);
    },
    staleTime: 5 * 60 * 1000,
  });
  return data ?? 0;
}

/**
 * Instant Pay advance/extra percent. Admin-controlled via `app_settings`
 * row `instant_pay_extra_percent`. Default = 5%.
 */
export function useInstantExtraPercent() {
  const { data } = useQuery({
    queryKey: ["instant-pay-extra-percent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "instant_pay_extra_percent")
        .maybeSingle();
      if (error) return 5;
      const v = Number(data?.value ?? 5);
      return Number.isFinite(v) ? v : 5;
    },
    staleTime: 5 * 60 * 1000,
  });
  return data ?? 5;
}

export function applyInstantExtra(base: number, percent: number): number {
  const total = Number(base) * (1 + Number(percent || 0) / 100);
  return Math.round(total * 100) / 100;
}

/** Read a public string value from app_config (with fallback). */
function useAppConfigString(key: string, fallback = ""): string {
  const { data } = useQuery({
    queryKey: ["app-config", key],
    queryFn: async () => {
      const { data } = await supabase
        .from("app_config")
        .select("value")
        .eq("key", key)
        // M-13 — ৮s-এ ফেল: সেটিংস না পেলে ফলব্যাক ভ্যালুতে চলে।
        .abortSignal(AbortSignal.timeout(8000))
        .maybeSingle();
      const v: any = data?.value;
      const raw = v && typeof v === "object" && "value" in v ? v.value : v;
      return typeof raw === "string" ? raw : raw == null ? "" : String(raw);
    },
    staleTime: 5 * 60 * 1000,
  });
  return data ?? fallback;
}

export function useWalletPayImage() {
  return useAppConfigString("wallet_pay_image_url");
}
export function useBrandLogo() {
  return useAppConfigString("site_logo");
}
export function useInstantPayImage() {
  return useAppConfigString("instant_pay_image_url");
}
export function useWalletTutorialVideo() {
  return useAppConfigString("wallet_tutorial_video_url");
}
export function useSiteUrl() {
  return useAppConfigString("site_url");
}
export function useCompanyAddress() {
  return useAppConfigString("company_address");
}
export function useSupportWhatsapp() {
  return useAppConfigString("support_whatsapp");
}
export function useSupportTelegram() {
  return useAppConfigString("support_telegram");
}
export function useSupportHours() {
  return useAppConfigString("support_hours", "9:00 AM – 12:00 AM (daily)");
}
export function useSupportEmail() {
  // v9.2 — L-16 ফলব্যাক (পুরনো ঠিকানা) তুলে দেওয়া হয়েছে: অ্যাডমিন
  // ইমেইল মুছলে ফুটারে আর পুরনো ঠিকানা দেখাবে না, কার্ডটাই লুকাবে।
  return useAppConfigString("support_email");
}

/** Read a public boolean flag from app_config (defaults to true when unset). */
function useAppConfigFlag(key: string, fallback = true): boolean {
  const raw = useAppConfigString(key, fallback ? "true" : "false");
  const v = String(raw).trim().toLowerCase();
  if (v === "") return fallback;
  return !(v === "false" || v === "0" || v === "no" || v === "off" || v === "hidden");
}

export function useShowSupportWhatsapp() {
  return useAppConfigFlag("support_show_whatsapp");
}
export function useShowSupportTelegram() {
  return useAppConfigFlag("support_show_telegram");
}
export function useShowSupportChannels() {
  return useAppConfigFlag("support_show_channels");
}

/** Apply the global adjustment to a base price. Result rounded to 2 decimals. */
export function applyAdjustment(base: number, adjustment: number): number {
  const total = Number(base) + Number(adjustment || 0);
  return Math.round(total * 100) / 100;
}

/** Format a BDT amount — hides trailing `.00`. */
export function formatBDT(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Normalize package prices: round to 2 decimals and keep the admin-entered
 * value EXACTLY as it is. Prices are never reordered or bumped — a catalog can
 * legitimately mix ascending tiers with subscription plans at any price.
 * Only an exact duplicate price on a *duplicate label* is nudged, so the UI
 * still has a unique key per option.
 */
export function normalizePackagePrices<T extends { price: number }>(packages: T[]): T[] {
  const seen = new Set<string>();
  for (const pkg of packages) {
    let price = Math.round(Number(pkg.price) * 100) / 100;
    const label = String((pkg as { label?: unknown }).label ?? "").trim().toLowerCase();
    while (seen.has(`${label}|${price}`)) {
      price = Math.round((price + 0.5) * 100) / 100;
    }
    pkg.price = price;
    seen.add(`${label}|${price}`);
  }
  return packages;
}
