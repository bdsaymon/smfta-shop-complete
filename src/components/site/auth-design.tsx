import { Link } from "@tanstack/react-router";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Info, Loader2, LogIn, ShieldCheck, TriangleAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/site/Logo";
import { useSiteBranding } from "@/hooks/use-site-branding";
import { cn } from "@/lib/utils";

/**
 * v9.2 — shared premium auth design (design only).
 *
 * One visual language for /auth (login / register / admin) and
 * /reset-password: light background, deep red #ED1C24 accent, glass card
 * with 3D depth, smooth v9 entrances. No auth logic lives here — pages
 * keep their own Supabase calls, validation and redirects untouched.
 *
 * Branding (site name / logo / tagline) always comes from settings via
 * useSiteBranding(); the only fallback is the same default the <Logo />
 * component already uses when no name is configured.
 */

export type AuthMode = "login" | "register" | "admin";

export function useAuthSiteName(): string {
  const { site_name } = useSiteBranding();
  return (site_name || "MSFTA SHOP").trim();
}

/** Full-page auth backdrop: soft red-tinted light gradient + blurred orbs. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-[calc(100dvh-4rem)] flex-col overflow-hidden bg-[#F9FAFB]">
      {/* Decorative depth — blurred red orbs + faint top glow. */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,rgb(237_28_36/0.12),transparent_70%)]" />
        <div className="absolute -top-20 -left-24 h-72 w-72 rounded-full bg-[#ED1C24]/10 blur-3xl" />
        <div className="absolute top-40 -right-24 h-80 w-80 rounded-full bg-[#F97316]/10 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-[#ED1C24]/[0.06] blur-3xl" />
      </div>
      <div className="relative flex flex-1 items-center justify-center px-4 py-8 sm:py-10">
        <div className="site-page-in w-full max-w-[480px]">{children}</div>
      </div>
    </div>
  );
}

/** Glass card with 3D depth + red top accent bar. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-[1.75rem] border border-white/70 bg-white/90 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.9),0_1px_2px_rgb(15_23_42/0.06),0_24px_48px_-16px_rgb(15_23_42/0.22)] backdrop-blur-xl">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#ED1C24] via-[#F43F45] to-[#991B1B]"
      />
      <div className="site-stagger px-5 pt-6 pb-6 sm:px-8 sm:pt-7 sm:pb-6">{children}</div>
    </div>
  );
}

/** Brand mark from settings: logo image when configured, else <Logo />. */
export function AuthBrand({ tagline }: { tagline?: string }) {
  const { logo_url, site_tagline } = useSiteBranding();
  const name = useAuthSiteName();
  const shownTagline = tagline ?? site_tagline;
  return (
    <div className="flex flex-col items-center text-center">
      {logo_url ? (
        <span className="mb-3 grid h-14 w-14 place-items-center overflow-hidden rounded-2xl border border-border/60 bg-white shadow-[inset_0_1px_0_0_rgb(255_255_255/0.9),0_8px_20px_-8px_rgb(237_28_36/0.35)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo_url} alt={name} className="h-10 w-10 object-contain" />
        </span>
      ) : (
        <span className="mb-3">
          <Logo size="lg" />
        </span>
      )}
      {shownTagline ? (
        <p className="mt-1 max-w-[320px] text-[13px] leading-snug text-muted-foreground">
          {shownTagline}
        </p>
      ) : null}
    </div>
  );
}

/** Segmented login / register / admin switcher. Same destinations as the
 *  old footer links — only the presentation changed. */
export function AuthTabs({ mode, ref }: { mode: AuthMode; ref?: string }) {
  const tabs: { key: AuthMode; label: string; icon: ReactNode; search: Record<string, string> }[] =
    [
      { key: "login", label: "লগইন", icon: <LogIn className="h-3.5 w-3.5" />, search: { mode: "login" } },
      {
        key: "register",
        label: "রেজিস্ট্রেশন",
        icon: <UserPlus className="h-3.5 w-3.5" />,
        search: { mode: "register", ...(ref ? { ref } : {}) },
      },
      { key: "admin", label: "অ্যাডমিন", icon: <ShieldCheck className="h-3.5 w-3.5" />, search: { mode: "admin" } },
    ];
  return (
    <div
      role="tablist"
      aria-label="অ্যাকাউন্ট"
      className="grid grid-cols-3 gap-1 rounded-2xl border border-border/70 bg-[#F3F4F6] p-1"
    >
      {tabs.map((tab) => {
        const active = tab.key === mode;
        return (
          <Link
            key={tab.key}
            to="/auth"
            search={tab.search as never}
            role="tab"
            aria-selected={active}
            className={cn(
              "flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition-all duration-200 active:scale-[0.97]",
              active
                ? "bg-white text-[#ED1C24] shadow-[0_2px_8px_rgb(15_23_42/0.10),0_1px_2px_rgb(15_23_42/0.06)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.icon}
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

/** Red / amber / info alert banner (errors, warnings, empty states). */
export function AuthAlert({
  variant = "error",
  children,
}: {
  variant?: "error" | "warning" | "info";
  children: ReactNode;
}) {
  const styles = {
    error:
      "border-red-200 bg-[#FEF2F2] text-[#991B1B] shadow-[0_8px_20px_-10px_rgb(237_28_36/0.35)]",
    warning:
      "border-amber-200 bg-amber-50 text-amber-800 shadow-[0_8px_20px_-10px_rgb(217_119_6/0.35)]",
    info: "border-sky-200 bg-sky-50 text-sky-800 shadow-[0_8px_20px_-10px_rgb(2_132_199/0.30)]",
  } as const;
  const Icon = variant === "error" ? TriangleAlert : variant === "warning" ? TriangleAlert : Info;
  return (
    <div
      role="alert"
      className={cn(
        "v9-pop flex items-start gap-2.5 rounded-2xl border p-3.5 text-[13px] leading-snug font-semibold",
        styles[variant],
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

/** Premium red 3D submit button with built-in loading spinner. */
export function AuthSubmitButton({
  loading,
  loadingText,
  disabled,
  children,
}: {
  loading: boolean;
  loadingText: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      type="submit"
      disabled={disabled ?? loading}
      className="h-12 w-full rounded-xl bg-gradient-to-b from-[#F2333B] to-[#D3121A] text-[15px] font-bold text-white shadow-[0_2px_0_#9E0E15,0_10px_20px_-6px_rgb(237_28_36/0.55)] transition-all duration-200 hover:brightness-105 active:translate-y-[1px] active:shadow-[0_1px_0_#9E0E15,0_4px_10px_-4px_rgb(237_28_36/0.55)] disabled:opacity-70"
    >
      {loading ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" />
          {loadingText}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/** Icon input with label, red focus ring + lift. Same props as the old
 *  PillInput so handlers stay untouched. */
export function AuthField({
  icon,
  label,
  trailing,
  value,
  onChange,
  ...rest
}: {
  icon: ReactNode;
  label?: string;
  trailing?: ReactNode;
  value: string;
  onChange: (v: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={rest.id}
          className="block text-[11px] font-bold tracking-wider text-muted-foreground uppercase"
        >
          {label}
        </label>
      ) : null}
      <div className="group relative flex items-center rounded-xl border border-input bg-white transition-all duration-200 focus-within:-translate-y-px focus-within:border-[#ED1C24] focus-within:shadow-[0_10px_24px_-10px_rgb(237_28_36/0.35)] focus-within:ring-4 focus-within:ring-[#ED1C24]/10">
        <span className="pointer-events-none absolute start-3 flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#ED1C24] transition-colors duration-200 group-focus-within:bg-[#ED1C24] group-focus-within:text-white">
          {icon}
        </span>
        <Input
          {...rest}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-12 border-0 bg-transparent ps-12 pe-11 text-sm font-medium shadow-none focus-visible:ring-0"
        />
        {trailing && <span className="absolute end-3 flex items-center">{trailing}</span>}
      </div>
    </div>
  );
}

/** Trust line under the card — site name comes from settings. */
export function AuthTrustLine() {
  const name = useAuthSiteName();
  return (
    <p className="mt-4 flex items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
      <ShieldCheck className="h-4 w-4 text-[#ED1C24]" />
      Secured by {name} — আপনার তথ্য নিরাপদে সংরক্ষিত
    </p>
  );
}
