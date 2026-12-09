import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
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

export const Route = createFileRoute("/admin/offers")({
  head: () => ({ meta: [{ title: "অফার / Offers" }] }),
  component: OffersPage,
});

type Prod = {
  id: string;
  name: string;
  category_id: string | null;
  status: string;
  packages: { label: string; price: number }[] | null;
  categories?: { name: string } | null;
};
type Cat = { id: string; name: string };
type Row = {
  id: string;
  product_id: string;
  index: number;
  product: string;
  category: string;
  label: string;
  price: number;
};

function OffersPage() {
  const [prods, setProds] = useState<Prod[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setErr(null);
    const [p, c] = await Promise.all([
      supabase
        .from("products")
        .select("id,name,category_id,status,packages,categories(name)")
        .order("name"),
      supabase.from("categories").select("id,name").order("name"),
    ]);
    if (p.error) setErr(p.error.message);
    setProds((p.data ?? []) as any);
    setCats((c.data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["products", "categories"], load);

  const rows: Row[] = useMemo(
    () =>
      prods.flatMap((p) =>
        (Array.isArray(p.packages) ? p.packages : [])
          .map((pkg: any, i: number) => ({
            id: `${p.id}:${i}`,
            product_id: p.id,
            index: i,
            product: p.name,
            category: p.categories?.name ?? "—",
            label: String(pkg?.label ?? "").trim(),
            price: Number(pkg?.price ?? 0),
          }))
          .filter((r) => r.label || r.price > 0),
      ),
    [prods],
  );

  const fields: CrudField[] = useMemo(
    () => [
      {
        key: "category_id",
        label: "Category",
        bn: "ক্যাটাগরি",
        type: "select",
        required: true,
        options: cats.map((c) => ({ value: c.id, label: c.name })),
      },
      {
        key: "product_id",
        label: "Product",
        bn: "প্রোডাক্ট",
        type: "select",
        required: true,
        dependsOn: "category_id",
        optionsFor: (v) =>
          prods
            .filter((p) => !v.category_id || p.category_id === v.category_id)
            .map((p) => ({ value: p.id, label: p.name })),
        hint: "আগে ক্যাটাগরি নির্বাচন করুন / pick a category first",
      },
      {
        key: "label",
        label: "Offer name",
        bn: "অফারের নাম",
        required: true,
        placeholder: "25 Diamond",
      },
      { key: "price", label: "Price (৳)", bn: "মূল্য (৳)", type: "number", required: true },
    ],
    [cats, prods],
  );

  const editFields: CrudField[] = useMemo(
    () => [
      { key: "label", label: "Offer name", bn: "অফারের নাম", required: true },
      { key: "price", label: "Price (৳)", bn: "মূল্য (৳)", type: "number", required: true },
    ],
    [],
  );

  const savePackages = async (productId: string, next: { label: string; price: number }[]) => {
    const clean = next
      .map((p) => ({ label: String(p.label ?? "").trim(), price: Number(p.price) || 0 }))
      .filter((p) => p.label)
      .sort((a, b) => a.price - b.price);
    const { error } = await supabase.from("products").update({ packages: clean }).eq("id", productId);
    if (error) setErr(error.message);
    else load();
  };

  const currentPackages = (productId: string) => {
    const p = prods.find((x) => x.id === productId);
    return (Array.isArray(p?.packages) ? p!.packages : []).map((pkg: any) => ({
      label: String(pkg?.label ?? ""),
      price: Number(pkg?.price ?? 0),
    }));
  };

  const create = async (v: Record<string, string>) => {
    if (!v.product_id) return;
    await savePackages(v.product_id, [
      ...currentPackages(v.product_id),
      { label: v.label, price: Number(v.price) || 0 },
    ]);
  };

  const updateRow = async (row: Row, v: Record<string, any>) => {
    const list = currentPackages(row.product_id);
    list[row.index] = { label: String(v.label ?? row.label), price: Number(v.price) || 0 };
    await savePackages(row.product_id, list);
  };

  const del = async (row: Row) => {
    const list = currentPackages(row.product_id).filter((_, i) => i !== row.index);
    await savePackages(row.product_id, list);
  };

  const productsWithOffers = new Set(rows.map((r) => r.product_id)).size;

  // ── v9.2 — `/offers` পেজের তালিকা (`offers` টেবিল) ──────────────────
  // এতদিন এই পেজ শুধু প্রোডাক্টের প্যাকেজ (দাম) বদলাত — কিন্তু ইউজারের
  // /offers পেজ `offers` টেবিল পড়ে, প্যাকেজ নয়। ফলে অ্যাডমিন এখানে
  // "অফার" বানালেও /offers-এ কিছু উঠত না; offers রো বানানো যেত শুধু
  // AI অ্যাসিস্ট্যান্ট দিয়ে। এখন এই সেকশন থেকেই offers রো বানানো/
  // বদলানো/বন্ধ করা যায় — /offers পেজের useActiveOffers সেটাই পড়ে।
  type OfferRow = {
    id: string;
    title: string;
    discount: string;
    type: string;
    expires: string | null;
    status: string;
    product_id: string | null;
  };
  const [offerRows, setOfferRows] = useState<OfferRow[]>([]);
  const [offersLoading, setOffersLoading] = useState(true);
  const [deleteOfferTarget, setDeleteOfferTarget] = useState<OfferRow | null>(null);

  const loadOffers = async () => {
    setOffersLoading(true);
    const { data, error } = await supabase
      .from("offers")
      .select("id,title,discount,type,expires,status,product_id")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setOfferRows((data ?? []) as OfferRow[]);
    setOffersLoading(false);
  };
  useEffect(() => {
    loadOffers();
  }, []);
  useAdminRealtime(["offers"], loadOffers);

  const offerFields: CrudField[] = useMemo(
    () => [
      { key: "title", label: "Title", bn: "শিরোনাম", required: true, placeholder: "Eid Offer" },
      { key: "discount", label: "Discount", bn: "ছাড়", required: true, placeholder: "২০% ছাড়" },
      {
        key: "type",
        label: "Type",
        bn: "ধরন",
        type: "select",
        options: ["offer", "promo", "festival", "flash"],
      },
      { key: "expires", label: "Expires", bn: "মেয়াদ শেষ", placeholder: "YYYY-MM-DD (খালি রাখলে মেয়াদ নেই)" },
      {
        key: "status",
        label: "Status",
        bn: "স্ট্যাটাস",
        type: "select",
        options: ["active", "inactive"],
      },
    ],
    [],
  );
  const offerEditFields: CrudField[] = useMemo(() => offerFields, [offerFields]);

  const createOffer = async (v: Record<string, string>) => {
    const { error } = await supabase.from("offers").insert({
      title: v.title,
      discount: v.discount,
      type: v.type || "offer",
      expires: v.expires?.trim() ? v.expires.trim() : null,
      status: v.status || "active",
    });
    if (error) toast.error(error.message);
    else loadOffers();
  };
  const updateOffer = async (row: OfferRow, v: Record<string, any>) => {
    const { error } = await supabase
      .from("offers")
      .update({
        title: v.title ?? row.title,
        discount: v.discount ?? row.discount,
        type: v.type ?? row.type,
        expires: v.expires?.trim() ? v.expires.trim() : null,
        status: v.status ?? row.status,
      })
      .eq("id", row.id);
    if (error) toast.error(error.message);
    else loadOffers();
  };
  const confirmDeleteOffer = async () => {
    if (!deleteOfferTarget) return;
    const row = deleteOfferTarget;
    setDeleteOfferTarget(null);
    const { error } = await supabase.from("offers").delete().eq("id", row.id);
    if (error) toast.error(error.message);
    else loadOffers();
  };

  return (
    <>
      <PageHeader
        bn="অফার"
        en="Offers"
        actions={
          <button
            onClick={load}
            aria-label="Refresh"
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard tint="kpi-lavender" bn="মোট অফার" en="Total offers" value={String(rows.length)} />
        <StatCard
          tint="kpi-mint"
          bn="প্রোডাক্ট"
          en="Products with offers"
          value={String(productsWithOffers)}
        />
        <StatCard tint="kpi-peach" bn="ক্যাটাগরি" en="Categories" value={String(cats.length)} />
      </section>
      <GlassCard
        bn="সমস্ত অফার"
        en="All offers"
        actions={
          <Toolbar
            addLabel="নতুন অফার"
            dialogTitle="নতুন অফার"
            onCreate={create}
            fields={fields}
          />
        }
      >
        {err && (
          <div className="mb-3 rounded-2xl bg-red-50 p-2.5 text-[12px] text-red-700">{err}</div>
        )}
        <DataTable<Row>
          rowKey={(r) => r.id}
          columns={[
            { key: "category", label: "ক্যাটাগরি", hideOnMobile: true },
            {
              key: "product",
              label: "প্রোডাক্ট",
              render: (r) => <span className="font-semibold">{r.product}</span>,
            },
            {
              key: "label",
              label: "অফার",
              render: (r) => <span className="font-semibold">{r.label}</span>,
            },
            {
              key: "price",
              label: "মূল্য",
              render: (r) => <span className="font-semibold">৳{r.price}</span>,
            },
          ]}
          rows={rows}
          editFields={editFields}
          onEdit={(row, v) => updateRow(row, v)}
          onDelete={(row) => del(row)}
        />
      </GlassCard>

      {/* v9.2 — /offers পেজে যা দেখায়, সেই তালিকা। উপরের "সমস্ত অফার"
          প্রোডাক্টের প্যাকেজ-দাম; এটা আলাদা — offers টেবিলের রো। */}
      <GlassCard
        bn="অফার তালিকা (/offers পেজ)"
        en="Offers list (/offers page)"
        actions={
          <Toolbar
            addLabel="নতুন অফার"
            dialogTitle="নতুন অফার (/offers পেজে দেখাবে)"
            onCreate={createOffer}
            fields={offerFields}
          />
        }
      >
        {offersLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">লোড হচ্ছে…</p>
        ) : (
          <DataTable<OfferRow>
            rowKey={(r) => r.id}
            columns={[
              {
                key: "title",
                label: "শিরোনাম",
                render: (r) => <span className="font-semibold">{r.title}</span>,
              },
              { key: "discount", label: "ছাড়" },
              { key: "type", label: "ধরন", hideOnMobile: true },
              {
                key: "expires",
                label: "মেয়াদ শেষ",
                hideOnMobile: true,
                render: (r) => <span>{r.expires ? new Date(r.expires).toLocaleDateString() : "—"}</span>,
              },
              {
                key: "status",
                label: "স্ট্যাটাস",
                render: (r) => <StatusPill status={r.status} />,
              },
            ]}
            rows={offerRows}
            editFields={offerEditFields}
            onEdit={(row, v) => updateOffer(row, v)}
            onDelete={(row) => setDeleteOfferTarget(row)}
          />
        )}
      </GlassCard>
      <AConfirm
        open={!!deleteOfferTarget}
        onClose={() => setDeleteOfferTarget(null)}
        onConfirm={() => void confirmDeleteOffer()}
        title={`"${deleteOfferTarget?.title ?? ""}" অফারটি মুছে ফেলবেন?`}
        message="এই অফারটি /offers পেজ থেকে সরিয়ে দেওয়া হবে।"
        confirmLabel="মুছে ফেলুন"
        danger
      />
    </>
  );
}
