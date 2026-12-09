import { Outlet, Link, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Bell,
  Settings,
  Sparkles,
  Moon,
  Sun,
  User as UserIcon,
  LogOut,
  ShieldCheck,
  Loader2,
  ChevronRight,
} from "lucide-react";
import { AppSidebar, MobileSidebar, navCrumbs } from "@/components/dashboard/app-sidebar";
import { LangToggle, useLang } from "@/lib/lang";
import { useAuth } from "@/lib/auth";
import { AdminCommandPalette } from "@/components/dashboard/admin-command-palette";
import { AdminNotifications } from "@/components/dashboard/admin-notifications";

function useAdminScrollRestore(key: string) {
  const activeKeyRef = useRef(key);
  const restoringRef = useRef(false);

  // Continuously save scroll position for the active section BEFORE navigation
  useEffect(() => {
    activeKeyRef.current = key;
    const onScroll = () => {
      if (restoringRef.current) return;
      try {
        sessionStorage.setItem(`admin-scroll:${activeKeyRef.current}`, String(window.scrollY));
      } catch {}
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [key]);

  // Restore target section's saved scroll position without forcing unexpected jump to top
  useEffect(() => {
    let savedNum = 0;
    try {
      const saved = sessionStorage.getItem(`admin-scroll:${key}`);
      savedNum = saved ? parseInt(saved, 10) : 0;
    } catch {}
    if (Number.isFinite(savedNum) && savedNum > 0) {
      restoringRef.current = true;
      const raf1 = requestAnimationFrame(() => {
        window.scrollTo({ top: savedNum, behavior: "instant" as ScrollBehavior });
        requestAnimationFrame(() => {
          restoringRef.current = false;
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        restoringRef.current = false;
      };
    }
    return undefined;
  }, [key]);
}

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin Panel — SMFTA SHOP" },
      { name: "description", content: "SMFTA SHOP admin dashboard." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  const { t } = useLang();
  const { session, loading, isSuperAdmin, loadError, refresh } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // Per-route scroll restore
  useAdminScrollRestore(pathname);

  const [dark, setDark] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // থিম পড়া + প্রয়োগ — useLayoutEffect, যাতে প্রথম paint-এর আগেই dark
  // ক্লাস লাগে। আগের useEffect-পাঠে রেস ছিল: mount-এ write-effect
  // dark=false নিয়ে "light" লিখে ফেলত, আর read-এর setDark(true)
  // তার আগেই হারিয়ে যেত (রিলোডে ডার্ক মোড ফিরত না)। write-effect
  // প্রথমবার skip করে, যাতে remount-এও stored মান নষ্ট না হয়।
  const themeFirstWrite = useRef(true);
  useLayoutEffect(() => {
    try {
      const stored = window.localStorage.getItem("panel-theme");
      const next =
        stored === "dark" || stored === "light"
          ? stored === "dark"
          : window.matchMedia("(prefers-color-scheme: dark)").matches;
      setDark(next);
      document.documentElement.classList.toggle("dark", next);
    } catch {}
  }, []);
  useEffect(() => {
    if (themeFirstWrite.current) {
      themeFirstWrite.current = false;
      return;
    }
    if (dark) {
      document.documentElement.classList.add("dark");
      try {
        window.localStorage.setItem("panel-theme", "dark");
      } catch {}
    } else {
      document.documentElement.classList.remove("dark");
      try {
        window.localStorage.setItem("panel-theme", "light");
      } catch {}
    }
  }, [dark]);

  useEffect(() => {
    // /admin/setup is exempt from the gate (see below) — it must stay
    // reachable while no admin/session exists yet.
    if (pathname === "/admin/setup") return;
    if (!loading && !session) {
      if (typeof window !== "undefined" && window.sessionStorage.getItem("smfta_admin_logged_out") === "1") {
        window.sessionStorage.removeItem("smfta_admin_logged_out");
        navigate({ to: "/" as never, replace: true }).catch(() => {});
        return;
      }
      navigate({ to: "/auth", search: { mode: "login", from: "/admin" } as never, replace: true }).catch(() => {});
    }
  }, [loading, session, navigate, pathname]);

  // First-run setup (/admin/setup) must NOT go through the admin gate below:
  // when no admin exists yet there is no session and no admin_access row,
  // so the gate would redirect to /auth forever. The setup page itself
  // redirects to /auth once an admin exists (see admin/setup.tsx).
  if (pathname === "/admin/setup") {
    return (
      <div className="admin-scope min-h-screen w-full text-foreground">
        <Outlet />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-scope min-h-screen w-full text-foreground">
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="admin-scope min-h-screen w-full text-foreground">
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  // A6 — প্রোফাইল/রোল লোড ফেল করলে চিরকাল স্পিনার নয়: বাংলা এরর + আবার
  // চেষ্টা করার বোতাম। (loadUserData নিজে throw করে না; এরর loadError-এ
  // আসে।) এই চেক access-denied চেকের আগে — লোড ফেল করলে isSuperAdmin
  // জানা যায় না, তাই "প্রবেশ নিষেধ" দেখানো ভুল হতো।
  if (loadError) {
    return (
      <div className="admin-scope min-h-screen w-full text-foreground">
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="glass-panel max-w-md p-8 text-center">
            <ShieldCheck className="mx-auto h-10 w-10 text-accent" />
            <h1 className="mt-3 text-lg font-bold">{t("লোড করা যায়নি", "Could not load")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
            <button
              onClick={() => refresh()}
              className="ink-pill mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              {t("আবার চেষ্টা করুন", "Try again")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="admin-scope min-h-screen w-full text-foreground">
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="glass-panel max-w-md p-8 text-center">
            <ShieldCheck className="mx-auto h-10 w-10 text-accent" />
            <h1 className="mt-3 text-lg font-bold">{t("প্রবেশ নিষিদ্ধ", "Access denied")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t(
                // S4 — admin_access-ই admin-এর সংজ্ঞা (ক্লায়েন্টে)।
                "শুধু অনুমোদিত অ্যাডমিন অ্যাকাউন্ট দিয়ে এখানে প্রবেশ করা যাবে।",
                "Only the approved admin account can enter this area.",
              )}
            </p>
            <Link
              to="/"
              className="ink-pill mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              {t("হোমে ফিরে যান", "Go home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-scope min-h-screen w-full text-foreground">
      <div className="mx-auto flex max-w-[1680px] gap-4 p-3 md:gap-5 md:p-5 xl:p-6">
        <div className="sticky top-4 hidden h-[calc(100vh-2rem)] lg:block">
          <AppSidebar />
        </div>

        <main className="flex min-w-0 flex-1 flex-col gap-4 md:gap-5">
          <header className="glass-3d sticky top-3 z-40 flex min-h-[3.5rem] items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 shadow-[0_1px_2px_rgb(15_23_42/0.05)] md:px-4">
            <MobileSidebar />
            <nav className="hidden min-w-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground md:flex">
              {navCrumbs(pathname).map((c, i, arr) => (
                <span key={`${c.label}-${i}`} className="flex items-center gap-1.5">
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />}
                  {c.to && i < arr.length - 1 ? (
                    <Link to={c.to as never} className="hover:text-foreground hover:underline">
                      {c.label}
                    </Link>
                  ) : (
                    <span className={i === arr.length - 1 ? "font-semibold text-foreground" : ""}>
                      {c.label}
                    </span>
                  )}
                </span>
              ))}
            </nav>
            <div className="ml-auto flex flex-1 items-center gap-1.5 md:ml-6 md:flex-none md:flex-1">
              <button type="button" onClick={() => setCommandOpen(true)} className="hidden h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 text-left text-muted-foreground shadow-[inset_0_2px_4px_rgb(15_23_42/0.06)] transition-colors hover:bg-muted focus-visible:border-[#ED1C24]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ED1C24]/50 md:flex">
                <Search className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1 truncate text-xs">{t("পেজ, অর্ডার, ইউজার, প্রোডাক্ট খুঁজুন…", "Search pages, orders, users, products…")}</span>
                <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
              </button>
              <button type="button" onClick={() => setCommandOpen(true)} className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted md:hidden" aria-label={t("খুঁজুন", "Search")}><Search className="h-4 w-4" /></button>
              <AdminNotifications />
              <LangToggle />
              <button
                onClick={() => setDark((d) => !d)}
                className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-all hover:bg-muted hover:text-foreground hover:ring-2 hover:ring-[#ED1C24]/30 active:scale-95"
                aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <Link
                to={"/admin/settings" as never}
                className="hidden h-10 w-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground hover:ring-2 hover:ring-[#ED1C24]/30 sm:grid"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
              </Link>
              <UserMenu />
            </div>
          </header>

          <div id="admin-section-content" className="admin-page mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-4 md:gap-5">
            <Outlet />
          </div>

          <footer className="pb-4 pt-2 text-center text-[11px] text-muted-foreground">
            {t(
              "© ২০২৬ SMFTA SHOP অ্যাডমিন প্যানেল — সর্বস্বত্ব সংরক্ষিত।",
              "© 2026 SMFTA SHOP Admin Panel — All rights reserved.",
            )}
          </footer>
        </main>
      </div>
      <AdminCommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}

function UserMenu() {
  const { t } = useLang();
  const { profile, user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const displayName = profile?.name || user?.email || "";
  const initial = (displayName || "?").slice(0, 1).toUpperCase();
  const avatarUrl = profile?.avatar_url;

  const openMenu = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: window.innerWidth - r.right });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        onClick={openMenu}
        className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#ED1C24] to-[#B91C1C] text-[13px] font-bold text-white shadow-md shadow-[#ED1C24]/30 ring-2 ring-[#ED1C24]/25"
        aria-label="Account"
      >
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          initial
        )}
      </button>
      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[9990]" onClick={() => setOpen(false)} />
            <div
              className="fixed z-[9991] w-64 overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
              style={{ top: pos.top, right: pos.right }}
            >
              <div className="flex items-center gap-3 border-b border-border p-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#ED1C24] to-[#B91C1C] text-sm font-bold text-white shadow-md shadow-[#ED1C24]/30">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initial
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-bold">{displayName}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{user?.email}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span className="rounded-full bg-[#ED1C24]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#ED1C24]">
                      Admin
                    </span>
                  </div>
                </div>
              </div>
              <div className="p-1.5">
                <Link
                  to={"/admin/profile" as never}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] hover:bg-muted"
                >
                  <UserIcon className="h-4 w-4" /> {t("প্রোফাইল", "Profile")}
                </Link>
                <Link
                  to={"/admin/roles" as never}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] hover:bg-muted"
                >
                  <ShieldCheck className="h-4 w-4" /> {t("রোল ও পারমিশন", "Roles & Permissions")}
                </Link>
                <button
                  onClick={async () => {
                    setOpen(false);
                    try {
                      window.sessionStorage.setItem("smfta_admin_logged_out", "1");
                    } catch {}
                    await signOut();
                    window.location.replace("/");
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <LogOut className="h-4 w-4" /> {t("লগআউট", "Sign out")}
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
