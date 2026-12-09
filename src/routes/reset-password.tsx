import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/db";
import { toast } from "sonner";
import { KeyRound, ShieldCheck, Eye, EyeOff, LogIn } from "lucide-react";
// v9.2 — design only: same glass card / fields / red 3D button as /auth.
import {
  AuthAlert,
  AuthBrand,
  AuthCard,
  AuthField,
  AuthShell,
  AuthSubmitButton,
  AuthTrustLine,
} from "@/components/site/auth-design";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set a New Password — SMFTA SHOP" },
      {
        name: "description",
        content: "Create a new password for your SMFTA SHOP account securely.",
      },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Set a New Password — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Create a new password for your SMFTA SHOP account securely.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  // v9.2 — local UI state only (show/hide password); no logic change.
  const [showPw, setShowPw] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event: string, session: unknown) => {
      if (event === "PASSWORD_RECOVERY" || session) setReady(true);
    });
    supabase.auth.getSession().then(({ data }: { data: { session: unknown } }) => {
      if (data.session) setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6)
      return toast.error(
        t("reset.tooShort", { defaultValue: "Password must be at least 6 characters." }),
      );
    if (password !== confirm)
      return toast.error(t("auth.passwordMismatch", { defaultValue: "Passwords do not match." }));
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success(
      t("reset.done", { defaultValue: "Password updated — you are now signed in." }),
    );
    navigate({ to: "/", replace: true });
  };

  // v9.2 — same AuthShell glass card as /auth. Waiting state (no reset
  // link opened yet) is a designed info state; the form stays disabled
  // until the session is ready, exactly as before.
  const pwToggle = (
    <button
      type="button"
      onClick={() => setShowPw((s) => !s)}
      className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      aria-label={t("auth.togglePw")}
    >
      {showPw ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
    </button>
  );

  return (
    <AuthShell>
      <AuthCard>
        <div className="flex flex-col items-center pt-1 text-center">
          <AuthBrand />
          <span className="mt-3 mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-b from-[#F2333B] to-[#D3121A] text-white shadow-[0_2px_0_#9E0E15,0_10px_20px_-8px_rgb(237_28_36/0.55)]">
            <KeyRound className="h-6 w-6" />
          </span>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            {t("reset.heading", { defaultValue: "Set a new password" })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("reset.sub", { defaultValue: "Choose a new password for your account." })}
          </p>
        </div>

        {!ready && (
          <div className="mt-5">
            <AuthAlert variant="info">
              {t("reset.waiting", {
                defaultValue:
                  "Open this page from the reset link in your email. The link signs you in so you can set a new password.",
              })}
            </AuthAlert>
          </div>
        )}

        <form onSubmit={submit} className="mt-5 space-y-4">
          <AuthField
            icon={<KeyRound className="h-4 w-4" />}
            label={t("reset.newPassword", { defaultValue: "New password" })}
            placeholder={t("reset.newPassword", { defaultValue: "New password" })}
            type={showPw ? "text" : "password"}
            value={password}
            onChange={(v) => setPassword(v)}
            autoComplete="new-password"
            trailing={pwToggle}
          />
          <AuthField
            icon={<ShieldCheck className="h-4 w-4" />}
            label={t("reset.confirmPassword", { defaultValue: "Confirm new password" })}
            placeholder={t("reset.confirmPassword", { defaultValue: "Confirm new password" })}
            type={showPw ? "text" : "password"}
            value={confirm}
            onChange={(v) => setConfirm(v)}
            autoComplete="new-password"
            trailing={pwToggle}
          />
          <AuthSubmitButton
            loading={loading}
            loadingText={t("common.pleaseWait", { defaultValue: "Please wait…" })}
            disabled={loading || !ready}
          >
            <ShieldCheck className="h-5 w-5" />
            {t("reset.submit", { defaultValue: "Update password" })}
          </AuthSubmitButton>
        </form>

        <p className="mt-4 text-center text-[13px] text-muted-foreground">
          <Link
            to="/auth"
            search={{ mode: "login" }}
            className="inline-flex items-center gap-1.5 font-bold text-[#ED1C24] transition-colors hover:underline"
          >
            <LogIn className="h-4 w-4" />
            {t("common.login", { defaultValue: "Login" })}
          </Link>
        </p>
      </AuthCard>

      <AuthTrustLine />
    </AuthShell>
  );
}
