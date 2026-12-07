import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Eye, CheckCircle2, XCircle } from "lucide-react";
import {
  PageHeader,
  GlassCard,
  StatCard,
  DataTable,
  StatusPill,
  ConfirmDialog,
} from "@/components/dashboard/ui";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { AButton, AModal, ASegmented, ATextarea } from "@/components/admin/controls";
// A1/A12: the same auth every other admin page uses. The old page used
// the separate `use-auth` hook, and when the two disagreed the review
// handler silently returned without even a toast.
import { useAuth } from "@/lib/auth";
import {
  listPaymentVerificationLogs,
  reviewPaymentVerificationLog,
  type PaymentVerificationLogRow,
} from "@/lib/payment-verify.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/payment-verification")({
  head: () => ({ meta: [{ title: "Payment Verification / পেমেন্ট যাচাই" }] }),
  component: AdminPaymentVerification,
});

type Log = PaymentVerificationLogRow;

const STATUSES = ["pending", "verified", "manual_review", "duplicate", "failed"];

// Pending and manual-review logs are both actionable; anything already
// decided (verified / duplicate / failed) is read-only.
const ACTIONABLE = ["pending", "manual_review"];

function AdminPaymentVerification() {
  const [rows, setRows] = useState<Log[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [viewRawSms, setViewRawSms] = useState<Log | null>(null);
  const [reviewLog, setReviewLog] = useState<Log | null>(null);
  const [reviewAction, setReviewAction] = useState<"verify" | "reject">("verify");
  const [actionLoading, setActionLoading] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const { user } = useAuth();

  // A1: reads go through the guarded server function (service-role),
  // never through the browser client.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listPaymentVerificationLogs();
      setRows(data);
    } catch (e) {
      const message = e instanceof Error ? e.message : "লগ লোড করা যায়নি।";
      setLoadError(message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useAdminRealtime(["payment_verification_logs", "orders"], load);

  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  const handleReview = async () => {
    if (actionLoading) return;
    if (!reviewLog) {
      toast.error("কোনো লগ নির্বাচন করা হয়নি।");
      return;
    }
    if (!user) {
      toast.error("আবার লগইন করুন, তারপর চেষ্টা করুন।");
      return;
    }
    setActionLoading(true);
    try {
      // A1: the actual verify/reject runs on the server
      // (payment-verify.server.ts `reviewPaymentLog`) — it updates the
      // log AND the order's payment_status + status AND notifies the
      // user. The browser never touches the service-role client.
      const result = await reviewPaymentVerificationLog({
        data: {
          logId: reviewLog.id,
          action: reviewAction,
          note: reviewNote.trim() || undefined,
        },
      });
      if (result.status === "verified") {
        toast.success("পেমেন্ট যাচাই সম্পন্ন হয়েছে ✅ অর্ডার প্রসেসিংয়ে গেছে।");
      } else {
        toast.success("পেমেন্ট প্রত্যাখ্যাত হয়েছে। অর্ডারটি বাতিল করা হয়েছে।");
      }
      setReviewLog(null);
      setReviewNote("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।");
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <>
      <PageHeader
        bn="পেমেন্ট যাচাই"
        en="Payment Verification"
        actions={
          <button
            onClick={load}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      {loadError && (
        <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          লগ লোড করা যায়নি: {loadError}
        </p>
      )}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard tint="kpi-lavender" bn="মোট লগ" en="Total Logs" value={String(rows.length)} />
        <StatCard
          tint="kpi-mint"
          bn="যাচাই করা"
          en="Verified"
          value={String(rows.filter((r) => r.status === "verified").length)}
        />
        <StatCard
          tint="kpi-peach"
          bn="অপেক্ষমান"
          en="Pending"
          value={String(rows.filter((r) => r.status === "pending").length)}
        />
        <StatCard
          tint="kpi-sky"
          bn="ম্যানুয়াল"
          en="Manual Review"
          value={String(rows.filter((r) => r.status === "manual_review").length)}
        />
      </section>
      <GlassCard bn="যাচাই লগ" en="Verification Logs">
        <ASegmented
          value={filter}
          onChange={setFilter}
          options={["all", ...STATUSES].map((t) => ({
            value: t,
            label: t === "all" ? "সব / All" : t,
          }))}
          className="mb-4"
        />
        <DataTable<Log>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "id",
              label: "Log ID",
              render: (r) => <span className="font-mono text-xs">{r.id.slice(0, 8)}</span>,
            },
            {
              key: "order",
              label: "Order",
              render: (r) => (
                <span className="font-mono text-xs">
                  {r.order_id ? r.order_id.slice(0, 8) : "—"}
                </span>
              ),
            },
            {
              key: "customer_trx",
              label: "Customer TrxID",
              render: (r) => (
                <span className="font-mono text-xs font-semibold">
                  {r.customer_submitted_trx_id || "—"}
                </span>
              ),
            },
            {
              key: "sms_trx",
              label: "SMS TrxID",
              render: (r) => <span className="font-mono text-xs">{r.sms_trx_id || "—"}</span>,
            },
            {
              key: "amount",
              label: "Amount",
              render: (r) => <span className="text-xs">{r.amount ? `৳${r.amount}` : "—"}</span>,
            },
            {
              key: "sender",
              label: "Sender",
              hideOnMobile: true,
              render: (r) => <span className="text-xs">{r.sender_number || "—"}</span>,
            },
            {
              key: "status",
              label: "স্ট্যাটাস",
              render: (r) => <StatusPill status={r.status} />,
            },
            {
              key: "attempt",
              label: "Att",
              render: (r) => <span className="text-xs">{r.attempt_no}</span>,
            },
            {
              key: "actions",
              label: "Actions",
              render: (r) => (
                <div className="flex items-center gap-1.5">
                  {r.raw_sms_text && (
                    <AButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewRawSms(r)}
                    >
                      <Eye className="h-3.5 w-3.5" /> SMS
                    </AButton>
                  )}
                  {ACTIONABLE.includes(r.status) && (
                    <>
                      <AButton
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setReviewLog(r);
                          setReviewAction("verify");
                          setReviewNote("");
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                      </AButton>
                      <AButton
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setReviewLog(r);
                          setReviewAction("reject");
                          setReviewNote("");
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </AButton>
                    </>
                  )}
                </div>
              ),
            },
          ]}
          rows={filtered}
        />
      </GlassCard>

      <AModal
        open={!!viewRawSms}
        onClose={() => setViewRawSms(null)}
        title="Raw SMS"
        wide
      >
        <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/50 p-4 text-xs">
          {viewRawSms?.raw_sms_text || "—"}
        </pre>
      </AModal>

      {reviewLog && (
        <ConfirmDialog
          title={reviewAction === "verify" ? "Verify payment?" : "Reject payment?"}
          message={
            <div className="space-y-2">
              <p>
                Customer TrxID:{" "}
                <span className="font-mono">{reviewLog.customer_submitted_trx_id || "—"}</span>
              </p>
              <p>
                SMS TrxID: <span className="font-mono">{reviewLog.sms_trx_id || "—"}</span>
              </p>
              {reviewAction === "verify" && (
                <p className="text-xs text-muted-foreground">
                  অর্ডারের পেমেন্ট যাচাই হবে এবং অর্ডার প্রসেসিংয়ে যাবে। গ্রাহককে জানানো হবে।
                </p>
              )}
              {reviewAction === "reject" && (
                <p className="text-xs text-muted-foreground">
                  অর্ডারটি বাতিল হবে এবং গ্রাহককে কারণ জানানো হবে।
                </p>
              )}
              {reviewAction === "reject" && (
                <ATextarea
                  className="mt-3"
                  rows={3}
                  placeholder="Rejection note (optional)"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              )}
            </div>
          }
          confirmLabel={reviewAction === "verify" ? "Verify" : "Reject"}
          cancelLabel="Cancel"
          tone={reviewAction === "verify" ? "default" : "danger"}
          onConfirm={handleReview}
          onCancel={() => {
            setReviewLog(null);
            setReviewNote("");
          }}
        />
      )}
    </>
  );
}
