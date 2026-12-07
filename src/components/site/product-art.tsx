// v7 — original generated product art (public/images/products/) + CSS brand
// tiles. Local art is used FIRST; a bucket image is used only when no local
// art file exists for that slug. No copied artwork, no emoji.
import type { Product } from "@/lib/catalog";

/** Local generated art, keyed by product slug. */
export const LOCAL_ART: Record<string, string> = {
  "free-fire-bd": "/images/products/ff-bd-server.webp",
  "free-fire-membership": "/images/products/ff-membership.webp",
  "free-fire-level-up-pass": "/images/products/ff-level-up-pass.webp",
  "freefire-weekly-lite": "/images/products/ff-weekly-lite.webp",
  "freefire-unipin": "/images/products/ff-unipin.webp",
  "freefire-like": "/images/products/ff-like.webp",
  "freefire-likes": "/images/products/ff-like.webp",
  "free-fire-indonesia": "/images/products/ff-indonesia.webp",
  "free-fire-level-up-indonesia": "/images/products/ff-level-up-indonesia.webp",
  "freefire-diamond": "/images/products/ff-diamond.webp",
  "pubg-uc": "/images/products/pubg-uc.webp",
};

/** Wide 16:9 banner art for the Free Fire BD product page. */
export const FF_BANNER_WIDE = "/images/products/ff-banner-wide.webp";
export const MSFTA_MASCOT = "/images/products/msfta-mascot.webp";

export function localArtFor(slug: string): string | undefined {
  return LOCAL_ART[slug];
}

function bucketUsable(src: string | undefined): string | undefined {
  // v9 — লোকাল মোড নেই: বাকেটের ছবি সবসময় ব্যবহারযোগ্য।
  return src || undefined;
}

/** Best image for a product: local generated art first, then the bucket image. */
export function resolveProductImage(product: Product): string | undefined {
  return (
    localArtFor(product.slug) ??
    bucketUsable(product.image) ??
    bucketUsable((product as { imageFallback?: string }).imageFallback)
  );
}

export function isFreeFireProduct(product: Product): boolean {
  return (
    product.slug.includes("free-fire") ||
    product.slug.startsWith("freefire") ||
    product.name.toLowerCase().includes("free fire")
  );
}

/** CSS brand tiles for products with no generated art — plain brand-colour
 * background + a big brand mark drawn in CSS/SVG. No emoji, no copied logos. */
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
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white sm:h-16 sm:w-16">
          <svg viewBox="0 0 24 24" className="h-7 w-7 fill-[#FF0000] sm:h-8 sm:w-8">
            <path d="M8 5.5v13l11-6.5z" />
          </svg>
        </span>
      </div>
    );
  }
  if (slug === "netflix-subscription") {
    return (
      <div className={`${base} bg-black`} aria-hidden>
        <span className="text-6xl font-black tracking-tighter text-[#E50914] sm:text-7xl">N</span>
      </div>
    );
  }
  if (slug === "spotify-premium" || slug === "spotify-service") {
    return (
      <div className={`${base} bg-[#1DB954]`} aria-hidden>
        <svg viewBox="0 0 24 24" className="h-14 w-14 fill-white sm:h-16 sm:w-16">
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
        <svg viewBox="0 0 24 24" className="h-12 w-12 fill-white sm:h-14 sm:w-14">
          <path d="M21.9 4.6 18.8 19a1.5 1.5 0 0 1-2.3 1L12 16.6l-3.2 3a1.4 1.4 0 0 1-2.3-1.1V14L2.7 10.4a1.4 1.4 0 0 1 .9-2.5l16.4-4.6a1.4 1.4 0 0 1 1.9 1.3zM8.5 13.4l8.6-5.4-6.9 6.9-.3 3-1.4-4.5z" />
        </svg>
      </div>
    );
  }
  if (slug === "chatgpt-plus") {
    return (
      <div className={`${base} bg-[#10A37F]`} aria-hidden>
        <span className="text-5xl font-black text-white sm:text-6xl">AI</span>
      </div>
    );
  }
  if (slug === "canva-pro") {
    return (
      <div className={`${base} bg-[#00C4CC]`} aria-hidden>
        <span className="text-5xl font-black italic text-white sm:text-6xl">Ca</span>
      </div>
    );
  }
  // Generic brand tile: brand-colour background + initials, never an emoji.
  return (
    <div className={`${base} bg-gradient-to-br from-[#374151] to-[#111827]`} aria-hidden>
      <span className="text-4xl font-black text-white sm:text-5xl">
        {initials || "•"}
      </span>
    </div>
  );
}

/** bKash / Nagad / Rocket as simple CSS wordmark tiles — no gateway logos. */
export function GatewayTiles({ size = "md" }: { size?: "sm" | "md" }) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span className="flex flex-wrap items-center justify-center gap-2">
      <span className={`rounded-md bg-[#FFE4E6] font-black text-[#E11D48] ${pad}`}>bKash</span>
      <span className={`rounded-md bg-[#FFEDD5] font-black text-[#EA580C] ${pad}`}>Nagad</span>
      <span className={`rounded-md bg-[#F3E8FF] font-black text-[#7C3AED] ${pad}`}>Rocket</span>
    </span>
  );
}

/** The Instant Pay option art shared by the product page and Add Money. */
export function InstantPayArt() {
  return (
    <span className="flex flex-col items-center gap-2">
      <span className="text-[11px] font-black uppercase tracking-wide text-[#2563EB]">
        Auto Payment
      </span>
      <GatewayTiles />
      <span className="text-sm font-bold text-[#111827]">Instant Pay</span>
    </span>
  );
}

/** Bengali rules text (MSFTA's own wording, same meaning as the English
 * rules) with ⊙ markers, like the reference product pages. Unknown rules
 * fall back to their original text. */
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
    "সাপোর্ট সময়: সকাল ৯টা – রাত ১২টা (বাংলাদেশ সময়)।",
  "For any issue, message us on WhatsApp for the fastest response.":
    "যেকোনো সমস্যায় দ্রুত উত্তরের জন্য হোয়াটসঅ্যাপে মেসেজ করুন।",
  "Support is available on WhatsApp for any order issue.":
    "যেকোনো অর্ডার সমস্যায় হোয়াটসঅ্যাপে সাপোর্ট পাবেন।",
  "UID must be 9–10 digits.": "ইউআইডি অবশ্যই ৯–১০ সংখ্যার হতে হবে।",
  "Do not link a guest account during top-up.":
    "টপ-আপের সময় গেস্ট অ্যাকাউন্ট ব্যবহার করবেন না।",
  "Only Bangladesh server accounts — top-up is done with the ID Code.":
    "শুধু বাংলাদেশ সার্ভারের অ্যাকাউন্টে টপ-আপ হবে — আইডি কোড দিয়েই টপ-আপ করা হয়।",
  "If diamonds do not arrive after the order completes, message support.":
    "অর্ডার শেষ হওয়ার পরও ডায়মন্ড না এলে সাপোর্টে মেসেজ করুন।",
  "MSFTA SHOP is not responsible if diamonds are lost by entering a wrong Player ID Code.":
    "ভুল প্লেয়ার আইডি কোড দিলে ডায়মন্ড হারিয়ে গেলে MSFTA SHOP দায়ী থাকবে না।",
  "If an order is cancelled, the reason is shown in the order history — check it and order again with the correct information.":
    "অর্ডার বাতিল হলে কারণ অর্ডার হিস্ট্রিতে দেখা যাবে — দেখে সঠিক তথ্য দিয়ে আবার অর্ডার করুন।",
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
  return BN_RULES[rule.trim()] ?? rule;
}
