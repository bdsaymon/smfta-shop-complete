import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { PageHeader, GlassCard } from "@/components/dashboard/ui";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/lang";
import { useAuth } from "@/lib/auth";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/activity")({
  head: () => ({ meta: [{ title: "Activity Log" }] }),
  component: ActivityPage,
});

type Row = {
  id: string;
  user_id: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  meta: unknown;
  created_at: string;
};

function ActivityPage() {
  const { t } = useLang();
  const { isStaff } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("activity_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    const list = (data ?? []) as Row[];
    setRows(list);
    const uids = [...new Set(list.map((r) => r.user_id).filter(Boolean) as string[])];
    if (uids.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id,name,email")
        .in("id", uids);
      const map: Record<string, string> = {};
      for (const p of (profs ?? []) as {
        id: string;
        name: string | null;
        email: string | null;
      }[]) {
        map[p.id] = p.name || p.email || p.id.slice(0, 8);
      }
      setNames(map);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (isStaff) load();
    else setLoading(false);
  }, [isStaff]);
  useAdminRealtime(isStaff ? ["activity_log"] : [], load);

  if (!isStaff) {
    return (
      <>
        <PageHeader bn="অ্যাকটিভিটি লগ" en="Activity Log" />
        <GlassCard bn="প্রবেশ নিষেধ" en="Access denied">
          <div className="flex items-center gap-3 p-4 text-[13px]">
            <ShieldAlert className="h-5 w-5 text-red-500" />
            {t("শুধু admin/moderator দেখতে পারবে।", "Only admin/moderator can view this.")}
          </div>
        </GlassCard>
      </>
    );
  }

  const filtered = rows.filter((r) => {
    if (!filter) return true;
    const f = filter.toLowerCase();
    return (
      r.action.toLowerCase().includes(f) ||
      (r.entity ?? "").toLowerCase().includes(f) ||
      (names[r.user_id ?? ""] ?? "").toLowerCase().includes(f)
    );
  });

  return (
    <>
      <PageHeader
        bn="অ্যাকটিভিটি লগ"
        en="Activity Log"
        description={t("সাম্প্রতিক ২০০টি ইভেন্ট।", "Recent 200 events.")}
      />
      <GlassCard
        bn="সব ইভেন্ট"
        en="All events"
        actions={
          <div className="flex items-center gap-2">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("ফিল্টার…", "Filter…")}
              className="hairline rounded-full bg-white/80 px-3 py-1.5 text-[12px] outline-none dark:bg-white/10"
            />
            <button
              onClick={load}
              className="hairline grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted dark:bg-white/10"
              aria-label="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 font-semibold">{t("সময়", "When")}</th>
                <th className="px-3 py-2 font-semibold">{t("ব্যবহারকারী", "User")}</th>
                <th className="px-3 py-2 font-semibold">{t("অ্যাকশন", "Action")}</th>
                <th className="hidden px-3 py-2 font-semibold md:table-cell">
                  {t("এন্টিটি", "Entity")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-t border-white/60 dark:border-white/10">
                  <td className="whitespace-nowrap px-3 py-2 text-[11px] text-muted-foreground">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-[12px]">
                    {names[r.user_id ?? ""] ??
                      (r.user_id ? r.user_id.slice(0, 8) : t("সিস্টেম", "system"))}
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2 py-0.5 font-mono text-[11px] dark:bg-white/10">
                      {r.action}
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 text-[11px] text-muted-foreground md:table-cell">
                    {r.entity ?? "—"} {r.entity_id ? `· ${r.entity_id.slice(0, 8)}` : ""}
                  </td>
                </tr>
              ))}
              {!filtered.length && !loading && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-[12px] text-muted-foreground"
                  >
                    {t("কোনো ইভেন্ট নেই।", "No events yet.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </>
  );
}
