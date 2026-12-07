import { useSocialLinks } from "@/hooks/use-social-links";
import { useSupportWhatsapp } from "@/lib/price";

/** Official WhatsApp glyph so the floating button is instantly recognisable. */
function WhatsAppGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className} fill="currentColor">
      <path d="M16.02 3.2c-7.06 0-12.8 5.73-12.8 12.79 0 2.25.59 4.45 1.72 6.39L3.2 28.8l6.62-1.73a12.8 12.8 0 0 0 6.2 1.58h.01c7.05 0 12.79-5.74 12.79-12.8 0-3.41-1.33-6.62-3.75-9.04a12.7 12.7 0 0 0-9.05-3.61Zm0 23.23h-.01c-1.93 0-3.83-.52-5.49-1.5l-.39-.23-4.08 1.07 1.09-3.98-.26-.41a10.63 10.63 0 0 1-1.63-5.67c0-5.87 4.78-10.64 10.66-10.64 2.85 0 5.52 1.11 7.53 3.12a10.57 10.57 0 0 1 3.12 7.53c0 5.87-4.78 10.71-10.55 10.71Zm5.85-7.97c-.32-.16-1.98-.98-2.29-1.09-.31-.11-.53-.16-.75.16-.22.32-.87 1.09-1.07 1.31-.19.22-.39.24-.71.08-.32-.16-1.36-.5-2.59-1.6-.96-.85-1.6-1.9-1.79-2.22-.19-.32-.02-.5.14-.66.16-.16.35-.4.51-.6.16-.19.22-.33.32-.55.11-.22.05-.4-.03-.56-.08-.16-.72-1.82-.99-2.49-.26-.65-.53-.56-.72-.57l-.63-.01c-.22 0-.58.08-.88.4-.3.32-1.15 1.12-1.15 2.73 0 1.6 1.17 3.15 1.34 3.37.16.22 2.31 3.68 5.62 5.02.79.34 1.4.54 1.88.7.79.25 1.51.21 2.08.13.63-.09 2.16-.88 2.47-1.74.31-.85.31-1.58.22-1.74-.09-.15-.31-.24-.63-.4Z" />
    </svg>
  );
}

export function WhatsAppFloat() {
  const socials = useSocialLinks();
  const supportWhatsapp = useSupportWhatsapp();
  const configured = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("whatsapp") || /wa\.me|api\.whatsapp\.com/i.test(s.url);
  });
  // v9.2 — হার্ডকোড নম্বর তুলে দেওয়া হয়েছে: social_links-এ না
  // থাকলে অ্যাডমিনের support_whatsapp সেটিংস থেকে আসে; কোনোটাই না
  // থাকলে সাপোর্ট পেজে যায়। (এই কম্পোনেন্ট আপাতত কোথাও রেন্ডার
  // হয় না — রুটে Live Chat পিল ব্যবহৃত হয়।)
  const href = (() => {
    const fromSocial = configured?.url?.trim();
    if (fromSocial) return fromSocial;
    const raw = supportWhatsapp.trim();
    if (!raw) return "/support";
    if (/^https?:\/\//i.test(raw)) return raw;
    const digits = raw.replace(/[^\d]/g, "");
    return digits ? `https://wa.me/${digits}` : "/support";
  })();
  const isExternal = href.startsWith("http");
  return (
    <a
      href={href}
      {...(isExternal ? { target: "_blank" as const, rel: "noreferrer" } : {})}
      aria-label="WhatsApp Support"
      className="fixed end-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_8px_24px_-4px_rgba(37,211,102,0.6)] transition-transform hover:scale-110 active:scale-95 sm:h-14 sm:w-14"
      style={{ bottom: "calc(env(safe-area-inset-bottom) + 5.75rem)" }}
    >
      <WhatsAppGlyph className="h-7 w-7 sm:h-8 sm:w-8" />
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#25D366] opacity-30" />
    </a>
  );
}
