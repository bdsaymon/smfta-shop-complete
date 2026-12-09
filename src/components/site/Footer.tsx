import { CheckCircle2, Facebook, MessageCircle, Send } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";
import { PublishedContentLinks } from "./ContentLinks";
import { useSocialLinks } from "@/hooks/use-social-links";
import { useSiteBranding } from "@/hooks/use-site-branding";

/** SMFTA SHOP 2-column footer synced live with Admin Settings & Social/Support links. */
export function Footer() {
  const socials = useSocialLinks();
  const branding = useSiteBranding();
  const siteName = (branding.site_name || "SMFTA SHOP").trim();
  const siteTagline =
    branding.site_tagline?.trim() ||
    `${siteName} – The trusted gaming top-up, digital subscriptions & gift card store with instant delivery.`;

  const whatsapp = socials.find((s) => s.platform.toLowerCase().includes("whatsapp"));
  const telegram = socials.find((s) => s.platform.toLowerCase().includes("telegram"));
  const facebook = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("facebook") || p.includes("messenger");
  });

  const helplines = [
    {
      label: "Whatsapp HelpLine",
      sub: "সকাল ৮টা থেকে রাত ১২টা",
      href: whatsapp?.url?.trim() || "https://wa.me/8801612316678",
      bg: "bg-[#25D366]/10 text-[#16A34A]",
      icon: MessageCircle,
    },
    {
      label: "Telegram HelpLine",
      sub: "সকাল ৮টা থেকে রাত ১২টা",
      href: telegram?.url?.trim() || "https://t.me/+MJCW4jVRpwgwNjBl",
      bg: "bg-[#229ED9]/10 text-[#0284C7]",
      icon: Send,
    },
    {
      label: "Facebook HelpLine",
      sub: "সকাল ৮টা থেকে রাত ১২টা",
      href: facebook?.url?.trim() || "/support",
      bg: "bg-[#1877F2]/10 text-[#1877F2]",
      icon: Facebook,
    },
  ];

  const legalLinks = [
    { href: "/about", label: "About Us" },
    { href: "/terms-of-service", label: "Terms & Conditions" },
    { href: "/privacy-policy", label: "Privacy Policy" },
    { href: "/refund-policy", label: "Refund & Return Policy" },
    { href: "/copyright-policy", label: "Copyright Policy" },
    { href: "/contact", label: "Contact Us" },
  ];

  return (
    <footer className="mt-12 border-t border-[#E5E7EB] bg-white text-[#111827]">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:py-10">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12">
          {/* Left column: Brand & notice */}
          <div>
            <Logo size="lg" />
            <p className="mt-3 max-w-md text-xs leading-relaxed text-[#4B5563] sm:text-sm">
              {siteTagline}
            </p>
            <p className="mt-3 max-w-md rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs leading-relaxed text-[#1E1B4B] sm:text-sm">
              <span className="font-black">নোটিশ:</span> যেকোনো সমস্যায় হোয়াটসঅ্যাপ অথবা টেলিগ্রামে
              যোগাযোগ করবেন, তাহলে দ্রুত সমাধান পেয়ে যাবেন।
            </p>
          </div>

          {/* Right column: Contact Us helpline cards */}
          <div>
            <h3 className="text-sm font-black uppercase tracking-wide text-[#1E1B4B] sm:text-base">
              Contact Us
            </h3>
            <div className="mt-3 space-y-2.5">
              {helplines.map((item) => {
                const isExternal = item.href.startsWith("http");
                return (
                  <a
                    key={item.label}
                    href={item.href}
                    {...(isExternal ? { target: "_blank", rel: "noreferrer" } : {})}
                    className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 shadow-2xs transition hover:border-indigo-300 hover:bg-slate-50/70"
                  >
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${item.bg}`}>
                      <item.icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-black text-[#1E1B4B] sm:text-sm">
                        <span className="truncate">{item.label}</span>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                      </div>
                      <div className="text-[11px] font-medium text-[#6B7280] sm:text-xs">
                        {item.sub}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        <PublishedContentLinks limit={6} />

        {/* Bottom legal links & copyright */}
        <div className="mt-8 border-t border-[#E5E7EB] pt-5">
          <nav className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-semibold text-[#4B5563] sm:text-sm">
            {legalLinks.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                className="transition hover:text-[#4F46E5]"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <p className="mt-3 text-center text-xs text-[#6B7280]">
            © Copyright {new Date().getFullYear()}. All Rights Reserved by{" "}
            <span className="font-bold text-[#1E1B4B]">{siteName}</span>.
          </p>
        </div>
      </div>
    </footer>
  );
}
