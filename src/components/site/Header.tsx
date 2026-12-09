// JineShop header: sticky white bar. Left: JineShop diamond emblem + "JIN ESHOP"
// wordmark. Right: "Topup", "Contact Us", and deep navy "Login" button (or Wallet
// pill + account avatar when signed in).
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BadgePercent,
  Gamepad2,
  LifeBuoy,
  LogOut,
  Package,
  PhoneCall,
  ShieldCheck,
  Ticket,
  User as UserIcon,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSiteBranding } from "@/hooks/use-site-branding";
import { supabase } from "@/lib/db";
import { JineShopMark } from "./product-art";

function initialsOf(name: string, email: string | undefined): string {
  const src = (name || email || "U").trim();
  const parts = src
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .slice(0, 2);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return (parts[0]![0] ?? "U").toUpperCase();
  return parts.map((w) => w[0]!.toUpperCase()).join("");
}

export function Header() {
  const { user, profile, isAdmin, signOut } = useAuth();
  const branding = useSiteBranding();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const siteName = (branding.site_name || "SMFTA SHOP").trim();
  const isDefaultName =
    siteName.toLowerCase() === "smfta shop" ||
    siteName.toLowerCase() === "jineshop" ||
    siteName.toLowerCase() === "jin eshop";
  const siteTagline = (branding.site_tagline || "Instant Top-Up Store")
    .replace(/^(?:SMFTA\s*SHOP|JineShop|JIN\s*ESHOP|MSFTA\s*SHOP)\s*[-–—:|•]\s*/i, "")
    .trim() || "Instant Top-Up Store";

  useEffect(() => {
    if (!user?.id) {
      setDisplayName("");
      setBalance(null);
      return;
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("full_name,name,balance")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }: any) => {
        if (cancelled) return;
        const row = data as { full_name?: string | null; name?: string | null; balance?: unknown } | null;
        setDisplayName(row?.full_name || row?.name || profile?.full_name || "");
        setBalance(Number(row?.balance ?? 0));
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, profile?.full_name]);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await signOut();
    navigate({ to: "/" });
  };

  const drawerItems = [
    { to: "/profile" as const, label: "My Account", icon: UserIcon },
    { to: "/orders" as const, label: "My Orders", icon: Package },
    { to: "/codes" as const, label: "My Codes", icon: Ticket },
    { to: "/wallet" as const, label: "Add Money", icon: Wallet },
    { to: "/support" as const, label: "Support", icon: LifeBuoy },
  ];

  return (
    <header className="sticky top-0 z-40 w-full max-w-full border-b border-[#E5E7EB] bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-13 w-full max-w-[1200px] items-center justify-between gap-2 px-3 sm:h-16 sm:px-4">
        {/* Left: Brand emblem + live site name from Admin Settings */}
        <Link
          to="/"
          className="flex min-w-0 shrink-0 items-center gap-2"
          aria-label={`${siteName} — home`}
        >
          {branding.logo_url ? (
            <img
              src={branding.logo_url}
              alt={siteName}
              className="h-7 w-7 shrink-0 rounded-lg object-cover sm:h-9 sm:w-9"
            />
          ) : (
            <JineShopMark className="h-7 w-7 shrink-0 sm:h-9 sm:w-9" />
          )}
          <div className="flex flex-col leading-none">
            <span className="text-sm font-black tracking-tight text-[#1E1B4B] sm:text-lg">
              {isDefaultName ? (
                <>
                  <span className="text-[#4F46E5]">SMFTA</span> SHOP
                </>
              ) : (
                siteName
              )}
            </span>
            <span className="hidden max-w-[180px] truncate text-[9px] font-bold uppercase tracking-widest text-[#6B7280] sm:block">
              {siteTagline}
            </span>
          </div>
        </Link>

        {/* Right: Topup + Contact Us + Login / Wallet */}
        <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-4">
          <Link
            to="/shop"
            data-testid="header-topup-link"
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold text-[#1E1B4B] transition hover:bg-slate-100 sm:px-2.5 sm:text-sm"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-[#4F46E5] sm:h-4 sm:w-4" />
            <span>Topup</span>
          </Link>

          <Link
            to="/contact"
            className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#1E1B4B] transition hover:bg-slate-100 sm:inline-flex sm:text-sm"
          >
            <PhoneCall className="h-3.5 w-3.5 text-[#4F46E5] sm:h-4 sm:w-4" />
            <span>Contact Us</span>
          </Link>

          {user ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                to="/wallet"
                aria-label="Wallet — add money"
                className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1E1B4B] px-2.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#312E81] active:scale-[0.98] sm:h-9 sm:gap-1.5 sm:px-3.5 sm:text-sm"
              >
                <Wallet className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>{balance === null ? "0৳" : `${balance.toLocaleString("en-IN")}৳`}</span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open account menu"
                className="grid h-8 w-8 place-items-center rounded-full bg-[#EEF2FF] text-xs font-black text-[#1E1B4B] ring-1 ring-[#C7D2FE] transition hover:bg-[#E0E7FF] sm:h-9 sm:w-9 sm:text-sm"
              >
                {initialsOf(displayName, user.email)}
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              search={{ mode: "login" } as never}
              aria-label="Login"
              className="inline-flex h-8 items-center justify-center rounded-md bg-[#1E1B4B] px-3.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#312E81] active:scale-[0.98] sm:h-9 sm:px-4 sm:text-sm"
            >
              Login
            </Link>
          )}
        </div>
      </div>

      {/* Account drawer */}
      {drawerOpen && user && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Account menu">
          <button
            type="button"
            aria-label="Close account menu"
            onClick={() => setDrawerOpen(false)}
            className="site-fade-in absolute inset-0 bg-black/50"
          />
          <div className="site-drawer-in absolute end-0 top-0 flex h-full w-[360px] max-w-[90vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-end p-3">
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDrawerOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-full text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col items-center px-6 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-[#EEF2FF] text-xl font-black text-[#1E1B4B]">
                {initialsOf(displayName, user.email)}
              </span>
              <div className="mt-3 truncate text-lg font-black text-[#111827]">
                {displayName || user.email?.split("@")[0] || "My Account"}
              </div>
              <div className="mt-0.5 truncate text-sm text-[#6B7280]">{user.email}</div>
            </div>
            <nav className="mt-6 flex-1 space-y-1 overflow-y-auto px-4">
              {drawerItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-[#111827] transition hover:bg-[#F3F4F6]"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                    <item.icon className="h-4 w-4" />
                  </span>
                  {item.label}
                </Link>
              ))}

              <Link
                to="/offers"
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-[#111827] transition hover:bg-[#F3F4F6]"
              >
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                  <BadgePercent className="h-4 w-4" />
                </span>
                Special Offers
              </Link>

              {isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-[#E11D48] transition hover:bg-red-50"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-red-50 text-[#E11D48]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  Admin Panel
                </Link>
              )}
            </nav>
            <div className="border-t border-[#E5E7EB] p-4">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E1B4B] px-4 py-3 text-sm font-black text-white transition hover:bg-[#312E81] active:scale-[0.98]"
              >
                <LogOut className="h-4 w-4" /> Logout
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
