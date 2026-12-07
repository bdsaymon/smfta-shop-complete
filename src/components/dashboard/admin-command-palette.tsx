import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Command, Search } from "lucide-react";
import { navItems } from "@/components/dashboard/app-sidebar";
import { useLang } from "@/lib/lang";
import { supabase } from "@/integrations/supabase/client";

type SearchResult = { label: string; detail: string; to: string; kind: string };

export function AdminCommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { lang, t } = useLang();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<SearchResult[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(false);
      }
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setMatches([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      const term = `%${query.trim().replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
      try {
        const [orders, users, products] = await Promise.all([
          supabase.from("orders").select("id,product_name,status").ilike("product_name", term).limit(5),
          supabase.from("profiles").select("id,name,email").ilike("email", term).limit(5),
          supabase.from("products").select("id,name,slug").ilike("name", term).limit(5),
        ]);
        if (!active) return;
        setMatches([
          ...((orders.data ?? []) as any[]).map((r) => ({ label: r.product_name || r.id, detail: `${t("অর্ডার", "Order")} · ${r.status ?? ""}`, to: `/admin/orders`, kind: "Order" })),
          ...((users.data ?? []) as any[]).map((r) => ({ label: r.name || r.email || r.id, detail: r.email || t("ব্যবহারকারী", "Customer"), to: `/admin/users`, kind: "User" })),
          ...((products.data ?? []) as any[]).map((r) => ({ label: r.name || r.slug || r.id, detail: t("প্রোডাক্ট", "Product"), to: `/admin/products`, kind: "Product" })),
        ]);
      } catch {
        if (active) setMatches([]);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query, t]);

  const pages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return navItems.filter((item) => !q || `${item.en} ${item.bn}`.toLowerCase().includes(q));
  }, [query]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[10000] flex items-start justify-center bg-slate-950/35 px-3 pt-[12vh] backdrop-blur-sm" onMouseDown={() => onOpenChange(false)}>
      <section role="dialog" aria-modal="true" aria-label={t("কমান্ড প্যালেট", "Command palette")} className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("পেজ, অর্ডার, ইউজার বা প্রোডাক্ট খুঁজুন…", "Search pages, orders, users or products…")} className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          <kbd className="rounded-md border border-border px-1.5 py-1 text-[10px] text-muted-foreground">ESC</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {matches.length > 0 && <GroupTitle>{t("তথ্য", "Data")}</GroupTitle>}
          {matches.map((result, index) => <Result key={`${result.kind}-${index}`} label={result.label} detail={result.detail} kind={result.kind} onClick={() => { onOpenChange(false); navigate({ to: result.to as never }); }} />)}
          <GroupTitle>{t("পেজ", "Pages")}</GroupTitle>
          {pages.slice(0, 12).map((item) => <Result key={item.to} label={lang === "bn" ? item.bn : item.en} detail={lang === "bn" ? item.en : item.bn} kind="Page" onClick={() => { onOpenChange(false); navigate({ to: item.to as never }); }} />)}
          {pages.length === 0 && matches.length === 0 && <p className="px-3 py-7 text-center text-sm text-muted-foreground">{t("কোনো ফল পাওয়া যায়নি।", "No results found.")}</p>}
          {query.length > 1 && matches.length === 0 && <p className="px-3 py-2 text-xs text-muted-foreground">{t("অর্ডার, ইউজার ও প্রোডাক্ট ফল লোড হচ্ছে…", "Searching orders, users and products…")}</p>}
        </div>
        <footer className="flex items-center gap-2 border-t border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground"><Command className="h-3 w-3" /> Ctrl K <span className="ml-auto">↑ ↓ {t("নেভিগেট", "navigate")} · ↵ {t("খুলুন", "open")}</span></footer>
      </section>
    </div>
  );
}

function GroupTitle({ children }: { children: string }) {
  return <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</div>;
}

function Result({ label, detail, kind, onClick }: { label: string; detail: string; kind: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted focus-visible:bg-muted">
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-[10px] font-bold text-primary">{kind.slice(0, 1)}</span>
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{label}</span><span className="block truncate text-xs text-muted-foreground">{detail}</span></span>
  </button>;
}
