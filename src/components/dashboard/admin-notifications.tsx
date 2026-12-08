import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Check, ChevronRight, ShoppingBag, TriangleAlert } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";
import { supabase } from "@/integrations/supabase/client";

type NotificationRow = { id: string; title: string; message: string; read: boolean; created_at: string; reference_id: string | null };
type AlertItem = { id: string; kind: "order" | "stock"; title: string; message: string; to: string };

export function AdminNotifications() {
  const { user, session } = useAuth();
  const { t } = useLang();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [open, setOpen] = useState(false);
  const unread = rows.filter((row) => !row.read).length + alerts.length;
  const isBearerAdmin = Boolean(session?.access_token?.startsWith("jineshop_adm."));

  useEffect(() => {
    if (!user || isBearerAdmin) return;
    let active = true;
    void supabase.from("notifications").select("id,title,message,read,created_at,reference_id").eq("user_id", user.id).order("created_at", { ascending: false }).limit(6)
      .then(({ data }) => { if (active) setRows((data ?? []) as NotificationRow[]); });
    // আসল সতর্কতা — অপেক্ষমাণ অর্ডার ও কম স্টক (আসল ডেটা থেকে)
    void (async () => {
      try {
        const [pendingRes, stockRes] = await Promise.all([
          supabase.from("orders").select("id,product_name,price").in("status", ["pending", "processing"]).order("created_at", { ascending: false }).limit(3),
          (supabase as any).from("products").select("id,name,stock,low_stock_threshold").limit(1000),
        ]);
        if (!active) return;
        const items: AlertItem[] = [];
        ((pendingRes.data ?? []) as any[]).forEach((o) =>
          items.push({
            id: `order-${o.id}`,
            kind: "order",
            title: t("অপেক্ষমাণ অর্ডার", "Pending order"),
            message: `${o.product_name || "—"} · ৳ ${Number(o.price || 0).toFixed(0)}`,
            to: "/admin/orders",
          }),
        );
        (((stockRes.data ?? []) as any[]) as { id: string; name: string; stock: number; low_stock_threshold: number | null }[])
          .filter((p) => Number(p.stock ?? 0) <= Number(p.low_stock_threshold ?? 5))
          .slice(0, 3)
          .forEach((p) =>
            items.push({
              id: `stock-${p.id}`,
              kind: "stock",
              title: t("কম স্টক", "Low stock"),
              message: `${p.name} · ${Number(p.stock ?? 0)} / ${Number(p.low_stock_threshold ?? 5)}`,
              to: "/admin/inventory",
            }),
          );
        setAlerts(items);
      } catch {
        if (active) setAlerts([]);
      }
    })();
    return () => { active = false; };
  }, [user, isBearerAdmin, t]);

  const markRead = async (row: NotificationRow) => {
    if (user && !row.read) {
      await supabase.from("notifications").update({ read: true }).eq("id", row.id).eq("user_id", user.id);
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, read: true } : item));
    }
    setOpen(false);
  };

  return <div className="relative">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-label={t("নোটিফিকেশন", "Notifications")} aria-expanded={open} className="relative grid h-10 w-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition-all hover:bg-muted hover:text-foreground active:scale-95">
      <Bell className="h-4 w-4" />
      {unread > 0 && <span className="v9-badge-pop absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#ED1C24] px-1 text-[9px] font-bold text-white ring-2 ring-card">{unread > 9 ? "9+" : unread}</span>}
    </button>
    {open && <>
      <button type="button" aria-label={t("বন্ধ করুন", "Close notifications")} className="fixed inset-0 z-[9988] cursor-default" onClick={() => setOpen(false)} />
      <div className="admin-modal-pop absolute right-0 top-12 z-[9989] w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div><h2 className="text-sm font-semibold">{t("নোটিফিকেশন", "Notifications")}</h2><p className="mt-0.5 text-xs text-muted-foreground">{unread} {t("টি অপঠিত", "unread")}</p></div>
          <Bell className="h-4 w-4 text-muted-foreground" />
        </div>
        <div className="max-h-80 overflow-y-auto">
          {alerts.length > 0 && <>
            <div className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{t("সতর্কতা", "Alerts")}</div>
            {alerts.map((a, i) => (
              <Link key={a.id} to={a.to as never} onClick={() => setOpen(false)} style={{ animationDelay: `${i * 30}ms` }} className="admin-notif-item flex w-full items-start gap-3 border-b border-border/70 px-4 py-3 text-left hover:bg-muted/60">
                <span className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full ${a.kind === "order" ? "bg-[#ED1C24]/10 text-[#ED1C24] dark:text-red-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>
                  {a.kind === "order" ? <ShoppingBag className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{a.title}</span><span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{a.message}</span></span>
              </Link>
            ))}
          </>}
          {rows.length ? rows.map((row, i) => <button type="button" key={row.id} onClick={() => void markRead(row)} style={{ animationDelay: `${(alerts.length + i) * 30}ms` }} className={`admin-notif-item flex w-full items-start gap-3 border-b border-border/70 px-4 py-3 text-left hover:bg-muted/60 ${row.read ? "opacity-70" : ""}`}>
            <span className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full ${row.read ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}`}>{row.read ? <Check className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}</span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{row.title}</span><span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{row.message}</span></span>
          </button>) : alerts.length === 0 && <div className="flex flex-col items-center px-4 py-8 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-2xl border border-border bg-muted text-muted-foreground">
              <Bell className="h-4 w-4" />
            </span>
            <p className="mt-3 text-sm font-semibold">{t("এখন কোনো নোটিফিকেশন নেই", "You're all caught up")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("নতুন অর্ডার বা সতর্কতা এলে এখানে দেখাবে।", "New orders and alerts will show up here.")}</p>
          </div>}
        </div>
        <Link to="/admin/notifications" onClick={() => setOpen(false)} className="flex items-center justify-between px-4 py-3 text-xs font-semibold text-primary hover:bg-muted/60">{t("সব নোটিফিকেশন দেখুন", "View all notifications")}<ChevronRight className="h-3.5 w-3.5" /></Link>
      </div>
    </>}
  </div>;
}
