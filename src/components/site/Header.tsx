import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BadgePercent,
  LifeBuoy,
  LogOut,
  Package,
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
        const row = data as {
          full_name?: string | null;
          name?: string | null;
          balance?: unknown;
        } | null;
        setDisplayName(row?.full_name || row?.name || profile?.full_name || "");
        setBalance(Number(row?.balance ?? 0));
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, profile?.full_name, profile?.name]);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await signOut();
    navigate({ to: "/" });
  };

  const drawerItems = [
    { to: "/profile" as const, label: "My Account", icon: UserIcon },
    { to: "/wallet" as const, label: "Add Money", icon: Wallet },
    { to: "/orders" as const, label: "My Orders", icon: Package },
    { to: "/codes" as const, label: "My Codes", icon: Ticket },
    { to: "/offers" as const, label: "Special Offers", icon: BadgePercent },
    { to: "/support" as const, label: "Support", icon: LifeBuoy },
  ];

  return (
    <header className="sticky top-0 z-40 w-full max-w-full border-b border-[#E5E7EB] bg-white">
      <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-3 px-3 sm:h-16 sm:px-4">
        {/* Left: Brand */}
        <Link
          to="/"
          className="flex min-w-0 shrink-0 items-center gap-2"
          aria-label={`${siteName} — home`}
        >
          {branding.logo_url ? (
            <img
              src={branding.logo_url}
              alt={siteName}
              className="h-8 w-8 shrink-0 rounded-lg object-cover"
            />
          ) : (
            <JineShopMark className="h-8 w-8 shrink-0" />
          )}
          <span className="text-base font-black tracking-tight text-[#1E1B4B] sm:text-lg">
            {isDefaultName ? (
              <>
                <span className="text-[#4F46E5]">SMFTA</span> SHOP
              </>
            ) : (
              siteName
            )}
          </span>
        </Link>

        {/* Center/Right: Clean Primary Links + Account Action */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            <Link
              to="/shop"
              data-testid="header-topup-link"
              className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[#374151] transition hover:bg-[#F3F4F6] hover:text-[#1E1B4B]"
            >
              Topup
            </Link>
            <Link
              to="/offers"
              className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[#374151] transition hover:bg-[#F3F4F6] hover:text-[#1E1B4B]"
            >
              Offers
            </Link>
            <Link
              to="/contact"
              className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[#374151] transition hover:bg-[#F3F4F6] hover:text-[#1E1B4B]"
            >
              Contact
            </Link>
          </nav>

          {/* Compact mobile Topup link */}
          <Link
            to="/shop"
            className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#374151] transition hover:bg-[#F3F4F6] md:hidden"
          >
            Topup
          </Link>

          {user ? (
            <div className="ms-1 flex items-center gap-2">
              <Link
                to="/wallet"
                aria-label="Wallet — add money"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E1B4B] px-3 text-xs font-bold tabular-nums text-white transition hover:bg-[#312E81] sm:px-3.5 sm:text-sm"
              >
                <Wallet className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>{balance === null ? "0৳" : `${balance.toLocaleString("en-IN")}৳`}</span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open account menu"
                className="grid h-9 w-9 place-items-center rounded-full border border-[#E5E7EB] bg-[#EEF2FF] text-xs font-black text-[#1E1B4B] transition hover:bg-[#E0E7FF]"
              >
                {initialsOf(displayName, user.email)}
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              search={{ mode: "login" } as never}
              aria-label="Login"
              className="ms-1 inline-flex h-9 items-center justify-center rounded-lg bg-[#1E1B4B] px-4 text-xs font-bold text-white transition hover:bg-[#312E81] sm:text-sm"
            >
              Login
            </Link>
          )}
        </div>
      </div>

      {/* Account drawer */}
      {drawerOpen && user && (
        <div
          className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
          aria-label="Account menu"
        >
          <button
            type="button"
            aria-label="Close account menu"
            onClick={() => setDrawerOpen(false)}
            className="site-fade-in absolute inset-0 bg-black/45"
          />
          <div className="site-drawer-in absolute end-0 top-0 flex h-full w-[320px] max-w-[88vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-4">
              <span className="text-sm font-black text-[#1E1B4B]">Account</span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDrawerOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 border-b border-[#F3F4F6] px-5 py-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#EEF2FF] text-sm font-black text-[#1E1B4B]">
                {initialsOf(displayName, user.email)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-[#111827]">
                  {displayName || user.email?.split("@")[0] || "My Account"}
                </div>
                <div className="truncate text-xs text-[#6B7280]">{user.email}</div>
              </div>
            </div>

            <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
              {drawerItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-[#374151] transition hover:bg-[#F3F4F6] hover:text-[#1E1B4B]"
                >
                  <item.icon className="h-4 w-4 shrink-0 text-[#6B7280]" />
                  {item.label}
                </Link>
              ))}

              {isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-[#ED1C24] transition hover:bg-rose-50"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Admin Panel
                </Link>
              )}
            </nav>

            <div className="border-t border-[#E5E7EB] p-4">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-4 py-2.5 text-sm font-bold text-[#374151] transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#ED1C24]"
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
