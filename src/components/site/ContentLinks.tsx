import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BookOpen, FileText } from "lucide-react";
import {
  CONTENT_TYPE_LABEL,
  fetchPublishedContentList,
  type ContentListItem,
  type ContentType,
} from "@/lib/content-api";

/**
 * content_pages-এর published রো থেকে আসল লিংকের তালিকা।
 * ফুটার, ব্লগ পেজ ও নীতিমালা পেজে বসে — রিডার রুট /content/$slug-এ যায়।
 *
 * ভুয়া লিংক নয়: লোড হচ্ছে / খালি / এরর — তিন অবস্থাতেই কিছু রেন্ডার
 * করে না। ৫s টাইমআউট (content-api) — Supabase না পেলে পেজ আটকায় না।
 */
export function PublishedContentLinks({
  contentType,
  excludeSlug,
  limit = 6,
  title = "ব্লগ ও নীতিমালা",
}: {
  contentType?: ContentType;
  excludeSlug?: string;
  limit?: number;
  title?: string;
}) {
  const [items, setItems] = useState<ContentListItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPublishedContentList({ contentType, excludeSlug, limit })
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [contentType, excludeSlug, limit]);

  if (!items || items.length === 0) return null;

  return (
    <nav aria-label={title} className="mx-auto mt-8 max-w-md text-left">
      <h3 className="flex items-center gap-2 text-base font-black text-[#111827]">
        <BookOpen className="h-4 w-4 text-[#ED1C24]" />
        {title}
      </h3>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item.slug}>
            <Link
              to="/content/$slug"
              params={{ slug: item.slug }}
              className="group flex items-start gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition hover:border-[#ED1C24]/40 hover:shadow-[0_2px_4px_rgb(15_23_42/0.06),0_16px_36px_rgb(15_23_42/0.12)] active:scale-[0.98]"
            >
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#ED1C24]" />
              <span className="min-w-0">
                <span className="block truncate font-bold text-[#111827] group-hover:text-[#ED1C24]">
                  {item.title}
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-[#6B7280]">
                  {CONTENT_TYPE_LABEL[item.content_type]}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
