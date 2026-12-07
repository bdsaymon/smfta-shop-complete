import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AdminResourcePage } from "@/components/dashboard/admin-resource-page";
import { DataTable, GlassCard, PageHeader, StatusPill } from "@/components/dashboard/ui";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/security")({ component: SecurityPage });
type LoginAttempt = { id: number; email: string | null; ip: string | null; device_id: string; ok: boolean; created_at: string };
function SecurityPage() {
  const { t } = useLang();
  const attempts = useQuery({ queryKey: ["admin-login-attempts"], staleTime: 20_000, queryFn: async () => {
    const { data, error } = await supabase.from("admin_login_attempts").select("id,email,ip,device_id,ok,created_at").order("created_at", { ascending: false }).range(0, 49);
    if (error) throw new Error(error.message);
    return (data ?? []) as LoginAttempt[];
  }});
  return <>
    <PageHeader bn="নিরাপত্তা কেন্দ্র" en="Security Center" description="লগইন প্রচেষ্টা ও ডিভাইস ব্লক পর্যবেক্ষণ করুন।" descriptionEn="Review sign-in attempts and manage device blocks." />
    <AdminResourcePage config={{ table: "device_bans", bn: "ব্যান করা ডিভাইস", en: "Banned Devices", searchKey: "device_id", fields: [
      { key: "device_id", label: "ডিভাইস আইডি / Device ID", required: true },
      { key: "banned_until", label: "ব্যানের মেয়াদ (ISO) / Banned until (ISO)", required: true },
      { key: "reason", label: "কারণ / Reason", type: "textarea" },
    ], columns: [{ key: "device_id", label: "ডিভাইস / Device" }, { key: "reason", label: "কারণ / Reason" }, { key: "banned_until", label: "মেয়াদ / Expires", type: "date" }, { key: "created_at", label: "তৈরি / Created", type: "date" }] }} />
    <GlassCard bn="সাম্প্রতিক লগইন প্রচেষ্টা" en="Recent login attempts">
      {attempts.error && <p role="alert" className="mb-3 text-sm text-destructive">{String(attempts.error.message)}</p>}
      {attempts.isLoading ? <DataTable<LoginAttempt> columns={[]} rows={[]} loading rowKey={(row) => String(row.id)} /> : <DataTable<LoginAttempt> rowKey={(row) => String(row.id)} rows={attempts.data ?? []} columns={[
        { key: "email", label: "ইমেইল / Email" }, { key: "ip", label: "আইপি / IP" },
        { key: "device_id", label: "ডিভাইস / Device", hideOnMobile: true },
        { key: "ok", label: "ফলাফল / Result", render: (row) => <StatusPill status={row.ok ? "complete" : "failed"} /> },
        { key: "created_at", label: "সময় / Time", render: (row) => <span className="text-xs">{new Date(row.created_at).toLocaleString()}</span> },
      ]} />}
      {!attempts.isLoading && !attempts.data?.length && !attempts.error && <p className="mt-3 text-center text-sm text-muted-foreground">{t("এখনো কোনো লগইন প্রচেষ্টা নেই", "No login attempts recorded")}</p>}
    </GlassCard>
  </>;
}
