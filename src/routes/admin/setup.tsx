import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ShieldCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/site/Logo";
import { supabaseConfigError } from "@/integrations/supabase/client";
import { getAdminSetupStatus, createFirstAdmin } from "@/lib/admin-setup.functions";
import { toast } from "sonner";

// First-run admin setup — /admin/setup।
//
// এই পেজ শুধু তখনই কাজ করে যখন admin_access-এ কেউ নেই। অ্যাডমিন তৈরি
// হয়ে গেলে পেজটি /auth-এ পাঠিয়ে দেয়; সার্ভার ফাংশনও তখন আর অ্যাডমিন
// বানাতে দেয় না (admin-setup.functions.ts দেখো)। অ্যাডমিন লেআউটের
// গেট (admin/route.tsx) এই পাথটিকে ছাড় দেয় — নইলে সেটআপ পেজেই
// ঢোকা যেত না। বিকল্প পথ: scripts/seed-users.ts (env var থেকে পাসওয়ার্ড)।
export const Route = createFileRoute("/admin/setup")({
  head: () => ({
    meta: [
      { title: "প্রথম অ্যাডমিন সেটআপ — MSFTA SHOP" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminSetupPage,
});

function AdminSetupPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [name, setName] = useState("Admin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // BUG-10: স্ট্যাটাস চেক ফেল করলে "এখনো কোনো অ্যাডমিন নেই" দাবি
  // করা যাবে না — চেকটাই হয়নি, অ্যাডমিন আছে কি না জানা যায়নি।
  const [statusUnknown, setStatusUnknown] = useState(false);

  useEffect(() => {
    getAdminSetupStatus()
      .then((res) => {
        if (res?.hasAdmin) {
          navigate({ to: "/auth", search: { mode: "admin" } as never, replace: true });
        } else {
          setChecking(false);
        }
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : "সেটআপ অবস্থা যাচাই করা যায়নি।");
        setStatusUnknown(true);
        setChecking(false);
      });
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes("@")) return toast.error("সঠিক ইমেইল লিখুন।");
    if (password.length < 8) return toast.error("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।");
    if (password !== confirm) return toast.error("দুটো পাসওয়ার্ড মিলছে না।");
    setBusy(true);
    setErr(null);
    try {
      await createFirstAdmin({
        data: { email: cleanEmail, password, name: name.trim() || "Admin" },
      });
      toast.success("অ্যাডমিন অ্যাকাউন্ট তৈরি হয়েছে — এখন লগইন করুন।");
      navigate({ to: "/auth", search: { mode: "admin" } as never, replace: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "অ্যাডমিন তৈরি করা যায়নি।";
      setErr(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="flex items-center justify-between border-b bg-card px-4 py-3">
        <Link to="/" className="text-sm font-semibold text-muted-foreground hover:text-foreground">
          ← হোম
        </Link>
        <Logo />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          {supabaseConfigError && (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-[13px] font-semibold text-red-700">
              {supabaseConfigError}
            </div>
          )}
          <div className="rounded-3xl border border-border/70 bg-card p-6 shadow-xl sm:p-7">
            <div className="mb-5 flex flex-col items-center text-center">
              <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <h1 className="text-2xl font-black tracking-tight">প্রথম অ্যাডমিন সেটআপ</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {statusUnknown
                  ? "অ্যাডমিন আছে কি না যাচাই করা যায়নি — সার্ভারের সাথে সংযোগ নেই। অ্যাডমিন থাকতেও পারে; নিশ্চিত না হয়ে নতুন অ্যাডমিন বানাবেন না।"
                  : "এখনো কোনো অ্যাডমিন নেই। প্রথম অ্যাডমিনের ইমেইল ও পাসওয়ার্ড দিন — এই অ্যাকাউন্ট দিয়েই অ্যাডমিন প্যানেলে ঢোকা যাবে।"}
              </p>
            </div>
            {err && (
              <div className="mb-3 rounded-2xl bg-red-50 p-2.5 text-[12px] text-red-700">{err}</div>
            )}
            <form onSubmit={submit} className="space-y-3">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="নাম"
                maxLength={80}
                className="h-12 rounded-xl"
              />
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="অ্যাডমিন ইমেইল"
                type="email"
                required
                className="h-12 rounded-xl"
              />
              <Input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)"
                type="password"
                required
                className="h-12 rounded-xl"
              />
              <Input
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="পাসওয়ার্ড আবার লিখুন"
                type="password"
                required
                className="h-12 rounded-xl"
              />
              <Button type="submit" disabled={busy} className="h-12 w-full font-bold">
                {busy ? "তৈরি হচ্ছে…" : "অ্যাডমিন তৈরি করুন"}
              </Button>
            </form>
            <p className="mt-4 text-center text-xs text-muted-foreground">
              একজন অ্যাডমিন তৈরি হয়ে গেলে এই পেজ আর খুলবে না — তখন /auth দিয়ে লগইন করতে হবে।
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
