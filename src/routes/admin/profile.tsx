import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Save, CheckCircle2, LogOut } from "lucide-react";
import { PageHeader, GlassCard } from "@/components/dashboard/ui";
import { useAuth, logActivity } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/profile")({
  head: () => ({ meta: [{ title: "Profile" }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { t } = useLang();
  const { profile, user, roles, refresh, signOut } = useAuth();
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.name ?? "");
    setAvatarUrl(profile?.avatar_url ?? "");
  }, [profile]);

  const save = async () => {
    if (!user) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ name, avatar_url: avatarUrl })
        .eq("id", user.id);
      if (error) throw error;
      await logActivity("update_profile", "profiles", user.id, { name });
      await refresh();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        bn="প্রোফাইল"
        en="Profile"
        description={t("আপনার তথ্য আপডেট করুন।", "Update your account details.")}
      />
      <GlassCard bn="অ্যাকাউন্ট" en="Account">
        <div className="grid gap-4 p-1 md:grid-cols-[auto,1fr]">
          <div className="flex flex-col items-center gap-2">
            <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-accent to-lavender text-3xl font-bold text-white shadow-ink">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                (name || user?.email || "?").slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-1">
              {roles.map((r) => (
                <span
                  key={r}
                  className="rounded-full bg-ink/90 px-2 py-0.5 text-[10px] font-bold uppercase text-white"
                >
                  {r}
                </span>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <Field label={t("নাম", "Name")}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="hairline w-full rounded-2xl bg-white/80 px-3 py-2 text-[13px] outline-none dark:bg-white/10"
              />
            </Field>
            <Field label={t("ইমেইল", "Email")}>
              <input
                value={user?.email ?? ""}
                disabled
                className="hairline w-full rounded-2xl bg-white/60 px-3 py-2 text-[13px] text-muted-foreground outline-none dark:bg-white/5"
              />
            </Field>
            <Field label={t("অবতার URL", "Avatar URL")}>
              <input
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="hairline w-full rounded-2xl bg-white/80 px-3 py-2 text-[13px] outline-none dark:bg-white/10"
              />
            </Field>

            {err && (
              <div className="rounded-2xl bg-red-50 p-2.5 text-[12px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
                {err}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={save}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-ink px-4 py-2 text-[12px] font-semibold text-white shadow-ink disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> {t("সেভ করুন", "Save")}
              </button>
              {saved && (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-500">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t("সংরক্ষিত", "Saved")}
                </span>
              )}
              <button
                onClick={signOut}
                className="hairline inline-flex items-center gap-1.5 rounded-2xl bg-white/70 px-4 py-2 text-[12px] font-semibold text-red-500 dark:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5" /> {t("লগআউট", "Sign out")}
              </button>
            </div>
          </div>
        </div>
      </GlassCard>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
