import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, RefreshCw, Ban, CheckCircle2, UserPlus } from "lucide-react";
import { PageHeader, GlassCard, StatCard, DataTable, StatusPill, GhostButton, downloadCsv, type CrudField } from "@/components/dashboard/ui";
import { AButton, AField, AInput, AModal, ASelect } from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { createAdminUser } from "@/lib/admin-users.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "ব্যবহারকারী / Users" }] }),
  component: UsersPage,
});

type U = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  balance: number;
  banned: boolean;
  created_at: string;
};

type NewRole = "customer" | "admin" | "viewer";

function UsersPage() {
  const [rows, setRows] = useState<U[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // A2 — ইউজার যোগ করার ফর্ম
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<NewRole>("customer");
  const [creating, setCreating] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    const { data, error } = await supabase
      .from("profiles")
      .select("id,name,email,phone,balance,banned,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) setLoadError(error.message);
    setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["profiles"], load);

  const toggleBan = async (u: U) => {
    const { error } = await supabase.from("profiles").update({ banned: !u.banned }).eq("id", u.id);
    if (error) toast.error(error.message);
    else load();
  };
  const adjustBalance = async (u: U) => {
    const v = prompt(`New balance for ${u.name || u.email}?`, String(u.balance));
    if (v === null) return;
    const n = Number(v);
    if (!Number.isFinite(n)) { toast.error("Invalid number"); return; }
    const { error } = await supabase.from("profiles").update({ balance: n }).eq("id", u.id);
    if (error) toast.error(error.message);
    else load();
  };

  // DataTable edit dialog: banned is a real Switch (CrudField type
  // "switch" renders ASwitch-style Toggle in CrudDialog).
  const editUser = async (row: U, v: Record<string, string>) => {
    const patch: { name?: string; balance?: number; banned?: boolean } = {};
    if (v.name?.trim()) patch.name = v.name.trim();
    if (v.balance !== "" && v.balance != null && Number.isFinite(Number(v.balance)))
      patch.balance = Number(v.balance);
    patch.banned = v.banned === "true" || v.banned === "1";
    const { error } = await supabase.from("profiles").update(patch).eq("id", row.id);
    if (error) toast.error(error.message);
    else {
      toast.success("ইউজার আপডেট হয়েছে।");
      load();
    }
  };

  const editFields: CrudField[] = [
    { key: "name", label: "নাম / Name", required: true },
    { key: "balance", label: "ব্যালেন্স / Balance", type: "number" },
    {
      key: "banned",
      label: "নিষিদ্ধ / Banned",
      type: "switch",
      hint: "চালু করলে ইউজার নিষিদ্ধ হবে, বন্ধ করলে আবার সক্রিয় হবে।",
    },
  ];

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const email = newEmail.trim().toLowerCase();
    if (!name) return toast.error("নাম লিখুন।");
    if (!email.includes("@")) return toast.error("সঠিক ইমেইল লিখুন।");
    if (newPassword.length < 6) return toast.error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।");
    setCreating(true);
    try {
      // সার্ভার ফাংশন: service-role Auth Admin API দিয়ে ইউজার বানায়,
      // profile লেখে, role admin হলে admin_access রো-ও লেখে।
      await createAdminUser({ data: { name, email, password: newPassword, role: newRole } });
      toast.success("ইউজার তৈরি হয়েছে।");
    } catch (err) {
      // v9 — লোকাল মোড নেই: সার্ভার ফাংশন ফেল করলে সরাসরি এরর দেখায়,
      // ক্লায়েন্ট দিয়ে ইউজার বানানোর ফলব্যাক শাখা তুলে দেওয়া হয়েছে।
      toast.error(err instanceof Error ? err.message : "ইউজার তৈরি করা যায়নি।");
      setCreating(false);
      return;
    }
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewRole("customer");
    setCreating(false);
    setAddOpen(false);
    await load();
  };

  const filtered = search
    ? rows.filter(
        (r) =>
          (r.name || "").toLowerCase().includes(search.toLowerCase()) ||
          (r.email || "").toLowerCase().includes(search.toLowerCase()),
      )
    : rows;

  return (
    <>
      <PageHeader
        bn="ব্যবহারকারী"
        en="Users"
        actions={
          <>
            <AButton variant="primary" onClick={() => setAddOpen(true)}>
              <UserPlus className="h-4 w-4" /> ইউজার যোগ করুন
            </AButton>
            <AButton
              variant="ghost"
              onClick={load}
              className="h-10 w-10 !px-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </AButton>
          </>
        }
      />
      <section className="admin-stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard tint="kpi-lavender" bn="মোট" en="Total" value={String(rows.length)} />
        <StatCard
          tint="kpi-mint"
          bn="সক্রিয়"
          en="Active"
          value={String(rows.filter((r) => !r.banned).length)}
        />
        <StatCard
          tint="kpi-peach"
          bn="নিষিদ্ধ"
          en="Banned"
          value={String(rows.filter((r) => r.banned).length)}
        />
        <StatCard
          tint="kpi-sky"
          bn="মোট ব্যালেন্স"
          en="Total Balance"
          value={`৳ ${rows.reduce((s, r) => s + Number(r.balance || 0), 0).toFixed(0)}`}
        />
      </section>

      {/* Add User — AModal, 2-column grid (the old 5-column inline grid
          overflowed at 1280px). Role is an ASelect. */}
      <AModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="নতুন ইউজার যোগ করুন"
        description="অ্যাডমিন রোল দিলে admin_access-এও রো লেখা হয় — নইলে সে অ্যাডমিন লগইন করতে পারবে না।"
        wide
      >
        <form onSubmit={createUser} className="grid gap-3 sm:grid-cols-2">
          <AField label="নাম" required>
            <AInput
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="নাম"
              maxLength={80}
            />
          </AField>
          <AField label="ইমেইল" required>
            <AInput
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="ইমেইল"
              type="email"
              maxLength={320}
            />
          </AField>
          <AField label="পাসওয়ার্ড" required hint="কমপক্ষে ৬ অক্ষর">
            <AInput
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
              type="password"
            />
          </AField>
          <AField label="রোল" required>
            <ASelect
              value={newRole}
              onChange={(v) => setNewRole(v as NewRole)}
              options={[
                { value: "customer", label: "গ্রাহক" },
                { value: "admin", label: "অ্যাডমিন" },
                { value: "viewer", label: "ভিউয়ার" },
              ]}
            />
          </AField>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <AButton variant="ghost" onClick={() => setAddOpen(false)}>
              বাতিল
            </AButton>
            <AButton type="submit" variant="primary" disabled={creating}>
              <UserPlus className="h-4 w-4" />
              {creating ? "তৈরি হচ্ছে…" : "ইউজার যোগ করুন"}
            </AButton>
          </div>
        </form>
      </AModal>

      <GlassCard
        bn="সব ব্যবহারকারী"
        en="All Users"
        actions={
          <GhostButton
            disabled={!filtered.length}
            onClick={() =>
              downloadCsv(
                filtered.map((r) => ({
                  name: r.name ?? "",
                  email: r.email ?? "",
                  phone: r.phone ?? "",
                  balance: r.balance,
                  banned: r.banned ? "yes" : "no",
                  created_at: r.created_at,
                })),
                "users.csv",
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV এক্সপোর্ট
          </GhostButton>
        }
      >
        {loadError && (
          <div className="mb-3 rounded-2xl bg-red-50 p-2.5 text-[12px] text-red-700">
            ইউজার তালিকা লোড করা যায়নি: {loadError}
          </div>
        )}
        <AInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="নাম/ইমেইল খুঁজুন…"
          className="mb-4"
        />
        <DataTable<U>
          rowKey={(r) => r.id}
          editFields={editFields}
          onEdit={editUser}
          columns={[
            {
              key: "name",
              label: "নাম",
              render: (r) => <span className="font-semibold">{r.name || "—"}</span>,
            },
            { key: "email", label: "ইমেইল", hideOnMobile: true, render: (r) => r.email },
            { key: "phone", label: "ফোন", hideOnMobile: true, render: (r) => r.phone || "—" },
            {
              key: "balance",
              label: "ব্যালেন্স",
              render: (r) => (
                <button onClick={() => adjustBalance(r)} className="font-mono text-xs underline">
                  ৳ {Number(r.balance || 0).toFixed(2)}
                </button>
              ),
            },
            {
              key: "status",
              label: "স্ট্যাটাস",
              render: (r) => <StatusPill status={r.banned ? "নিষিদ্ধ" : "সক্রিয়"} />,
            },
            {
              key: "action",
              label: "",
              render: (r) => (
                <button
                  onClick={() => toggleBan(r)}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${r.banned ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}
                >
                  {r.banned ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Unban
                    </>
                  ) : (
                    <>
                      <Ban className="h-3 w-3" />
                      Ban
                    </>
                  )}
                </button>
              ),
            },
          ]}
          rows={filtered}
        />
      </GlassCard>
    </>
  );
}
