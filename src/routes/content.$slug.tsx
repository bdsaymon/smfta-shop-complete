import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Clock3,
  FileSearch,
  FileText,
  Home,
  LifeBuoy,
  Newspaper,
  ShoppingBag,
} from "lucide-react";
import {
  CONTENT_TYPE_LABEL,
  contentExcerpt,
  fetchContentPageBySlug,
  fetchPublishedContentList,
  isTimeoutError,
  isValidSlug,
  normalizeSlug,
  type ContentListItem,
  type ContentPage,
} from "@/lib/content-api";
import { siteUrl } from "@/lib/site-url";

type Outcome = "ok" | "not-found" | "timeout" | "error";

type LoaderData = {
  slug: string;
  outcome: Outcome;
  page: ContentPage | null;
  related: ContentListItem[];
  errorMessage?: string;
};

export const Route = createFileRoute("/content/$slug")({
  loader: async ({ params }): Promise<LoaderData> => {
    const raw = params.slug ?? "";
    const slug = normalizeSlug(raw);
    // ক্যানোনিকাল slug নীতি: বড় হাতের / আন্ডারস্কোর / স্পেস থাকা slug
    // ছোট হাতের হাইফেনযুক্ত রূপে redirect হয় — এক slug-এর একটাই URL।
    if (slug && slug !== raw) {
      throw redirect({ to: "/content/$slug", params: { slug } });
    }
    if (!isValidSlug(slug)) {
      return { slug: raw, outcome: "not-found", page: null, related: [] };
    }
    // v9 প্যাটার্ন (topup লোডার): দুটো ৫s লুকআপ প্যারালাল, বাইরে ৬s
    // সেফটি রেস — worst-case ~৫s, কখনো ঝোলে না। fail-open: related
    // লিস্ট ফেল করলেও মূল পেজ দেখায়।
    try {
      const [pageRes, relatedRes] = await Promise.race([
        Promise.allSettled([
          fetchContentPageBySlug(slug),
          fetchPublishedContentList({ excludeSlug: slug, limit: 6 }),
        ]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Content load timed out")), 6000),
        ),
      ]);
      if (pageRes.status === "rejected") {
        const err = pageRes.reason;
        if (isTimeoutError(err)) {
          return { slug, outcome: "timeout", page: null, related: [] };
        }
        return {
          slug,
          outcome: "error",
          page: null,
          related: [],
          errorMessage: err instanceof Error ? err.message : undefined,
        };
      }
      const page = pageRes.value;
      if (!page) {
        return { slug, outcome: "not-found", page: null, related: [] };
      }
      const related = relatedRes.status === "fulfilled" ? relatedRes.value : [];
      return { slug, outcome: "ok", page, related };
    } catch (e) {
      if (isTimeoutError(e)) {
        return { slug, outcome: "timeout", page: null, related: [] };
      }
      return {
        slug,
        outcome: "error",
        page: null,
        related: [],
        errorMessage: e instanceof Error ? e.message : undefined,
      };
    }
  },
  head: ({ loaderData }) => {
    const data = loaderData as LoaderData | undefined;
    const url = siteUrl(`/content/${data?.slug ?? ""}`);
    const page = data?.page;
    if (!page) {
      return {
        meta: [
          { title: "পাওয়া যায়নি — MSFTA SHOP" },
          {
            name: "description",
            content: "এই কনটেন্ট পেজটি পাওয়া যায়নি। এটি প্রকাশিত হয়নি বা সরিয়ে নেওয়া হয়েছে।",
          },
          { name: "robots", content: "noindex" },
          { property: "og:url", content: url },
        ],
        links: [{ rel: "canonical", href: url }],
      };
    }
    const title = `${page.title} — MSFTA SHOP`;
    const description = contentExcerpt(page);
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: url },
        { name: "twitter:card", content: "summary" },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: page.title,
            description,
            url,
            datePublished: page.published_at ?? page.created_at,
            dateModified: page.updated_at,
            author: { "@type": "Organization", name: "MSFTA SHOP" },
            publisher: { "@type": "Organization", name: "MSFTA SHOP" },
          }),
        },
      ],
    };
  },
  pendingComponent: ContentSkeleton,
  component: ContentReaderPage,
});

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { dateStyle: "long" });
}

/** অ্যাডমিন body textarea-তে প্লেইন টেক্সট লেখে — সেটাই অনুচ্ছেদে ভাগ করে দেখানো হয়। HTML inject করা হয় না। */
function ContentBody({ body }: { body: string }) {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-[#E5E7EB] bg-[#F9FAFB] p-5 text-center text-sm leading-relaxed text-[#6B7280]">
        এই পেজে এখনো কোনো লেখা যোগ করা হয়নি।
      </p>
    );
  }
  return (
    <div className="space-y-5">
      {paragraphs.map((p, i) => (
        <p key={i} className="whitespace-pre-line text-[15px] leading-8 text-[#374151] sm:text-base">
          {p}
        </p>
      ))}
    </div>
  );
}

function ContentSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 pb-28">
      <div className="h-4 w-24 animate-pulse rounded-full bg-[#E5E7EB]" />
      <div className="mt-8 overflow-hidden rounded-3xl border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
        <div className="border-b border-[#F3F4F6] p-6 sm:p-10">
          <div className="h-6 w-20 animate-pulse rounded-full bg-[#FEF2F2]" />
          <div className="mt-4 h-8 w-3/4 animate-pulse rounded-xl bg-[#E5E7EB]" />
          <div className="mt-3 h-8 w-1/2 animate-pulse rounded-xl bg-[#E5E7EB]" />
          <div className="mt-4 h-4 w-40 animate-pulse rounded-full bg-[#F3F4F6]" />
        </div>
        <div className="space-y-4 p-6 sm:p-10">
          <div className="h-4 w-full animate-pulse rounded-full bg-[#F3F4F6]" />
          <div className="h-4 w-full animate-pulse rounded-full bg-[#F3F4F6]" />
          <div className="h-4 w-5/6 animate-pulse rounded-full bg-[#F3F4F6]" />
          <div className="h-4 w-full animate-pulse rounded-full bg-[#F3F4F6]" />
          <div className="h-4 w-2/3 animate-pulse rounded-full bg-[#F3F4F6]" />
        </div>
      </div>
      <p className="mt-4 text-center text-sm text-[#6B7280]">কনটেন্ট লোড হচ্ছে…</p>
    </div>
  );
}

function StateCard({
  icon,
  title,
  children,
  retry,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  retry?: boolean;
}) {
  const router = useRouter();
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10 pb-24 text-center animate-in fade-in duration-300">
      <div className="rounded-3xl border border-[#E5E7EB] bg-white p-8 shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#FEF2F2] text-[#ED1C24]">
          {icon}
        </span>
        <h1 className="mt-4 text-2xl font-black tracking-tight text-[#111827]">{title}</h1>
        <div className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[#6B7280]">
          {children}
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {retry && (
            <button
              type="button"
              onClick={() => void router.invalidate()}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-[#ED1C24] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#C81E1E] active:scale-[0.98]"
            >
              <Clock3 className="h-4 w-4" /> আবার চেষ্টা করুন
            </button>
          )}
          <Link
            to="/"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[#ED1C24] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#C81E1E] active:scale-[0.98]"
          >
            <Home className="h-4 w-4" /> হোমে ফিরুন
          </Link>
          <Link
            to="/shop"
            className="inline-flex h-11 items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-5 text-sm font-bold text-[#111827] transition hover:bg-[#F9FAFB] active:scale-[0.98]"
          >
            <ShoppingBag className="h-4 w-4" /> দোকান দেখুন
          </Link>
        </div>
      </div>
    </div>
  );
}

function ContentReaderPage() {
  const { outcome, page, related, slug, errorMessage } = Route.useLoaderData();

  if (outcome === "not-found" || !page) {
    return (
      <StateCard
        icon={<FileSearch className="h-8 w-8" />}
        title="এই পেজটি পাওয়া যায়নি"
      >
        <p>
          “{slug}” নামে কোনো প্রকাশিত পেজ নেই। লিংকটি ভুল হতে পারে, অথবা পেজটি
          এখনো প্রকাশিত হয়নি / সরিয়ে নেওয়া হয়েছে।
        </p>
        <p className="mt-2">
          দোকান থেকে অন্য কিছু বেছে নিন, অথবা সাহায্য লাগলে সাপোর্টে জানান।
        </p>
        <p className="mt-3">
          <Link to="/support" className="inline-flex items-center gap-1 font-bold text-[#ED1C24] hover:underline">
            <LifeBuoy className="h-4 w-4" /> সাপোর্টে যোগাযোগ করুন
          </Link>
        </p>
      </StateCard>
    );
  }

  if (outcome === "timeout") {
    return (
      <StateCard
        icon={<Clock3 className="h-8 w-8" />}
        title="লোড হতে বেশি সময় লাগছে"
        retry
      >
        <p>
          সার্ভার থেকে কনটেন্ট আসতে ৫ সেকেন্ডের বেশি সময় লেগেছে, তাই লোড থামিয়ে
          দেওয়া হয়েছে। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।
        </p>
      </StateCard>
    );
  }

  if (outcome === "error") {
    return (
      <StateCard
        icon={<AlertTriangle className="h-8 w-8" />}
        title="কনটেন্ট পড়া যায়নি"
        retry
      >
        <p>কনটেন্ট লোড করতে গিয়ে সমস্যা হয়েছে। আবার চেষ্টা করুন।</p>
        {errorMessage && (
          <p className="mt-2 break-words rounded-xl bg-[#F9FAFB] px-3 py-2 font-mono text-xs text-[#6B7280]">
            {errorMessage}
          </p>
        )}
      </StateCard>
    );
  }

  // outcome === "ok" — related-এ একই ধরনের কনটেন্ট আগে দেখায়।
  const relatedSorted = useMemo(() => {
    const items = [...related];
    items.sort((a, b) => {
      const aSame = a.content_type === page.content_type ? 0 : 1;
      const bSame = b.content_type === page.content_type ? 0 : 1;
      return aSame - bSame;
    });
    return items;
  }, [related, page.content_type]);
  const publishedOn = formatDate(page.published_at ?? page.created_at);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 pb-28 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-bold text-[#6B7280] transition hover:text-[#ED1C24]"
      >
        <ArrowLeft className="h-4 w-4 flip-rtl" /> হোমে ফিরুন
      </Link>

      <article className="mt-5 overflow-hidden rounded-3xl border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
        <header className="border-b border-[#F3F4F6] bg-gradient-to-br from-[#FEF2F2] via-white to-white p-6 sm:p-10">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ED1C24]/10 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-[#ED1C24]">
            <Newspaper className="h-3.5 w-3.5" />
            {CONTENT_TYPE_LABEL[page.content_type]}
          </span>
          <h1 className="mt-4 text-2xl font-black leading-snug tracking-tight text-[#111827] sm:text-3xl">
            {page.title}
          </h1>
          {publishedOn && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#6B7280]">
              <CalendarDays className="h-4 w-4" /> প্রকাশিত: {publishedOn}
            </p>
          )}
          {page.summary.trim() && (
            <p className="mt-4 text-[15px] leading-7 text-[#4B5563] sm:text-base">
              {page.summary}
            </p>
          )}
        </header>
        <div className="p-6 sm:p-10">
          <ContentBody body={page.body} />
        </div>
      </article>

      {relatedSorted.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 flex items-center gap-2 text-base font-black text-[#111827]">
            <FileText className="h-5 w-5 text-[#ED1C24]" /> আরও পড়ুন
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {relatedSorted.map((item) => (
              <Link
                key={item.slug}
                to="/content/$slug"
                params={{ slug: item.slug }}
                className="group rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition hover:border-[#ED1C24]/40 hover:shadow-[0_2px_4px_rgb(15_23_42/0.06),0_16px_36px_rgb(15_23_42/0.12)] active:scale-[0.98]"
              >
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF2F2] px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-[#ED1C24]">
                  {CONTENT_TYPE_LABEL[item.content_type]}
                </span>
                <span className="mt-2 block text-sm font-bold leading-snug text-[#111827] group-hover:text-[#ED1C24]">
                  {item.title}
                </span>
                {item.summary.trim() && (
                  <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[#6B7280]">
                    {item.summary}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
