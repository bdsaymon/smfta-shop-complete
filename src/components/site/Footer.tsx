import { Facebook, MessageCircle, Send } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";
import { useSocialLinks } from "@/hooks/use-social-links";
import { useSiteBranding } from "@/hooks/use-site-branding";

export function Footer() {
  const socials = useSocialLinks();
  const branding = useSiteBranding();
  const siteName = (branding.site_name || "SMFTA SHOP").trim();
  const siteTagline =
    branding.site_tagline?.trim() ||
    `${siteName} – Trusted gaming top-up, digital subscriptions & gift card store with fast delivery.`;

  const whatsapp = socials.find((s) => s.platform.toLowerCase().includes("whatsapp"));
  const telegram = socials.find((s) => s.platform.toLowerCase().includes("telegram"));
  const facebook = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("facebook") || p.includes("messenger");
  });

  const supportChannels = [
    {
      label: "WhatsApp",
      href: whatsapp?.url?.trim() || "https://wa.me/8801612316678",
      icon: MessageCircle,
    },
    {
      label: "Telegram",
      href: telegram?.url?.trim() || "https://t.me/+MJCW4jVRpwgwNjBl",
      icon: Send,
    },
    {
      label: "Facebook",
      href: facebook?.url?.trim() || "/support",
      icon: Facebook,
    },
  ];

  const storeLinks = [
    { href: "/shop", label: "All Products" },
    { href: "/wallet", label: "Add Money" },
    { href: "/orders", label: "My Orders" },
    { href: "/offers", label: "Offers" },
    { href: "/support", label: "Support" },
  ];

  const legalLinks = [
    { href: "/about", label: "About" },
    { href: "/terms-of-service", label: "Terms" },
    { href: "/privacy-policy", label: "Privacy" },
    { href: "/refund-policy", label: "Refund Policy" },
    { href: "/contact", label: "Contact" },
  ];

  return (
    <footer className="mt-10 border-t border-[#E5E7EB] bg-white text-[#111827]">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          {/* Brand & Support */}
          <div className="md:col-span-5">
            <Logo size="md" />
            <p className="mt-2.5 max-w-sm text-xs leading-relaxed text-[#6B7280] sm:text-sm">
              {siteTagline}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {supportChannels.map((item) => {
                const isExternal = item.href.startsWith("http");
                return (
                  <a
                    key={item.label}
                    href={item.href}
                    {...(isExternal ? { target: "_blank", rel: "noreferrer" } : {})}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-semibold text-[#374151] transition hover:border-[#1E1B4B]/40 hover:text-[#1E1B4B]"
                  >
                    <item.icon className="h-3.5 w-3.5" />
                    {item.label}
                  </a>
                );
              })}
            </div>
            <p className="mt-2.5 text-[11px] text-[#6B7280]">সাপোর্ট সময়: সকাল ৮টা – রাত ১২টা</p>
          </div>

          {/* Store Links */}
          <div className="md:col-span-3 md:col-start-7">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#1E1B4B]">Store</h3>
            <ul className="mt-3 space-y-2 text-xs font-medium text-[#4B5563] sm:text-sm">
              {storeLinks.map((link) => (
                <li key={link.href}>
                  <Link to={link.href} className="transition hover:text-[#1E1B4B]">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal Links */}
          <div className="md:col-span-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#1E1B4B]">Policy</h3>
            <ul className="mt-3 space-y-2 text-xs font-medium text-[#4B5563] sm:text-sm">
              {legalLinks.map((link) => (
                <li key={link.href}>
                  <Link to={link.href} className="transition hover:text-[#1E1B4B]">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-[#F3F4F6] pt-4 text-center text-xs text-[#6B7280]">
          © {new Date().getFullYear()} <span className="font-semibold text-[#1E1B4B]">{siteName}</span>. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
