import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type PaymentGateway = {
  id: string;
  name: string;
  type: string;
  fee: string;
  status: string;
  sort_order: number;
  logo_url?: string | null;
  account_value?: string | null;
  network?: string | null;
  instructions?: string | null;
};

export function usePaymentGateways() {
  const [gateways, setGateways] = useState<PaymentGateway[]>([]);
  const [loading, setLoading] = useState(true);
  // U3: the load error used to be swallowed (`if (!error) setGateways…`),
  // so a failed query looked exactly like "no payment methods". Callers
  // show `error` instead of the empty-state message when it is set.
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await supabase
      .from("payment_gateways")
      .select("id,name,type,fee,status,sort_order,logo_url,account_value,network,instructions")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      // M-13 — ৮s-এ ফেল: গেটওয়ে না পেলে "লোড হচ্ছে" নয়, এরর দেখায়।
      .abortSignal(AbortSignal.timeout(8000));
    if (loadError) {
      setError(loadError.message);
      setGateways([]);
    } else {
      setGateways((data ?? []) as PaymentGateway[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`payment-gateways-live-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "payment_gateways" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  return { gateways, loading, error, refetch: load };
}

export function gatewayTone(type?: string) {
  const t = String(type ?? "").toLowerCase();
  if (t.includes("crypto")) return "from-amber-500 to-neutral-900";
  if (t.includes("bank")) return "from-sky-500 to-blue-700";
  if (t.includes("mobile") || t.includes("stc") || t.includes("barq"))
    return "from-emerald-500 to-teal-700";
  return "from-orange-400 to-orange-600";
}

export function gatewayAccount(gateway?: PaymentGateway | null) {
  return gateway?.account_value?.trim() || gateway?.network?.trim() || "";
}
