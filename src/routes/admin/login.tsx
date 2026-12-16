import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Mail, Lock, Eye, EyeOff, ArrowLeft, ShieldCheck, Ban } from "lucide-react";
import { supabase } from "@/lib/db";
import { supabaseConfigError } from "@/lib/supabase-env";
import { toast } from "sonner";
import { useAuth, isApprovedAdminEmailClient } from "@/lib/auth";
import { checkDeviceBan, recordAdminAttempt } from "@/lib/admin-login-security.functions";
import { getAdminAuthStatus, verifyAdminLogin } from "@/lib/admin-session.functions";
import {
  AuthAlert,
  AuthBrand,
  AuthCard,
  AuthField,
  AuthShell,
  AuthSubmitButton,
  AuthTrustLine,
} from "@/components/site/auth-design";

const searchSchema = z.object({
  from: z.coerce.string().trim().max(200).optional().catch(undefined),
});

function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  let id = localStorage.getItem("device-id-v1");
  if (!id) {
    id = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now();
    localStorage.setItem("device-id-v1", id);
  }
  return id;
}

function banReasonBn(reason?: string): string {
  if (!reason) return "অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে";
  const r = reason.toLowerCase();
  if (r.includes("too_many") || r.includes("failed")) return "অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে";
  if (r.includes("suspicious") || r.includes("brute")) return "সন্দেহজনক লগইন চেষ্টা ধরা পড়েছে";
  return reason;
}

export const Route = createFileRoute("/admin/login")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Admin Login — SMFTA SHOP" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const { from } = Route.useSearch();
  const navigate = useNavigate();
  const { user, loading: authLoading, isSuperAdmin, setAdminBearerSession } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [banInfo, setBanInfo] = useState<{ until: string; reason?: string } | null>(null);
  const [banCheckError, setBanCheckError] = useState<string | null>(null);
  const [adminBootstrapNotice, setAdminBootstrapNotice] = useState<string | null>(null);

  useEffect(() => {
    const deviceId = getDeviceId();
    checkDeviceBan({ data: { deviceId } })
      .then((res: any) => {
        if (res?.banned) setBanInfo({ until: res.banned_until, reason: res.reason });
      })
      .catch((e: unknown) => {
        setBanCheckError(
          "ডিভাইস ব্যান যাচাই করা যায়নি — সার্ভারে সমস্যা হয়েছে। লগইন চেষ্টা করতে পারেন, তবে ব্যান থাকলে আটকে যেতে পারে।",
        );
        console.error("[admin/login] checkDeviceBan failed", e);
      });

    getAdminAuthStatus()
      .then((st) => {
        if (st?.needsBootstrap) {
          setAdminBootstrapNotice(
            "প্রথমবার অ্যাডমিন লগইনে পাসওয়ার্ড যাচাই করে সেশন চালু হবে।",
          );
        } else {
          setAdminBootstrapNotice(null);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (user && (isSuperAdmin || isApprovedAdminEmailClient(user.email))) {
      const target = from && from.startsWith("/admin") && from !== "/admin/login" ? from : "/admin";
      navigate({ to: target as never, replace: true }).catch(() => {});
    }
  }, [user, authLoading, isSuperAdmin, from, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return toast.error("ইমেইল এবং পাসওয়ার্ড দিন।");
    }

    const deviceId = getDeviceId();
    setLoading(true);
    try {
      const ban = (await checkDeviceBan({ data: { deviceId } }).catch(() => null)) as any;
      if (ban?.banned) {
        setBanInfo({ until: ban.banned_until, reason: ban.reason });
        setLoading(false);
        return;
      }

      const verified = await verifyAdminLogin({ data: { email: cleanEmail, password } });
      if (verified?.ok && verified.session) {
        setAdminBearerSession(verified.session);
        void recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: true } }).catch(() => {});
        toast.success(
          verified.bootstrapped
            ? "অ্যাডমিন পাসওয়ার্ড যাচাই ও লক সম্পন্ন — অ্যাডমিন প্যানেলে স্বাগতম!"
            : "অ্যাডমিন প্যানেলে স্বাগতম!",
        );
        const target = from && from.startsWith("/admin") && from !== "/admin/login" ? from : "/admin";
        navigate({ to: target as never, replace: true });
        return;
      }

      // Fallback check via auth sign-in for database-assigned admin_access accounts
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInErr || !signInData?.user?.id) {
        const res = (await recordAdminAttempt({
          data: { deviceId, email: cleanEmail, ok: false },
        }).catch(() => null)) as any;
        if (res?.banned) {
          setBanInfo({ until: res.banned_until, reason: res.reason });
        }
        toast.error(verified?.error || "অ্যাডমিন ইমেইল বা পাসওয়ার্ড সঠিক নয়।");
        return;
      }

      const uid = signInData.user.id;
      const isApproved = isApprovedAdminEmailClient(signInData.user.email);
      let hasAdminRow = isApproved;
      if (!hasAdminRow) {
        const { data: row } = await (supabase as any)
          .from("admin_access")
          .select("user_id")
          .eq("user_id", uid)
          .maybeSingle();
        hasAdminRow = Boolean(row);
      }

      if (!hasAdminRow) {
        await supabase.auth.signOut();
        const res = (await recordAdminAttempt({
          data: { deviceId, email: cleanEmail, ok: false },
        }).catch(() => null)) as any;
        if (res?.banned) {
          setBanInfo({ until: res.banned_until, reason: res.reason });
        }
        toast.error("এই ইমেইল/পাসওয়ার্ড দিয়ে অ্যাডমিনে প্রবেশ করা যাবে না।");
        return;
      }

      await recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: true } }).catch(() => {});
      const target = from && from.startsWith("/admin") && from !== "/admin/login" ? from : "/admin";
      navigate({ to: target as never, replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "লগইন করতে সমস্যা হয়েছে।");
    } finally {
      setLoading(false);
    }
  };

  if (banInfo) {
    return (
      <AuthShell>
        <AuthCard>
          <div className="flex flex-col items-center pt-2 text-center">
            <span className="mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-b from-[#F2333B] to-[#D3121A] text-white shadow-[0_2px_0_#9E0E15,0_12px_24px_-8px_rgb(237_28_36/0.55)]">
              <Ban className="h-8 w-8" />
            </span>
            <h1 className="text-xl font-black tracking-tight text-foreground">
              এই ডিভাইস ১ ঘণ্টার জন্য ব্যান হয়েছে
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              কারণ: {banReasonBn(banInfo.reason)}
            </p>
            <div className="mt-5 w-full rounded-2xl border border-red-200 bg-[#FEF2F2] p-4">
              <p className="text-xs font-bold tracking-wider text-red-500 uppercase">
                আবার চেষ্টা করতে পারবেন
              </p>
              <p className="mt-1 text-sm font-black text-[#991B1B]">
                {new Date(banInfo.until).toLocaleString()}
              </p>
            </div>
            <Link
              to="/"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-secondary px-4 py-2.5 text-sm font-bold text-foreground transition-all duration-200 hover:bg-accent active:scale-[0.98]"
            >
              <ArrowLeft className="h-4 w-4" /> হোমে ফিরে যান
            </Link>
          </div>
        </AuthCard>
        <AuthTrustLine />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      {supabaseConfigError && (
        <div className="mb-4">
          <AuthAlert variant="error">{supabaseConfigError}</AuthAlert>
        </div>
      )}
      {banCheckError && (
        <div className="mb-4">
          <AuthAlert variant="warning">{banCheckError}</AuthAlert>
        </div>
      )}
      {adminBootstrapNotice && (
        <div className="mb-4">
          <AuthAlert variant="warning">{adminBootstrapNotice}</AuthAlert>
        </div>
      )}

      <AuthCard>
        <div className="flex flex-col items-center pt-1 text-center">
          <AuthBrand />
          <span className="mt-3 mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-b from-[#F2333B] to-[#D3121A] text-white shadow-[0_2px_0_#9E0E15,0_10px_20px_-8px_rgb(237_28_36/0.55)]">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <h1 className="text-2xl font-black tracking-tight text-foreground">অ্যাডমিন লগইন</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            শুধু অনুমোদিত অ্যাডমিন ইমেইল ও পাসওয়ার্ড দিয়ে প্রবেশ করুন
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" data-testid="admin-login-form">
          <AuthField
            icon={<Mail className="h-4 w-4" />}
            label="অ্যাডমিন ইমেইল"
            placeholder="admin@example.com"
            type="email"
            value={email}
            onChange={(v) => setEmail(v)}
            data-testid="admin-login-email"
            required
          />
          <AuthField
            icon={<Lock className="h-4 w-4" />}
            label="পাসওয়ার্ড"
            placeholder="পাসওয়ার্ড দিন"
            type={showPw ? "text" : "password"}
            value={password}
            onChange={(v) => setPassword(v)}
            data-testid="admin-login-password"
            required
            trailing={
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Toggle password visibility"
              >
                {showPw ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
            }
          />

          <AuthSubmitButton loading={loading} loadingText="যাচাই করা হচ্ছে...">
            অ্যাডমিন প্যানেলে প্রবেশ করুন
          </AuthSubmitButton>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> স্টোরে ফিরে যান
          </Link>
        </div>
      </AuthCard>

      <AuthTrustLine />
    </AuthShell>
  );
}
