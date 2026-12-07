import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Coins, Plus, Wallet } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { ConfirmDialog, DataTable, GlassCard, PageHeader, StatusPill, type MenuAction } from "@/components/dashboard/ui";
import { ABadge, AButton, AField, AInput, AModal, ASearchSelect, ASegmented, AStat, ATabs, ATabPanel, ATextarea } from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { useLang } from "@/lib/lang";
import {
  adjustAdminWalletBalance,
  approveAdminWalletTopup,
  listAdminWalletRefunds,
  listAdminWalletTopups,
  rejectAdminWalletTopup,
  reviewAdminWalletRefund,
  TOPUP_STATUSES,
  type AdminWalletTopup,
} from "@/lib/wallet-admin.functions";

export const Route = createFileRoute("/admin/wallet")({ component: WalletPage });

type Topup = AdminWalletTopup;
type Refund = { id: string; user_id: string; order_id: string | null; amount: number; reason: string; status: string; review_note: string | null; created_at: string };
type WalletProfile = { id: string; name: string | null; email: string | null; balance: number };
type Review = { kind: "topup"; action: "approve" | "reject"; row: Topup } | { kind: "refund"; action: "approve" | "reject"; row: Refund };

const STATUS_FILTERS = ["all", ...TOPUP_STATUSES] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const STATUS_LABELS: Record<string, { bn: string; en: string }> = {
  pending: { bn: "অপেক্ষমাণ", en: "Pending" },
  approved: { bn: "অনুমোদিত", en: "Approved" },
  failed: { bn: "ব্যর্থ", en: "Failed" },
  manual_review: { bn: "ম্যানুয়াল রিভিউ", en: "Manual review" },
};

const STATUS_TONES: Record<string, "warning" | "success" | "danger" | "violet"> = {
  pending: "warning",
  approved: "success",
  failed: "danger",
  manual_review: "violet",
};

function TopupBadge({ status }: { status: string }) {
  const { t } = useLang();
  const label = STATUS_LABELS[status];
  return (
    <ABadge tone={STATUS_TONES[status] ?? "neutral"} dot>
      {label ? t(label.bn, label.en) : status}
    </ABadge>
  );
}

function WalletPage() {
  const { t } = useLang();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"topups" | "refunds">("topups");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [review, setReview] = useState<Review | null>(null);
  const [rejecting, setRejecting] = useState<Topup | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustUserId, setAdjustUserId] = useState("");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  // Balances are only ever credited through the approve_wallet_topup RPC.
  // No browser-side balance write anywhere in this file.
  const topups = useQuery({
    queryKey: ["admin-wallet-topups", statusFilter],
    staleTime: 10_000,
    queryFn: async () => {
      const payload = statusFilter === "all" ? {} : { status: statusFilter };
      return (await listAdminWalletTopups({ data: payload })) as Topup[];
    },
  });

  // A top-up can be auto-approved on the storefront at any moment.
  useAdminRealtime(["wallet_topups"], () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-wallet-topups"] });
  });

  // v9: রিফান্ড তালিকা সবসময় আসল সার্ভার ফাংশন দিয়ে — লোকাল শাখা তুলে দেওয়া হয়েছে।
  const refunds = useQuery({ queryKey: ["admin-wallet-refunds"], staleTime: 10_000, queryFn: async () => {
    return await listAdminWalletRefunds() as Refund[];
  }});
  const profiles = useQuery({ queryKey: ["admin-wallet-balances"], staleTime: 20_000, queryFn: async () => {
    const { data, error } = await supabase.from("profiles").select("id,name,email,balance").order("created_at", { ascending: false }).range(0, 24);
    if (error) throw new Error(error.message);
    return (data ?? []) as WalletProfile[];
  }});
  const refresh = async () => Promise.all(["admin-wallet-topups", "admin-wallet-refunds", "admin-wallet-balances"].map((key) => queryClient.invalidateQueries({ queryKey: key.startsWith("admin-wallet-topups") ? [key, statusFilter] : [key] })));

  const performReview = async () => {
    if (!review) return;
    try {
      if (review.kind === "topup") {
        if (review.action === "approve") await approveAdminWalletTopup({ data: { id: review.row.id } });
        else await rejectAdminWalletTopup({ data: { id: review.row.id, note: "Rejected in MSFTA Shop admin" } });
      } else {
        const refund = review.row as Refund;
        // v9: রিফান্ড পর্যালোচনা সবসময় আসল সার্ভার ফাংশন দিয়ে — লোকাল শাখা তুলে দেওয়া হয়েছে।
        await reviewAdminWalletRefund({ data: { id: refund.id, status: review.action === "approve" ? "approved" : "rejected", note: "Approved status only. Complete the payout with the payment provider." } });
      }
      toast.success(t("পর্যালোচনা সংরক্ষণ হয়েছে", "Review saved"));
      setReview(null);
      await refresh();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("অনুরোধ সম্পন্ন করা যায়নি", "Could not complete the request")); }
  };

  const submitReject = async (note: string) => {
    if (!rejecting) return;
    const trimmed = note.trim();
    if (!trimmed) {
      toast.error(t("কারণ লিখুন", "A reason is required"));
      return;
    }
    try {
      await rejectAdminWalletTopup({ data: { id: rejecting.id, note: trimmed } });
      toast.success(t("টপ-আপ প্রত্যাখ্যাত হয়েছে", "Top-up rejected"));
      setRejecting(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("সম্পন্ন করা যায়নি", "Could not complete the request"));
    }
  };

  // Adjust-balance form state (AModal + ASearchSelect below). The zod
  // validation and balance math in saveAdjustment are untouched.
  const adjustUserOptions = (profiles.data ?? []).map((p) => ({
    value: p.id,
    label: p.name || p.email || p.id.slice(0, 8),
    hint: `${p.email ?? ""} · ৳ ${Number(p.balance ?? 0).toFixed(2)}`,
  }));
  const saveAdjustment = async (values: Record<string, string>) => {
    try {
      const entry = z.object({ userId: z.string().uuid(), amount: z.coerce.number().finite().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000), reason: z.string().trim().min(1).max(500) }).parse(values);
      const { data: profile, error: readError } = await (supabase as any).from("profiles").select("balance").eq("id", entry.userId).maybeSingle();
      if (readError || !profile) throw new Error(t("ব্যবহারকারী পাওয়া যায়নি", "User was not found"));
      const balance = Number(profile.balance ?? 0) + entry.amount;
      if (balance < 0) throw new Error(t("ব্যালান্স শূন্যের নিচে হতে পারে না", "Balance cannot go below zero"));
      await adjustAdminWalletBalance({ data: entry });
      toast.success(t("ব্যালান্স আপডেট হয়েছে", "Wallet balance updated"));
      setAdjustOpen(false);
      setAdjustUserId("");
      setAdjustAmount("");
      setAdjustReason("");
      await refresh();
    } catch (error) { toast.error(error instanceof z.ZodError ? error.issues[0]?.message ?? t("তথ্য যাচাই করুন", "Check the values") : error instanceof Error ? error.message : t("সমন্বয় করা যায়নি", "Adjustment failed")); }
  };

  const topupColumns = [
    { key: "user_id", label: t("ব্যবহারকারী", "User"), render: (row: Topup) => <span className="font-mono text-xs">{row.user_id.slice(0, 8)}</span> },
    { key: "amount", label: t("পরিমাণ", "Amount"), render: (row: Topup) => <span className="font-semibold tabular-nums">৳ {Number(row.amount).toFixed(2)}</span> },
    { key: "method", label: t("মাধ্যম", "Method") },
    { key: "trx_id", label: t("লেনদেন ID", "Transaction ID"), render: (row: Topup) => <span className="font-mono text-xs">{row.trx_id ?? "—"}</span> },
    { key: "status", label: t("স্ট্যাটাস", "Status"), render: (row: Topup) => <TopupBadge status={row.status} /> },
    { key: "note", label: t("কারণ / মন্তব্য", "Reason / note"), render: (row: Topup) => <span className="text-xs text-muted-foreground">{row.note ?? "—"}</span>, hideOnMobile: true },
    {
      key: "matched_sms",
      label: t("মিলে যাওয়া SMS", "Matched SMS"),
      render: (row: Topup) => row.matched_sms
        ? <span className="block max-w-[16rem] truncate font-mono text-[10px] text-muted-foreground" title={row.matched_sms}>{row.matched_sms}</span>
        : <span className="text-xs text-muted-foreground">—</span>,
      hideOnMobile: true,
    },
    { key: "created_at", label: t("তারিখ", "Created"), render: (row: Topup) => <span className="text-xs">{new Date(row.created_at).toLocaleString()}</span> },
  ];
  const refundColumns = [
    { key: "user_id", label: t("ব্যবহারকারী", "User"), render: (row: Refund) => <span className="font-mono text-xs">{row.user_id.slice(0, 8)}</span> },
    { key: "amount", label: t("পরিমাণ", "Amount"), render: (row: Refund) => <span className="font-semibold tabular-nums">৳ {Number(row.amount).toFixed(2)}</span> },
    { key: "reason", label: t("কারণ", "Reason") }, { key: "status", label: t("স্ট্যাটাস", "Status"), render: (row: Refund) => <StatusPill status={row.status} /> },
  ];

  const topupMenu = (row: Topup): MenuAction[] =>
    row.status === "pending"
      ? [
          { label: t("অনুমোদন", "Approve"), icon: <ArrowDownLeft className="h-3.5 w-3.5" />, onClick: () => setReview({ kind: "topup", action: "approve", row }) },
          { label: t("প্রত্যাখ্যান", "Reject"), icon: <Coins className="h-3.5 w-3.5" />, danger: true, onClick: () => setRejecting(row) },
        ]
      : [];

  return <>
    <PageHeader bn="ওয়ালেট ও রিফান্ড" en="Wallet & Refunds" description="টপ-আপ অনুমোদন, ব্যালান্স সমন্বয় এবং রিফান্ড পর্যালোচনা।" descriptionEn="Approve top-ups, adjust balances and review refund requests." actions={<AButton variant="primary" onClick={() => setAdjustOpen(true)}><Plus className="h-3.5 w-3.5"/>{t("ব্যালান্স সমন্বয়", "Adjust balance")}</AButton>} />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <AStat label={t("পেন্ডিং টপ-আপ", "Pending top-ups")} value={String(topups.data?.filter((row) => row.status === "pending").length ?? 0)} icon={<ArrowDownLeft className="h-5 w-5" />} />
      <AStat label={t("পেন্ডিং রিফান্ড", "Pending refunds")} value={String(refunds.data?.filter((row) => row.status === "pending").length ?? 0)} icon={<ArrowUpRight className="h-5 w-5" />} />
      <AStat label={t("দেখানো অ্যাকাউন্ট", "Accounts shown")} value={String(profiles.data?.length ?? 0)} icon={<Wallet className="h-5 w-5" />} />
    </div>
    <GlassCard>
      <ATabs
        value={tab}
        onChange={(v) => setTab(v as "topups" | "refunds")}
        tabs={[
          { value: "topups", label: t("টপ-আপ অনুরোধ", "Top-up requests"), count: topups.data?.filter((row) => row.status === "pending").length },
          { value: "refunds", label: t("রিফান্ড", "Refunds"), count: refunds.data?.filter((row) => row.status === "pending").length },
        ]}
      >
      <ATabPanel value="topups">
        <ASegmented
          value={statusFilter}
          onChange={setStatusFilter}
          options={STATUS_FILTERS.map((value) => ({
            value,
            label: value === "all" ? t("সব", "All") : STATUS_LABELS[value] ? t(STATUS_LABELS[value].bn, STATUS_LABELS[value].en) : value,
          }))}
          className="mb-3"
        />
        {topups.error && <p role="alert" className="mb-3 text-sm text-destructive">{String(topups.error.message)}</p>}
        {topups.isLoading ? <DataTable<Topup> columns={topupColumns} rows={[]} loading rowKey={(row) => row.id} /> : <DataTable<Topup> columns={topupColumns} rows={topups.data ?? []} rowKey={(row) => row.id} menuFor={topupMenu} />}
      </ATabPanel>
      <ATabPanel value="refunds">
        <div className="mb-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3 text-xs text-muted-foreground">{t("অনুমোদন শুধু রিফান্ড অনুরোধের অবস্থা আপডেট করে। টাকা ফেরত পাঠাতে সংশ্লিষ্ট পেমেন্ট গেটওয়ে আলাদাভাবে ব্যবহার করুন।", "Approving updates the request status only. Complete the actual payout separately through the relevant payment gateway.")}</div>
        {refunds.error && <p role="alert" className="mb-3 text-sm text-destructive">{String(refunds.error.message)}</p>}
        {refunds.isLoading ? <DataTable<Refund> columns={refundColumns} rows={[]} loading rowKey={(row) => row.id} /> : <DataTable<Refund> columns={refundColumns} rows={refunds.data ?? []} rowKey={(row) => row.id} menuFor={(row) => row.status === "pending" ? [
          { label: "অনুমোদন / Approve", icon: <ArrowDownLeft className="h-3.5 w-3.5"/>, onClick: () => setReview({ kind: "refund", action: "approve", row }) },
          { label: "প্রত্যাখ্যান / Reject", icon: <Coins className="h-3.5 w-3.5"/>, danger: true, onClick: () => setReview({ kind: "refund", action: "reject", row }) },
        ] : []} />}
      </ATabPanel>
      </ATabs>
    </GlassCard>
    <GlassCard bn="গ্রাহক ব্যালান্স" en="Customer balances" actions={<Wallet className="h-4 w-4 text-muted-foreground"/>}>
      {profiles.error && <p role="alert" className="text-sm text-destructive">{String(profiles.error.message)}</p>}
      {profiles.isLoading ? <DataTable<WalletProfile> columns={[]} rows={[]} rowKey={(row) => row.id} loading /> : <DataTable<WalletProfile> columns={[
        { key: "name", label: t("গ্রাহক", "Customer"), render: (row) => <div><div className="font-semibold">{row.name || row.email || row.id.slice(0, 8)}</div><div className="font-mono text-[10px] text-muted-foreground">{row.id.slice(0, 8)}</div></div> },
        { key: "balance", label: t("ব্যালান্স", "Balance"), render: (row) => <span className="font-semibold tabular-nums">৳ {Number(row.balance ?? 0).toFixed(2)}</span> },
      ]} rows={profiles.data ?? []} rowKey={(row) => row.id} />}
    </GlassCard>
    <AModal
      open={adjustOpen}
      onClose={() => setAdjustOpen(false)}
      title={t("ওয়ালেট ব্যালান্স সমন্বয়", "Adjust wallet balance")}
      description={t("ব্যবহারকারী খুঁজে নির্বাচন করুন — UUID টাইপ করতে হবে না।", "Search and pick the user — no need to type a UUID.")}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void saveAdjustment({ userId: adjustUserId, amount: adjustAmount, reason: adjustReason });
        }}
      >
        <AField label={t("ব্যবহারকারী", "User")} required>
          <ASearchSelect
            value={adjustUserId}
            onChange={setAdjustUserId}
            options={adjustUserOptions}
            placeholder={t("নাম / ইমেইল খুঁজুন…", "Search by name / email…")}
            emptyText={t("কোনো ব্যবহারকারী পাওয়া যায়নি", "No user found")}
          />
        </AField>
        <AField
          label={t("পরিমাণ (+/-)", "Amount (+/-)")}
          hint={t("যোগে ধনাত্মক, ডিডাকশনে ঋণাত্মক পরিমাণ দিন।", "Positive to credit, negative to debit.")}
          required
        >
          <AInput
            type="number"
            value={adjustAmount}
            onChange={(e) => setAdjustAmount(e.target.value)}
            placeholder="100 / -50"
          />
        </AField>
        <AField label={t("কারণ", "Reason")} required>
          <ATextarea
            rows={3}
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            placeholder={t("কেন ব্যালান্স সমন্বয় করা হচ্ছে…", "Why is the balance being adjusted…")}
          />
        </AField>
        <div className="flex justify-end gap-2 pt-1">
          <AButton variant="ghost" onClick={() => setAdjustOpen(false)}>
            {t("বাতিল", "Cancel")}
          </AButton>
          <AButton type="submit" variant="primary">
            {t("সেভ করুন", "Save")}
          </AButton>
        </div>
      </form>
    </AModal>
    {rejecting && <RejectDialog topup={rejecting} onClose={() => setRejecting(null)} onSubmit={(note) => void submitReject(note)} />}
    {review && <ConfirmDialog title={review.action === "approve" ? t("অনুমোদন নিশ্চিত করুন", "Confirm approval") : t("প্রত্যাখ্যান নিশ্চিত করুন", "Confirm rejection")} message={review.kind === "topup" ? <span>{t("এই টপ-আপের", "This will") } ৳{Number((review.row as Topup).amount).toFixed(2)} {t("ব্যালান্সে যোগ হবে।", "be applied to the user's wallet balance.")}</span> : t("এতে রিফান্ড অনুরোধের স্ট্যাটাস বদলাবে; আসল পেমেন্ট ফেরত আলাদাভাবে করতে হবে।", "This changes the refund request status; the actual payment must be returned separately.")} confirmLabel={review.action === "approve" ? t("অনুমোদন", "Approve") : t("প্রত্যাখ্যান", "Reject")} cancelLabel={t("বাতিল", "Cancel")} onCancel={() => setReview(null)} onConfirm={() => void performReview()} tone={review.action === "reject" ? "danger" : "default"} />}
  </>;
}

/** Reject needs a reason, so it gets its own dialog rather than a confirm. */
function RejectDialog({
  topup,
  onClose,
  onSubmit,
}: {
  topup: Topup;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const { t } = useLang();
  const [note, setNote] = useState("");
  return (
    <AModal
      open
      onClose={onClose}
      title={t("টপ-আপ প্রত্যাখ্যান", "Reject top-up")}
      description={`৳${Number(topup.amount).toFixed(2)} · ${topup.trx_id ?? "—"}`}
      footer={
        <>
          <AButton variant="ghost" onClick={onClose}>
            {t("বাতিল", "Cancel")}
          </AButton>
          <AButton variant="danger" disabled={!note.trim()} onClick={() => onSubmit(note)}>
            {t("প্রত্যাখ্যান", "Reject")}
          </AButton>
        </>
      }
    >
      <AField label={t("কারণ (আবশ্যক)", "Reason (required)")} required>
        <ATextarea
          autoFocus
          rows={3}
          value={note}
          maxLength={500}
          placeholder={t("যেমন: SMS-এ ট্রানজেকশন আইডি মেলেনি", "e.g. Transaction id does not match the SMS")}
          onChange={(e) => setNote(e.target.value)}
        />
      </AField>
    </AModal>
  );
}