import "../lib/uuid-polyfill";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import appCss from "../styles.css?url";
import { reportAppError } from "../lib/error-reporting";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { BottomNav } from "@/components/site/BottomNav";
import { NoticePopup } from "@/components/site/NoticePopup";
import { SiteAssistant } from "@/components/site/SiteAssistant";
import { InstallAppBar } from "@/components/site/InstallAppBar";
import { Toaster } from "@/components/ui/sonner";
import { MessageCircle, WifiOff } from "lucide-react";
import { applyDirection, hydrateClientLanguage } from "@/i18n";
import { AuthProvider } from "@/lib/auth";
import { CountryProvider } from "@/lib/country";
import { LangProvider } from "@/lib/lang";
import { supabase } from "@/lib/db";
import { useSiteBranding, seedBranding } from "@/hooks/use-site-branding";
import { registerServiceWorker } from "@/lib/register-sw";
import { getSiteBrandingServer } from "@/lib/branding.functions";
import { getMaintenanceSettingsServer } from "@/lib/maintenance.functions";
import { getTrustContent } from "@/lib/trust.functions";
import { MaintenancePage } from "@/components/site/MaintenancePage";
import { siteUrl as getSiteUrl } from "@/lib/site-url";

function NotFoundComponent() {
  const { t } = useTranslation();
  useEffect(() => {
    hydrateClientLanguage();
  }, []);
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold">404</h1>
        <p className="mt-2 text-muted-foreground">{t("common.notFound")}</p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          {t("common.home")}
        </Link>
      </div>
    </div>
  );
}

const CHUNK_RELOAD_KEY = "smfta_chunk_reload_at";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|ChunkLoadError/i.test(
    msg,
  );
}

function tryReloadForDynamicImport(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    const now = Date.now();
    if (!Number.isFinite(last) || now - last > CHUNK_RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    window.location.reload();
    return true;
  }
  return false;
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  const isChunkErr = isDynamicImportError(error);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (isChunkErr && tryReloadForDynamicImport()) {
      setReloading(true);
      return;
    }
    reportAppError(error, { boundary: "root" });
  }, [error, isChunkErr]);

  if (reloading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="max-w-md text-center">
          <h1 className="text-lg font-semibold">Updating SMFTA SHOP…</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Loading the latest page assets automatically.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {error instanceof Error ? error.message : String(error)}
        </p>
        <button
          onClick={() => {
            if (isChunkErr && typeof window !== "undefined") {
              window.location.reload();
              return;
            }
            router.invalidate();
            reset();
          }}
          className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          {isChunkErr ? "Reload page" : "Try again"}
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: ({ loaderData }) => {
    const site = getSiteUrl();
    // M-8 — ফোন নম্বর একটাই সত্যিকারের উৎস: অ্যাডমিনের support_whatsapp
    // সেটিংস (getTrustContent)।
    // v9.2 — হার্ডকোড নম্বর ফলব্যাক তুলে দেওয়া হয়েছে: নম্বর সেট করা
    // না থাকলে JSON-LD-তে ফোন নম্বর বাদ যাবে, ভুল নম্বর যাবে না।
    // সাইটের নামও ব্র্যান্ডিং সেটিংস (site_name) থেকে আসে।
    const rawSiteName = loaderData?.branding?.site_name?.trim() || "SMFTA SHOP";
    const siteName = /jineshop|jin\s*eshop|msfta/i.test(rawSiteName) ? "SMFTA SHOP" : rawSiteName;
    const whatsapp = loaderData?.trust?.support_whatsapp?.trim() || "";
    const logo = `${site}/images/products/ff-banner-wide.webp`;
    return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: siteName },
      // L-11 — og:image এখন নিজের সাইটের লোগো; আগের তৃতীয় পক্ষের
      // (Lovable storage) URL আর নেই।
      {
        property: "og:image",
        content: logo,
      },
      {
        name: "twitter:image",
        content: logo,
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#0f172a" },
      { name: "application-name", content: siteName },
      { name: "apple-mobile-web-app-title", content: siteName },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      {
        name: "google-site-verification",
        content: "WBvTiPX179n069JnfVkKPw_9BafMQ7Vx69O85icdcFs",
      },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16.png" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
      { rel: "icon", type: "image/png", sizes: "48x48", href: "/favicon-48.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/favicon.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "preconnect", href: "https://firestore.googleapis.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Inter:wght@400;600;800;900&display=swap",
      },
      { rel: "stylesheet", href: appCss },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": `${site}/#organization`,
              name: siteName,
              url: `${site}/`,
              logo: `${site}/images/products/ff-banner-wide.webp`,
              image: `${site}/images/products/ff-banner-wide.webp`,
              description:
                "SMFTA SHOP – The trusted gaming top-up, digital subscriptions & gift card store with instant delivery.",
              ...(whatsapp
                ? {
                    telephone: whatsapp,
                    contactPoint: [
                      {
                        "@type": "ContactPoint",
                        contactType: "customer support",
                        telephone: whatsapp,
                        availableLanguage: ["en", "bn"],
                      },
                    ],
                  }
                : {}),
            },
            {
              "@type": "WebSite",
              "@id": `${site}/#website`,
              name: siteName,
              url: `${site}/`,
              publisher: { "@id": `${site}/#organization` },
            },
          ],
        }),
      },
    ],
    };
  },
  shellComponent: RootShell,
  // v9 — maintenance settings are read in parallel with branding so a
  // dead Supabase adds no extra SSR latency beyond the shared 5s ceiling.
  // The read is fail-open: on any error/timeout it returns enabled=false.
  // Trust content rides along (5s timeout + cooldown, H-2) so the JSON-LD
  // phone number comes from the admin's support_whatsapp setting (M-8).
  loader: async () => {
    const [branding, maintenance, trust] = await Promise.all([
      getSiteBrandingServer(),
      getMaintenanceSettingsServer(),
      getTrustContent(),
    ]);
    return { branding, maintenance, trust };
  },
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { branding, maintenance } = Route.useLoaderData();
  seedBranding(branding);
  const router = useRouter();
  // v9.2 — মেইনটেন্যান্স গেট শুধু SSR লোডারে চলত: অ্যাডমিন চালু
  // করলে SPA-তে ঘুরতে থাকা ইউজার রিলোড না করা পর্যন্ত আটকাত না।
  // maintenance_settings বদলালেই রুট লোডার আবার চলে (invalidate),
  // গেট তখন সাথে সাথে ধরে — বন্ধ করলেও সাইট সাথে সাথে ফেরে।
  useEffect(() => {
    const channel = supabase
      .channel(`root-maintenance-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "maintenance_settings" },
        () => {
          router.invalidate();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [router]);
  const { i18n: i18nInstance } = useTranslation();
  const location = useRouterState({ select: (s) => s.location });
  const pathname = location.pathname;
  const isAdmin =
    pathname === "/admin" ||
    pathname.startsWith("/admin/");
  // v9 — Maintenance gate: when ON, every non-admin route (including
  // /reset-password and all storefront pages) shows ONLY the full-screen
  // maintenance page — no header, footer, bottom nav, Live Chat float or
  // order flow. /admin/* is never blocked, so the admin can turn it off.
  // M-1 — /auth is exempt too: otherwise a logged-out admin could never
  // sign in to turn maintenance off (deadlock). After login the admin
  // lands on /admin/*, which is exempt as before.
  const maintenanceOn = maintenance?.enabled === true;
  const isAuthRoute = pathname === "/auth";
  // Auth screens stay distraction-free: no header, footer, bottom nav,
  // WhatsApp float, AI assistant or country gate until the user is in.
  // v5: /auth keeps the shop header/footer (reference-style auth pages);
  // only /reset-password stays distraction-free.
  const isAuthScreen = pathname === "/reset-password";
  // Footer belongs on all storefront pages (home, product, profile, shop,
  // orders, wallet, payment, support, faq, contact, auth, ...).
  const showFooter = !isAdmin && !isAuthScreen;
  useEffect(() => {
    applyDirection(i18nInstance.resolvedLanguage || i18nInstance.language || "en");
  }, [i18nInstance.resolvedLanguage, i18nInstance.language]);
  useEffect(() => {
    if (maintenanceOn && !isAdmin && !isAuthRoute) {
      hydrateClientLanguage();
    }
  }, [maintenanceOn, isAdmin, isAuthRoute]);
  useEffect(() => {
    registerServiceWorker();
    const handlePreloadError = (event: Event) => {
      event.preventDefault();
      tryReloadForDynamicImport();
    };
    window.addEventListener("vite:preloadError", handlePreloadError);
    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
    };
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      {branding?.primary_color ? (
        <style
          dangerouslySetInnerHTML={{
            __html: `:root{--brand:${branding.primary_color};--primary:${branding.primary_color};}`,
          }}
        />
      ) : null}
      <LangProvider>
        <CountryProvider>
        <AuthProvider>
          <BrandingApplier />
          <OfflineReadOnlyBanner />
          {maintenanceOn && !isAdmin && !isAuthRoute ? (
            <MaintenancePage
              imageUrl={maintenance?.image_url}
              endsAt={maintenance?.ends_at}
              note={maintenance?.note}
            />
          ) : isAdmin || isAuthScreen ? (
            <Outlet />
          ) : (
            <>
              <div
                className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-[#F8F9FB]"
                style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 4.5rem)" }}
              >
                <Header />
                <main className="w-full max-w-full flex-1 pt-1">
                  {/* v9 — user-side page fade, same as the admin layout
                      (key={pathname} replays the fade on route change).
                      Keyed on pathname only, so search-param changes
                      (filters, pagination) do not remount the page. */}
                  <div key={pathname} className="site-page">
                    <Outlet />
                  </div>
                </main>
                <InstallAppBar />
                {showFooter && <Footer />}
              </div>
              <NoticePopup />
              <BottomNav />
              {/* Storefront AI Support assistant on every storefront page.
                  On mobile checkout pages (/topup, /payment), the floating button
                  stays hidden so it never covers the sticky BUY NOW bar. */}
              <SiteAssistant />
            </>
          )}
          <Toaster richColors position="top-center" />
        </AuthProvider>
        </CountryProvider>
      </LangProvider>
    </QueryClientProvider>
  );
}

function BrandingApplier() {
  const { favicon_url, primary_color } = useSiteBranding();
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (favicon_url) {
      let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = favicon_url;
    }
    if (primary_color) {
      document.documentElement.style.setProperty("--brand", primary_color);
      document.documentElement.style.setProperty("--primary", primary_color);
    }
  }, [favicon_url, primary_color]);
  return null;
}

function OfflineReadOnlyBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setOffline(window.navigator.onLine === false);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-600 px-3 py-2 text-center text-xs font-bold text-white shadow-md"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        Offline Read-Only Mode: Public products &amp; categories are viewable from cache. Orders,
        payments, and wallet transactions are blocked until server connection is restored.
      </span>
    </div>
  );
}

