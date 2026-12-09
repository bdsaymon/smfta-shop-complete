import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ImageIcon, RefreshCw, Archive, RotateCcw, Percent, Package, BadgeCheck, PackageX } from "lucide-react";
import {
  PageHeader,
  GlassCard,
  Toolbar,
  DataTable,
  StatusPill,
  type CrudField,
} from "@/components/dashboard/ui";
import {
  ASegmented,
  AModal,
  AConfirm,
  AButton,
  AInput,
  AField,
  ABadge,
  AStat,
  ASelect,
} from "@/components/admin/controls";
import { toast } from "sonner";
import { useLang } from "@/lib/lang";
import { supabase, broadcastDbChange } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import {
  saveProduct,
  setProductDiscount,
  archiveEntity,
  restoreEntity,
  listRevisions,
  revertEntity,
} from "@/lib/content-protection.functions";
import { priceWithDiscount } from "@/lib/content-protection.schema";
import { resolveStorageImage } from "@/lib/storage-url";

export const Route = createFileRoute("/admin/products")({
  head: () => ({ meta: [{ title: "প্রোডাক্ট / Products" }] }),
  component: ProductsPage,
});

type P = {
  id: string;
  name: string;
  slug: string | null;
  category_id: string | null;
  price: number;
  stock: number;
  discount_percent: number | null;
  status: string;
  image: string | null;
  deleted_at: string | null;
  rules?: string[] | null;
  categories?: { name: string } | null;
};
type C = { id?: string; name: string; slug?: string | null };
type Revision = {
  id: string;
  action: string;
  changed_fields: string[];
  actor_label: string | null;
  created_at: string;
};
type QueuedImage = {
  id: string;
  product_id: string | null;
  source_url: string;
  storage_path: string | null;
  storage_url: string | null;
  status: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  rejection_reason?: string | null;
  created_at: string;
};

function ProductsPage() {
  const { t } = useLang();
  const [rows, setRows] = useState<P[]>([]);
  const [archived, setArchived] = useState<P[]>([]);
  const [cats, setCats] = useState<C[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [historyFor, setHistoryFor] = useState<P | null>(null);
  const [history, setHistory] = useState<Revision[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [discountFor, setDiscountFor] = useState<P | null>(null);
  const [discountValue, setDiscountValue] = useState("0");
  const [revertId, setRevertId] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [imageQueue, setImageQueue] = useState<QueuedImage[]>([]);
  const [queueProductId, setQueueProductId] = useState("");
  const [queueSourceUrl, setQueueSourceUrl] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const [live, dead, c, q] = await Promise.all([
      supabase
        .from("products")
        .select(
          "id,name,slug,category_id,price,stock,discount_percent,status,image,video_url,external_url,rules,packages,deleted_at,categories(name)",
        )
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("products")
        .select(
          "id,name,slug,category_id,price,stock,discount_percent,status,image,deleted_at,categories(name)",
        )
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false }),
      supabase.from("categories").select("id,name,slug").order("name"),
      supabase
        .from("image_approval_queue")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (live.error) setErr(live.error.message);
    setRows((live.data ?? []) as any);
    setArchived((dead.data ?? []) as any);
    setCats((c.data ?? []) as any);
    setImageQueue((q.data ?? []) as any);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useAdminRealtime(["products", "categories"], load);

  const fields: CrudField[] = useMemoFields(cats);

  const slugify = (name: string) =>
    name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^\w-]/g, "")
      .slice(0, 60);

  const parseRules = (v: string) =>
    (v || "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

  const create = async (v: Record<string, string>) => {
    setBusy("create");
    setErr(null);
    try {
      await saveProduct({
        data: {
          name: v.name,
          slug: slugify(v.name) || null,
          category_id: v.category_id || null,
          image: v.image?.trim() || null,
          video_url: v.video_url?.trim() || null,
          external_url: v.external_url?.trim() || null,
          status: (v.status as any) || "active",
          price: Number(v.price ?? 0) || 0,
          stock: 999,
          discount_percent: Number(v.discount_percent ?? 0) || 0,
          rules: parseRules(v.rules ?? ""),
          packages: [],
        } as never,
      });
      broadcastDbChange("products");
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Create failed");
    }
    setBusy("");
  };

  const updateRow = async (id: string, v: Record<string, any>) => {
    setBusy(id);
    setErr(null);
    try {
      await saveProduct({
        data: {
          id,
          name: v.name,
          status: v.status || "active",
          category_id: v.category_id || null,
          image: typeof v.image === "string" ? v.image.trim() || null : null,
          video_url: typeof v.video_url === "string" ? v.video_url.trim() || null : null,
          external_url: typeof v.external_url === "string" ? v.external_url.trim() || null : null,
          discount_percent: Number(v.discount_percent ?? 0) || 0,
          rules: parseRules(String(v.rules ?? "")),
        } as never,
      });
      broadcastDbChange("products");
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Update failed");
    }
    setBusy("");
  };

  const archive = async (p: P) => {
    setBusy(p.id);
    setErr(null);
    try {
      await archiveEntity({ data: { entity: "product", id: p.id } });
      broadcastDbChange("products");
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Archive failed");
    }
    setBusy("");
  };

  const restore = async (p: P) => {
    setBusy(p.id);
    setErr(null);
    try {
      await restoreEntity({ data: { entity: "product", id: p.id } });
      broadcastDbChange("products");
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Restore failed");
    }
    setBusy("");
  };

  const openHistory = async (p: P) => {
    setHistoryFor(p);
    setHistoryBusy(true);
    setHistory([]);
    try {
      setHistory((await listRevisions({ data: { entity: "product", entityId: p.id, limit: 40 } })) as any);
    } catch (e: any) {
      setErr(e?.message ?? "History failed");
    }
    setHistoryBusy(false);
  };

  const revert = async (revisionId: string) => {
    if (!historyFor) return;
    setRevertId(null);
    setBusy(revisionId);
    setErr(null);
    try {
      await revertEntity({
        data: { entity: "product", entityId: historyFor.id, revisionId },
      });
      broadcastDbChange("products");
      await openHistory(historyFor);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Revert failed");
    }
    setBusy("");
  };

  const openDiscount = (p: P) => {
    setDiscountFor(p);
    setDiscountValue(String(Number(p.discount_percent ?? 0) || 0));
  };

  const saveDiscount = async () => {
    if (!discountFor) return;
    setBusy(discountFor.id);
    setErr(null);
    try {
      await setProductDiscount({
        data: {
          id: discountFor.id,
          discount_percent: Math.min(100, Math.max(0, Number(discountValue) || 0)),
        },
      });
      broadcastDbChange("products");
      setDiscountFor(null);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? "Discount save failed");
    }
    setBusy("");
  };

  const enqueueExternalImage = async () => {
    if (!queueSourceUrl.trim()) {
      toast.error("Provide an external image URL to enqueue");
      return;
    }
    setBusy("enqueue-image");
    const { error } = await supabase.rpc("enqueue_external_product_image", {
      product_id: queueProductId || null,
      source_url: queueSourceUrl.trim(),
    });
    setBusy("");
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Added to Image Approval Queue");
      setQueueSourceUrl("");
      await load();
    }
  };

  const approveQueuedImage = async (id: string) => {
    setBusy(`approve-${id}`);
    const { error } = await supabase.rpc("approve_queued_image", {
      queue_id: id,
    });
    setBusy("");
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Approved & uploaded to Firebase Storage (products/)");
      broadcastDbChange("products");
      await load();
    }
  };

  const rejectQueuedImage = async (id: string) => {
    setBusy(`reject-${id}`);
    const { error } = await supabase.rpc("reject_queued_image", {
      queue_id: id,
      reason: "Rejected by admin in preview queue",
    });
    setBusy("");
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Image rejected");
      await load();
    }
  };

  const visible = showArchived ? archived : rows;

  return (
    <>
      <PageHeader
        bn="প্রোডাক্ট ব্যবস্থাপনা"
        en="Products Management"
        actions={
          <>
            <ASegmented
              value={showArchived ? "archived" : "live"}
              onChange={(v) => setShowArchived(v === "archived")}
              options={[
                { value: "live", label: t("লাইভ", "Live") },
                {
                  value: "archived",
                  label: `${t("আর্কাইভ", "Archived")} (${archived.length})`,
                  icon: <Archive className="h-3.5 w-3.5" />,
                },
              ]}
            />
            <AButton variant="outline" size="sm" onClick={load} className="h-8 w-8 px-0">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </AButton>
          </>
        }
      />

      {err && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-2.5 text-[12px] text-red-700">{err}</div>
      )}

      <section className="admin-stagger grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AStat
          label={t("মোট পণ্য", "Total Products")}
          value={String(rows.length)}
          icon={<Package className="h-5 w-5" />}
        />
        <AStat
          label={t("সক্রিয়", "Active")}
          value={String(rows.filter((r) => r.status === "active").length)}
          icon={<BadgeCheck className="h-5 w-5" />}
        />
        <AStat
          label={t("স্টক শেষ", "Out of Stock")}
          value={String(rows.filter((r) => r.stock === 0).length)}
          icon={<PackageX className="h-5 w-5" />}
        />
        <AStat
          label={t("ছাড়যুক্ত", "Discounted")}
          value={String(rows.filter((r) => Number(r.discount_percent ?? 0) > 0).length)}
          icon={<Percent className="h-5 w-5" />}
        />
      </section>

      <GlassCard
        bn={showArchived ? "আর্কাইভ করা প্রোডাক্ট" : "সমস্ত প্রোডাক্ট"}
        en={showArchived ? "Archived Products" : "All Products"}
        actions={
          !showArchived ? (
            <Toolbar
              addLabel="নতুন প্রোডাক্ট"
              dialogTitle="নতুন প্রোডাক্ট"
              onCreate={create}
              fields={fields}
            />
          ) : undefined
        }
      >
        {showArchived && (
          <p className="mb-3 rounded-2xl bg-muted/60 p-3 text-[11px] font-semibold text-muted-foreground">
            Archived products are hidden from the site but keep every order and offer.
            Restoring brings one back immediately.
          </p>
        )}
        <DataTable<P>
          rowKey={(r) => r.id ?? r.slug ?? r.name}
          columns={[
            {
              key: "image",
              label: "ছবি / Photo",
              render: (r) => <ProductThumb src={r.image} name={r.name} />,
            },
            {
              key: "name",
              label: "নাম / Name",
              render: (r) => (
                <div>
                  <span className="font-semibold">{r.name}</span>
                  {r.deleted_at && (
                    <ABadge tone="warning" dot className="ms-2">
                      archived
                    </ABadge>
                  )}
                </div>
              ),
            },
            {
              key: "category",
              label: "ক্যাটাগরি",
              hideOnMobile: true,
              render: (r) => r.categories?.name ?? "—",
            },
            {
              key: "offers",
              label: "অফার / Offers",
              render: (r) => (
                <span className="font-semibold">
                  {Array.isArray((r as any).packages) ? (r as any).packages.length : 0}
                </span>
              ),
            },
            {
              key: "discount",
              label: "ছাড় %",
              render: (r) => {
                const pct = Number(r.discount_percent ?? 0) || 0;
                if (pct <= 0) return <span className="text-muted-foreground">—</span>;
                return (
                  <ABadge tone="success" dot>
                    <Percent className="h-3 w-3" /> {pct}%
                  </ABadge>
                );
              },
            },
            { key: "status", label: "স্ট্যাটাস", render: (r) => <StatusPill status={r.status} /> },
          ]}
          rows={visible}
          crud={
            showArchived
              ? {
                  remove: (pred) => {
                    const r = visible.find(pred);
                    if (r) restore(r);
                  },
                  update: () => {},
                  editFields: [],
                }
              : {
                  remove: (pred) => {
                    const r = rows.find(pred);
                    if (r) archive(r);
                  },
                  update: (pred, patch) => {
                    const r = rows.find(pred);
                    if (r) updateRow(r.id, patch as any);
                  },
                  editFields: fields,
                }
          }
        />

        {!showArchived && rows.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {rows.map((p) => (
              <AButton
                key={p.id ?? p.slug ?? p.name}
                variant="outline"
                size="sm"
                onClick={() => openDiscount(p)}
                className="rounded-full"
              >
                {p.name.slice(0, 18)} · {Number(p.discount_percent ?? 0) || 0}%
              </AButton>
            ))}
          </div>
        )}
      </GlassCard>

      {/* 9-Step Firebase Storage Image Import & Approval Queue */}
      <GlassCard
        bn="ইমেজ অনুমোদন কিউ (Firebase Storage)"
        en="Image Import & Approval Queue (Firebase Storage)"
      >
        <p className="mb-3 text-xs text-muted-foreground">
          External product images are never hotlinked directly on the public storefront. Add an
          external image source below to preview it in the approval queue; approving downloads,
          validates MIME type and size (&le; 10MB), uploads to Firebase Storage{" "}
          <code>products/</code>, and links the storage path in Firestore.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <ASelect
            value={queueProductId}
            onChange={setQueueProductId}
            placeholder="Select product (optional)"
            options={rows.map((r) => ({ value: r.id, label: r.name }))}
          />
          <AInput
            value={queueSourceUrl}
            onChange={(e) => setQueueSourceUrl(e.target.value)}
            placeholder="https://example.com/product-artwork.webp"
          />
          <AButton
            onClick={() => void enqueueExternalImage()}
            disabled={busy === "enqueue-image"}
          >
            {busy === "enqueue-image" ? "Queueing…" : "Add to Approval Queue"}
          </AButton>
        </div>

        {imageQueue.length > 0 && (
          <div className="mt-4 space-y-2">
            {imageQueue.map((item) => {
              const prod = rows.find((r) => r.id === item.product_id);
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/70 p-3 text-xs"
                >
                  <ProductThumb
                    src={item.storage_url || item.source_url}
                    name={prod?.name ?? "Queued image"}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">
                      {prod?.name ?? "Unassigned Product"}
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {item.storage_path || item.source_url}
                    </div>
                  </div>
                  <StatusPill status={item.status} />
                  {item.status === "pending" && (
                    <div className="flex items-center gap-2">
                      <AButton
                        size="sm"
                        onClick={() => void approveQueuedImage(item.id)}
                        disabled={!!busy}
                      >
                        Approve &amp; Upload
                      </AButton>
                      <AButton
                        size="sm"
                        variant="danger"
                        onClick={() => void rejectQueuedImage(item.id)}
                        disabled={!!busy}
                      >
                        Reject
                      </AButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* Discount editor */}
      <AModal
        open={!!discountFor}
        onClose={() => setDiscountFor(null)}
        title={t("ছাড় সেট করুন", "Set discount")}
        description={
          discountFor
            ? `${discountFor.name} — ${t("বর্তমান দাম", "current price")} ৳${Number(discountFor.price ?? 0) || 0}`
            : undefined
        }
        footer={
          <>
            <AButton variant="ghost" onClick={() => setDiscountFor(null)}>
              {t("বাতিল", "Cancel")}
            </AButton>
            <AButton onClick={saveDiscount} disabled={!!busy}>
              {t("সেভ করুন", "Save")}
            </AButton>
          </>
        }
      >
        <div className="space-y-4">
          <AField label={t("ছাড়ের শতাংশ (০–১০০)", "Discount percent (0–100)")}>
            <AInput
              type="number"
              min={0}
              max={100}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
            />
          </AField>
          <div className="flex flex-wrap gap-2">
            {[0, 5, 10, 15, 20, 25, 50].map((pct) => (
              <AButton
                key={pct}
                variant={Number(discountValue) === pct ? "primary" : "outline"}
                size="sm"
                onClick={() => setDiscountValue(String(pct))}
                className="rounded-full"
              >
                {pct}%
              </AButton>
            ))}
          </div>
          <p className="text-[13px] font-semibold">
            {t("চূড়ান্ত দাম", "Final price")}: ৳
            {priceWithDiscount(
              Number(discountFor?.price ?? 0) || 0,
              Number(discountValue) || 0,
            )}
          </p>
        </div>
      </AModal>

      {/* Revision history */}
      <AModal
        open={!!historyFor}
        onClose={() => setHistoryFor(null)}
        title={t("ইতিহাস", "History")}
        description={historyFor ? historyFor.name : undefined}
        wide
      >
        {historyBusy && <p className="text-sm text-muted-foreground">Loading…</p>}
        {!historyBusy && history.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("এখনো কোনো পরিবর্তন রেকর্ড হয়নি।", "No changes recorded yet.")}
          </p>
        )}
        <div className="grid gap-2">
          {history.map((h) => (
            <div
              key={h.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3"
            >
              <StatusPill status={h.action} />
              <span className="text-[11px] font-semibold">
                {h.changed_fields?.slice(0, 6).join(", ") || "—"}
              </span>
              <span className="ms-auto text-[10px] text-muted-foreground">
                {new Date(h.created_at).toLocaleString()}
              </span>
              <AButton
                variant="outline"
                size="sm"
                onClick={() => setRevertId(h.id)}
                disabled={!!busy}
              >
                <RotateCcw className="h-3 w-3" /> {t("ফিরিয়ে আনুন", "Restore")}
              </AButton>
            </div>
          ))}
        </div>
      </AModal>

      <AConfirm
        open={!!revertId}
        onClose={() => setRevertId(null)}
        onConfirm={() => revertId && void revert(revertId)}
        title={t("এই সংস্করণটি ফিরিয়ে আনবেন?", "Restore this version?")}
        message={t(
          "বর্তমান মানগুলোও ইতিহাসে সংরক্ষিত থাকে।",
          "Current values are kept in the history too.",
        )}
        confirmLabel={t("ফিরিয়ে আনুন", "Restore")}
        busy={!!busy}
      />
    </>
  );
}

/**
 * BUG-6: ইউজার-সাইডের মতো resolveStorageImage দিয়ে ছবি রেজলভ করো,
 * আর লোড ফেল করলে placeholder আইকনে ফলব্যাক দাও — ভাঙা ছবিতে
 * ফাঁকা সাদা বাক্স থাকবে না। (আসল ছবি-বাইট লাইভ Storage-এ না
 * থাকলে লোকালে placeholder-ই দেখাবে — সেটা সৎ অবস্থা।)
 */
function ProductThumb({ src, name }: { src: string | null; name: string }) {
  const [broken, setBroken] = useState(false);
  const url = resolveStorageImage(src);
  if (!url || broken) {
    return (
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/60 text-muted-foreground">
        <ImageIcon className="h-4 w-4" />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={name}
      onError={() => setBroken(true)}
      className="h-11 w-11 rounded-xl object-cover shadow-soft"
    />
  );
}

/** Kept out of the component body so the memo deps stay readable. */
function useMemoFields(cats: C[]): CrudField[] {
  return [
    { key: "name", label: "Name", bn: "নাম", required: true },
    {
      key: "image",
      label: "Photo URL",
      bn: "ফটো URL",
      placeholder: "https://example.com/product.jpg",
    },
    {
      key: "video_url",
      label: "How to Order Video (YouTube link)",
      bn: "How to Order Video (YouTube link)",
      placeholder: "https://www.youtube.com/watch?v=xxxxxxxx",
      hint: "Shown as a “How to Order” button on the product page. Leave empty to hide.",
    },
    {
      key: "external_url",
      label: "External Link (open another website)",
      bn: "External Link (অন্য ওয়েবসাইটে নিয়ে যাবে)",
      placeholder: "https://example.com/product",
      hint: "Set this when the product has no offers — clicking the product opens this link instead.",
    },
    {
      key: "category_id",
      label: "Category",
      bn: "ক্যাটাগরি",
      type: "select",
      required: true,
      // BUG-5: id-হীন ক্যাটাগরিতেও স্থিতিশীল value — id ?? slug ?? নাম।
      options: cats.map((c) => ({ value: c.id ?? c.slug ?? c.name, label: c.name })),
    },
    {
      key: "discount_percent",
      label: "Discount %",
      bn: "ছাড় (%)",
      type: "number",
      defaultValue: "0",
      hint: "এই শতাংশ ছাড় সাইটে দাম কমিয়ে দেখাবে / shown as a reduced price on the site",
    },
    {
      key: "rules",
      label: "Instructions / Rules",
      bn: "নিয়ম / কিভাবে কিনবেন",
      type: "textarea",
      placeholder: "One instruction per line",
      hint: "প্রতি লাইনে একটি নিয়ম লিখুন / one rule per line",
    },
    {
      key: "status",
      label: "Status",
      bn: "স্ট্যাটাস",
      type: "select",
      options: [
        { value: "active", label: "Active" },
        { value: "inactive", label: "Inactive" },
      ],
      defaultValue: "active",
    },
  ];
}