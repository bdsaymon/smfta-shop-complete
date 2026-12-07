import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  PageHeader,
  GlassCard,
  FieldRow,
  TextInput,
  Toggle,
  InkButton,
} from "@/components/dashboard/ui";
import { Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { syncGatewayToMethod } from "@/lib/payment-method-sync";

export const Route = createFileRoute("/admin/crypto")({
  head: () => ({ meta: [{ title: "ক্রিপ্টো সেটআপ / Crypto Setup" }] }),
  component: CryptoPage,
});

function ConfigBlock({
  bn,
  en,
  brand,
  values,
  set,
}: {
  bn: string;
  en: string;
  brand: string;
  values: Record<string, any>;
  set: (k: string, v: any) => void;
}) {
  const p = `crypto_${brand.toLowerCase()}_`;
  return (
    <GlassCard
      bn={bn}
      en={en}
      actions={<Toggle checked={!!values[`${p}enabled`]} onChange={(v) => set(`${p}enabled`, v)} />}
    >
      <FieldRow bn="ওয়ালেট অ্যাড্রেস" en="Wallet Address">
        <TextInput
          value={values[`${p}address`] || ""}
          onChange={(e) => set(`${p}address`, e.target.value)}
          placeholder={`${brand} address…`}
        />
      </FieldRow>
      <FieldRow bn="নেটওয়ার্ক" en="Network">
        <TextInput
          value={values[`${p}network`] || ""}
          onChange={(e) => set(`${p}network`, e.target.value)}
          placeholder="TRC20 / BEP20"
        />
      </FieldRow>
      <FieldRow bn="ন্যূনতম পরিমাণ" en="Min Amount">
        <TextInput
          type="number"
          value={values[`${p}min_amount`] ?? ""}
          onChange={(e) => set(`${p}min_amount`, e.target.value)}
        />
      </FieldRow>
      <FieldRow bn="নির্দেশনা" en="Instructions">
        <TextInput
          value={values[`${p}instructions`] || ""}
          onChange={(e) => set(`${p}instructions`, e.target.value)}
          placeholder="Payment memo/note (optional)"
        />
      </FieldRow>
    </GlassCard>
  );
}

function CryptoPage() {
  const brands = ["usdt", "binance", "bybit"];
  const fields = ["enabled", "address", "network", "min_amount", "instructions"];
  const keys = brands.flatMap((b) => fields.map((f) => `crypto_${b}_${f}`));
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const load = async () => {
    const { data } = await supabase.from("app_config").select("key,value").in("key", keys);
    const next: Record<string, any> = {};
    for (const r of data ?? [])
      next[r.key] =
        typeof r.value === "object" && r.value && "value" in r.value ? r.value.value : r.value;
    setValues(next);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["app_config"], load);
  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from("app_config").upsert(
      keys.map((key) => ({ key, value: { value: values[key] ?? null }, is_public: true })),
      { onConflict: "key" },
    );
    if (!error) {
      let syncFailed = false;
      for (let i = 0; i < brands.length; i += 1) {
        const brand = brands[i];
        const title = brand === "usdt" ? "USDT" : brand.charAt(0).toUpperCase() + brand.slice(1);
        const p = `crypto_${brand}_`;
        const payload = {
          name: `${title} Crypto`,
          type: "crypto",
          fee: "0%",
          status: values[`${p}enabled`] ? "active" : "inactive",
          sort_order: 40 + i,
          account_value: values[`${p}address`] || null,
          network: values[`${p}network`] || null,
          instructions:
            values[`${p}instructions`] ||
            `Send ${title} crypto payment, then submit transaction hash.`,
        };
        const { data: existing } = await supabase
          .from("payment_gateways")
          .select("id")
          .eq("name", payload.name)
          .maybeSingle();
        if (existing?.id)
          await supabase.from("payment_gateways").update(payload).eq("id", existing.id);
        else await supabase.from("payment_gateways").insert(payload);
        // v9.2 — reverse sync: a matching Add Money method (same name)
        // gets the new wallet address too; no match creates no method.
        // Sync failure never fails the save — warn only.
        try {
          await syncGatewayToMethod(supabase, {
            name: payload.name,
            account_value: payload.account_value,
            type: payload.type,
            instructions: payload.instructions,
            status: payload.status,
          });
        } catch (syncError: any) {
          syncFailed = true;
          console.error("[crypto] payment_methods sync failed:", syncError);
        }
      }
      if (syncFailed) {
        toast.warning("ক্রিপ্টো সেভ হয়েছে, কিন্তু Add Money-র মেথড সিঙ্ক হয়নি — সেখান থেকে ঠিকানাটি মিলিয়ে নিন।");
      }
    }
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Saved ✓");
  };
  return (
    <>
      <PageHeader
        bn="ক্রিপ্টো সেটআপ"
        en="Crypto Setup"
        description="USDT, Binance ও Bybit কনফিগার করুন।"
        actions={
          <InkButton onClick={save}>
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "সেভ / Save All"}
          </InkButton>
        }
      />
      <ConfigBlock bn="USDT কনফিগ" en="USDT Configuration" brand="USDT" values={values} set={set} />
      <ConfigBlock
        bn="Binance কনফিগ"
        en="Binance Configuration"
        brand="Binance"
        values={values}
        set={set}
      />
      <ConfigBlock
        bn="Bybit কনফিগ"
        en="Bybit Configuration"
        brand="Bybit"
        values={values}
        set={set}
      />
    </>
  );
}
