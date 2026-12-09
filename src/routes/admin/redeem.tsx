import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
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
import { AConfirm } from "@/components/admin/controls";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { parseRedeemValue, describeRedeemValue } from "@/lib/redeem-value";

export const Route = createFileRoute("/admin/redeem")({
  head: () => ({ meta: [{ title: "রিডিম কোড / Redeem Codes" }] }),
  component: RedeemPage,
});

type R = {
  id: string;
  code: string;
  value: string;
  usage_limit: number | null;
  used_count: number;
  expires: string | null;
  status: string;
};

const CREATE_FIELDS: CrudField[] = [
  { key: "code", label: "Code", bn: "কোড", required: true, placeholder: "PROMO-2026" },
  { key: "value", label: "Value", bn: "মূল্য/ছাড়", required: true, placeholder: "যেমন: ৳ ৫০০ অথবা ২৫% — একটাই লিখুন" },
  {
    key: "usage_limit",
    label: "Usage Limit",
    bn: "ব্যবহার সীমা",
    type: "number",
    placeholder: "100",
  },
  { key: "expires", label: "Expiry", bn: "মেয়াদ", placeholder: "৩০ জুন" },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];
const EDIT_FIELDS: CrudField[] = [
  { key: "code", label: "Code", bn: "কোড", required: true },
  { key: "value", label: "Value", bn: "মূল্য/ছাড়", required: true },
  { key: "usage_limit", label: "Usage Limit", bn: "ব্যবহার সীমা", type: "number" },
  { key: "used_count", label: "Used Count", bn: "ব্যবহৃত", type: "number" },
  { key: "expires", label: "Expiry", bn: "মেয়াদ" },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];

function RedeemPage() {
  const [rows, setRows] = useState<R[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("redeem_codes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["redeem_codes"], load);

  const create = async (v: Record<string, string>) => {
    // v9.1 (L-14) — value-র ম্যাপিং যাচাই (`src/lib/redeem-value.ts`
    // — parseRedeemValue): টাকার অঙ্ক = ওয়ালেট ক্রেডিট, শতাংশ =
    // ডিসকাউন্ট (ক্রেডিট নয়), বোঝা না গেলে কোড সেভই হয় না — ভুল
    // ক্রেডিট দেওয়ার পথ বন্ধ।
    const parsed = parseRedeemValue(v.value);
    if (parsed.kind === "unknown") {
      toast.error(parsed.reason);
      return;
    }
    const { error } = await supabase.from("redeem_codes").insert({
      code: (v.code || `CODE-${Date.now().toString().slice(-4)}`).toUpperCase(),
      value: v.value || "0",
      usage_limit: v.usage_limit ? Number(v.usage_limit) : null,
      expires: v.expires || null,
      status: v.status || "active",
    });
    if (error) toast.error(error.message);
    else {
      if (parsed.kind === "discount") {
        toast.success(`কোড সেভ হয়েছে — এটা ডিসকাউন্ট কোড (${parsed.percent}%), ওয়ালেট ক্রেডিট দেবে না।`);
      }
      load();
    }
  };
  const updateRow = async (id: string, v: Record<string, any>) => {
    // v9.1 (L-14) — এডিটেও একই যাচাই; বোঝা না গেলে আপডেট হয় না।
    const parsed = parseRedeemValue(v.value);
    if (parsed.kind === "unknown") {
      toast.error(parsed.reason);
      return;
    }
    const { error } = await supabase
      .from("redeem_codes")
      .update({
        code: (v.code || "").toUpperCase(),
        value: v.value || "0",
        usage_limit: v.usage_limit === "" || v.usage_limit == null ? null : Number(v.usage_limit),
        used_count: Number(v.used_count) || 0,
        expires: v.expires || null,
        status: v.status || "active",
      })
      .eq("id", id);
    if (error) toast.error(error.message);
    else {
      if (parsed.kind === "discount") {
        toast.success(`কোড আপডেট হয়েছে — এটা ডিসকাউন্ট কোড (${parsed.percent}%), ওয়ালেট ক্রেডিট দেবে না।`);
      }
      load();
    }
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("redeem_codes").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  return (
    <>
      <PageHeader
        bn="রিডিম কোড"
        en="Redeem Codes"
        description="প্রোমো কোড তৈরি ও ব্যবস্থাপনা করুন। টাকার অঙ্ক = ওয়ালেট ক্রেডিট, শতাংশ = ডিসকাউন্ট (ক্রেডিট নয়) — বোঝা না গেলে কোড সেভ হয় না।"
        actions={
          <button
            onClick={load}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      <section className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-3">
        <StatCard tint="kpi-lavender" bn="মোট কোড" en="Total Codes" value={String(rows.length)} />
        <StatCard
          tint="kpi-mint"
          bn="সক্রিয়"
          en="Active"
          value={String(rows.filter((r) => r.status === "active").length)}
        />
        <StatCard
          tint="kpi-sky"
          bn="ব্যবহৃত"
          en="Redeemed"
          value={String(rows.reduce((s, r) => s + Number(r.used_count || 0), 0))}
        />
      </section>
      <GlassCard
        bn="কোড তালিকা"
        en="Code List"
        actions={
          <Toolbar
            addLabel="নতুন কোড"
            dialogTitle="নতুন প্রোমো কোড"
            onCreate={create}
            fields={CREATE_FIELDS}
          />
        }
      >
        <DataTable<R>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "code",
              label: "কোড / Code",
              render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
            },
            {
              key: "value",
              label: "মূল্য / Value",
              // v9.1 (L-14) — ফ্রি-টেক্সট value-র পার্স করা মানে পাশে
              // দেখানো হয়, যাতে অ্যাডমিন দেখতে পায় এই কোড ক্রেডিট
              // দেবে নাকি ডিসকাউন্ট — নাকি বোঝা যায়নি।
              render: (r) => {
                const parsed = parseRedeemValue(r.value);
                return (
                  <span>
                    <span className="font-semibold">{r.value}</span>
                    <span
                      className={`block text-[11px] font-medium ${
                        parsed.kind === "unknown"
                          ? "text-red-600 dark:text-red-400"
                          : parsed.kind === "discount"
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {describeRedeemValue(r.value)}
                    </span>
                  </span>
                );
              },
            },
            {
              key: "usage",
              label: "ব্যবহার / Usage",
              hideOnMobile: true,
              render: (r) => `${r.used_count || 0} / ${r.usage_limit ?? "∞"}`,
            },
            {
              key: "expires",
              label: "মেয়াদ / Expires",
              hideOnMobile: true,
              render: (r) => r.expires || "—",
            },
            {
              key: "status",
              label: "স্ট্যাটাস / Status",
              render: (r) => <StatusPill status={r.status} />,
            },
          ]}
          rows={rows}
          crud={{
            remove: (pred) => {
              const r = rows.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
            update: (pred, patch) => {
              const r = rows.find(pred);
              if (r) updateRow(r.id, patch as any);
            },
            editFields: EDIT_FIELDS,
          }}
        />
      </GlassCard>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="Delete redeem code?"
        message="This promo/redeem code will be permanently deleted."
        confirmLabel="Delete code"
        danger
      />
    </>
  );
}
