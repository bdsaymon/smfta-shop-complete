import { supabase } from "@/integrations/supabase/client";

/**
 * content_pages পাবলিক রিডার — অ্যাডমিন Content Manager
 * (src/routes/admin/content.tsx) যে রো লেখে, সেটাই এখান থেকে পড়া হয়।
 *
 * স্কিমা (supabase/migrations/20261006090000_admin_workspace_mcp.sql):
 *   id uuid PK, slug text UNIQUE NOT NULL, title text NOT NULL,
 *   summary text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '',
 *   content_type 'page' | 'faq' | 'policy' | 'blog' (default 'page'),
 *   status 'draft' | 'published' | 'archived' (default 'draft'),
 *   published_at timestamptz, created_by uuid, created_at, updated_at.
 *
 * RLS: anon + authenticated শুধু status = 'published' রো SELECT করতে
 * পারে ("admin reads published content" policy) — তাই পাবলিক রিডারে
 * anon ক্লায়েন্টই যথেষ্ট। draft / archived কখনো পাবলিক দেখে না।
 * অ্যাডমিন লেখে super-admin FOR ALL পলিসি দিয়ে; এই ফাইল শুধু পড়ে।
 *
 * Slug নীতি (v9.3 Worker 1):
 * - slug সবসময় ছোট হাতের, হাইফেনযুক্ত, ইউনিক: /^[a-z0-9]+(-[a-z0-9]+)*$/
 * - অ্যাডমিন Content Manager-এ slug ফ্রি-টেক্সট — তাই অ্যাডমিনকে
 *   ছোট হাতের হাইফেনযুক্ত slug লিখতে হবে (যেমন privacy-policy)।
 * - রিডার সহনশীল: বড় হাতের / আন্ডারস্কোর / স্পেস থাকা slug
 *   normalize করে ক্যানোনিকাল slug-এ redirect করে
 *   (যেমন /content/Privacy_Policy -> /content/privacy-policy)।
 * - normalize-এর পরেও অবৈধ slug (যেমন শুধু "---") হলে 404 — ঝোলে না।
 * - slug UNIQUE (DB constraint) — এক slug-এ একটাই পেজ থাকে।
 */

export const CONTENT_TIMEOUT_MS = 5000;

function timeoutAfter(ms: number): Promise<never> {
  return new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Content request timed out after ${ms}ms`)), ms),
  );
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && /timed out/i.test(error.message);
}

/** "Privacy_Policy " -> "privacy-policy". */
export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(slug: string): boolean {
  return slug.length >= 1 && slug.length <= 200 && SLUG_RE.test(slug);
}

export type ContentType = "page" | "faq" | "policy" | "blog";

export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  page: "পেজ",
  faq: "FAQ",
  policy: "নীতিমালা",
  blog: "ব্লগ",
};

export type ContentPage = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  content_type: ContentType;
  status: "published";
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ContentListItem = {
  slug: string;
  title: string;
  summary: string;
  content_type: ContentType;
  published_at: string | null;
  created_at: string;
};

const PAGE_COLUMNS =
  "id,slug,title,summary,body,content_type,status,published_at,created_at,updated_at";
const LIST_COLUMNS = "slug,title,summary,content_type,published_at,created_at";

/**
 * একটা published কনটেন্ট পেজ slug দিয়ে পড়ে। draft/archived/অস্তিত্বহীন
 * slug-এ null ফেরে (RLS-ও সেটা দেখতে দেয় না)। ৫s-এ না পেলে throw করে —
 * কলার তখন সৎ টাইমআউট স্টেট দেখায়, পেজ ঝোলে না।
 */
export async function fetchContentPageBySlug(rawSlug: string): Promise<ContentPage | null> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) return null;
  const { data, error } = await Promise.race([
    supabase
      .from("content_pages")
      .select(PAGE_COLUMNS)
      .eq("status", "published")
      .eq("slug", slug)
      .limit(1)
      .abortSignal(AbortSignal.timeout(CONTENT_TIMEOUT_MS))
      .maybeSingle(),
    timeoutAfter(CONTENT_TIMEOUT_MS),
  ]);
  if (error) throw error;
  return (data as ContentPage | null) ?? null;
}

/**
 * Published কনটেন্টের তালিকা — ফুটার / ব্লগ পেজ / রিডারের "আরও পড়ুন"
 * সেকশনের জন্য। খালি থাকলে খালি অ্যারে; ৫s-এ না পেলে throw করে, কলার
 * তখন সেকশনটা লুকিয়ে ফেলে (ভুয়া লিংক দেখায় না)।
 */
export async function fetchPublishedContentList(opts?: {
  contentType?: ContentType;
  excludeSlug?: string;
  limit?: number;
}): Promise<ContentListItem[]> {
  let q = supabase
    .from("content_pages")
    .select(LIST_COLUMNS)
    .eq("status", "published")
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (opts?.contentType) q = q.eq("content_type", opts.contentType);
  if (opts?.excludeSlug) {
    const excluded = normalizeSlug(opts.excludeSlug);
    if (isValidSlug(excluded)) q = q.neq("slug", excluded);
  }
  q = q.limit(Math.min(Math.max(opts?.limit ?? 10, 1), 50));
  const { data, error } = await Promise.race([
    q.abortSignal(AbortSignal.timeout(CONTENT_TIMEOUT_MS)),
    timeoutAfter(CONTENT_TIMEOUT_MS),
  ]);
  if (error) throw error;
  return ((data ?? []) as ContentListItem[]).filter((r) => isValidSlug(normalizeSlug(r.slug)));
}

/** SEO description-এর জন্য: summary না থাকলে body-র শুরু থেকে নেয়। */
export function contentExcerpt(page: Pick<ContentPage, "summary" | "body">, length = 158): string {
  const fromSummary = page.summary.trim();
  if (fromSummary) return fromSummary.slice(0, length);
  return page.body.replace(/\s+/g, " ").trim().slice(0, length);
}
