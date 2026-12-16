// JineShop product artwork, banner configuration, brand emblem, and rule translations.
import type { Product } from "@/lib/catalog";

/** Official JineShop product artwork keyed by product slug. */
export const LOCAL_ART: Record<string, string> = {
  // 1. FF TOP-UP
  "free-fire-bd": "https://admin.jineshop.com/products/1796498048.jpg",
  "free-fire-membership": "https://admin.jineshop.com/products/1796499377.jpg",
  "free-fire-level-up-pass": "https://admin.jineshop.com/products/1796499906.jpg",
  "free-fire-indonesia": "https://admin.jineshop.com/products/1796498970.jpg",
  "free-fire-level-up-indonesia": "https://admin.jineshop.com/products/1796498970.jpg",
  "freefire-like": "https://admin.jineshop.com/products/1796499064.jpg",
  "freefire-likes": "https://admin.jineshop.com/products/1796499064.jpg",
  "free-25-diamond": "https://admin.jineshop.com/products/1796500132.jpg",
  "freefire-diamond": "https://admin.jineshop.com/products/1796500132.jpg",
  "probashi-topup": "https://admin.jineshop.com/products/1796500024.jpg",

  // 2. GAMES TOP-UP
  "pubg-uc-voucher": "https://admin.jineshop.com/products/1784674309.jpg",
  "pubg-uc": "https://admin.jineshop.com/products/1784674289.jpg",
  "valorant-malaysia": "https://admin.jineshop.com/products/1786019277.jpeg",
  "mobile-legends": "https://admin.jineshop.com/products/1784674502.jpg",
  "brilliant-recharge": "https://admin.jineshop.com/products/1784767117.jpeg",
  "yalla-ludo": "https://admin.jineshop.com/products/1784767093.jpeg",
  "blood-strike-golds": "https://admin.jineshop.com/products/1784746765.jpeg",

  // 3. COINS RECHARGE
  "e-football-coin": "https://admin.jineshop.com/products/1786019490.jpeg",
  "telegram-star": "https://admin.jineshop.com/products/1784767128.jpeg",
  "tiktok-coin": "https://admin.jineshop.com/products/1784767174.jpeg",

  // 4. SUBSCRIPTIONS
  "youtube-premium": "https://admin.jineshop.com/products/1755330350.jpg",
  "netflix-subscription": "https://admin.jineshop.com/products/1755329648.jpg",
  "canva-pro": "https://admin.jineshop.com/products/1729276672.jpg",
  "chatgpt-plus": "https://admin.jineshop.com/products/1729277722.jpg",
  "amazon-prime": "https://admin.jineshop.com/products/1740547041.webp",
  "telegram-premium": "https://admin.jineshop.com/products/1755330791.jpg",
  "crunchyroll-subscription": "https://admin.jineshop.com/products/1737809605.webp",
  "spotify-premium": "https://admin.jineshop.com/products/1732972508.webp",
  "spotify-service": "https://admin.jineshop.com/products/1732972508.webp",
  "capcut-pro": "https://admin.jineshop.com/products/1744845893.png",

  // 5. GIFT CARDS
  "apple-gift-card": "https://admin.jineshop.com/products/1755306826.jpg",
  "steam-wallet-code": "https://admin.jineshop.com/products/1739042748.webp",
  "roblox-gift-card": "https://admin.jineshop.com/products/1741504616.webp",
  "xbox-gift-card": "https://admin.jineshop.com/products/1739042674.webp",
  "psn-usa": "https://admin.jineshop.com/products/1741504692.webp",

  // 6. VPN COLLECTIONS
  "surfshark-vpn": "https://admin.jineshop.com/products/1744846221.png",
  "hma-vpn": "https://admin.jineshop.com/products/1744846205.png",
  "express-vpn": "https://admin.jineshop.com/products/1744846213.png",

  // 7. SPECIAL OFFERS
  "unipin-voucher": "/images/products/ff-unipin.webp",
  "freefire-unipin": "/images/products/ff-unipin.webp",
  "freefire-weekly-lite": "/images/products/ff-weekly-lite.webp",

  // 8. AI SUBSCRIPTIONS & TOKENS
  "moss-ai-tokens": "/assets/aistudio/1797286306529_1a0c979d.jpg",
  "muse-ai-tokens": "/assets/aistudio/1797286306529_1a0c979d.jpg",
  "claude-pro-ai": "/images/products/claude-pro.jpg",
  "gemini-ai-pro": "/images/products/gemini-pro.jpg",
  "cursor-pro-ai": "/images/products/cursor-pro.jpg",
  "perplexity-pro-ai": "/images/products/perplexity-pro.jpg",
};

/** Offline / local fallback art for core gaming & AI cards. */
export const LOCAL_FALLBACK_ART: Record<string, string> = {
  "free-fire-bd": "/images/products/ff-bd-server.webp",
  "free-fire-membership": "/images/products/ff-membership.webp",
  "free-fire-level-up-pass": "/images/products/ff-level-up-pass.webp",
  "freefire-weekly-lite": "/images/products/ff-weekly-lite.webp",
  "freefire-unipin": "/images/products/ff-unipin.webp",
  "unipin-voucher": "/images/products/ff-unipin.webp",
  "freefire-like": "/images/products/ff-like.webp",
  "freefire-likes": "/images/products/ff-like.webp",
  "free-fire-indonesia": "/images/products/ff-indonesia.webp",
  "free-fire-level-up-indonesia": "/images/products/ff-level-up-indonesia.webp",
  "free-25-diamond": "/images/products/ff-diamond.webp",
  "freefire-diamond": "/images/products/ff-diamond.webp",
  "probashi-topup": "/images/products/ff-unipin.webp",
  "pubg-uc": "/images/products/pubg-uc.webp",
  "pubg-uc-voucher": "/images/products/pubg-uc.webp",
  "moss-ai-tokens": "/assets/aistudio/1797286306529_1a0c979d.jpg",
  "muse-ai-tokens": "/assets/aistudio/1797286306529_1a0c979d.jpg",
  "claude-pro-ai": "/images/products/claude-pro.jpg",
  "gemini-ai-pro": "/images/products/gemini-pro.jpg",
  "cursor-pro-ai": "/images/products/cursor-pro.jpg",
  "perplexity-pro-ai": "/images/products/perplexity-pro.jpg",
};

/** Bespoke SMFTA SHOP hero banners with crisp editorial captions. */
export const JINESHOP_BANNERS: Array<{
  id: string;
  image_url: string;
  fallback_url: string;
  title: string;
  subtitle?: string;
  cta?: string;
  link_url?: string;
}> = [
  {
    id: "smfta-banner-ai",
    image_url: "/images/banners/smfta-ai-moss.jpg",
    fallback_url: "/images/banners/smfta-ai-moss.jpg",
    title: "Muse AI টোকেন অ্যাকাউন্ট ও AI সাবস্ক্রিপশন",
    subtitle: "5M – 100M টোকেনসহ ফ্রেশ অ্যাকাউন্ট, Claude Pro, Gemini Pro ও Cursor AI",
    cta: "Muse AI দেখুন",
    link_url: "/topup/moss-ai-tokens",
  },
  {
    id: "smfta-banner-gaming",
    image_url: "/images/banners/smfta-gaming.jpg",
    fallback_url: "/images/banners/smfta-gaming.jpg",
    title: "SMFTA SHOP — ২ সেকেন্ডে অটো গেম টপ-আপ",
    subtitle: "Free Fire BD UID, PUBG UC, Weekly & Monthly মেম্বারশিপ সেরা দামে",
    cta: "টপ-আপ করুন",
    link_url: "/topup/free-fire-bd",
  },
  {
    id: "smfta-banner-subs",
    image_url: "/images/banners/smfta-vip-subs.jpg",
    fallback_url: "/images/banners/smfta-vip-subs.jpg",
    title: "VIP ডিজিটাল সাবস্ক্রিপশন ও গিফট কার্ড",
    subtitle: "YouTube Premium, Netflix, Canva Pro, VPN ও অফিসিয়াল গিফট কার্ড",
    cta: "সব প্রোডাক্ট",
    link_url: "/shop",
  },
];

/** Wide 16:9 banner art for Free Fire BD. */
export const FF_BANNER_WIDE = "/images/products/ff-banner-wide.webp";
export const SMFTA_MASCOT = "/images/products/ff-diamond.webp";

/** Vector JineShop diamond emblem (replaces all MSFTA logo graphics). */
export function JineShopMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="jineshop-gem-grad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A855F7" />
          <stop offset="50%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>
      </defs>
      <polygon points="20,2 37,14 20,38 3,14" fill="url(#jineshop-gem-grad)" />
      <polygon points="20,2 37,14 20,17" fill="#C084FC" fillOpacity="0.55" />
      <polygon points="20,2 3,14 20,17" fill="#E9D5FF" fillOpacity="0.75" />
      <polygon points="3,14 20,17 20,38" fill="#4338CA" fillOpacity="0.65" />
    </svg>
  );
}

export function localArtFor(slug: string): string | undefined {
  return LOCAL_ART[slug];
}

export function localFallbackFor(slug: string): string | undefined {
  return LOCAL_FALLBACK_ART[slug];
}

function bucketUsable(src: string | undefined): string | undefined {
  const trimmed = src?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/storage/v1/object/public/")) return undefined;
  return trimmed;
}

/** Best image for a product: JineShop art first, then bucket image, then fallback. */
export function resolveProductImage(product: Product): string | undefined {
  return (
    localArtFor(product.slug) ??
    bucketUsable(product.image) ??
    bucketUsable((product as { imageFallback?: string }).imageFallback) ??
    localFallbackFor(product.slug)
  );
}

export function isFreeFireProduct(product: Product): boolean {
  return (
    product.slug.includes("free-fire") ||
    product.slug.startsWith("freefire") ||
    product.slug === "free-25-diamond" ||
    product.slug === "probashi-topup" ||
    product.name.toLowerCase().includes("free fire") ||
    product.name.toLowerCase().includes("ff ")
  );
}

/** CSS brand tiles for products when no image is available. */
export function BrandTile({
  slug,
  name,
  className = "",
}: {
  slug: string;
  name: string;
  className?: string;
}) {
  const initials = name
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const base = `flex h-full w-full items-center justify-center ${className}`;

  if (slug === "youtube-premium" || slug.startsWith("youtube")) {
    return (
      <div className={`${base} bg-[#FF0000]`} aria-hidden>
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white shadow-sm sm:h-16 sm:w-16 sm:rounded-2xl">
          <svg viewBox="0 0 24 24" className="h-6 w-6 fill-[#FF0000] sm:h-8 sm:w-8">
            <path d="M8 5.5v13l11-6.5z" />
          </svg>
        </span>
      </div>
    );
  }
  if (slug === "netflix-subscription") {
    return (
      <div className={`${base} bg-black`} aria-hidden>
        <span className="text-4xl font-black tracking-tighter text-[#E50914] sm:text-7xl">N</span>
      </div>
    );
  }
  if (slug === "spotify-premium" || slug === "spotify-service") {
    return (
      <div className={`${base} bg-[#1DB954]`} aria-hidden>
        <svg viewBox="0 0 24 24" className="h-11 w-11 fill-white sm:h-16 sm:w-16">
          <circle cx="12" cy="12" r="10" />
          <path
            d="M7.5 9.5c3-0.9 6.2-0.7 9 0.7M7.8 13c2.6-0.7 5.2-0.5 7.6 0.6M8.2 16.2c2.1-0.5 4.2-0.4 6 0.5"
            stroke="#1DB954"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </div>
    );
  }
  if (slug === "telegram-premium" || slug === "telegram-member" || slug === "telegram-star") {
    return (
      <div className={`${base} bg-[#229ED9]`} aria-hidden>
        <svg viewBox="0 0 24 24" className="h-10 w-10 fill-white sm:h-14 sm:w-14">
          <path d="M21.9 4.6 18.8 19a1.5 1.5 0 0 1-2.3 1L12 16.6l-3.2 3a1.4 1.4 0 0 1-2.3-1.1V14L2.7 10.4a1.4 1.4 0 0 1 .9-2.5l16.4-4.6a1.4 1.4 0 0 1 1.9 1.3zM8.5 13.4l8.6-5.4-6.9 6.9-.3 3-1.4-4.5z" />
        </svg>
      </div>
    );
  }
  if (slug === "chatgpt-plus") {
    return (
      <div className={`${base} bg-[#10A37F]`} aria-hidden>
        <span className="text-3xl font-black text-white sm:text-6xl">AI</span>
      </div>
    );
  }
  if (slug === "canva-pro") {
    return (
      <div className={`${base} bg-[#00C4CC]`} aria-hidden>
        <span className="text-3xl font-black italic text-white sm:text-6xl">Ca</span>
      </div>
    );
  }
  return (
    <div className={`${base} bg-gradient-to-br from-[#312E81] to-[#1E1B4B]`} aria-hidden>
      <span className="text-3xl font-black text-white sm:text-5xl">
        {initials || "•"}
      </span>
    </div>
  );
}

/** bKash / নগদ / রকেট wordmark tiles matching JineShop Instant Pay card. */
export function GatewayTiles({ size = "md" }: { size?: "sm" | "md" }) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
      <span className={`rounded border border-pink-200 bg-white font-black text-[#E2136E] shadow-2xs ${pad}`}>
        bKash
      </span>
      <span className={`rounded border border-orange-200 bg-white font-black text-[#F7941D] shadow-2xs ${pad}`}>
        নগদ
      </span>
      <span className={`rounded border border-purple-200 bg-[#8C3494] font-black text-white shadow-2xs ${pad}`}>
        রকেট
      </span>
    </span>
  );
}

/** The Instant Pay option art shared by the product page and Add Money. */
export function InstantPayArt() {
  return (
    <span className="flex flex-col items-center gap-2">
      <GatewayTiles />
      <span className="text-xs font-bold text-[#1E1B4B] sm:text-sm">Instant Pay</span>
    </span>
  );
}

/** Bengali rules text matching JineShop's Rules & Conditions wording. */
const BN_RULES: Record<string, string> = {
  "Always provide the correct link / ID / username when ordering.":
    "অর্ডার করার সময় সঠিক লিংক / আইডি / ইউজারনেম দিন।",
  "Refunds are not available for orders placed with wrong information.":
    "ভুল তথ্য দিয়ে অর্ডার করলে টাকা ফেরত দেওয়া হবে না।",
  "Standard delivery is 1–6 hours; peak times may take up to 24 hours.":
    "সাধারণ ডেলিভারি সময় ১–৬ ঘণ্টা; ব্যস্ত সময়ে ২৪ ঘণ্টা পর্যন্ত লাগতে পারে।",
  "After ordering, wait 10 minutes and then check status on the Orders page.":
    "অর্ডারের পর ১০ মিনিট অপেক্ষা করে অর্ডার পেজে স্ট্যাটাস দেখুন।",
  "Support hours: 9:00 AM – 12:00 AM (Bangladesh Time).":
    "সাপোর্ট সময়: সকাল ৮টা – রাত ১২টা (বাংলাদেশ সময়)।",
  "For any issue, message us on WhatsApp for the fastest response.":
    "যেকোনো সমস্যায় দ্রুত সমাধানের জন্য হোয়াটসঅ্যাপ অথবা টেলিগ্রামে মেসেজ করুন।",
  "Support is available on WhatsApp for any order issue.":
    "যেকোনো অর্ডার সমস্যায় হোয়াটসঅ্যাপে সাপোর্ট পাবেন।",
  "UID must be 9–10 digits.": "ইউআইডি অবশ্যই ৯–১০ সংখ্যার হতে হবে।",
  "Do not link a guest account during top-up.":
    "টপ-আপের সময় গেস্ট অ্যাকাউন্ট ব্যবহার করবেন না।",
  "Only Bangladesh server accounts — top-up is done with the ID Code.":
    "শুধুমাত্র Bangladesh Server এ ID Code দিয়ে টপ আপ হবে!",
  "If diamonds do not arrive after the order completes, message support.":
    "অর্ডার Complete হওয়ার পরেও আইডিতে ডায়মন্ড না গেলে সাপোর্টে মেসেজ দিন।",
  "SMFTA SHOP is not responsible if diamonds are lost by entering a wrong Player ID Code.":
    "Player ID Code ভুল দিয়ে Diamond না পেলে SMFTA SHOP কর্তৃপক্ষ দায়ী নয়।",
  "JineShop is not responsible if diamonds are lost by entering a wrong Player ID Code.":
    "Player ID Code ভুল দিয়ে Diamond না পেলে SMFTA SHOP কর্তৃপক্ষ দায়ী নয়।",
  "If an order is cancelled, the reason is shown in the order history — check it and order again with the correct information.":
    "অর্ডার Cancel হলে কি কারণে তা Cancel হয়েছে তা অর্ডার হিস্টোরিতে দেওয়া থাকে অনুগ্রহ করে দেখে পুনরায় সঠিক তথ্য দিয়ে অর্ডার করবেন।",
  "If the membership does not arrive after the order completes, message support.":
    "অর্ডার শেষ হওয়ার পরও মেম্বারশিপ না এলে সাপোর্টে মেসেজ করুন।",
  "If the pass does not arrive after the order completes, message support.":
    "অর্ডার শেষ হওয়ার পরও পাস না এলে সাপোর্টে মেসেজ করুন।",
  "Profile / post must be set to Public — Private accounts will not work.":
    "প্রোফাইল / পোস্ট অবশ্যই পাবলিক থাকতে হবে — প্রাইভেট অ্যাকাউন্টে কাজ হবে না।",
  "Do not delete or make the account private while an order is in progress.":
    "অর্ডার চলাকালীন অ্যাকাউন্ট ডিলিট বা প্রাইভেট করবেন না।",
  "Do not place a new order on the same link while a previous one is still processing.":
    "আগের অর্ডার চলমান থাকলে একই লিংকে নতুন অর্ডার দেবেন না।",
  "30-day refill guarantee on services that mention it.":
    "যেসব সার্ভিসে লেখা আছে, সেগুলোতে ৩০ দিনের রিফিল গ্যারান্টি আছে।",
  "Ensure your ID is correct — UC cannot be reversed.":
    "আইডি সঠিক কি না যাচাই করুন — ইউসি ফেরত নেওয়া যায় না।",
};

export function bengaliRule(rule: string): string {
  const stripped = String(rule ?? "")
    .trim()
    .replace(/^(?:[-•◉*0-9.)]+\s*)+/, "")
    .replace(/^Rule\s*\d+\s*[:.-]\s*/i, "");
  const normalizedKey = stripped
    .replace(/\b(?:JineShop|JIN\s*ESHOP|Jine\s*Shop|MSFTA\s*SHOP|KHELA\s*STORE)\b/gi, "SMFTA SHOP")
    .replace(/(?:(?:JineShop|JIN\s*ESHOP|Jine\s*Shop|MSFTA(?:\s*SHOP)?|KHELA(?:\s*STORE)?|SMFTA\s*SHOP)[\s/,-]+)*SMFTA\s*SHOP/gi, "SMFTA SHOP")
    .replace(/^[A-Za-z0-9\s]{1,30}\s*[-:/|]+\s*(?=SMFTA\s*SHOP)/i, "");
  const mapped = BN_RULES[normalizedKey] ?? BN_RULES[stripped] ?? normalizedKey;
  return mapped
    .replace(/\b(?:JineShop|JIN\s*ESHOP|Jine\s*Shop|MSFTA\s*SHOP|KHELA\s*STORE)\b/gi, "SMFTA SHOP")
    .replace(/(?:(?:JineShop|JIN\s*ESHOP|Jine\s*Shop|MSFTA(?:\s*SHOP)?|KHELA(?:\s*STORE)?|SMFTA\s*SHOP)[\s/,-]+)*SMFTA\s*SHOP/gi, "SMFTA SHOP")
    .replace(/^[A-Za-z0-9\s]{1,30}\s*[-:/|]+\s*(?=SMFTA\s*SHOP)/i, "");
}
