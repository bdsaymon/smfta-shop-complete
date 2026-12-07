import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Plus, Trash2, ArrowUp, ArrowDown, Save, ListTree } from "lucide-react";
import { PageHeader, GlassCard, InkButton, GhostButton } from "@/components/dashboard/ui";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { toast } from "sonner";
import {
  FIELD_TYPES,
  normalizeProductFields,
  slugifyKey,
  type ProductField,
} from "@/lib/product-fields";

export const Route = createFileRoute("/admin/offer-types")({
  head: () => ({ meta: [{ title: "Order Fields / Offer Types" }] }),
  component: OfferTypesPage,
});

type Category = { id: string; name: string; slug: string | null; status: string };
type Product = {
  id: string;
  name: string;
  slug: string | null;
  category_id: string | null;
  category_key: string | null;
  input_label: string | null;
  input_placeholder: string | null;
  input_fields: unknown;
};

// BUG-4/5: স্থিতিশীল পরিচয় — id না থাকলে slug, তাও না থাকলে নাম।
// সিড ক্যাটাগরিতে id নেই বলে value={c.id} অপশনের টেক্সটে পড়ে যেত আর
// প্রোডাক্ট ফিল্টার কিছু মেলাতে পারত না।
const catKey = (c: Category) => (c.slug ?? "").trim() || c.id || c.name;
const prodKey = (p: Product) => p.id || (p.slug ?? "").trim() || p.name;

const blankField = (): ProductField => ({
  key: "",
  label: "",
  type: "text",
  placeholder: "",
  required: true,
  options: [],
  help: "",
});

function OfferTypesPage() {
  const [cats, setCats] = useState<Category[]>([]);
  const [prods, setProds] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [catId, setCatId] = useState("");
  const [prodId, setProdId] = useState("");
  const [fields, setFields] = useState<ProductField[]>([]);
  const [inputLabel, setInputLabel] = useState("");
  const [inputPlaceholder, setInputPlaceholder] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = async () => {
    setLoading(true);
    const [{ data: c }, { data: p }] = await Promise.all([
      supabase.from("categories").select("id,name,slug,status").order("sort_order"),
      supabase
        .from("products")
        .select("id,name,slug,category_id,category_key,input_label,input_placeholder,input_fields")
        .order("name"),
    ]);
    setCats((c ?? []) as Category[]);
    setProds((p ?? []) as Product[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["products", "categories"], load);

  const catProducts = useMemo(() => {
    if (!catId) return [];
    // BUG-4: select-এর value এখন slug (catKey) — id দিয়ে নয়, slug
    // দিয়েই ক্যাটাগরি খুঁজতে হবে; সাথে পুরনো id-ভ্যালুরও fallback।
    const cat = cats.find((c) => catKey(c) === catId || c.id === catId);
    const key = (cat?.slug || cat?.name || "").trim().toLowerCase();
    return prods.filter(
      (p) =>
        p.category_id === catId ||
        (cat?.id != null && p.category_id === cat.id) ||
        (key &&
          ((p.category_key ?? "").trim().toLowerCase() === key ||
            (p.category_id ?? "").trim().toLowerCase() === key)),
    );
  }, [catId, cats, prods]);

  const selected = prods.find((p) => prodKey(p) === prodId) ?? null;

  useEffect(() => {
    if (!selected) {
      setFields([]);
      setInputLabel("");
      setInputPlaceholder("");
      setDirty(false);
      return;
    }
    setFields(normalizeProductFields(selected.input_fields));
    setInputLabel(selected.input_label ?? "");
    setInputPlaceholder(selected.input_placeholder ?? "");
    setDirty(false);
  }, [prodId, selected?.input_fields]);

  const patchField = (i: number, patch: Partial<ProductField>) => {
    setFields((prev) => prev.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
    setDirty(true);
  };
  const move = (i: number, dir: -1 | 1) => {
    setFields((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };
  const remove = (i: number) => {
    setFields((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  };
  const add = () => {
    setFields((prev) => [...prev, blankField()]);
    setDirty(true);
  };

  const save = async () => {
    if (!selected) return;
    // id-হীন রো (লোকাল সিড) আপডেট করা যাবে না — eq(id, undefined)
    // এখন কিছু মেলায় না, তাই সৎভাবে থামো।
    if (!selected.id) {
      toast.error("এই প্রোডাক্টের id নেই — সেভ করা যাবে না।");
      return;
    }
    const cleaned = fields
      .filter((f) => f.label.trim())
      .map((f, i) => ({
        key: slugifyKey(f.key?.trim() || f.label || `field_${i + 1}`),
        label: f.label.trim(),
        type: FIELD_TYPES.includes(f.type) ? f.type : "text",
        placeholder: (f.placeholder ?? "").trim() || null,
        required: f.required !== false,
        options: Array.isArray(f.options) ? f.options.filter(Boolean) : [],
        help: (f.help ?? "").trim() || null,
      }));
    setSaving(true);
    const { error } = await supabase
      .from("products")
      .update({
        input_fields: cleaned,
        input_label: inputLabel.trim() || null,
        input_placeholder: inputPlaceholder.trim() || null,
      })
      .eq("id", selected.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("সেভ হয়েছে।");
    setDirty(false);
    load();
  };

  return (
    <>
      <PageHeader
        bn="Order Field Manager"
        en="Order Field Manager"
        description="Pick a category, choose a product, then define exactly which details customers must enter when ordering."
        actions={
          <GhostButton onClick={load}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </GhostButton>
        }
      />

      <GlassCard bn="Step 1 — Category & Product" en="Step 1 — Category & Product">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Category
            </span>
            <select
              value={catId}
              onChange={(e) => {
                setCatId(e.target.value);
                setProdId("");
              }}
              className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
            >
              <option value="">Select a category…</option>
              {cats.map((c) => (
                <option key={catKey(c)} value={catKey(c)}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Product ({catProducts.length})
            </span>
            <select
              value={prodId}
              onChange={(e) => setProdId(e.target.value)}
              disabled={!catId}
              className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary disabled:opacity-50"
            >
              <option value="">{catId ? "Select a product…" : "Pick a category first"}</option>
              {catProducts.map((p) => (
                <option key={prodKey(p)} value={prodKey(p)}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </GlassCard>

      {!selected ? (
        <GlassCard>
          <div className="rounded-2xl border border-dashed p-8 text-center">
            <ListTree className="mx-auto h-8 w-8 text-muted-foreground" />
            <div className="mt-2 text-sm font-semibold">No product selected</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Choose a category and product above to manage its order form fields.
            </div>
          </div>
        </GlassCard>
      ) : (
        <GlassCard
          bn={`Step 2 — Fields for ${selected.name}`}
          en={`Step 2 — Fields for ${selected.name}`}
          actions={
            <div className="flex items-center gap-2">
              <GhostButton onClick={add}>
                <Plus className="h-3.5 w-3.5" /> Add field
              </GhostButton>
              <InkButton onClick={save} disabled={saving || !dirty}>
                <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : dirty ? "Save" : "Saved"}
              </InkButton>
            </div>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Fallback input label
              </span>
              <input
                value={inputLabel}
                onChange={(e) => {
                  setInputLabel(e.target.value);
                  setDirty(true);
                }}
                placeholder="Account / Link / ID"
                className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Fallback placeholder
              </span>
              <input
                value={inputPlaceholder}
                onChange={(e) => {
                  setInputPlaceholder(e.target.value);
                  setDirty(true);
                }}
                placeholder="Enter account, link or ID"
                className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
              />
            </label>
          </div>

          <div className="mt-4 space-y-3">
            {fields.length === 0 && (
              <div className="rounded-2xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                No custom fields yet — the single fallback input above will be shown to customers.
              </div>
            )}
            {fields.map((f, i) => (
              <div key={i} className="hairline rounded-2xl bg-white/70 p-4 dark:bg-white/5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Field {i + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => move(i, -1)}
                      className="grid h-8 w-8 place-items-center rounded-full bg-muted"
                      aria-label="Move field up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => move(i, 1)}
                      className="grid h-8 w-8 place-items-center rounded-full bg-muted"
                      aria-label="Move field down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => remove(i)}
                      className="grid h-8 w-8 place-items-center rounded-full bg-red-500/10 text-red-600"
                      aria-label="Delete field"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={f.label}
                    onChange={(e) => patchField(i, { label: e.target.value })}
                    placeholder="Label — e.g. Player ID"
                    className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
                  />
                  <input
                    value={f.key}
                    onChange={(e) => patchField(i, { key: e.target.value })}
                    placeholder="Key (auto from label)"
                    className="h-11 w-full rounded-xl border bg-background px-3 font-mono text-xs outline-none focus:border-primary"
                  />
                  <select
                    value={f.type}
                    onChange={(e) => patchField(i, { type: e.target.value as ProductField["type"] })}
                    className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
                  >
                    {FIELD_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    value={f.placeholder ?? ""}
                    onChange={(e) => patchField(i, { placeholder: e.target.value })}
                    placeholder="Placeholder"
                    className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
                  />
                  {f.type === "select" && (
                    <input
                      value={(f.options ?? []).join(", ")}
                      onChange={(e) =>
                        patchField(i, {
                          options: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Options, comma separated"
                      className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary sm:col-span-2"
                    />
                  )}
                  <input
                    value={f.help ?? ""}
                    onChange={(e) => patchField(i, { help: e.target.value })}
                    placeholder="Helper text (optional)"
                    className="h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary"
                  />
                  <label className="flex h-11 items-center gap-2 rounded-xl border bg-background px-3 text-sm">
                    <input
                      type="checkbox"
                      checked={f.required !== false}
                      onChange={(e) => patchField(i, { required: e.target.checked })}
                    />
                    Required
                  </label>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </>
  );
}
