import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, KeyRound, RefreshCw, Smartphone, Terminal } from "lucide-react";
import { toast } from "sonner";
import {
  ConfirmDialog,
  CrudDialog,
  DataTable,
  GlassCard,
  InkButton,
  PageHeader,
  StatusPill,
  type CrudField,
  type MenuAction,
} from "@/components/dashboard/ui";
import {
  createPaymentApiKey,
  listPaymentApiKeys,
  revokePaymentApiKey,
  rotatePaymentApiKey,
  type PaymentApiKeyRow,
} from "@/lib/payment-api-keys.functions";
import { getPublicSiteUrl } from "@/lib/storefront-url.functions";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/payment-api-keys")({
  head: () => ({ meta: [{ title: "পেমেন্ট API কী / Payment API Keys" }] }),
  component: PaymentApiKeysPage,
});

const GATEWAY_PATH = "/api/public/payments/verify-sms";

type Revealed = { title: string; plainKey: string };

/** Copy helper — never stores the value anywhere. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        });
      }}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background text-foreground transition hover:bg-muted"
    >
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function CodeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3">
      <code className="min-w-0 flex-1 break-all font-mono text-xs">{value}</code>
      <CopyButton value={value} label={`Copy ${label}`} />
    </div>
  );
}

function PaymentApiKeysPage() {
  const { t } = useLang();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "revoke"; row: PaymentApiKeyRow }
    | { kind: "rotate"; row: PaymentApiKeyRow }
    | null
  >(null);
  const [busy, setBusy] = useState(false);

  const siteUrl = useQuery({
    queryKey: ["public-site-url"],
    staleTime: 15_000,
    queryFn: async () => {
      const res = await getPublicSiteUrl();
      return res.publicSiteUrl ?? "";
    },
  });

  const keys = useQuery({
    queryKey: ["payment-api-keys"],
    staleTime: 10_000,
    queryFn: async () => (await listPaymentApiKeys()) as PaymentApiKeyRow[],
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["payment-api-keys"] }),
      queryClient.invalidateQueries({ queryKey: ["public-site-url"] }),
    ]);
  };

  const origin = (siteUrl.data ?? "").trim();
  const hasUrl = origin.length > 0;
  const gatewayUrl = hasUrl ? `${origin}${GATEWAY_PATH}` : "";

  const createFields: CrudField[] = [
    {
      key: "label",
      label: t("লেবেল", "Label"),
      required: true,
      hint: t(
        "যেমন: Galaxy S24 — আবাসের ফোন",
        "e.g. Galaxy S24 — front desk phone",
      ),
    },
  ];

  const runCreate = async (values: Record<string, string>) => {
    const label = (values.label ?? "").trim();
    if (!label) {
      toast.error(t("লেবেল দিন", "Give the key a label"));
      return;
    }
    setBusy(true);
    try {
      const res = await createPaymentApiKey({ data: { label } });
      setCreateOpen(false);
      setRevealed({ title: t("নতুন API কী তৈরি হয়েছে", "New API key created"), plainKey: res.plainKey });
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("তৈরি করা যায়নি", "Could not create the key"));
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === "revoke") {
        await revokePaymentApiKey({ data: { id: confirm.row.id } });
        toast.success(t("কী বাতিল হয়েছে", "Key revoked"));
      } else {
        const res = await rotatePaymentApiKey({ data: { id: confirm.row.id } });
        setRevealed({ title: t("কী রোটেট হয়েছে", "Key rotated"), plainKey: res.plainKey });
        toast.success(t("কী রোটেট হয়েছে", "Key rotated"));
      }
      setConfirm(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("সম্পন্ন করা যায়নি", "Could not complete the request"));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: "label", label: t("লেবেল", "Label"), render: (row: PaymentApiKeyRow) => <span className="font-medium">{row.label}</span> },
    { key: "key_prefix", label: t("প্রিফিক্স", "Prefix"), render: (row: PaymentApiKeyRow) => <span className="font-mono text-xs">{row.key_prefix}…</span> },
    { key: "status", label: t("অবস্থা", "Status"), render: (row: PaymentApiKeyRow) => <StatusPill status={row.status} /> },
    { key: "created_at", label: t("তৈরি", "Created"), render: (row: PaymentApiKeyRow) => <span className="text-xs">{new Date(row.created_at).toLocaleString()}</span>, hideOnMobile: true },
    {
      key: "last_used_at",
      label: t("শেষ ব্যবহার", "Last used"),
      render: (row: PaymentApiKeyRow) => (
        <span className="text-xs">{row.last_used_at ? new Date(row.last_used_at).toLocaleString() : "—"}</span>
      ),
      hideOnMobile: true,
    },
  ];

  const menuFor = (row: PaymentApiKeyRow): MenuAction[] => {
    const actions: MenuAction[] = [
      { label: t("রোটেট / Rotate", "Rotate"), icon: <RefreshCw className="h-3.5 w-3.5" />, onClick: () => setConfirm({ kind: "rotate", row }) },
    ];
    if (row.status === "active") {
      actions.push({
        label: t("বাতিল / Revoke", "Revoke"),
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        danger: true,
        onClick: () => setConfirm({ kind: "revoke", row }),
      });
    }
    return actions;
  };

  return (
    <>
      <PageHeader
        bn="পেমেন্ট API কী"
        en="Payment API Keys"
        description="অ্যান্ড্রয়েড SMS গেটওয়ে অ্যাপের জন্য কী তৈরি ও পরিচালনা করুন।"
        descriptionEn="Create and manage the keys the Android SMS gateway app authenticates with."
        actions={
          <InkButton onClick={() => setCreateOpen(true)}>
            <KeyRound className="h-3.5 w-3.5" />
            {t("কী তৈরি করুন", "Generate key")}
          </InkButton>
        }
      />

      {/* ——— Android app setup ——— */}
      <GlassCard bn="অ্যান্ড্রয়েড অ্যাপ সেটআপ" en="Android app setup" actions={<Smartphone className="h-4 w-4 text-muted-foreground" />}>
        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("সার্ভার API URL", "Server API URL")}
            </div>
            {hasUrl ? (
              <CodeRow label="Server API URL" value={gatewayUrl} />
            ) : (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-3 text-xs text-muted-foreground">
                {t(
                  "প্রথমে Storefront public URL সেট করুন — তারপর এখানে URL তৈরি হবে।",
                  "Set the Storefront public URL first — the gateway URL is built from it.",
                )}{" "}
                <Link to="/admin/settings" className="font-semibold text-primary underline underline-offset-2">
                  {t("সেটিংসে যান", "Go to Settings")}
                </Link>
              </div>
            )}
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("সিক্রেট টোকেন", "Secret token")}
            </div>
            <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              {t(
                "কী শুধু তৈরির সময় একবার দেখা যায়। নতুন কী তৈরি করলে সেটি কপি করে অ্যাপে বসান।",
                "A key is shown only once, right after it is created. Generate a key to copy it into the app.",
              )}
            </div>
          </div>

          {hasUrl && (
            <div className="pt-1">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Terminal className="h-3.5 w-3.5" />
                {t("কানেকশন টেস্ট", "Test connection")}
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3">
                <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed">{`curl -i -X POST "${gatewayUrl}" \\
  -H "x-api-key: <YOUR_KEY>" \\
  -H "content-type: application/json" \\
  -d '{"platform":"test"}'`}</pre>
                <div className="mt-2 flex justify-end">
                  <CopyButton
                    label={t("কপি", "Copy")}
                    value={`curl -i -X POST "${gatewayUrl}" -H "x-api-key: <YOUR_KEY>" -H "content-type: application/json" -d '{"platform":"test"}'`}
                  />
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {t(
                    "401 = ভুল বা বাতিল কী। 200 = কী গ্রহণযোগ্য। কিছুই সংরক্ষিত হয় না।",
                    "401 = wrong or revoked key. 200 = key accepted. Nothing is stored.",
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      </GlassCard>

      {/* ——— Keys table ——— */}
      <GlassCard>
        {keys.error && (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {String(keys.error.message)}
          </p>
        )}
        <DataTable<PaymentApiKeyRow>
          columns={columns}
          rows={keys.data ?? []}
          rowKey={(row) => row.id}
          menuFor={menuFor}
          loading={keys.isLoading}
        />
        {(keys.data?.length ?? 0) > 0 && (
          <p className="mt-3 text-[11px] text-muted-foreground">
            {t(
              "গোপন key hash কখনোই দেখানো হয় না এবং ফেরত পাওয়া যায় না।",
              "The secret hash is never displayed and cannot be recovered.",
            )}
          </p>
        )}
      </GlassCard>

      {/* ——— Dialogs ——— */}
      {createOpen && (
        <CrudDialog
          title={t("নতুন API কী", "New API key")}
          fields={createFields}
          draftKey="payment-api-key-label"
          onClose={() => setCreateOpen(false)}
          onSubmit={(values) => void runCreate(values)}
        />
      )}

      {revealed && (
        <RevealDialog
          title={revealed.title}
          plainKey={revealed.plainKey}
          busy={busy}
          onClose={() => setRevealed(null)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={
            confirm.kind === "revoke"
              ? t("কী বাতিল করবেন?", "Revoke this key?")
              : t("কী রোটেট করবেন?", "Rotate this key?")
          }
          message={
            confirm.kind === "revoke"
              ? t(
                  "এই কী সাথে সাথে বন্ধ হয়ে যাবে — অ্যান্ড্রয়েড অ্যাপ আর SMS পাঠাতে পারবে না।",
                  "This takes effect immediately — the Android app will stop being able to post SMS.",
                )
              : t(
                  "পুরনো কী অবিলম্বে অকার্যকর হবে এবং নতুন কী একবার দেখানো হবে।",
                  "The old key stops working immediately and a new key is shown once.",
                )
          }
          confirmLabel={confirm.kind === "revoke" ? t("বাতিল করুন", "Revoke") : t("রোটেট করুন", "Rotate")}
          cancelLabel={t("ফিরে যান", "Cancel")}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void runConfirm()}
          tone={confirm.kind === "revoke" ? "danger" : "default"}
        />
      )}
    </>
  );
}

/**
 * Shows a freshly generated key exactly once. The value lives in React
 * state for the lifetime of this dialog only — it is never written to
 * localStorage, never logged, and never sent anywhere.
 */
function RevealDialog({
  title,
  plainKey,
  busy,
  onClose,
}: {
  title: string;
  plainKey: string;
  busy: boolean;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-2xl border border-border bg-background p-5 shadow-xl">
        <h2 className="text-base font-semibold">{title}</h2>

        <div className="mt-3 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t(
              "আপনি এটি আর দেখতে পাবেন না।",
              "You will not see this again.",
            )}{" "}
            {t(
              "অ্যান্ড্রয়েড অ্যাপে বসানোর আগে এখনই কপি করুন।",
              "Copy it now, before you close this dialog.",
            )}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3">
          <code className="min-w-0 flex-1 break-all font-mono text-xs">{plainKey}</code>
          <CopyButton
            label={t("কপি", "Copy")}
            value={plainKey}
          />
        </div>
        {copied && <p className="sr-only" aria-live="polite">{t("কপি হয়েছে", "Copied")}</p>}

        <div className="mt-4 flex justify-end">
          <InkButton
            onClick={() => {
              setCopied(true);
              onClose();
            }}
            disabled={busy}
          >
            {t("বুঝেছি", "I saved it")}
          </InkButton>
        </div>
      </div>
    </div>
  );
}