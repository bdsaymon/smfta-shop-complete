import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { PageHeader, GlassCard, StatCard, DataTable, StatusPill, GhostButton, downloadCsv } from "@/components/dashboard/ui";
import { ABadge, AConfirm, ASelect, ASegmented } from "@/components/admin/controls";
import { supabase } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { notifyPartnerOrderStatus } from "@/lib/partners.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/orders")({
  head: () => ({ meta: [{ title: "অর্ডার / Orders" }] }),
  component: OrdersPage,
});

type O = {
  id: string;
  user_id: string;
  partner_id?: string | null;
  external_ref?: string | null;
  product_slug: string;
  product_name: string;
  package_label: string;
  price: number;
  payment_method: string;
  status: string;
  payment_status: string | null;
  created_at: string;
  profiles?: { name: string | null; email: string | null } | null;
};

const STATUSES = ["pending", "processing", "complete", "cancelled"];

function OrdersPage() {
  const [rows, setRows] = useState<O[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    // BUG-7: লোকাল ক্লায়েন্ট embedded profiles জয়েন এমুলেট করে না,
    // তাই ড্যাশবোর্ডের মতো profiles আলাদা পড়ে profileMap বানাও।
    const [{ data, error }, { data: profiles }] = await Promise.all([
      supabase
        .from("orders")
        .select(
          "id,user_id,partner_id,external_ref,product_slug,product_name,package_label,price,payment_method,status,payment_status,created_at,profiles!orders_user_id_profiles_fkey(name,email)",
        )
        .order("created_at", { ascending: false })
        .limit(500),
      supabase.from("profiles").select("id,name,email"),
    ]);
    if (error) {
      setLoadError(error.message);
      setRows([]);
    } else {
      setRows((data ?? []) as any);
    }
    setProfileMap(
      new Map(((profiles ?? []) as any[]).map((p: any) => [p.id, p.name || p.email || "—"])),
    );
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["orders", "profiles"], load);

  // I1: the user page only ever shows `status`, so a status change here
  // must move `payment_status` with it — otherwise a verified payment
  // still looks unpaid to the customer, and a cancelled order still
  // looks payable. `processing` leaves payment_status alone (the
  // payment may still be unverified).
  const paymentStatusFor = (status: string): string | null => {
    if (status === "complete") return "verified";
    if (status === "cancelled") return "failed";
    if (status === "pending") return "unpaid";
    return null;
  };

  const changeStatus = async (id: string, status: string) => {
    const row = rows.find((r) => r.id === id);
    const prevStatus = row?.status;
    const nextPaymentStatus = paymentStatusFor(status);
    const { error } = await supabase
      .from("orders")
      .update({
        status,
        ...(nextPaymentStatus ? { payment_status: nextPaymentStatus } : {}),
      })
      .eq("id", id);
    if (error) {
      toast.error("স্ট্যাটাস বদলানো যায়নি: " + error.message);
      return;
    }
    // I3: an order fulfilled straight from this dropdown never passed
    // the payment-verify path, so its stock was never decremented.
    // Best-effort only — a stock failure must not roll back the
    // status change the admin just made.
    if (
      prevStatus === "pending" &&
      (status === "processing" || status === "complete") &&
      row?.product_slug &&
      row.product_slug !== "wallet-topup" &&
      row.payment_method !== "Wallet Pay"
    ) {
      try {
        const { data: product } = await supabase
          .from("products")
          .select("id,stock")
          .eq("slug", row.product_slug)
          .maybeSingle();
        if (product && Number(product.stock ?? 0) > 0) {
          const { error: stockError } = await supabase.rpc("adjust_admin_inventory_stock", {
            _product_id: product.id,
            _change: -1,
            _reason: `Order ${id} fulfilled`,
          });
          if (stockError) throw stockError;
        }
      } catch {
        toast.error("স্ট্যাটাস বদলেছে, কিন্তু স্টক কমানো যায়নি — Inventory থেকে ঠিক করুন।");
      }
    }
    // Push the update to the partner's webhook when the order came from the API.
    if (row?.partner_id) {
      void notifyPartnerOrderStatus({ data: { orderId: id, status } }).catch(() => {});
    }
    toast.success("অর্ডার স্ট্যাটাস আপডেট হয়েছে।");
    load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("orders").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };

  // BUG-7: গ্রাহকের নাম — জয়েন করা profiles, নইলে আলাদা পড়া
  // profileMap, নইলে "—"। UUID prefix ("00000000") কখনো দেখাবে না।
  const customerName = (r: O) =>
    r.profiles?.name || r.profiles?.email || profileMap.get(r.user_id) || "—";

  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  return (
    <>
      <PageHeader
        bn="অর্ডার"
        en="Orders"
        actions={
          <button
            onClick={load}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      <section className="admin-stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard tint="kpi-lavender" bn="মোট" en="Total" value={String(rows.length)} />
        <StatCard
          tint="kpi-mint"
          bn="সফল"
          en="Complete"
          value={String(rows.filter((r) => r.status === "complete").length)}
        />
        <StatCard
          tint="kpi-sky"
          bn="চলমান"
          en="Processing"
          value={String(rows.filter((r) => r.status === "processing").length)}
        />
        <StatCard
          tint="kpi-peach"
          bn="বাতিল"
          en="Cancelled"
          value={String(rows.filter((r) => r.status === "cancelled").length)}
        />
      </section>
      <GlassCard
        bn="অর্ডার তালিকা"
        en="Order List"
        actions={
          <GhostButton
            disabled={!filtered.length}
            onClick={() =>
              downloadCsv(
                filtered.map((r) => ({
                  id: r.id,
                  customer: customerName(r),
                  product: r.product_name,
                  package: r.package_label,
                  price: r.price,
                  payment_method: r.payment_method,
                  status: r.status,
                  payment_status: r.payment_status ?? "",
                  created_at: r.created_at,
                })),
                "orders.csv",
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV এক্সপোর্ট
          </GhostButton>
        }
      >
        {loadError && (
          <p role="alert" className="mb-3 text-sm text-destructive">
            অর্ডার লোড করা যায়নি: {loadError}
          </p>
        )}
        <ASegmented
          value={filter}
          onChange={setFilter}
          options={["all", ...STATUSES].map((t) => ({
            value: t,
            label: t === "all" ? "সব / All" : t,
          }))}
          className="mb-4"
        />
        <DataTable<O>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "id",
              label: "Order",
              render: (r) => <span className="font-mono text-xs">{r.id.slice(0, 8)}</span>,
            },
            {
              key: "customer",
              label: "গ্রাহক",
              render: (r) => (
                <span className="font-semibold">
                  {r.partner_id ? (
                    <span className="inline-flex flex-col">
                      <ABadge tone="info">Partner API</ABadge>
                      <span className="text-[11px] text-muted-foreground">
                        {r.external_ref ?? r.payment_method}
                      </span>
                    </span>
                  ) : (
                    customerName(r)
                  )}
                </span>
              ),
            },
            {
              key: "product",
              label: "পণ্য",
              hideOnMobile: true,
              render: (r) => `${r.product_name} — ${r.package_label}`,
            },
            { key: "method", label: "মাধ্যম", hideOnMobile: true, render: (r) => r.payment_method },
            {
              key: "price",
              label: "মূল্য",
              render: (r) => <span className="font-semibold">৳ {r.price}</span>,
            },
            {
              key: "payment_status",
              label: "পেমেন্ট",
              hideOnMobile: true,
              render: (r) => <StatusPill status={r.payment_status ?? "unpaid"} />,
            },
            {
              key: "status",
              label: "স্ট্যাটাস",
              render: (r) => (
                <ASelect
                  value={r.status}
                  onChange={(v) => changeStatus(r.id, v)}
                  options={STATUSES.map((s) => ({ value: s, label: s }))}
                  className="w-36"
                />
              ),
            },
          ]}
          rows={filtered}
          crud={{
            remove: (pred) => {
              const r = filtered.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
          }}
        />
      </GlassCard>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="Delete order?"
        message="This order record will be permanently removed from the order list."
        confirmLabel="Delete order"
        danger
      />
    </>
  );
}
