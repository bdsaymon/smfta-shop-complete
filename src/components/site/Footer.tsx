import { Facebook, Youtube, MessageCircle, Mail, Play } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Logo } from "./Logo";
import { PublishedContentLinks } from "./ContentLinks";
import { useSocialLinks } from "@/hooks/use-social-links";
import { useSiteBranding } from "@/hooks/use-site-branding";
import { useSupportEmail } from "@/lib/price";
import { toast } from "sonner";

// v6 — centred footer like the reference site: app/support buttons, logo,
// social icons, Contact Us email card, red report button, link grid, 18+
// notice. MSFTA branding and MSFTA's own words only.
export function Footer() {
  const { t } = useTranslation();
  const socials = useSocialLinks();
  // L-16 — ফুটারের ইমেইল অ্যাডমিনের support_email সেটিংস থেকে আসে।
  // v9.2 — খালি থাকলে পুরনো ঠিকানা আর দেখায় না: ইমেইল কার্ডটাই
  // লুকায় (হার্ডকোড ফলব্যাক তুলে দেওয়া হয়েছে)।
  const supportEmail = useSupportEmail();
  // v9.2 — কপিরাইট/হিন্টে সাইটের নামও সেটিংস থেকে আসে।
  const { site_name } = useSiteBranding();
  const siteName = (site_name || "MSFTA SHOP").trim();
  const [installHint, setInstallHint] = useState(false);

  const messenger = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("messenger") || p.includes("facebook");
  });
  const facebook = socials.find((s) => s.platform.toLowerCase().includes("facebook"));
  const youtube = socials.find((s) => s.platform.toLowerCase().includes("you"));

  const links = [
    { href: "/contact", label: "Contact Us" },
    { href: "/privacy-policy", label: "Privacy Policy" },
    { href: "/faq", label: "FAQ" },
    { href: "/terms-of-service", label: "Terms of Service" },
  ];

  return (
    <footer className="mt-16 rounded-t-[2.5rem] border-t border-[#E5E7EB] bg-white text-[#111827] shadow-[0_-8px_30px_rgb(17_24_39/0.04)]">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-10 text-center">
        {/* App + Messenger support buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setInstallHint((v) => !v)}
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#F3F4F6] px-4 transition hover:bg-[#E5E7EB] active:scale-[0.98]"
          >
            <Play className="h-6 w-6 text-[#01875F]" />
            <span className="text-left leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-[#6B7280]">
                GET IT ON
              </span>
              <span className="block text-base font-black">Google Play</span>
            </span>
          </button>
          <a
            href={messenger?.url?.trim() || "/support"}
            {...(messenger?.url?.trim()
              ? { target: "_blank", rel: "noreferrer" }
              : {})}
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#F3F4F6] px-4 transition hover:bg-[#E5E7EB] active:scale-[0.98]"
          >
            <MessageCircle className="h-6 w-6 text-[#0084FF]" />
            <span className="text-left leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-[#6B7280]">
                SUPPORT
              </span>
              <span className="block bg-gradient-to-r from-[#6C5CE7] to-[#00B8D4] bg-clip-text text-base font-black text-transparent">
                Messenger
              </span>
            </span>
          </a>
        </div>
        {installHint && (
          <p className="v9-pop mx-auto mt-3 max-w-md rounded-xl bg-[#F9FAFB] px-4 py-3 text-xs leading-relaxed text-[#6B7280]">
            {siteName}-এর এখনো Google Play-তে আলাদা অ্যাপ নেই — এই সাইটটাই অ্যাপের মতো
            ইনস্টল করা যায়: ব্রাউজারের মেনু থেকে “Install app” / “Add to Home screen”
            বেছে নিন।
          </p>
        )}

        {/* Logo */}
        <div className="mt-10 flex justify-center">
          <Logo size="lg" />
        </div>

        {/* Social icons */}
        <div className="mt-5 flex items-center justify-center gap-6">
          <a
            href={facebook?.url?.trim() || "/support"}
            {...(facebook?.url?.trim()
              ? { target: "_blank", rel: "noreferrer" }
              : {})}
            aria-label="Facebook"
            className="text-[#ED1C24] transition-transform hover:scale-110 hover:opacity-75 active:scale-95"
          >
            <Facebook className="h-7 w-7" />
          </a>
          <a
            href={youtube?.url?.trim() || "/support"}
            {...(youtube?.url?.trim()
              ? { target: "_blank", rel: "noreferrer" }
              : {})}
            aria-label="YouTube"
            className="text-[#ED1C24] transition-transform hover:scale-110 hover:opacity-75 active:scale-95"
          >
            <Youtube className="h-7 w-7" />
          </a>
        </div>

        {/* Contact Us — শুধু ইমেইল সেট করা থাকলেই দেখায় */}
        {supportEmail ? (
          <>
            <h3 className="mt-6 text-lg font-black">Contact Us</h3>
            <div className="mx-auto mt-4 max-w-md rounded-2xl border border-[#E5E7EB] bg-white px-4 py-4 shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition-shadow hover:shadow-[0_2px_4px_rgb(15_23_42/0.06),0_16px_36px_rgb(15_23_42/0.12)]">
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex items-center gap-2 text-base font-bold text-[#111827] hover:text-[#ED1C24]"
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-[#FEF2F2] text-[#ED1C24]">
                  <Mail className="h-4 w-4" />
                </span>
                {supportEmail}
              </a>
            </div>
          </>
        ) : null}
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#6B7280]">
          ওয়েবসাইটে কোন সমস্যা থাকলে এখানে অভিযোগ জানাতে পারে।
        </p>
        <Link
          to="/report"
          className="mt-4 inline-flex h-12 items-center justify-center rounded-full bg-[#ED1C24] px-8 text-base font-black text-white shadow-sm transition hover:bg-[#C81E1E] active:scale-[0.98]"
        >
          অভিযোগ এবং সমস্যা
        </Link>

        {/* Link grid */}
        <nav className="mx-auto mt-8 grid max-w-md grid-cols-2 gap-x-4 gap-y-3 text-left text-[15px] font-semibold text-[#374151]">
          {links.map((link) => (
            <Link
              key={link.href}
              to={link.href}
              className="transition hover:text-[#ED1C24]"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* v9.3 — Content Manager-এ প্রকাশিত পেজ/ব্লগ/নীতিমালা থাকলেই
            রিডার (/content/$slug) লিংক দেখায়; না থাকলে কিছুই দেখায় না। */}
        <PublishedContentLinks limit={6} />

        {/* 18+ notice — MSFTA's own words */}
        <p className="mx-auto mt-8 max-w-2xl border-t border-[#F3F4F6] pt-6 text-left text-sm leading-relaxed text-[#6B7280]">
          ফ্রি ফায়ার ডায়মন্ড টপ-আপ কম দামে ভালো সার্ভিস। যেকোনো অর্ডার নিয়ে সমস্যা
          হলে ফেসবুক মেসেঞ্জারে অর্ডারের স্ক্রিনশট এবং পেমেন্টের ট্রানজেকশন আইডি
          লিখে মেসেজ দিন। ১৮ বছরের নিচে অভিভাবকের অনুমতি ছাড়া অর্ডার করা
          সম্পূর্ণভাবে নিষেধ।
        </p>
        <p className="mt-6 text-sm text-[#6B7280]">
          © {new Date().getFullYear()} {siteName} | Buy Free Fire Diamonds in Bangladesh —{" "}
          {t("footer.rights")}
        </p>
      </div>
    </footer>
  );
}
