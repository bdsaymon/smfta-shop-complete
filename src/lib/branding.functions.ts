import { createServerFn } from "@tanstack/react-start";

export type ServerBranding = {
  site_name?: string;
  site_tagline?: string;
  logo_url?: string;
  favicon_url?: string;
  primary_color?: string;
};

const KEYS = ["site_name", "site_tagline", "logo_url", "favicon_url", "primary_color"];

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

// BUG-2 ফলো-আপ — আসল হ্যাংয়ের পথ এটাই ছিল, middleware নয়:
// `src/routes/__root.tsx`-এর root loader প্রতিটি SSR ডকুমেন্ট রিকোয়েস্টে
// (অ্যাডমিন + হোম `/` সহ) এই ফাংশন await করে। আগের ফিক্স শুধু
// `ensureRuntimeEnv()`-এর বুটস্ট্র্যাপে টাইমআউট দিয়েছিল — `[runtime-env]`
// ৫s-এ টাইমআউট হতো ঠিকই, কিন্তু তারপর root loader-এর এই untimed
// `app_config` কোয়েরি ব্ল্যাকহোল Supabase URL-এ চিরতরে ঝুলে থাকত, তাই
// `/admin` ৬০s+ কোনো বাইট ফেরত দিত না। এখন এই কোয়েরিতেও ৫s টাইমআউট
// (AbortSignal + race), ফেল ক্যাশ (৬০s কুলডাউন — এর মধ্যে আর Supabase-এ
// যাওয়া হয় না)। v9: লোকাল মোড তুলে দেওয়া হয়েছে — Supabase না থাকলে
// এই কল ফেল করে দ্রুত `{}` ফেরে, নকল ব্র্যান্ডিং নয়। লাইভ আচরণ
// অপরিবর্তিত: সফল হলে আগের মতোই branding ফেরে, শুধু পৌঁছানো না গেলে
// দ্রুত `{}` ফেরে।
const BRANDING_TIMEOUT_MS = 5000;
const FAILED_COOLDOWN_MS = 60_000;

let failedAt = 0;

async function fetchBranding(): Promise<ServerBranding> {
  const { ensureBaselineSupabaseEnv } = await import("@/lib/runtime-env-bridge.server");
  ensureBaselineSupabaseEnv();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_config")
    .select("key,value")
    .in("key", KEYS)
    .abortSignal(AbortSignal.timeout(BRANDING_TIMEOUT_MS));
  const out: ServerBranding = {};
  for (const row of data ?? []) {
    const v = unwrap((row as { value: unknown }).value);
    if (typeof v === "string" && v)
      (out as Record<string, string>)[(row as { key: string }).key] = v;
  }
  if (!out.site_name || /msfta|smfta/i.test(out.site_name)) {
    out.site_name = "JineShop";
  }
  if (out.logo_url && (/logo\.png/i.test(out.logo_url) || /msfta|smfta/i.test(out.logo_url))) {
    delete out.logo_url;
  }
  return out;
}

/** SSR branding read so the theme colour never flickers after hydration. */
export const getSiteBrandingServer = createServerFn({ method: "GET" }).handler(
  async (): Promise<ServerBranding> => {
    // BUG-2: শেষ ফেলের পর কুলডাউন চলছে — প্রতিটি রিকোয়েস্ট ৫s করে আটকাবে না।
    if (failedAt > 0 && Date.now() - failedAt < FAILED_COOLDOWN_MS) return {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "timeout" as const }), BRANDING_TIMEOUT_MS);
    });
    try {
      const attempt = fetchBranding().then(
        (branding) => ({ kind: "ok" as const, branding }),
        (error: unknown) => ({ kind: "error" as const, error }),
      );
      const result = await Promise.race([attempt, timeout]);
      if (result.kind === "timeout") {
        failedAt = Date.now();
        console.error(
          `[branding] app_config read timed out after ${BRANDING_TIMEOUT_MS}ms — continuing without server branding`,
        );
        return {};
      }
      if (result.kind === "error") {
        failedAt = Date.now();
        console.error(
          "[branding] app_config read failed — continuing without server branding",
          result.error,
        );
        return {};
      }
      return result.branding;
    } finally {
      if (timer) clearTimeout(timer);
    }
  },
);
