import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Image, RefreshCw } from "lucide-react";
import {
  PageHeader,
  GlassCard,
  StatCard,
  Toolbar,
  DataTable,
  StatusPill,
  type CrudField,
} from "@/components/dashboard/ui";
import { supabase } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { AConfirm, ASelect, ASegmented } from "@/components/admin/controls";
import { syncGatewayToMethod } from "@/lib/payment-method-sync";

export const Route = createFileRoute("/admin/payments")({
  head: () => ({ meta: [{ title: "পেমেন্ট / Payments" }] }),
  component: PaymentsPage,
});

type G = {
  id: string;
  name: string;
  type: string;
  fee: string;
  status: string;
  logo_url?: string | null;
  account_value?: string | null;
  network?: string | null;
  instructions?: string | null;
  sort_order?: number;
};

const FIELDS: CrudField[] = [
  { key: "name", label: "Name", bn: "নাম", required: true },
  {
    key: "type",
    label: "Type",
    bn: "টাইপ",
    type: "select",
    options: ["Mobile Banking", "crypto", "manual_bank", "bank", "card", "other"],
  },
  { key: "logo_url", label: "Logo URL", bn: "লোগো URL", placeholder: "https://.../logo.png" },
  {
    key: "account_value",
    label: "Receiver Account / Wallet",
    bn: "রিসিভার নাম্বার / ওয়ালেট",
    placeholder: "05XXXXXXXX / IBAN / USDT address / Binance UID",
  },
  { key: "network", label: "Network", bn: "নেটওয়ার্ক", placeholder: "STC / Barq / TRC20 / BEP20" },
  {
    key: "instructions",
    label: "Instructions",
    bn: "নির্দেশনা",
    type: "textarea",
    placeholder: "Customer payment instructions…",
  },
  { key: "fee", label: "Fee", bn: "ফি", placeholder: "১.৮%" },
  { key: "sort_order", label: "Sort Order", bn: "সাজানোর ক্রম", type: "number", placeholder: "1" },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "segmented",
    options: ["active", "inactive"],
  },
];

function PaymentsPage() {
  const [rows, setRows] = useState<G[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const typeOptions = ["all", ...Array.from(new Set(rows.map((r) => r.type).filter(Boolean)))];
  const filtered =
    statusFilter === "all" && typeFilter === "all"
      ? rows
      : rows.filter(
          (r) =>
            (statusFilter === "all" || r.status === statusFilter) &&
            (typeFilter === "all" || r.type === typeFilter),
        );
  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("payment_gateways")
      .select("*")
      .order("sort_order")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["payment_gateways"], load);
  const buildPayload = (v: Record<string, string>) => ({
    name: v.name,
    type: v.type || "other",
    fee: v.fee || "0%",
    status: v.status || "active",
    logo_url: v.logo_url || null,
    account_value: v.account_value || null,
    network: v.network || null,
    instructions: v.instructions || null,
    sort_order: Number.isFinite(Number(v.sort_order)) ? Number(v.sort_order) : 0,
  });
  const create = async (v: Record<string, string>) => {
    const payload = buildPayload(v);
    const { error } = await supabase.from("payment_gateways").insert(payload);
    if (error) {
      toast.error(error.message);
      return;
    }
    // v9.2 — reverse sync: a matching Add Money method (same name or
    // account number) gets the new number too; a gateway-only row
    // creates no method. Sync failure never fails the save — warn only.
    try {
      await syncGatewayToMethod(supabase, {
        name: payload.name,
        account_value: payload.account_value,
        type: payload.type,
        instructions: payload.instructions,
        status: payload.status,
      });
    } catch (syncError: any) {
      console.error("[payments] payment_methods sync failed:", syncError);
      toast.warning("গেটওয়ে সেভ হয়েছে, কিন্তু Add Money-র মেথড সিঙ্ক হয়নি — সেখান থেকে নম্বরটি মিলিয়ে নিন।");
    }
    load();
  };
  const updateRow = async (id: string, v: Record<string, any>, previous?: { name: string; account_value: string | null }) => {
    const payload = buildPayload(v);
    const { error } = await supabase.from("payment_gateways").update(payload).eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    // v9.2 — reverse sync (see create): previous name/number first, so
    // renaming + renumbering still finds the old method row.
    try {
      await syncGatewayToMethod(
        supabase,
        {
          name: payload.name,
          account_value: payload.account_value,
          type: payload.type,
          instructions: payload.instructions,
          status: payload.status,
        },
        previous
          ? { name: previous.name, account_number: previous.account_value ?? "" }
          : undefined,
      );
    } catch (syncError: any) {
      console.error("[payments] payment_methods sync failed:", syncError);
      toast.warning("গেটওয়ে সেভ হয়েছে, কিন্তু Add Money-র মেথড সিঙ্ক হয়নি — সেখান থেকে নম্বরটি মিলিয়ে নিন।");
    }
    load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("payment_gateways").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  return (
    <>
      <PageHeader
        bn="পেমেন্ট গেটওয়ে"
        en="Payment Gateways"
        actions={
          <button
            onClick={load}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      <section className="admin-stagger grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-3">
        <StatCard
          tint="kpi-lavender"
          bn="মোট গেটওয়ে"
          en="Total Gateways"
          value={String(rows.length)}
        />
        <StatCard
          tint="kpi-mint"
          bn="সক্রিয়"
          en="Active"
          value={String(rows.filter((r) => r.status === "active").length)}
        />
        <StatCard
          tint="kpi-peach"
          bn="বন্ধ"
          en="Inactive"
          value={String(rows.filter((r) => r.status !== "active").length)}
        />
      </section>
      <GlassCard
        bn="সমস্ত গেটওয়ে"
        en="All Gateways"
        actions={
          <Toolbar
            addLabel="নতুন গেটওয়ে"
            dialogTitle="নতুন পেমেন্ট গেটওয়ে"
            onCreate={create}
            fields={FIELDS}
          />
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <ASegmented
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all" as const, label: "সব / All" },
              { value: "active" as const, label: "সক্রিয় / Active" },
              { value: "inactive" as const, label: "বন্ধ / Inactive" },
            ]}
          />
          <div className="w-48">
            <ASelect
              value={typeFilter}
              onChange={setTypeFilter}
              placeholder="টাইপ / Type"
              options={typeOptions.map((t) => ({
                value: t,
                label: t === "all" ? "সব টাইপ / All types" : t,
              }))}
            />
          </div>
        </div>
        <DataTable<G>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "name",
              label: "নাম / Name",
              render: (r) => (
                <span className="flex items-center gap-2 font-semibold">
                  {r.logo_url ? (
                    <img
                      src={r.logo_url}
                      alt={r.name}
                      className="h-7 w-7 rounded-lg bg-white object-contain p-1"
                    />
                  ) : (
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/70">
                      <Image className="h-3.5 w-3.5" />
                    </span>
                  )}
                  {r.name}
                </span>
              ),
            },
            { key: "type", label: "টাইপ / Type", hideOnMobile: true },
            {
              key: "account_value",
              label: "অ্যাকাউন্ট / Account",
              hideOnMobile: true,
              render: (r) => (
                <span className="max-w-[220px] truncate font-mono text-xs">
                  {r.account_value || r.network || "—"}
                </span>
              ),
            },
            { key: "fee", label: "ফি / Fee" },
            {
              key: "status",
              label: "স্ট্যাটাস / Status",
              render: (r) => <StatusPill status={r.status} />,
            },
          ]}
          rows={filtered}
          crud={{
            remove: (pred) => {
              const r = rows.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
            update: (pred, patch) => {
              const r = rows.find(pred);
              if (r) updateRow(r.id, patch as any, { name: r.name, account_value: r.account_value ?? null });
            },
            editFields: FIELDS,
          }}
        />
      </GlassCard>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="Delete payment gateway?"
        message="This payment gateway will be removed from the checkout list."
        confirmLabel="Delete gateway"
        danger
      />
    </>
  );
}
