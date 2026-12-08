import { useEffect, useState } from "react";
import { X, Send } from "lucide-react";
import { supabase } from "@/lib/db";
import { useSocialLinks } from "@/hooks/use-social-links";

type ActiveNotice = { id: string; title: string; body: string | null };

/**
 * v9 — first-visit notice popup, driven by the admin's `notices` table
 * (M-4). Shows the newest ACTIVE notice only; when the admin has published
 * no active notice, nothing pops up at all. A new notice (new id) shows
 * again once, even if an older one was dismissed.
 */
export function NoticePopup() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<ActiveNotice | null>(null);
  const socials = useSocialLinks();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = window.location.pathname;
    if (p.startsWith("/auth") || p.startsWith("/admin")) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase
          .from("notices")
          .select("id,title,body")
          .eq("status", "active")
          .order("created_at", { ascending: false })
          .limit(1)
          .abortSignal(AbortSignal.timeout(5000))
          .maybeSingle();
        if (cancelled) return;
        const row = data as ActiveNotice | null;
        if (!row?.title?.trim()) return;
        let seen = false;
        try {
          seen = localStorage.getItem(`msfta-notice-seen-${row.id}`) === "1";
        } catch {
          seen = false;
        }
        if (!seen) {
          setNotice(row);
          setOpen(true);
        }
      } catch {
        // নোটিশ না পেলে পপআপ দেখাবে না — পেজ আটকাবে না।
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!open || !notice) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(`msfta-notice-seen-${notice.id}`, "1");
    } catch {
      /* ignore */
    }
    setOpen(false);
  };

  const telegram = socials.find((s) => s.platform.toLowerCase().includes("telegram"));
  const joinHref = telegram?.url?.trim() || "/support";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="নোটিশ"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[8vh]"
      onClick={dismiss}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark navy header — X close only */}
        <div className="relative flex items-center justify-center gap-3 bg-[#16233F] px-6 py-4 text-white">
          <span className="text-2xl font-black tracking-wide">⚠ নোটিশ ⚠</span>
          <button
            type="button"
            aria-label="বন্ধ করুন"
            onClick={dismiss}
            className="absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-white text-[#111827] shadow transition hover:bg-gray-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Admin notice — title + body from the notices table */}
        <div className="bg-[#111827] px-5 py-5 text-center text-[15px] font-bold leading-relaxed text-white">
          <p className="text-yellow-300">{notice.title}</p>
          {notice.body?.trim() ? <p className="mt-2 text-white/90">{notice.body}</p> : null}
        </div>

        {/* Help text */}
        <div className="px-5 py-5 text-center text-[15px] leading-relaxed text-[#111827]">
          <p>
            যেকোনো সমস্যা হলে সাপোর্টে জানান। ইভেন্ট ও অফার পেতে টেলিগ্রামে জয়েন করুন।
          </p>
          <a
            href={joinHref}
            target={joinHref.startsWith("http") ? "_blank" : undefined}
            rel="noreferrer"
            onClick={dismiss}
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#ED1C24] text-base font-black text-white shadow-sm transition hover:bg-[#C81E1E] active:scale-[0.98]"
          >
            <Send className="h-4 w-4" /> টেলিগ্রামে জয়েন করুন
          </a>
        </div>
      </div>
    </div>
  );
}
