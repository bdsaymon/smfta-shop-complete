import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  RefreshCw,
  Plus,
  KeyRound,
  Trash2,
  Copy,
  Wallet,
  Save,
  Globe,
  Webhook,
  Check,
  Code2,
  ChevronDown,
} from "lucide-react";
import {
  PageHeader,
  GlassCard,
  InkButton,
  GhostButton,
  TextInput,
  TextArea,
  Toggle,
  StatusPill,
} from "@/components/dashboard/ui";
import { AConfirm, AModal, AButton, AInput, AField } from "@/components/admin/controls";
import {
  listPartners,
  createPartner,
  updatePartner,
  rotatePartnerCredentials,
  deletePartner,
  adjustPartnerWallet,
} from "@/lib/partners.functions";
import { setupCode, PARTNER_API_BASE } from "@/lib/partner-snippets";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/admin/partners")({
  head: () => ({ meta: [{ title: "Partner API — SMFTA Admin" }] }),
  component: PartnersPage,
});

const SCOPES = ["products", "orders", "wallet"];
const EMPTY = {
  name: "",
  website_url: "",
  contact_email: "",
  webhook_url: "",
  is_enabled: true,
  can_read: true,
  can_write: true,
  scopes: SCOPES,
  rate_limit_per_min: 60,
  subscription_plan: "free",
  subscription_expires_at: "",
  notes: "",
  initial_balance: "",
};

function PartnersPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<any>(EMPTY);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [rotateTargetId, setRotateTargetId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [walletTargetId, setWalletTargetId] = useState<string | null>(null);
  const [walletAmount, setWalletAmount] = useState("100");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setRows((await listPartners()) as any[]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load partners");
    }
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const copy = (v: string) => navigator.clipboard.writeText(v);

  const submit = async () => {
    if (form.name.trim().length < 2) return setError("Partner name is required");
    setBusy("create");
    setError("");
    try {
      await createPartner({
        data: {
          ...form,
          rate_limit_per_min: Number(form.rate_limit_per_min) || 60,
          subscription_expires_at: form.subscription_expires_at || null,
          initial_balance: Number(form.initial_balance) || 0,
        },
      });
      setForm(EMPTY);
      setCreating(false);
      setAdvanced(false);
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Could not create partner");
    }
    setBusy("");
  };

  const patch = async (id: string, values: Record<string, unknown>) => {
    setBusy(id);
    try {
      await updatePartner({ data: { id, ...values } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Update failed");
    }
    setBusy("");
  };

  const confirmRotate = async () => {
    if (!rotateTargetId) return;
    const id = rotateTargetId;
    setRotateTargetId(null);
    setBusy(id);
    try {
      await rotatePartnerCredentials({ data: { id } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Rotation failed");
    }
    setBusy("");
  };

  const confirmRemove = async () => {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setDeleteTarget(null);
    setBusy(id);
    try {
      await deletePartner({ data: { id } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Delete failed");
    }
    setBusy("");
  };

  const confirmTopUp = async () => {
    if (!walletTargetId) return;
    const id = walletTargetId;
    const amount = Number(walletAmount);
    setWalletTargetId(null);
    if (!Number.isFinite(amount) || amount === 0) return;
    setBusy(id);
    try {
      await adjustPartnerWallet({ data: { id, amount, note: "Admin adjustment" } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Wallet update failed");
    }
    setBusy("");
  };

  return (
    <>
      <PageHeader
        bn="Partner API"
        en="Partner API"
        description="Name + website + balance, then generate the setup code."
        descriptionEn="Name + website + balance, then generate the setup code."
        actions={
          <>
            <GhostButton onClick={load}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </GhostButton>
            <InkButton onClick={() => setCreating((v) => !v)}>
              <Plus className="h-3.5 w-3.5" /> New partner
            </InkButton>
          </>
        }
      />

      {error && (
        <div className="rounded-3xl bg-red-100 px-5 py-3 text-sm font-semibold text-red-800">
          {error}
        </div>
      )}

      {creating && (
        <GlassCard bn="Create partner" en="Create partner">
          <p className="mb-3 text-xs text-muted-foreground">
            Three fields only — reseller name, website link and balance. Generate issues the API key
            and secret; the setup code button appears on the partner card.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <TextInput
              placeholder="Reseller name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <TextInput
              placeholder="Website URL (https://…)"
              value={form.website_url}
              onChange={(e) => setForm({ ...form, website_url: e.target.value })}
            />
            <TextInput
              placeholder="Balance (৳)"
              value={form.initial_balance}
              onChange={(e) => setForm({ ...form, initial_balance: e.target.value })}
            />
          </div>

          <button
            type="button"
            onClick={() => setAdvanced((v) => !v)}
            className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition ${advanced ? "rotate-180" : ""}`} />
            Advanced settings
          </button>

          {advanced && (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <TextInput
                placeholder="Contact email"
                value={form.contact_email}
                onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              />
              <TextInput
                placeholder="Webhook URL for order updates"
                value={form.webhook_url}
                onChange={(e) => setForm({ ...form, webhook_url: e.target.value })}
              />
              <TextInput
                placeholder="Rate limit per minute"
                value={form.rate_limit_per_min}
                onChange={(e) => setForm({ ...form, rate_limit_per_min: e.target.value })}
              />
              <TextInput
                placeholder="Plan (free / basic / pro)"
                value={form.subscription_plan}
                onChange={(e) => setForm({ ...form, subscription_plan: e.target.value })}
              />
              <TextArea
                rows={2}
                placeholder="Internal notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="md:col-span-2"
              />
              <div className="flex flex-wrap items-center gap-4 md:col-span-2">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Toggle
                    checked={form.can_read}
                    onChange={(v) => setForm({ ...form, can_read: v })}
                  />{" "}
                  Read
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Toggle
                    checked={form.can_write}
                    onChange={(v) => setForm({ ...form, can_write: v })}
                  />{" "}
                  Place orders
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Toggle
                    checked={form.is_enabled}
                    onChange={(v) => setForm({ ...form, is_enabled: v })}
                  />{" "}
                  Enabled
                </label>
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <InkButton onClick={submit} disabled={busy === "create"}>
              <Save className="h-3.5 w-3.5" />{" "}
              {busy === "create" ? "Generating…" : "Generate API + connect code"}
            </InkButton>
          </div>
        </GlassCard>
      )}

      <div className="grid gap-4">
        {rows.map((p) => (
          <GlassCard
            key={p.id}
            en={p.name}
            bn={p.website_url || "—"}
            actions={
              <div className="flex items-center gap-2">
                <ConnectedBadge lastSeen={p.last_request_at} />
                <StatusPill status={p.is_enabled ? "active" : "inactive"} />
              </div>
            }
          >
            <div className="grid gap-3 md:grid-cols-2">
              <CredRow label="API key" value={p.api_key} onCopy={copy} />
              <CredRow label="API secret" value={p.api_secret} onCopy={copy} secret />
            </div>

            <ConnectBox partner={p} />

            <div className="mt-4 grid gap-3 text-xs font-semibold sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Wallet balance" value={`${Number(p.wallet_balance ?? 0).toFixed(2)} ৳`} />
              <Metric label="Requests" value={String(p.request_count ?? 0)} />
              <Metric label="Errors" value={String(p.error_count ?? 0)} />
              <Metric label="Avg response" value={`${Number(p.avg_response_ms ?? 0).toFixed(0)} ms`} />
            </div>

            {p.last_error && (
              <div className="mt-3 rounded-2xl bg-red-50 px-4 py-2 text-[11px] font-medium text-red-700">
                Last error: {p.last_error}
              </div>
            )}

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Website URL
                <TextInput
                  defaultValue={p.website_url ?? ""}
                  onBlur={(e) =>
                    e.target.value !== (p.website_url ?? "") &&
                    patch(p.id, { website_url: e.target.value })
                  }
                  placeholder="https://reseller-site.com"
                  className="mt-1"
                />
              </label>
              <label className="text-[11px] font-semibold text-muted-foreground">
                Webhook URL
                <TextInput
                  defaultValue={p.webhook_url ?? ""}
                  onBlur={(e) =>
                    e.target.value !== (p.webhook_url ?? "") &&
                    patch(p.id, { webhook_url: e.target.value })
                  }
                  placeholder="https://partner.com/msfta-webhook"
                  className="mt-1"
                />
              </label>
              <label className="text-[11px] font-semibold text-muted-foreground">
                Rate limit / minute
                <TextInput
                  defaultValue={p.rate_limit_per_min}
                  onBlur={(e) =>
                    Number(e.target.value) !== p.rate_limit_per_min &&
                    patch(p.id, { rate_limit_per_min: Number(e.target.value) || 60 })
                  }
                  className="mt-1"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold">
                <Toggle
                  checked={!!p.is_enabled}
                  onChange={(v) => patch(p.id, { is_enabled: v })}
                />{" "}
                Enabled
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <Toggle checked={!!p.can_read} onChange={(v) => patch(p.id, { can_read: v })} /> Read
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <Toggle checked={!!p.can_write} onChange={(v) => patch(p.id, { can_write: v })} />{" "}
                Place orders
              </label>
              <div className="ms-auto flex flex-wrap gap-2">
                <GhostButton
                  onClick={() => {
                    setWalletAmount("100");
                    setWalletTargetId(p.id);
                  }}
                >
                  <Wallet className="h-3.5 w-3.5" /> Wallet
                </GhostButton>
                <GhostButton onClick={() => setRotateTargetId(p.id)}>
                  <KeyRound className="h-3.5 w-3.5" /> New keys
                </GhostButton>
                <GhostButton onClick={() => setDeleteTarget({ id: p.id, name: p.name })}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </GhostButton>
              </div>
            </div>
          </GlassCard>
        ))}
        {!loading && rows.length === 0 && (
          <GlassCard en="No partners yet" bn="কোনো পার্টনার নেই">
            <p className="text-sm text-muted-foreground">
              Create a partner to issue API credentials. They can then browse your catalogue and
              place orders straight from their own website.
            </p>
          </GlassCard>
        )}
      </div>

      <GlassCard bn="ইন্টিগ্রেশন গাইড" en="Integration guide">
        <p className="text-sm text-muted-foreground">
          Base URL: <code className="font-semibold">{siteUrl("/api/public/v1")}</code>. Send{" "}
          <code>x-api-key</code> and <code>x-api-secret</code> on every request (or sign the body
          with HMAC using <code>x-signature</code> + <code>x-timestamp</code>).
        </p>
        <div className="mt-4 grid gap-3">
          <Endpoint method="GET" path="/ping" note="Credential + health check" />
          <Endpoint method="GET" path="/products" note="Catalogue with live prices in BDT" />
          <Endpoint method="POST" path="/orders" note="Place an order (partner wallet is debited)" />
          <Endpoint method="GET" path="/orders" note="List your orders" />
          <Endpoint method="GET" path="/orders/{id}" note="Order status by id or external_ref" />
          <Endpoint method="GET" path="/wallet" note="Balance and transactions" />
        </div>
        <pre className="mt-4 overflow-x-auto rounded-2xl bg-ink/90 p-4 text-[11px] leading-relaxed text-white">
{`curl -X POST ${siteUrl("/api/public/v1/orders")} \\
  -H "x-api-key: YOUR_KEY" \\
  -H "x-api-secret: YOUR_SECRET" \\
  -H "content-type: application/json" \\
  -d '{
    "product_slug": "chatgpt-plus",
    "package_label": "1 Month",
    "account": "customer@email.com",
    "external_ref": "PARTNER-ORDER-1001"
  }'`}
        </pre>
        <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
          <Webhook className="h-3.5 w-3.5" /> Status changes are pushed to the partner webhook URL as
          <code>order.created</code>, <code>order.processing</code>, <code>order.complete</code> and
          <code>order.cancelled</code>, signed with <code>x-msfta-signature</code>.
        </p>
        <p className="mt-1 flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
          <Globe className="h-3.5 w-3.5" /> Duplicate <code>external_ref</code> values return the
          original order instead of charging twice.
        </p>
      </GlassCard>

      <AConfirm
        open={!!rotateTargetId}
        onClose={() => setRotateTargetId(null)}
        onConfirm={() => void confirmRotate()}
        title="Issue new API key and secret?"
        message="The previous API key and secret pair will stop working immediately."
        confirmLabel="Rotate credentials"
        danger
        busy={!!busy}
      />

      <AConfirm
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmRemove()}
        title={`Delete partner "${deleteTarget?.name ?? ""}"?`}
        message="Their API access stops immediately and cannot be undone."
        confirmLabel="Delete partner"
        danger
        busy={!!busy}
      />

      <AModal
        open={!!walletTargetId}
        onClose={() => setWalletTargetId(null)}
        title="Adjust Partner Wallet Balance"
        description="Enter a positive amount in BDT (৳) to credit or a negative number to deduct."
        footer={
          <>
            <AButton variant="ghost" onClick={() => setWalletTargetId(null)}>
              Cancel
            </AButton>
            <AButton onClick={() => void confirmTopUp()} disabled={!!busy}>
              Apply adjustment
            </AButton>
          </>
        }
      >
        <AField label="Amount in BDT (৳)">
          <AInput
            type="number"
            value={walletAmount}
            onChange={(e) => setWalletAmount(e.target.value)}
            placeholder="100"
          />
        </AField>
      </AModal>
    </>
  );
}

function ConnectedBadge({ lastSeen }: { lastSeen?: string | null }) {
  if (!lastSeen) {
    return (
      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">
        Not connected yet
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
      <Check className="h-3 w-3" /> Connected · {new Date(lastSeen).toLocaleString()}
    </span>
  );
}

function ConnectBox({ partner }: { partner: any }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const code = setupCode(partner);

  const doCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/30 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <InkButton onClick={() => setOpen((v) => !v)}>
          <Code2 className="h-3.5 w-3.5" /> {open ? "Hide setup code" : "Generate setup code"}
        </InkButton>
        {open && (
          <div className="ms-auto">
            <InkButton onClick={doCopy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy code"}
            </InkButton>
          </div>
        )}
      </div>
      {open && (
        <>
          <pre className="mt-3 max-h-72 overflow-auto rounded-lg bg-ink/90 p-4 text-[11px] leading-relaxed text-white">
            {code}
          </pre>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Copy this one block and give it to the reseller (or their AI). It contains the API key,
            secret, endpoints and the webhook receiver — pasting it connects their site. Base URL:{" "}
            <code className="font-semibold">{PARTNER_API_BASE}</code>
          </p>
        </>
      )}
    </div>
  );
}

function CredRow({
  label,
  value,
  onCopy,
  secret = false,
}: {
  label: string;
  value: string;
  onCopy: (v: string) => void;
  secret?: boolean;
}) {
  const [show, setShow] = useState(!secret);
  return (
    <div className="rounded-2xl bg-white/60 p-3 dark:bg-white/[0.06]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate text-[11px] font-semibold">
          {show ? value : "•".repeat(28)}
        </code>
        {secret && (
          <GhostButton onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</GhostButton>
        )}
        <GhostButton onClick={() => onCopy(value)}>
          <Copy className="h-3.5 w-3.5" />
        </GhostButton>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/60 px-4 py-3 dark:bg-white/[0.06]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 text-sm font-bold">{value}</div>
    </div>
  );
}

function Endpoint({ method, path, note }: { method: string; path: string; note: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/60 px-4 py-2.5 dark:bg-white/[0.06]">
      <span className="rounded-full bg-ink px-2.5 py-1 text-[10px] font-bold text-white">
        {method}
      </span>
      <code className="text-[12px] font-semibold">{path}</code>
      <span className="ms-auto text-[11px] text-muted-foreground">{note}</span>
    </div>
  );
}