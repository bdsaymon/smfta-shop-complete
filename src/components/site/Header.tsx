// v7 — reference-style header: sticky white bar. Left: mascot logo tile +
// black "MSFTA SHOP" banner. Centre (desktop): SOCIAL / SUBSCRIPTION nav.
// Right: RED wallet pill (links to /wallet) + light-blue initials avatar —
// clicking the avatar opens the account drawer (right slide-in panel);
// logged out shows a grey user circle linking to /auth. Red notice bar on top.
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BadgePercent,
  LifeBuoy,
  LogOut,
  Package,
  Ticket,
  User as UserIcon,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSiteBranding } from "@/hooks/use-site-branding";
import { supabase } from "@/integrations/supabase/client";
import { MSFTA_MASCOT } from "./product-art";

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
  const { user } = useAuth();
  // v9.2 — সাইটের নাম/লোগো অ্যাডমিনের ব্র্যান্ডিং সেটিংস থেকে আসে
  // (app_config: site_name / logo_url); আগে হার্ডকোড "MSFTA SHOP" +
  // মাসকট ছবি ছিল, তাই নাম বদলালে হেডার বদলাত না।
  const { site_name, logo_url } = useSiteBranding();
  const siteName = (site_name || "MSFTA SHOP").trim();
  const logoSrc = logo_url?.trim() || MSFTA_MASCOT;
  const navigate = useNavigate();
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!user?.id) {
      setDisplayName("");
      setBalance(null);
      return;
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("full_name,balance")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const row = data as { full_name?: string | null; balance?: unknown } | null;
        setDisplayName(row?.full_name ?? "");
        setBalance(Number(row?.balance ?? 0));
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await supabase.auth.signOut();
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
    <header className="sticky top-0 z-40 w-full max-w-full">
      {/* Notice bar — bright red strip, white Bangla text, dismissible */}
      {!noticeDismissed && (
        <div className="site-slide-down relative flex items-center justify-center gap-2 bg-[#ED1C24] px-8 py-2 text-center text-[12px] font-bold text-white">
          <span className="truncate">দ্রুত ডেলিভারি ১–৬ ঘণ্টা • নিরাপদ পেমেন্ট • ২৪/৭ সাপোর্ট</span>
          <button
            type="button"
            aria-label="Close notice"
            onClick={() => setNoticeDismissed(true)}
            className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-white/80 hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-2 px-4">
          {/* Left: mascot tile + black banner */}
          <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2" aria-label={`${siteName} — home`}>
            <img
              src={logoSrc}
              alt=""
              className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-[#E5E7EB]"
            />
            <span className="rounded-md bg-black px-2.5 py-1.5 text-sm font-black tracking-wide text-white sm:text-base">
              {siteName}
            </span>
          </Link>

          {/* Centre nav — desktop only */}
          <nav className="ms-6 hidden min-w-0 flex-1 items-center justify-center gap-8 lg:flex">
            <Link
              to="/category/$key"
              params={{ key: "social" } as never}
              className="site-nav-link text-[13px] font-bold uppercase tracking-wide text-[#6B7280] transition-colors hover:text-[#ED1C24]"
            >
              Social
            </Link>
            <Link
              to="/category/$key"
              params={{ key: "subscription" } as never}
              className="site-nav-link text-[13px] font-bold uppercase tracking-wide text-[#6B7280] transition-colors hover:text-[#ED1C24]"
            >
              Subscription
            </Link>
          </nav>

          {/* Right: red wallet pill + avatar circle */}
          <div className="ms-auto flex shrink-0 items-center gap-2 lg:ms-0">
            <Link
              to="/wallet"
              aria-label="Wallet — add money"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#ED1C24] px-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#C81E1E] active:scale-[0.98]"
            >
              <Wallet className="h-4 w-4" />
              <span>{balance === null ? "0৳" : `${balance.toLocaleString("en-IN")}৳`}</span>
            </Link>
            {user ? (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open account menu"
                className="grid h-10 w-10 place-items-center rounded-full bg-[#DBEAFE] text-sm font-black text-[#1E40AF] ring-1 ring-[#BFDBFE] transition hover:bg-[#BFDBFE]"
              >
                {initialsOf(displayName, user.email)}
              </button>
            ) : (
              <Link
                to="/auth"
                search={{ mode: "login" } as never}
                aria-label="Login"
                className="grid h-10 w-10 place-items-center rounded-full bg-[#F3F4F6] text-[#6B7280] ring-1 ring-[#E5E7EB] transition hover:bg-[#E5E7EB]"
              >
                <UserIcon className="h-5 w-5" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Account drawer — right slide-in ~360px panel with dimmed overlay */}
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
              <span className="grid h-16 w-16 place-items-center rounded-full bg-[#DBEAFE] text-xl font-black text-[#1E40AF]">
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
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#FEF2F2] text-[#ED1C24]">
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
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#FEF2F2] text-[#ED1C24]">
                  <BadgePercent className="h-4 w-4" />
                </span>
                Offers
              </Link>
            </nav>
            <div className="border-t border-[#E5E7EB] p-4">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#ED1C24] px-4 py-3 text-sm font-black text-white transition hover:bg-[#C81E1E] active:scale-[0.98]"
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
