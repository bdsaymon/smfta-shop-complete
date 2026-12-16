import { Link, useRouterState } from "@tanstack/react-router";
import { Asterisk, Home, PlusCircle, Package, User } from "lucide-react";

// v6 — reference-style bottom nav: 5 equal items, no centre FAB.
// Home / Add Money / My Orders / My Codes / Profile. Active item is red.
export function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = [
    { to: "/" as const, label: "Home", icon: Home },
    { to: "/wallet" as const, label: "Add Money", icon: PlusCircle },
    { to: "/orders" as const, label: "My Orders", icon: Package },
    { to: "/codes" as const, label: "My Codes", icon: Asterisk },
    { to: "/profile" as const, label: "Profile", icon: User },
  ];
  const isActive = (to: string) =>
    to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E5E7EB] bg-white shadow-[0_-4px_16px_rgb(17_24_39/0.06)] md:hidden"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-between px-1 py-1">
        {items.map((it) => {
          const Icon = it.icon;
          const active = isActive(it.to);
          return (
            <Link
              key={it.to}
              to={it.to}
              aria-label={it.label}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1 transition-all active:scale-95 ${
                active ? "site-nav-active text-[#ED1C24]" : "text-[#6B7280] hover:text-[#111827]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
              <span className="truncate text-[10px] font-bold leading-tight">{it.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
