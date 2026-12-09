// v3 রিবিল্ড: স্লিম আইকন-রেল সাইডবার। ডিফল্টে শুধু আইকন (৭৬px), হোভার
// করলে বা পিন করলে পুরো মেনু (২৮৮px) খোলে। অ্যাকসেন্ট এখন লাল (#ED1C24),
// আগের টিল নয়। সব রুট/লেবেল আগের মতোই — শুধু চেহারা আর আচরণ নতুন।
import { Link, useRouterState } from "@tanstack/react-router";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Tags,
  Gift,
  Ticket,
  Layers,
  Bell,
  Send,
  LifeBuoy,
  Share2,
  Bitcoin,
  CreditCard,
  Images,
  Copyright,
  Users,
  Settings,
  Sparkles,
  ChevronRight,
  Menu,
  X,
  BarChart3,
  ShieldCheck,
  KeyRound,
  User as UserIcon,
  Activity,
  Database,
  Plug,
  Webhook,
  Boxes,
  Percent,
  WalletCards,
  ShieldAlert,
  FileText,
  DatabaseBackup,
  PanelLeftClose,
  PanelLeftOpen,
  Globe,
  TriangleAlert,
  Wrench,
  CheckCircle2,
  Banknote,
  LogOut,
} from "lucide-react";

import { useLang } from "@/lib/lang";
import { useAuth } from "@/lib/auth";
import { useLowStockCount } from "@/hooks/use-low-stock-count";

const SIDEBAR_SCROLL_STORAGE_KEY = "smfta-admin-sidebar-scroll-top";

type NavItem = {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  bn: string;
  en: string;
};

type NavGroup = {
  labelEn: string;
  labelBn: string;
  items: NavItem[];
};

export const navGroups: NavGroup[] = [
  {
    labelEn: "Overview",
    labelBn: "ওভারভিউ",
    items: [
      { to: "/admin", icon: LayoutDashboard, bn: "ড্যাশবোর্ড", en: "Dashboard" },
      { to: "/admin/ai-assistant", icon: Sparkles, bn: "AI সহকারী", en: "AI Assistant" },
    ],
  },
  {
    labelEn: "Store Management",
    labelBn: "স্টোর ম্যানেজমেন্ট",
    items: [
      { to: "/admin/orders", icon: ShoppingBag, bn: "অর্ডার", en: "Orders" },
      { to: "/admin/products", icon: Package, bn: "প্রোডাক্ট", en: "Products" },
      { to: "/admin/categories", icon: Tags, bn: "ক্যাটাগরি", en: "Categories" },
      { to: "/admin/offers", icon: Gift, bn: "অফার", en: "Offers" },
      { to: "/admin/redeem", icon: Ticket, bn: "রিডিম কোড", en: "Redeem Codes" },
      { to: "/admin/offer-types", icon: Layers, bn: "অফার টাইপ", en: "Offer Types" },
    ],
  },
  {
    labelEn: "Content",
    labelBn: "কন্টেন্ট",
    items: [
      { to: "/admin/sliders", icon: Images, bn: "স্লাইডার", en: "Sliders" },
      { to: "/admin/notice", icon: Bell, bn: "নোটিশ", en: "Notice" },
      { to: "/admin/support", icon: LifeBuoy, bn: "সাপোর্ট লিঙ্ক", en: "Support Links" },
      { to: "/admin/social", icon: Share2, bn: "সোশ্যাল মিডিয়া", en: "Social Media" },
      { to: "/admin/copyright", icon: Copyright, bn: "কপিরাইট", en: "Copyright" },
    ],
  },
  {
    labelEn: "Payments",
    labelBn: "পেমেন্টস",
    items: [
      { to: "/admin/payments", icon: CreditCard, bn: "পেমেন্ট", en: "Payments" },
      { to: "/admin/payment-verification", icon: ShieldCheck, bn: "পেমেন্ট যাচাই", en: "Payment Verification" },
      { to: "/admin/add-money", icon: Banknote, bn: "টাকা যোগ করুন", en: "Add Money" },
      { to: "/admin/crypto", icon: Bitcoin, bn: "ক্রিপ্টো সেটআপ", en: "Crypto Setup" },
    ],
  },
  {
    labelEn: "Operations",
    labelBn: "অপারেশনস",
    items: [
      { to: "/admin/support-tickets", icon: LifeBuoy, bn: "সাপোর্ট টিকিট", en: "Support Tickets" },
      { to: "/admin/inventory", icon: Boxes, bn: "ইনভেন্টরি", en: "Inventory" },
      { to: "/admin/wallet", icon: WalletCards, bn: "ওয়ালেট ও রিফান্ড", en: "Wallet & Refunds" },
      { to: "/admin/referrals", icon: Share2, bn: "রেফারেল", en: "Referrals" },
      { to: "/admin/notifications", icon: Bell, bn: "নোটিফিকেশন", en: "Notifications" },
    ],
  },
  {
    labelEn: "Marketing",
    labelBn: "মার্কেটিং",
    items: [
      { to: "/admin/coupons", icon: Percent, bn: "কুপন ও ডিসকাউন্ট", en: "Coupons & Discounts" },
      { to: "/admin/content", icon: FileText, bn: "কন্টেন্ট ম্যানেজার", en: "Content Manager" },
    ],
  },
  {
    labelEn: "Reports & Analytics",
    labelBn: "রিপোর্টস এন্ড অ্যানালিটিক্স",
    items: [
      { to: "/admin/reports", icon: BarChart3, bn: "রিপোর্ট", en: "Reports" },
      { to: "/admin/activity", icon: Activity, bn: "অ্যাকটিভিটি লগ", en: "Activity Log" },
    ],
  },
  {
    labelEn: "Users & Access",
    labelBn: "ব্যবহারকারী এন্ড অ্যাক্সেস",
    items: [
      { to: "/admin/users", icon: Users, bn: "ব্যবহারকারী", en: "Users" },
      { to: "/admin/roles", icon: ShieldCheck, bn: "রোল ও পারমিশন", en: "Roles & Permissions" },
    ],
  },
  {
    labelEn: "Integrations",
    labelBn: "ইন্টিগ্রেশনস",
    items: [
      { to: "/admin/partners", icon: Plug, bn: "পার্টনার API", en: "Partner API" },
      { to: "/admin/api-gateway", icon: Webhook, bn: "API কন্ট্রোল সেন্টার", en: "API Control Center" },
      { to: "/admin/telegram", icon: Send, bn: "টেলিগ্রাম", en: "Telegram" },
      { to: "/admin/payment-api-keys", icon: KeyRound, bn: "পেমেন্ট API কী", en: "Payment API Keys" },
    ],
  },
  {
    labelEn: "System",
    labelBn: "সিস্টেম",
    items: [
      { to: "/admin/databases", icon: Database, bn: "ডাটাবেস shards", en: "Database Shards" },
      { to: "/admin/live-domain", icon: Globe, bn: "লাইভ ডোমেন", en: "Live Domain" },
      { to: "/admin/maintenance", icon: Wrench, bn: "মেইনটেন্যান্স", en: "Maintenance" },
      { to: "/admin/settings", icon: Settings, bn: "সেটিংস", en: "Settings" },
      { to: "/admin/profile", icon: UserIcon, bn: "প্রোফাইল", en: "Profile" },
      { to: "/admin/security", icon: ShieldAlert, bn: "নিরাপত্তা কেন্দ্র", en: "Security Center" },
      { to: "/admin/data-tools", icon: DatabaseBackup, bn: "ডেটা ইমপোর্ট/এক্সপোর্ট", en: "Data Tools" },
    ],
  },
  {
    labelEn: "AI Configuration",
    labelBn: "AI কনফিগারেশন",
    items: [
      { to: "/admin/ai-settings", icon: KeyRound, bn: "AI সেটিংস", en: "AI Settings" },
      { to: "/admin/knowledge", icon: KeyRound, bn: "নলেজ বেস", en: "Knowledge Base" },
      { to: "/admin/ai-permissions", icon: ShieldCheck, bn: "AI পারমিশন", en: "AI Permissions" },
      { to: "/admin/seo-trust", icon: ShieldCheck, bn: "SEO ও ট্রাস্ট", en: "SEO & Trust" },
    ],
  },
];

export const navItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** Breadcrumb labels for a pathname, derived from the nav tree. */
export function navCrumbs(pathname: string): { label: string; to?: string }[] {
  const crumbs: { label: string; to?: string }[] = [{ label: "অ্যাডমিন", to: "/admin" }];
  for (const g of navGroups) {
    for (const item of g.items) {
      const active =
        item.to === "/admin"
          ? pathname === "/admin" || pathname === "/admin/"
          : pathname === item.to || pathname.startsWith(item.to + "/");
      if (active && item.to !== "/admin") {
        crumbs.push({ label: g.labelBn, to: undefined });
        crumbs.push({ label: item.bn, to: undefined });
        return crumbs;
      }
    }
  }
  return crumbs;
}

function readSavedSidebarScroll(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeSavedSidebarScroll(top: number) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, String(Math.max(0, Math.round(top))));
  } catch {}
}

export function AppSidebar({
  onNavigate,
  className = "",
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { lang, t } = useLang();
  const { signOut } = useAuth();
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const lowStockCount = useLowStockCount();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      setPinned(window.localStorage.getItem("admin-sidebar-pinned") === "true");
    } catch {}
  }, []);

  // Restore saved menu scroll position synchronously on mount/reopen so
  // selecting any section never resets the menu scroll back to the top.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const saved = readSavedSidebarScroll();
    if (saved > 0) {
      nav.scrollTop = saved;
    } else {
      const activeEl = nav.querySelector<HTMLElement>('[data-active="true"]');
      if (activeEl) {
        const navRect = nav.getBoundingClientRect();
        const itemRect = activeEl.getBoundingClientRect();
        if (itemRect.top < navRect.top || itemRect.bottom > navRect.bottom) {
          activeEl.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
        }
      }
    }
  }, []);

  // Keep scroll position stable across route changes too
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const saved = readSavedSidebarScroll();
    if (saved > 0 && Math.abs(nav.scrollTop - saved) > 2) {
      nav.scrollTop = saved;
    }
  }, [pathname]);

  const handleNavScroll = () => {
    const nav = navRef.current;
    if (nav) writeSavedSidebarScroll(nav.scrollTop);
  };

  const handleItemClick = () => {
    const nav = navRef.current;
    if (nav) writeSavedSidebarScroll(nav.scrollTop);
    onNavigate?.();
  };

  const togglePinned = () => {
    setPinned((value) => {
      const next = !value;
      try {
        window.localStorage.setItem("admin-sidebar-pinned", String(next));
      } catch {}
      return next;
    });
  };
  const expanded = pinned || hovered || !!onNavigate;
  return (
    <aside
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`relative flex h-full ${expanded ? "w-72" : "w-[4.75rem]"} shrink-0 flex-col overflow-hidden rounded-2xl bg-[#0B0F1A] text-slate-300 shadow-xl shadow-slate-950/20 transition-[width] duration-200 ${className}`}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-[#ED1C24]/70 to-transparent" />
      <div className="flex items-center gap-2.5 px-3 py-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#ED1C24] to-[#B91C1C] text-white shadow-lg shadow-[#ED1C24]/40 ring-1 ring-white/15 transition-transform hover:scale-[1.04] active:scale-[0.97]">
          <Sparkles className="h-[18px] w-[18px]" />
        </div>
        {expanded && (
          <div className="min-w-0 leading-tight">
            <div className="text-[15px] font-bold tracking-tight text-white">SMFTA SHOP</div>
            <div className="text-[10.5px] font-medium text-slate-400">
              {t("অ্যাডমিন কনসোল", "Admin console")}
            </div>
          </div>
        )}
        {expanded && !onNavigate && (
          <button
            type="button"
            onClick={togglePinned}
            title={
              pinned
                ? t("সাইডবার ছোট রাখুন", "Keep sidebar collapsed")
                : t("সাইডবার খোলা রাখুন", "Keep sidebar open")
            }
            className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
          >
            {pinned ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>
        )}
      </div>

      {expanded && (
        <div className="mt-3 px-4 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          {t("মেনু", "Menu")}
        </div>
      )}

      <nav
        ref={navRef}
        onScroll={handleNavScroll}
        data-admin-sidebar-nav="true"
        className="mt-1.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2 [scrollbar-width:thin] [scrollbar-color:rgb(100_116_139/0.4)_transparent]"
      >
        {navGroups.map((group) => (
          <Fragment key={group.labelEn}>
            {expanded && (
              <div className="mt-4 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 first:mt-0">
                {t(group.labelBn, group.labelEn)}
              </div>
            )}
            {group.items.map((n) => {
              const active =
                n.to === "/admin"
                  ? pathname === "/admin" || pathname === "/admin/"
                  : pathname === n.to || pathname.startsWith(n.to + "/");
              const label = lang === "bn" ? n.bn : n.en;
              const badge = n.to === "/admin/inventory" && lowStockCount > 0 ? lowStockCount : 0;
              return (
                <Link
                  key={n.to}
                  to={n.to as never}
                  resetScroll={false}
                  data-active={active ? "true" : "false"}
                  onClick={handleItemClick}
                  title={expanded ? undefined : label}
                  className={`admin-sidebar-item group relative flex items-center gap-3 ${expanded ? "px-3" : "justify-center px-2"} rounded-xl py-2.5 text-[13px] font-medium transition-colors active:scale-[0.98] ${
                    active
                      ? "bg-gradient-to-r from-[#ED1C24] to-[#C8102E] text-white shadow-lg shadow-[#ED1C24]/40"
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {active && (
                    <span aria-hidden className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[#FF4D4D] shadow-[0_0_10px_2px_rgb(237_28_36/0.8)]" />
                  )}
                  <n.icon
                    className={`h-[17px] w-[17px] shrink-0 ${active ? "text-white" : "text-slate-500 group-hover:text-slate-300"}`}
                  />
                  {expanded && <span className="flex-1 truncate">{label}</span>}
                  {expanded && badge > 0 && (
                    <span
                      className="v9-badge-pop grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-amber-950"
                      title={t("কম স্টক", "Low stock")}
                    >
                      {badge}
                    </span>
                  )}
                  {active && expanded && badge === 0 && (
                    <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                  )}
                  {!expanded && badge > 0 && (
                    <span className="v9-badge-pop absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-amber-950">
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </Fragment>
        ))}
      </nav>

      {expanded &&
        (lowStockCount > 0 ? (
          <Link
            to={"/admin/inventory" as never}
            resetScroll={false}
            onClick={handleItemClick}
            className="mx-2.5 mb-2.5 flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3.5 text-left shadow-lg shadow-black/40 transition-all hover:-translate-y-0.5 hover:bg-amber-400/15"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <span className="block text-xs font-semibold text-amber-200">
                {t("স্টক সতর্কতা", "Stock alert")}
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-amber-200/70">
                {t(`${lowStockCount}টি প্রোডাক্টের স্টক কম — এখনই দেখুন`, `${lowStockCount} products are low on stock — review now`)}
              </span>
            </span>
          </Link>
        ) : (
          <div className="mx-2.5 mb-2 flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.03] px-3.5 py-2.5 text-[11px] font-medium text-slate-400">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            {t("সব প্রোডাক্টের স্টক ঠিক আছে", "All product stock levels are OK")}
          </div>
        ))}
      <div className="border-t border-white/10 p-2.5">
        <button
          type="button"
          data-testid="admin-sidebar-logout"
          onClick={async () => {
            try {
              window.sessionStorage.setItem("smfta_admin_logged_out", "1");
            } catch {}
            await signOut();
            window.location.replace("/");
          }}
          title={expanded ? undefined : t("লগআউট", "Sign out")}
          className={`flex w-full items-center gap-3 ${expanded ? "px-3" : "justify-center px-2"} rounded-xl py-2.5 text-[13px] font-medium text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300`}
        >
          <LogOut className="h-[17px] w-[17px] shrink-0" />
          {expanded && <span className="flex-1 text-left truncate">{t("লগআউট", "Sign out")}</span>}
        </button>
      </div>
    </aside>
  );
}

export function MobileSidebar() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-card text-foreground lg:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-4 w-4" />
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9990] lg:hidden">
            <div
              className="site-fade-in absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => setOpen(false)}
            />
            <div
              className="site-drawer-in-left absolute left-3 top-3 w-72 max-w-[calc(100vw-1.5rem)]"
              style={{ height: "calc(100dvh - 1.5rem)" }}
            >
              <div className="relative h-full">
                <AppSidebar className="w-full" onNavigate={() => setOpen(false)} />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="absolute -right-3 -top-3 grid h-8 w-8 place-items-center rounded-full bg-[#ED1C24] text-white shadow-lg shadow-[#ED1C24]/40"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
