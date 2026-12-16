import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/db";
import { supabaseConfigError } from "@/lib/supabase-env";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User as UserIcon,
  Gift,
  LogIn,
  UserPlus,
} from "lucide-react";
import { siteUrl } from "@/lib/site-url";
import {
  AuthAlert,
  AuthBrand,
  AuthCard,
  AuthField,
  AuthShell,
  AuthSubmitButton,
  AuthTabs,
  AuthTrustLine,
} from "@/components/site/auth-design";

// Public customer authentication only (/auth?mode=login | /auth?mode=register).
// Admin login is isolated strictly on /admin/login.
const searchSchema = z.object({
  mode: z.enum(["login", "register"]).default("login").catch("login"),
  ref: z.coerce.string().trim().max(16).optional().catch(undefined),
  from: z.coerce.string().trim().max(200).optional().catch(undefined),
});

function getAuthErrorMessage(error: unknown): string {
  if (!error) return "Login failed. Please try again.";
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const maybeMessage =
      (error as { message?: unknown; error_description?: unknown }).message ??
      (error as { error_description?: unknown }).error_description;
    if (typeof maybeMessage === "string" && maybeMessage.trim()) return maybeMessage;
  }
  return "Login failed. Please try again.";
}

export const Route = createFileRoute("/auth")({
  validateSearch: searchSchema,
  head: () => {
    const canonical = siteUrl("/auth");
    return {
      meta: [
        { title: "Login — SMFTA SHOP" },
        {
          name: "description",
          content: "SMFTA SHOP-এ লগইন বা নতুন অ্যাকাউন্ট খুলুন।",
        },
        { property: "og:title", content: "Login — SMFTA SHOP" },
        {
          property: "og:description",
          content: "SMFTA SHOP-এ লগইন বা নতুন অ্যাকাউন্ট খুলুন।",
        },
        { property: "og:type", content: "website" },
        { property: "og:url", content: canonical },
        { name: "robots", content: "noindex, follow" },
        { name: "twitter:card", content: "summary" },
        { name: "twitter:title", content: "Login — SMFTA SHOP" },
        {
          name: "twitter:description",
          content: "SMFTA SHOP-এ লগইন বা নতুন অ্যাকাউন্ট খুলুন।",
        },
      ],
      links: [{ rel: "canonical", href: canonical }],
    };
  },
  component: AuthPage,
});

function resolveCustomerRedirect(from?: string): string {
  if (from && from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/admin")) {
    return from;
  }
  return "/";
}

function AuthPage() {
  const { mode, ref, from } = Route.useSearch();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { t } = useTranslation();
  const isRegister = mode === "register";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFormError(null);
  }, [mode]);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      navigate({ to: resolveCustomerRedirect(from) as never, replace: true });
    }
  }, [user, authLoading, navigate, from]);

  const handleForgotPassword = async () => {
    const target = email.trim().toLowerCase();
    if (!target || !target.includes("@")) {
      const msg = t("auth.forgotNeedEmail", {
        defaultValue: "আগে আপনার ইমেইল লিখুন, তারপর পাসওয়ার্ড রিসেট ক্লিক করুন।",
      });
      setFormError(msg);
      return toast.error(msg);
    }
    setLoading(true);
    setFormError(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(target, {
        redirectTo: siteUrl("/reset-password"),
      });
      if (error) {
        const msg = getAuthErrorMessage(error);
        setFormError(msg);
        return toast.error(msg);
      }
      toast.success("যদি এই ইমেইলে অ্যাকাউন্ট থাকে, রিসেট লিংক পাঠানো হয়েছে", {
        duration: 9000,
      });
    } catch (err) {
      const msg = getAuthErrorMessage(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFormError(null);
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    if (cleanName.length < 2) {
      const msg = "অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।";
      setFormError(msg);
      return toast.error(msg);
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।";
      setFormError(msg);
      return toast.error(msg);
    }
    if (cleanPhone.replace(/\D/g, "").length < 7) {
      const msg = "অনুগ্রহ করে একটি সঠিক ফোন নম্বর দিন।";
      setFormError(msg);
      return toast.error(msg);
    }
    if (password.length < 6) {
      const msg = "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।";
      setFormError(msg);
      return toast.error(msg);
    }
    if (password !== confirmPassword) {
      const msg = "পাসওয়ার্ড দুটি মিলছে না — আবার লিখুন।";
      setFormError(msg);
      return toast.error(msg);
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
            ...(cleanPhone ? { phone: cleanPhone } : {}),
            ...(ref ? { ref_code: ref } : {}),
          },
        },
      });
      if (error) {
        const msg = getAuthErrorMessage(error);
        setFormError(msg);
        return toast.error(msg);
      }
      if (!data.session) {
        toast.success("অ্যাকাউন্ট তৈরি হয়েছে — লগইন করুন।", { duration: 6000 });
        navigate({ to: "/auth", search: { mode: "login" } as never, replace: true });
        return;
      }
      toast.success("স্বাগতম! আপনার অ্যাকাউন্ট তৈরি হয়েছে।");
      navigate({ to: resolveCustomerRedirect(from) as never, replace: true });
    } catch (err) {
      const msg = getAuthErrorMessage(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (loading || googleLoading) return;
    setGoogleLoading(true);
    setFormError(null);
    try {
      const { data, error } = await (supabase.auth as any).signInWithGoogle();
      if (error) {
        const msg = getAuthErrorMessage(error);
        setFormError(msg);
        toast.error(msg);
        return;
      }
      toast.success(
        data?.isNewUser
          ? "স্বাগতম! Google দিয়ে আপনার অ্যাকাউন্ট তৈরি ও লগইন সম্পন্ন হয়েছে।"
          : "Google দিয়ে সফলভাবে লগইন হয়েছে!",
      );
      navigate({ to: resolveCustomerRedirect(from) as never, replace: true });
    } catch (err) {
      const msg = getAuthErrorMessage(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegister) return handleRegister(e);
    if (loading) return;
    setFormError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।";
      setFormError(msg);
      return toast.error(msg);
    }
    if (!password) {
      const msg = "পাসওয়ার্ড লিখুন।";
      setFormError(msg);
      return toast.error(msg);
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        const msg = getAuthErrorMessage(error);
        setFormError(msg);
        return toast.error(msg);
      }
      toast.success(t("auth.welcomeToast"));
      navigate({ to: resolveCustomerRedirect(from) as never, replace: true });
    } catch (err) {
      const msg = getAuthErrorMessage(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const heading = isRegister ? "নতুন অ্যাকাউন্ট খুলুন" : "লগইন";
  const sub = isRegister
    ? "অ্যাকাউন্ট খুলে অর্ডার, ওয়ালেট ও রেফারেল ব্যবহার করুন"
    : "আপনার অ্যাকাউন্টে লগইন করুন";
  const headingIcon = isRegister ? (
    <UserPlus className="h-6 w-6" />
  ) : (
    <LogIn className="h-6 w-6" />
  );

  return (
    <AuthShell>
      {supabaseConfigError && (
        <div className="mb-4">
          <AuthAlert variant="error">{supabaseConfigError}</AuthAlert>
        </div>
      )}
      <AuthCard>
        <div className="flex flex-col items-center pt-1 text-center">
          <AuthBrand />
          <span className="mt-3 mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-b from-[#F2333B] to-[#D3121A] text-white shadow-[0_2px_0_#9E0E15,0_10px_20px_-8px_rgb(237_28_36/0.55)]">
            {headingIcon}
          </span>
          <h1 className="text-2xl font-black tracking-tight text-foreground">{heading}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{sub}</p>
          {isRegister && ref && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#FEF2F2] px-3 py-1.5 text-xs font-bold text-[#ED1C24] ring-1 ring-red-100">
              <Gift className="h-3.5 w-3.5" />
              রেফারেল কোড: {ref}
            </p>
          )}
        </div>

        <div className="mt-5">
          <AuthTabs mode={mode} ref={ref} />
        </div>

        {formError && (
          <div className="mt-4" data-testid="auth-form-error">
            <AuthAlert variant="error">{formError}</AuthAlert>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {isRegister && (
            <>
              <AuthField
                icon={<UserIcon className="h-4 w-4" />}
                label="আপনার নাম"
                placeholder="আপনার নাম"
                type="text"
                value={name}
                onChange={(v) => setName(v)}
                required
              />
              <AuthField
                icon={<UserIcon className="h-4 w-4" />}
                label="ফোন নম্বর"
                placeholder="ফোন নম্বর"
                type="tel"
                value={phone}
                onChange={(v) => setPhone(v)}
                required
              />
            </>
          )}
          <AuthField
            icon={<Mail className="h-4 w-4" />}
            label="ইমেইল"
            placeholder={t("auth.usernameEmail")}
            type="email"
            value={email}
            onChange={(v) => setEmail(v)}
            required
          />
          <div className={isRegister ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : ""}>
            <AuthField
              icon={<Lock className="h-4 w-4" />}
              label="পাসওয়ার্ড"
              placeholder={t("auth.passwordPh")}
              type={showPw ? "text" : "password"}
              value={password}
              onChange={(v) => setPassword(v)}
              required
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  aria-label={t("auth.togglePw")}
                >
                  {showPw ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
              }
            />
            {isRegister && (
              <AuthField
                icon={<Lock className="h-4 w-4" />}
                label="পাসওয়ার্ড নিশ্চিত করুন"
                placeholder="আবার পাসওয়ার্ড"
                type={showPw ? "text" : "password"}
                value={confirmPassword}
                onChange={(v) => setConfirmPassword(v)}
                required
              />
            )}
          </div>
          {!isRegister && (
            <div className="text-end">
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={loading}
                className="rounded-md text-xs font-bold text-[#ED1C24] transition-colors hover:underline disabled:opacity-50"
              >
                {t("auth.forgotPassword")}
              </button>
            </div>
          )}

          <AuthSubmitButton loading={loading} loadingText={t("common.pleaseWait")}>
            {isRegister ? "অ্যাকাউন্ট খুলুন" : t("common.login")}
          </AuthSubmitButton>
        </form>

        <div className="mt-4">
          <div className="relative flex items-center justify-center py-1.5">
            <div className="h-px w-full bg-border" />
            <span className="bg-card px-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              অথবা
            </span>
            <div className="h-px w-full bg-border" />
          </div>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading || googleLoading}
            data-testid="google-login-btn"
            className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-white px-4 text-sm font-bold text-slate-800 shadow-sm transition-all duration-150 hover:bg-slate-50 hover:border-slate-300 active:scale-[0.99] disabled:opacity-60 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>
              {googleLoading
                ? "Google সংযোগ হচ্ছে..."
                : isRegister
                  ? "Google দিয়ে অ্যাকাউন্ট খুলুন"
                  : "Google দিয়ে লগইন করুন"}
            </span>
          </button>
        </div>

        <p className="mt-4 text-center text-[13px] leading-relaxed text-muted-foreground">
          {isRegister
            ? "অ্যাকাউন্ট খুলে আপনি শর্তাবলী ও গোপনীয়তা নীতিতে সম্মত হচ্ছেন।"
            : "লগইন করলে আপনার অর্ডার, ওয়ালেট ও রেফারেল এক জায়গায় পাবেন।"}
        </p>
      </AuthCard>

      <AuthTrustLine />
    </AuthShell>
  );
}
