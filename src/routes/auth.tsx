import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/db";
import { supabaseConfigError } from "@/lib/supabase-env";
import { toast } from "sonner";
import { useAuth, isApprovedAdminEmailClient } from "@/lib/auth";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  ShieldCheck,
  User as UserIcon,
  Ban,
  Gift,
  LogIn,
  UserPlus,
} from "lucide-react";
import { checkDeviceBan, recordAdminAttempt } from "@/lib/admin-login-security.functions";
import { getAdminAuthStatus, verifyAdminLogin } from "@/lib/admin-session.functions";
import { siteUrl } from "@/lib/site-url";
// v9.2 — design only: glass card, tabs, fields, alerts, red 3D button.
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

// S2 — /auth এখন আবার কাস্টমার লগইন + রেজিস্ট্রেশন, আর আলাদা অ্যাডমিন লগইন:
//   /auth?mode=login     — কাস্টমার লগইন (অ্যাডমিন নয় এমন ইউজারও লগইন করে থাকে)
//   /auth?mode=register  — কাস্টমার রেজিস্ট্রেশন (signUp + ?ref= রেফারেল কোড)
//   /auth?mode=admin     — অ্যাডমিন লগইন (admin_access চেক + ডিভাইস ব্যান)
// ডিফল্ট login। আগের "admin-only" আচরণ (নন-অ্যাডমিনকে জোর করে সাইন-আউট)
// সরানো হয়েছে।
const searchSchema = z.object({
  mode: z.enum(["login", "register", "admin"]).default("login").catch("login"),
  // H-1-এর মতো: সংখ্যা-শুধু ভ্যালু (ref=123456) JSON-পার্সে সংখ্যা হয়;
  // coerce না থাকলে .catch-ই ধরত, তবু সব স্ট্রিং প্যারামে coerce রাখা হলো।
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

function isInvalidCredentialError(error: unknown): boolean {
  const message = getAuthErrorMessage(error).toLowerCase();
  const status =
    typeof error === "object" && error !== null
      ? (error as { status?: unknown }).status
      : undefined;
  const code =
    typeof error === "object" && error !== null
      ? String((error as { code?: unknown }).code ?? "").toLowerCase()
      : "";
  return (
    status === 400 ||
    code === "invalid_credentials" ||
    message.includes("invalid login credentials")
  );
}

function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  let id = localStorage.getItem("device-id-v1");
  if (!id) {
    id = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now();
    localStorage.setItem("device-id-v1", id);
  }
  return id;
}

// A3 — ব্যানের কারণ বাংলায়। DB-র reason স্ট্রিং অজানা হলে সেটাই দেখানো হয়।
function banReasonBn(reason?: string): string {
  if (!reason) return "অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে";
  const r = reason.toLowerCase();
  if (r.includes("too_many") || r.includes("failed")) return "অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে";
  if (r.includes("suspicious") || r.includes("brute")) return "সন্দেহজনক লগইন চেষ্টা ধরা পড়েছে";
  return reason;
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

async function resolveRedirect(
  userId: string,
  from?: string,
  userEmail?: string | null,
): Promise<string> {
  if (isApprovedAdminEmailClient(userEmail)) {
    return from && from.startsWith("/") ? from : "/admin";
  }
  // S4 — admin_access-ই admin-এর সংজ্ঞা (ক্লায়েন্টে)।
  const { data } = await (supabase as any)
    .from("admin_access")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  const isAdmin = !!data;
  if (from && from.startsWith("/")) {
    if (from.startsWith("/admin") && !isAdmin) return "/";
    return from;
  }
  return isAdmin ? "/admin" : "/";
}

function AuthPage() {
  const { mode, ref, from } = Route.useSearch();
  const navigate = useNavigate();
  const { user, loading: authLoading, setAdminBearerSession } = useAuth();
  const { t } = useTranslation();
  const isAdminLogin = mode === "admin";
  const isRegister = mode === "register";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [banInfo, setBanInfo] = useState<{ until: string; reason?: string } | null>(null);
  // A3 — ব্যান চেক / চেষ্টা রেকর্ড ফেল করলে আর নিঃশব্দে গিলে ফেলা হয় না।
  const [banCheckError, setBanCheckError] = useState<string | null>(null);
  const [adminBootstrapNotice, setAdminBootstrapNotice] = useState<string | null>(null);

  // Check device ban & admin bootstrap state on mount — শুধু অ্যাডমিন লগইনে।
  useEffect(() => {
    if (!isAdminLogin) return;
    const deviceId = getDeviceId();
    checkDeviceBan({ data: { deviceId } })
      .then((res: any) => {
        if (res?.banned) setBanInfo({ until: res.banned_until, reason: res.reason });
      })
      .catch((e: unknown) => {
        setBanCheckError(
          "ডিভাইস ব্যান যাচাই করা যায়নি — সার্ভারে সমস্যা হয়েছে। লগইন চেষ্টা করতে পারেন, তবে ব্যান থাকলে আটকে যেতে পারে।",
        );
        console.error("[auth] checkDeviceBan failed", e);
      });
    getAdminAuthStatus()
      .then((st) => {
        if (st?.needsBootstrap) {
          setAdminBootstrapNotice(
            `অ্যাডমিন অ্যাকাউন্ট (${st.adminEmail}) প্রস্তুত — প্রথমবার লগইনে পাসওয়ার্ড যাচাই করে সেশন চালু হবে।`,
          );
        } else {
          setAdminBootstrapNotice(null);
        }
      })
      .catch(() => {});
  }, [isAdminLogin]);

  useEffect(() => {
    // Wait until the persisted session has been rehydrated from storage
    // before deciding to redirect. Otherwise a hard reload while already
    // signed in would briefly flash the auth screen.
    if (authLoading) return;
    if (user) {
      resolveRedirect(user.id, from, user.email).then(async (to) => {
        // অ্যাডমিন লগইন পেজে নন-অ্যাডমিন ইউজার এলে তবেই সাইন-আউট —
        // কাস্টমার লগইন/রেজিস্ট্রেশনে লগইন করা ইউজারকে আর বের করা হয় না।
        if (isAdminLogin && to === "/") {
          await supabase.auth.signOut();
          toast.error("এই ইমেইল/পাসওয়ার্ড দিয়ে অ্যাডমিনে প্রবেশ করা যাবে না।");
          return;
        }
        navigate({ to: to as never, replace: true });
      });
    }
  }, [user, authLoading, navigate, from, isAdminLogin]);

  const handleForgotPassword = async () => {
    const target = email.trim().toLowerCase();
    if (!target || !target.includes("@")) {
      return toast.error(
        t("auth.forgotNeedEmail", {
          defaultValue: "Enter your email address first, then tap Forgot password.",
        }),
      );
    }
    setLoading(true);
    try {
      // Never reveal whether the address is registered — always show the same message.
      const { error } = await supabase.auth.resetPasswordForEmail(target, {
        redirectTo: siteUrl("/reset-password"),
      });
      if (error) return toast.error(error.message);
      toast.success("If an account exists for this email, a reset link has been sent", {
        description:
          "Open the email and follow the secure link to set your password, then sign in with it.",
        duration: 9000,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return toast.error("আপনার নাম লিখুন।");
    if (password.length < 6) return toast.error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।");
    if (password !== confirmPassword)
      return toast.error("পাসওয়ার্ড দুটি মিলছে না — আবার লিখুন।");
    setLoading(true);
    try {
      // I4 — ?ref= কোড raw_user_meta_data-তে ref_code হিসেবে যায়; DB-র
      // handle_new_user() ট্রিগার সেটা পড়ে referrer খুঁজে referral রো
      // বানায় আর রিওয়ার্ড ট্রিগার চালায়।
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: cleanName,
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            ...(ref ? { ref_code: ref } : {}),
          },
        },
      });
      if (error) return toast.error(error.message);
      // ইমেইল যাচাই চালু থাকলে Supabase সেশন দেয় না — তখন ইউজারকে
      // ইমেইল খুলতে বলা হয়, "সাকসেস" দেখিয়ে লগইন দেখানো হয় না।
      if (!data.session) {
        toast.success("অ্যাকাউন্ট তৈরি হয়েছে — ইমেইল যাচাই করুন", {
          description:
            "আপনার ইমেইলে পাঠানো যাচাই লিংকে ক্লিক করুন, তারপর লগইন করুন।",
          duration: 9000,
        });
        navigate({ to: "/auth", search: { mode: "login" } as never, replace: true });
        return;
      }
      toast.success("স্বাগতম! আপনার অ্যাকাউন্ট তৈরি হয়েছে।");
      const uid = data.user?.id;
      const to = uid ? await resolveRedirect(uid, from, data.user?.email) : "/";
      navigate({ to: to as never, replace: true });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      const { data, error } = await (supabase.auth as any).signInWithGoogle();
      if (error) {
        toast.error(getAuthErrorMessage(error));
        return;
      }
      const uid = data?.user?.id;
      const uEmail = data?.user?.email;
      toast.success(
        data?.isNewUser
          ? "স্বাগতম! Google দিয়ে আপনার অ্যাকাউন্ট তৈরি ও লগইন সম্পন্ন হয়েছে।"
          : "Google দিয়ে সফলভাবে লগইন হয়েছে!",
      );
      const to = uid ? await resolveRedirect(uid, from, uEmail) : "/";
      navigate({ to: to as never, replace: true });
    } catch (err) {
      toast.error(getAuthErrorMessage(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegister) return handleRegister(e);
    if (banInfo) {
      toast.error(
        `এই ডিভাইসটি ব্যান করা হয়েছে — ${banReasonBn(banInfo.reason)}। আবার চেষ্টা করতে পারবেন: ${new Date(banInfo.until).toLocaleString()}`,
      );
      return;
    }
    setLoading(true);
    const cleanEmail = email.trim().toLowerCase();

    // Server-side scrypt verification for the approved admin account (or in admin mode)
    if (isAdminLogin || isApprovedAdminEmailClient(cleanEmail)) {
      try {
        const verified = await verifyAdminLogin({
          data: { email: cleanEmail, password },
        });
        if (verified.ok) {
          setAdminBearerSession(verified.session);
          const deviceId = getDeviceId();
          void recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: true } }).catch(
            () => {},
          );
          setLoading(false);
          toast.success(
            verified.bootstrapped
              ? "অ্যাডমিন পাসওয়ার্ড যাচাই ও লক সম্পন্ন — অ্যাডমিন প্যানেলে স্বাগতম!"
              : "অ্যাডমিন প্যানেলে স্বাগতম!",
          );
          const target = from && from.startsWith("/") ? from : "/admin";
          navigate({ to: target as never, replace: true });
          return;
        }
        if (isAdminLogin) {
          setLoading(false);
          const deviceId = getDeviceId();
          try {
            const att: any = await recordAdminAttempt({
              data: { deviceId, email: cleanEmail, ok: false },
            });
            if (att?.banned) {
              setBanInfo({ until: att.banned_until, reason: att.reason });
              return toast.error(
                "অনেকবার ভুল পাসওয়ার্ড — এই ডিভাইস ১ ঘণ্টার জন্য ব্যান হয়েছে।",
              );
            }
          } catch (recordErr) {
            console.error("[auth] recordAdminAttempt failed", recordErr);
          }
          return toast.error(verified.error || "এই ইমেইল/পাসওয়ার্ড দিয়ে অ্যাডমিনে প্রবেশ করা যাবে না।");
        }
      } catch (verifyErr) {
        console.error("[auth] verifyAdminLogin error", verifyErr);
      }
    }

    const { data: signInData, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setLoading(false);
    if (error) {
      const authMessage = getAuthErrorMessage(error);
      const shouldCountAsWrongAdminPassword = isAdminLogin && isInvalidCredentialError(error);
      if (shouldCountAsWrongAdminPassword) {
        const deviceId = getDeviceId();
        try {
          const att: any = await recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: false } });
          if (att?.banned) {
            setBanInfo({ until: att.banned_until, reason: att.reason });
            return toast.error("অনেকবার ভুল পাসওয়ার্ড — এই ডিভাইস ১ ঘণ্টার জন্য ব্যান হয়েছে।");
          }
        } catch (recordErr) {
          // A3 — রেকর্ড ফেল করলে চুপ করে থাকা নয়: ইউজারকে জানানো হয়,
          // আর ভুল পাসওয়ার্ডের এররটাই দেখানো হয়।
          console.error("[auth] recordAdminAttempt failed", recordErr);
          toast.error("লগইন চেষ্টা রেকর্ড করা যায়নি — সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
        }
      }
      if (isAdminLogin && !shouldCountAsWrongAdminPassword) {
        return toast.error(
          "লগইন সার্ভিসে সাময়িক সমস্যা হয়েছে — আপনার ডিভাইস ব্যান হয়নি। আবার চেষ্টা করুন।",
        );
      }
      return toast.error(authMessage);
    }
    toast.success(t("auth.welcomeToast"));
    // Re-read so we navigate with the session the Supabase client actually
    // has stored, not just the user object returned in the response.
    const { data: sessionAfter } = await supabase.auth.getSession();
    const uid = sessionAfter.session?.user?.id ?? signInData.user?.id;
    const uEmail = sessionAfter.session?.user?.email ?? signInData.user?.email ?? cleanEmail;
    const to = uid ? await resolveRedirect(uid, from, uEmail) : "/";
    if (isAdminLogin && to === "/") {
      await supabase.auth.signOut();
      const deviceId = getDeviceId();
      try {
        const att: any = await recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: false } });
        if (att?.banned) {
          setBanInfo({ until: att.banned_until, reason: att.reason });
          return toast.error("অনেকবার ভুল চেষ্টা — এই ডিভাইস ১ ঘণ্টার জন্য ব্যান হয়েছে।");
        }
      } catch (recordErr) {
        console.error("[auth] recordAdminAttempt failed", recordErr);
        toast.error("লগইন চেষ্টা রেকর্ড করা যায়নি — সার্ভারে সমস্যা হয়েছে।");
      }
      return toast.error("এই ইমেইল/পাসওয়ার্ড দিয়ে অ্যাডমিনে প্রবেশ করা যাবে না।");
    }
    if (isAdminLogin && uid) {
      const deviceId = getDeviceId();
      try {
        await recordAdminAttempt({ data: { deviceId, email: cleanEmail, ok: true } });
      } catch (recordErr) {
        // সফল লগইন আটকানো হয় না; শুধু জানানো হয়।
        console.error("[auth] recordAdminAttempt failed", recordErr);
        toast.error("লগইন হয়েছে, তবে সফল চেষ্টাটি রেকর্ড করা যায়নি।");
      }
    }
    navigate({ to: to as never, replace: true });
  };

  // v9.2 — ban state as a designed empty state (same logic, new look).
  if (banInfo && isAdminLogin) {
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

  const heading = isAdminLogin ? "অ্যাডমিন লগইন" : isRegister ? "নতুন অ্যাকাউন্ট খুলুন" : "লগইন";
  const sub = isAdminLogin
    ? "শুধু অনুমোদিত অ্যাডমিন ইমেইল/পাসওয়ার্ড দিয়ে প্রবেশ করা যাবে"
    : isRegister
      ? "অ্যাকাউন্ট খুলে অর্ডার, ওয়ালেট ও রেফারেল ব্যবহার করুন"
      : "আপনার অ্যাকাউন্টে লগইন করুন";
  const headingIcon = isAdminLogin ? (
    <ShieldCheck className="h-6 w-6" />
  ) : isRegister ? (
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
      {banCheckError && (
        <div className="mb-4">
          <AuthAlert variant="warning">{banCheckError}</AuthAlert>
        </div>
      )}
      {isAdminLogin && adminBootstrapNotice && (
        <div className="mb-4">
          <AuthAlert variant="warning">{adminBootstrapNotice}</AuthAlert>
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

        {!isAdminLogin && (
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
        )}

        <p className="mt-4 text-center text-[13px] leading-relaxed text-muted-foreground">
          {isAdminLogin
            ? "অ্যাডমিন অ্যাক্সেস শুধুমাত্র অনুমোদিত অ্যাকাউন্টের জন্য।"
            : isRegister
              ? "অ্যাকাউন্ট খুলে আপনি শর্তাবলী ও গোপনীয়তা নীতিতে সম্মত হচ্ছেন।"
              : "লগইন করলে আপনার অর্ডার, ওয়ালেট ও রেফারেল এক জায়গায় পাবেন।"}
        </p>
      </AuthCard>

      <AuthTrustLine />
    </AuthShell>
  );
}
