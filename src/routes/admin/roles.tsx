import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, ShieldCheck, ShieldAlert } from "lucide-react";
import { PageHeader, GlassCard, StatCard } from "@/components/dashboard/ui";
import { ABadge, ASelect, ASwitch } from "@/components/admin/controls";
import { useLang } from "@/lib/lang";
import { useAuth, logActivity, type AppRole } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { setAdminRole } from "@/lib/admin-users.functions";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/roles")({
  head: () => ({ meta: [{ title: "Roles & Permissions" }] }),
  component: RolesPage,
});

type Profile = { id: string; name: string | null; email: string | null; avatar_url: string | null };
type UserRoleRow = { id: string; user_id: string; role: AppRole };

const ALL_ROLES: AppRole[] = ["admin", "moderator", "viewer"];

const ROLE_HINTS: Record<AppRole, string> = {
  admin: "পূর্ণ নিয়ন্ত্রণ",
  moderator: "কন্টেন্ট ব্যবস্থাপনা",
  viewer: "শুধু দেখা",
};

const ROLE_TONE: Record<AppRole, "primary" | "info" | "neutral"> = {
  admin: "primary",
  moderator: "info",
  viewer: "neutral",
};

function RolesPage() {
  const { t, lang } = useLang();
  const { isAdmin, user: me } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [roles, setRoles] = useState<UserRoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<"all" | AppRole>("all");

  const load = async () => {
    setLoading(true);
    setErr(null);
    const [{ data: p, error: pe }, { data: r, error: re }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id,name,email,avatar_url")
        .order("created_at", { ascending: false }),
      supabase.from("user_roles").select("id,user_id,role"),
    ]);
    if (pe) setErr(pe.message);
    if (re) setErr(re.message);
    setProfiles((p ?? []) as Profile[]);
    setRoles((r ?? []) as UserRoleRow[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["profiles", "user_roles"], load);

  const rolesByUser = useMemo(() => {
    const m: Record<string, AppRole[]> = {};
    for (const r of roles) (m[r.user_id] ??= []).push(r.role);
    return m;
  }, [roles]);

  const counts = useMemo(() => {
    const c: Record<AppRole, number> = { admin: 0, moderator: 0, viewer: 0 };
    for (const r of roles) c[r.role]++;
    return c;
  }, [roles]);

  const filteredProfiles = useMemo(
    () =>
      roleFilter === "all"
        ? profiles
        : profiles.filter((p) => (rolesByUser[p.id] ?? []).includes(roleFilter)),
    [profiles, rolesByUser, roleFilter],
  );

  // S4 — "admin" রোলের আসল সংজ্ঞা admin_access। তাই admin দিলে শুধু
  // user_roles লিখলেই হবে না (তাহলে সে লগইনে "not authorized" খেতো) —
  // সার্ভার ফাংশন admin_access-এ রো লিখে, তারপর user_roles লেখে।
  // moderator/viewer আগের মতো সরাসরি user_roles দিয়ে বদলায়।
  const grant = async (userId: string, email: string, role: AppRole) => {
    setBusy(`${userId}:${role}`);
    setErr(null);
    if (role === "admin") {
      try {
        await setAdminRole({ data: { userId, email, grant: true } });
        await logActivity("grant_role", "user_roles", userId, { role });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "অ্যাডমিন রোল দেওয়া যায়নি।");
      }
    } else {
      const { error } = await supabase.from("user_roles").insert({ user_id: userId, role });
      if (error) setErr(error.message);
      else await logActivity("grant_role", "user_roles", userId, { role });
    }
    setBusy(null);
    await load();
  };

  const revoke = async (rowId: string, userId: string, email: string, role: AppRole) => {
    setBusy(`${userId}:${role}`);
    setErr(null);
    if (role === "admin") {
      // admin নিলে admin_access-এর রো-ও মুছতে হয় — নইলে সে অ্যাডমিনই
      // থেকে যেতো, শুধু user_roles থেকে নাম মুছতো।
      try {
        await setAdminRole({ data: { userId, email, grant: false } });
        await logActivity("revoke_role", "user_roles", userId, { role });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "অ্যাডমিন রোল নেওয়া যায়নি।");
      }
    } else {
      const { error } = await supabase.from("user_roles").delete().eq("id", rowId);
      if (error) setErr(error.message);
      else await logActivity("revoke_role", "user_roles", userId, { role });
    }
    setBusy(null);
    await load();
  };

  if (!isAdmin) {
    return (
      <>
        <PageHeader bn="রোল ও পারমিশন" en="Roles & Permissions" />
        <GlassCard bn="প্রবেশ নিষেধ" en="Access denied">
          <div className="flex items-center gap-3 p-4 text-[13px]">
            <ShieldAlert className="h-5 w-5 text-red-500" />
            {t(
              "শুধু admin রোল থাকা ব্যবহারকারী এই পেজ পরিচালনা করতে পারবে।",
              "Only users with the admin role can manage this page.",
            )}
          </div>
        </GlassCard>
      </>
    );
  }

  return (
    <>
      <PageHeader
        bn="রোল ও পারমিশন"
        en="Roles & Permissions"
        description="কে কী করতে পারবে তা নিয়ন্ত্রণ করুন।"
        descriptionEn="Control who can do what across your admin panel."
      />

      <section className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <StatCard
          tint="kpi-lavender"
          bn="মোট ব্যবহারকারী"
          en="Total Users"
          value={String(profiles.length)}
        />
        <StatCard tint="kpi-mint" bn="অ্যাডমিন" en="Admins" value={String(counts.admin)} />
        <StatCard tint="kpi-sky" bn="মডারেটর" en="Moderators" value={String(counts.moderator)} />
        <StatCard tint="kpi-peach" bn="ভিউয়ার" en="Viewers" value={String(counts.viewer)} />
      </section>

      <GlassCard
        bn="সমস্ত ব্যবহারকারী ও রোল"
        en="All Users & Roles"
        actions={
          <button
            onClick={load}
            className="hairline grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted dark:bg-white/10"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      >
        {err && (
          <div className="mb-3 rounded-2xl bg-red-50 p-2.5 text-[12px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {err}
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("রোল দিয়ে ফিল্টার", "Filter by role")}
          </span>
          <div className="w-48">
            <ASelect
              value={roleFilter}
              onChange={(v) => setRoleFilter(v as "all" | AppRole)}
              options={[
                { value: "all", label: t("সব ব্যবহারকারী", "All users") },
                { value: "admin", label: "admin", hint: ROLE_HINTS.admin },
                { value: "moderator", label: "moderator", hint: ROLE_HINTS.moderator },
                { value: "viewer", label: "viewer", hint: ROLE_HINTS.viewer },
              ]}
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 font-semibold">{t("ব্যবহারকারী", "User")}</th>
                <th className="hidden px-3 py-2 font-semibold md:table-cell">
                  {t("ইমেইল", "Email")}
                </th>
                <th className="px-3 py-2 font-semibold">{t("বর্তমান রোল", "Current Roles")}</th>
                <th className="px-3 py-2 text-right font-semibold">{t("অ্যাকশন", "Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProfiles.map((p) => {
                const userRoles = rolesByUser[p.id] ?? [];
                const isMe = p.id === me?.id;
                return (
                  <tr
                    key={p.id}
                    className="border-t border-border align-top"
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[#ED1C24]/10 text-[11px] font-bold text-[#ED1C24] dark:bg-[#ED1C24]/15 dark:text-red-300">
                          {p.avatar_url ? (
                            <img src={p.avatar_url} alt="" className="h-full w-full object-cover" />
                          ) : (
                            (p.name || p.email || "?").slice(0, 1).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">
                            {p.name || t("নামহীন", "No name")}{" "}
                            {isMe && (
                              <span className="ml-1 text-[10px] text-muted-foreground">
                                ({t("আপনি", "you")})
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10px] text-muted-foreground md:hidden">
                            {p.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-3 py-2.5 text-[12px] text-muted-foreground md:table-cell">
                      {p.email}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {userRoles.length === 0 && (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                        {roles
                          .filter((r) => r.user_id === p.id)
                          .map((r) => (
                            <ABadge key={r.id} tone={ROLE_TONE[r.role]} dot>
                              {r.role}
                            </ABadge>
                          ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {/* One Switch per permission, label + hint. On = grant,
                          off = revoke. admin grant/revoke still go through
                          setAdminRole (admin_access) — logic untouched. */}
                      <div className="flex min-w-[190px] flex-col gap-2.5">
                        {ALL_ROLES.map((role) => {
                          const has = userRoles.includes(role);
                          const row = roles.find(
                            (r) => r.user_id === p.id && r.role === role,
                          );
                          return (
                            <ASwitch
                              key={role}
                              checked={has}
                              label={role}
                              hint={ROLE_HINTS[role]}
                              disabled={
                                busy === `${p.id}:${role}` || (isMe && role === "admin" && has)
                              }
                              onChange={(v) => {
                                if (v) grant(p.id, p.email ?? "", role);
                                else if (row) revoke(row.id, p.id, p.email ?? "", role);
                              }}
                            />
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!filteredProfiles.length && !loading && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-[12px] text-muted-foreground"
                  >
                    {t("কোনো ব্যবহারকারী নেই।", "No users yet.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <GlassCard bn="রোল বিবরণ" en="Role Descriptions">
        <div className="grid gap-3 p-1 md:grid-cols-3">
          {[
            {
              role: "admin" as const,
              bn: "সম্পূর্ণ নিয়ন্ত্রণ — সব কিছু তৈরি/সম্পাদনা/মুছুন এবং রোল ব্যবস্থাপনা। admin দিলে admin_access-এও রো লেখা হয়।",
              en: "Full control — create/edit/delete everything and manage roles. Granting admin also writes an admin_access row.",
            },
            {
              role: "moderator" as const,
              bn: "কন্টেন্ট ব্যবস্থাপনা — product, offer, category তৈরি/সম্পাদনা করতে পারে।",
              en: "Content management — can create/edit products, offers, categories.",
            },
            { role: "viewer" as const, bn: "শুধু-দেখা অ্যাক্সেস।", en: "Read-only access." },
          ].map((r) => (
            <div key={r.role} className="rounded-xl border border-border bg-card p-3">
              <div className="mb-1 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#ED1C24] dark:text-red-300" />
                <span className="text-[13px] font-bold uppercase">{r.role}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {lang === "bn" ? r.bn : r.en}
              </p>
            </div>
          ))}
        </div>
      </GlassCard>
    </>
  );
}
