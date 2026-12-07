import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { useAuth } from "@/hooks/use-auth";
import { useUserOrders } from "@/hooks/use-user-orders";
import { Button } from "@/components/ui/button";
import { AEmpty, APageHeader, ASegmented } from "@/components/admin/controls";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CreditCard,
  Clock,
  Copy,
  Package,
  CheckCircle2,
  Loader2,
  XCircle,
  Hash,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { generateStatementPDF, generateOrderInvoicePDF } from "@/lib/statement-pdf";
import {
  useCompanyAddress,
  useSiteUrl,
  useSupportHours,
  useSupportTelegram,
  useSupportWhatsapp,
} from "@/lib/price";
import { siteUrl } from "@/lib/site-url";

type Order = {
  id: string;
  product_name: string;
  product_slug: string;
  package_label: string;
  price: number;
  account_link: string;
  payment_method: string;
  status: string;
  created_at: string;
};

export const Route = createFileRoute("/orders")({
  head: () => ({
    meta: [
      { title: "My Orders — MSFTA SHOP" },
      {
        name: "description",
        content:
          "Track the status of your MSFTA SHOP orders, view delivery details and check top-up, subscription and social service history in one place.",
      },
      { property: "og:title", content: "My Orders — MSFTA SHOP" },
      {
        property: "og:description",
        content: "Track order status and delivery history for your MSFTA SHOP purchases.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/orders") },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/orders") }],
  }),
  component: OrdersPage,
});

const STATUS_ICON: Record<string, typeof CheckCircle2> = {
  pending: Clock,
  processing: Loader2,
  complete: CheckCircle2,
  cancelled: XCircle,
};
// Reference-style status pills: green COMPLETED, blue RUNNING, amber PROCESSING.
const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  complete: { label: "COMPLETED", cls: "bg-[#22C55E] text-white" },
  processing: { label: "RUNNING", cls: "bg-[#3B82F6] text-white" },
  pending: { label: "PROCESSING", cls: "bg-amber-500 text-white" },
  cancelled: { label: "CANCELLED", cls: "bg-[#6B7280] text-white" },
};

function OrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const { orders, error: ordersError, reload } = useUserOrders<Order>(user?.id, (order) => {
    toast.info(`Order #${order.id.slice(0, 8).toUpperCase()} is now ${order.status}`);
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [guestOpen, setGuestOpen] = useState(false);
  const [guestId, setGuestId] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const siteUrlFromConfig = useSiteUrl();
  const address = useCompanyAddress();
  const whatsapp = useSupportWhatsapp();
  const telegram = useSupportTelegram();
  const hours = useSupportHours();

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
  }, [user, authLoading, navigate]);

  const stats = useMemo(() => {
    const list = orders ?? [];
    return {
      total: list.length,
      pending: list.filter((o) => o.status === "pending" || o.status === "processing").length,
      complete: list.filter((o) => o.status === "complete").length,
      spent: list.reduce((s, o) => s + Number(o.price || 0), 0),
    };
  }, [orders]);

  // Hooks must all run before the early returns below — otherwise the
  // first render (orders === null) runs fewer hooks than later renders
  // and React throws "rendered more hooks than during the previous render".
  const visibleOrders = useMemo(() => {
    if (statusFilter === "all") return orders ?? [];
    if (statusFilter === "pending")
      return (orders ?? []).filter((o) => o.status === "pending" || o.status === "processing");
    return (orders ?? []).filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  if (authLoading || orders === null) {
    return (
      <div className="container mx-auto max-w-3xl px-4 py-8 pb-24" aria-busy="true" aria-live="polite">
        <Skeleton className="h-9 w-40" />
        <div className="mt-6 space-y-4">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (ordersError && orders.length === 0) {
    return (
      <div className="container mx-auto max-w-sm px-4 py-12 text-center">
        <p className="text-sm font-semibold">Couldn&apos;t load your orders</p>
        <p className="mt-1 text-sm text-muted-foreground">{ordersError}</p>
        <Button onClick={() => void reload()} variant="outline" className="mt-4">
          Try again
        </Button>
      </div>
    );
  }

  const copy = (v: string) => {
    navigator.clipboard.writeText(v).then(() => toast.success(t("common.copied")));
  };

  const pdfMeta = () => ({
    customerName:
      (user?.user_metadata as { full_name?: string } | undefined)?.full_name ||
      user?.email?.split("@")[0],
    customerEmail: user?.email ?? undefined,
    userId: user?.id ? user.id.slice(0, 8).toUpperCase() : undefined,
    country: "Bangladesh",
    currency: "BDT",
    siteUrl: (siteUrlFromConfig || siteUrl("/")).replace(/\/$/, ""),
    whatsapp: whatsapp || undefined,
    telegram: telegram || undefined,
    address: address || undefined,
    hours: hours || undefined,
  });

  const downloadPDF = (list: Order[]) => {
    if (list.length === 0) {
      toast.error(t("orders.noExport"));
      return;
    }
    void generateStatementPDF(list, pdfMeta()).then(() => toast.success(t("orders.pdfDone")));
  };

  const downloadInvoice = (order: Order) => {
    void generateOrderInvoicePDF(order, pdfMeta()).then(() => toast.success(t("orders.pdfDone")));
  };

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8 pb-24 animate-in fade-in duration-500">
      {/* v7 — bold "My orders" left, grey "Track a guest order" right, same line */}
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-3xl font-black tracking-tight text-[#111827]">My orders</h1>
        <button
          type="button"
          onClick={() => setGuestOpen((v) => !v)}
          className="mt-2 shrink-0 text-sm font-semibold text-[#6B7280] underline underline-offset-2 hover:text-[#111827]"
        >
          গেস্ট অর্ডার সহায়তা
        </button>
      </div>
      {guestOpen && (
        <div className="mt-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
          <label htmlFor="guest-order-id" className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            অর্ডার আইডি
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="guest-order-id"
              value={guestId}
              onChange={(e) => setGuestId(e.target.value)}
              placeholder="যেমন 8F3A2C1B"
              className="h-11 min-w-0 flex-1 rounded-xl border border-[#E5E7EB] bg-white px-3 font-mono text-sm font-bold outline-none focus:border-[#ED1C24]"
            />
            <button
              type="button"
              onClick={() => {
                if (!guestId.trim()) return toast.error("অর্ডার আইডি দিন।");
                toast.info(
                  "গেস্ট অর্ডারের স্ট্যাটাস জানতে এই আইডি দিয়ে সাপোর্টে মেসেজ করুন — সাপোর্ট টিম জানিয়ে দেবে।",
                );
                navigate({ to: "/support" });
              }}
              className="h-11 shrink-0 rounded-xl bg-[#111827] px-4 text-sm font-bold text-white transition hover:bg-black"
            >
              সাপোর্টে মেসেজ করুন
            </button>
          </div>
        </div>
      )}

      {orders.length > 0 && (
        <div className="mb-4 mt-6 flex flex-wrap items-center gap-2">
          <ASegmented
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all", label: `সব (${orders.length})` },
              { value: "pending", label: `চলমান (${stats.pending})` },
              { value: "complete", label: `সম্পন্ন (${stats.complete})` },
              { value: "cancelled", label: "বাতিল" },
            ]}
          />
          {/* M-10 — চেকবক্সে সিলেক্ট করা অর্ডারগুলোর PDF নামে। */}
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() =>
                downloadPDF(visibleOrders.filter((o) => selected.includes(o.id)))
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111827] px-3 text-xs font-bold text-white hover:bg-black"
            >
              <Download className="h-3.5 w-3.5" />
              সিলেক্ট করা {selected.length}টি অর্ডারের PDF
            </button>
          )}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="mt-10 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#F3F4F6] text-[#6B7280]">
            <Package className="h-8 w-8" />
          </span>
          <h2 className="mt-4 text-2xl font-black text-[#111827]">No orders yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#6B7280]">
            When you place an order you can follow it here.
          </p>
          <Link to="/">
            <Button className="mt-5 h-12 rounded-xl bg-[#111827] px-8 text-base font-bold text-white hover:bg-black">
              Browse products
            </Button>
          </Link>
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-4">
          <AEmpty
            title="এই অবস্থায় কোনো অর্ডার নেই"
            description="অন্য ফিল্টার বেছে দেখুন।"
            action={
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className="inline-flex h-9 items-center rounded-lg bg-[#ED1C24] px-4 text-sm font-bold text-white hover:bg-red-700"
              >
                সব অর্ডার দেখুন
              </button>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {visibleOrders.map((o) => {
            const status = STATUS_ICON[o.status] ? o.status : "pending";
            const Icon = STATUS_ICON[status];
            const short = o.id.slice(0, 8).toUpperCase();
            return (
              <div key={o.id} className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(o.id)}
                        onChange={() => toggle(o.id)}
                        aria-label={`Select order ${short} for PDF`}
                        className="h-4 w-4 accent-primary"
                      />
                      <Hash className="h-3 w-3 text-muted-foreground" />
                      <button
                        onClick={() => copy(o.id)}
                        className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        {short}
                      </button>
                    </div>
                    <div className="mt-1 text-lg font-black tracking-tight">{o.product_name}</div>
                    <div className="text-sm font-medium text-muted-foreground">
                      {o.package_label}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="text-xl font-black">
                      {money.amount(Number(o.price))} <span className="text-xs font-bold">{money.symbol}</span>
                    </div>
                    <button
                      onClick={() => downloadInvoice(o)}
                      className="mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold hover:bg-accent"
                    >
                      <Download className="h-3 w-3" /> Invoice
                    </button>
                    <br />
                    <span
                      className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black tracking-wide ${(STATUS_PILL[status] ?? STATUS_PILL.pending).cls}`}
                    >
                      <Icon
                        className={`h-3 w-3 ${status === "processing" ? "animate-spin" : ""}`}
                      />
                      {(STATUS_PILL[status] ?? STATUS_PILL.pending).label}
                    </span>
                  </div>
                </div>

                <div className="mt-3 rounded-xl bg-muted px-3 py-2 text-xs font-medium text-foreground/80">
                  {t(`orders.notes.${status}`)}
                </div>

                {status !== "cancelled" && (
                  <div className="mt-4">
                    <div className="mb-2 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <span
                        className={
                          status === "pending" || status === "processing" || status === "complete"
                            ? "text-foreground"
                            : ""
                        }
                      >
                        {t("orders.progress.pending")}
                      </span>
                      <span
                        className={
                          status === "processing" || status === "complete" ? "text-foreground" : ""
                        }
                      >
                        {t("orders.progress.processing")}
                      </span>
                      <span className={status === "complete" ? "text-success" : ""}>
                        {t("orders.progress.complete")}
                      </span>
                    </div>
                    <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`absolute inset-y-0 start-0 rounded-full transition-all duration-500 ${
                          status === "complete"
                            ? "w-full bg-success"
                            : status === "processing"
                              ? "w-2/3 bg-primary"
                              : "w-1/3 bg-warning"
                        }`}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-4 space-y-2.5 border-t border-border/60 pt-4 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-bold uppercase tracking-wider text-muted-foreground">
                      {t("orders.labels.account")}
                    </span>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">{o.account_link}</span>
                      <button
                        onClick={() => copy(o.account_link)}
                        aria-label="Copy account link"
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-bold uppercase tracking-wider text-muted-foreground">
                      {t("orders.labels.payment")}
                    </span>
                    <span className="text-end font-medium text-foreground break-all">
                      {o.payment_method}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-bold uppercase tracking-wider text-muted-foreground">
                      {t("orders.labels.ordered")}
                    </span>
                    <span className="font-medium text-foreground">
                      {new Date(o.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-bold uppercase tracking-wider text-muted-foreground">
                      {t("orders.labels.eta")}
                    </span>
                    <span className="font-medium text-foreground">
                      ১–৬ ঘণ্টা (পিক সময়ে ২৪ ঘণ্টা পর্যন্ত)
                    </span>
                  </div>
                </div>

                <Link
                  to="/topup/$slug"
                  params={{ slug: o.product_slug }}
                  className="mt-4 block text-center text-xs font-bold text-primary hover:underline"
                >
                  {t("orders.reorder")}
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
