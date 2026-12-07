import type { CategoryKey } from "@/lib/catalog";

export type LandingSection = { heading: string; paragraphs: string[] };

export type LandingPageData = {
  path: string;
  eyebrow: string;
  h1: string;
  title: string;
  description: string;
  intro: string;
  category: CategoryKey;
  categoryLabel: string;
  sections: LandingSection[];
  faq: { q: string; a: string }[];
};

const DELIVERY =
  "Most orders are delivered within 1–6 hours, and up to 24 hours during peak hours. Our team is online from 9:00 AM to 12:00 AM Bangladesh time, so you always know when to expect an update.";
const HOW_TO_ORDER =
  "Ordering takes less than a minute: open the service you want, choose the package that matches your budget, fill in the account details we ask for (player ID, email or username), then pay from your MSFTA SHOP wallet or with Instant Pay. Your order appears on the Orders page right away, where you can follow its status and download an invoice as PDF once it is complete.";
const WHY_US =
  "MSFTA SHOP is an independent digital services and subscription marketplace built for Bangladesh. Every price is shown in Taka (৳) with no hidden charges, packages are sourced from verified suppliers, and refunds follow a written policy instead of guesswork. If something goes wrong you talk to a real person on WhatsApp — not a ticket queue that never answers. (The WhatsApp number is the one set in the shop's support settings.)";

export const LANDING_PAGES: LandingPageData[] = [
  {
    path: "/free-fire-diamond-top-up",
    eyebrow: "Game Top-Up",
    h1: "Free Fire Diamond Top Up in Bangladesh",
    title: "Free Fire Diamond Top Up BD – Instant Diamonds in Taka | MSFTA SHOP",
    description:
      "Free Fire diamond top up in Bangladesh with Taka pricing. Send your player ID, pay by wallet or Instant Pay, and receive diamonds in 1–6 hours.",
    intro:
      "Top up Free Fire diamonds with your player ID only — no password, no login sharing, and every package priced in Bangladeshi Taka.",
    category: "other",
    categoryLabel: "Game top-up services",
    sections: [
      {
        heading: "What you get with a Free Fire diamond top up",
        paragraphs: [
          "Diamonds are the in-game currency you use for the Elite Pass, character skins, weapon bundles, gun crates and event draws. Buying them through MSFTA SHOP means you pick a diamond pack, pay in Taka, and the diamonds land on the same account you play on — your progress, guild and rank stay untouched.",
          "We only ever need your Free Fire player ID. We never ask for your Facebook, Google or Garena password, and we never log into your account, so there is nothing on your side to reset afterwards.",
        ],
      },
      { heading: "How to order Free Fire diamonds", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why buy Free Fire diamonds from MSFTA SHOP", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "Do you need my Free Fire password?",
        a: "No. Your player ID is enough for a diamond top up. We never ask for account passwords.",
      },
      {
        q: "How fast are Free Fire diamonds delivered?",
        a: "Typically within 1–6 hours, and up to 24 hours during peak demand.",
      },
      {
        q: "How do I pay in Bangladesh?",
        a: "Top up your MSFTA SHOP wallet first, or use Instant Pay at checkout. All prices are in Taka (৳).",
      },
    ],
  },
  {
    path: "/pubg-uc-top-up",
    eyebrow: "Game Top-Up",
    h1: "PUBG Mobile UC Top Up in Bangladesh",
    title: "PUBG UC Top Up BD – Buy PUBG Mobile UC in Taka | MSFTA SHOP",
    description:
      "Buy PUBG Mobile UC in Bangladesh with Taka pricing. Send your character ID, pay by wallet or Instant Pay, and get UC delivered in 1–6 hours.",
    intro:
      "Buy PUBG Mobile UC with your character ID — Royale Pass, crates and skins without sharing your login.",
    category: "other",
    categoryLabel: "Game top-up services",
    sections: [
      {
        heading: "What UC is used for",
        paragraphs: [
          "UC (Unknown Cash) is what PUBG Mobile uses for the Royale Pass, outfit crates, gun skins, mythic draws and season events. Instead of hunting for a card, you pick a UC pack here, pay in Taka, and the UC is credited to the account you already play on.",
          "Send us your PUBG Mobile character ID exactly as it appears in your profile. That is all we need — we do not require your password or a verification code, and your account stays fully in your hands.",
        ],
      },
      { heading: "How to order PUBG UC", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why order UC from MSFTA SHOP", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "What information do you need for a UC top up?",
        a: "Only your PUBG Mobile character ID. Please double-check it before paying — UC sent to a wrong ID cannot be recalled.",
      },
      {
        q: "Is there a cheaper way to buy larger UC packs?",
        a: "Bigger packs usually cost less per UC. Topping up your wallet first also avoids the small Instant Pay percentage.",
      },
    ],
  },
  {
    path: "/vpn-subscription-bangladesh",
    eyebrow: "Premium VPN",
    h1: "VPN Subscription in Bangladesh",
    title: "VPN Subscription Bangladesh – Premium VPN Plans in Taka | MSFTA SHOP",
    description:
      "Buy a premium VPN subscription in Bangladesh with Taka pricing. Genuine plans, wallet or Instant Pay checkout, delivery within 1–6 hours.",
    intro:
      "Premium VPN plans for Bangladesh users — private browsing, safer public Wi-Fi and stable streaming, billed in Taka.",
    category: "vpn",
    categoryLabel: "Premium VPN plans",
    sections: [
      {
        heading: "Why a paid VPN beats a free one",
        paragraphs: [
          "A premium VPN encrypts your connection, hides your IP address on public Wi-Fi, and keeps speeds high enough for HD streaming and video calls. Free VPNs pay for themselves by throttling bandwidth, injecting ads or logging what you browse — which defeats the point of using one.",
          "The plans listed here are genuine subscriptions with multi-device support, so one purchase can cover your phone, laptop and TV box depending on the plan you choose.",
        ],
      },
      {
        heading: "Choosing the right plan length",
        paragraphs: [
          "Monthly plans are ideal if you only need a VPN for a short trip or a specific project. Longer plans cut the effective cost per month significantly, so if you use a VPN daily for work, a yearly plan is normally the better value. Open the product page to compare each duration side by side in Taka before you decide.",
        ],
      },
      { heading: "How to order a VPN subscription", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why buy your VPN here", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "Will the VPN work on multiple devices?",
        a: "Most plans support several devices at once. The exact limit is listed on each product page.",
      },
      {
        q: "How is the subscription delivered?",
        a: "You receive the account or activation details on your Orders page, usually within 1–6 hours.",
      },
    ],
  },
  {
    path: "/netflix-subscription-bangladesh",
    eyebrow: "Premium Subscription",
    h1: "Netflix Subscription in Bangladesh",
    title: "Netflix Subscription Bangladesh – Plans & Prices in Taka | MSFTA SHOP",
    description:
      "Buy a Netflix subscription in Bangladesh with Taka pricing. Compare plans, pay by wallet or Instant Pay, and get access within 1–6 hours.",
    intro:
      "Netflix plans for Bangladesh viewers with clear Taka pricing — pick a duration, pay, and start watching the same day.",
    category: "subscription",
    categoryLabel: "Premium subscriptions",
    sections: [
      {
        heading: "Which Netflix plan fits you",
        paragraphs: [
          "Netflix plans differ mainly by video quality and how many screens can watch at the same time. If you watch alone on a phone, the cheapest tier is usually enough. For a family sharing one subscription on a TV, a plan with more simultaneous screens and higher resolution is worth the difference.",
          "Every plan we list shows its duration and price in Taka on the product page, so you can compare one month against a longer term and see exactly where the saving is before you pay.",
        ],
      },
      { heading: "How to order Netflix", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why order from MSFTA SHOP", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "Can I use my existing Netflix profile?",
        a: "It depends on the plan you buy. Each product page states whether the subscription is applied to your own account or delivered with access details.",
      },
      {
        q: "What happens if something stops working?",
        a: "Contact support within the warranty period stated on the product page and we will replace or refund according to our refund policy.",
      },
    ],
  },
  {
    path: "/tiktok-coin-top-up",
    eyebrow: "Social Services",
    h1: "TikTok Coin Top Up in Bangladesh",
    title: "TikTok Coin Top Up BD – Buy TikTok Coins in Taka | MSFTA SHOP",
    description:
      "TikTok coin top up in Bangladesh with Taka pricing. Send your username, pay by wallet or Instant Pay, and receive coins within 1–6 hours.",
    intro:
      "Buy TikTok coins for gifts and live streams with Taka pricing and no login sharing.",
    category: "social",
    categoryLabel: "Social services",
    sections: [
      {
        heading: "What TikTok coins are for",
        paragraphs: [
          "Coins are how you send gifts during live streams and support the creators you follow. Buying a coin pack through MSFTA SHOP lets you pay in Taka from Bangladesh instead of dealing with card declines or region errors inside the app.",
          "We ask for your TikTok username so the coins reach the correct profile. Please make sure the username is spelled exactly as it appears in your account before you confirm the order.",
        ],
      },
      { heading: "How to order TikTok coins", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why buy coins here", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "Do you need my TikTok password?",
        a: "No. Your username is enough for a coin top up.",
      },
      {
        q: "Can I order a large coin pack?",
        a: "Yes. Larger packs are listed on the product page and usually cost less per coin.",
      },
    ],
  },
  {
    path: "/game-top-up-bd",
    eyebrow: "Game Top-Up",
    h1: "Game Top Up BD — Diamonds, UC and In-Game Currency",
    title: "Game Top Up BD – Instant Game Currency in Taka | MSFTA SHOP",
    description:
      "Game top up in Bangladesh for Free Fire diamonds, PUBG UC and more. Taka pricing, wallet or Instant Pay checkout, delivery in 1–6 hours.",
    intro:
      "One place for game top-ups in Bangladesh: diamonds, UC and other in-game currency, all priced in Taka.",
    category: "other",
    categoryLabel: "Game top-up services",
    sections: [
      {
        heading: "Top up any supported game with your player ID",
        paragraphs: [
          "Buying game currency from abroad usually means a declined card or a reseller who disappears after payment. MSFTA SHOP solves both: you pay in Taka from Bangladesh, and every order is tracked on your Orders page with an invoice you can download.",
          "We work from player IDs and usernames, not passwords. That keeps your account safe and means you never have to log out, change your password or trust a stranger with your login.",
        ],
      },
      {
        heading: "Getting the best value",
        paragraphs: [
          "Larger packs almost always cost less per diamond or per UC, and topping up your wallet before you order avoids the small Instant Pay percentage. Check the offers listed on each product page too — a running promotion can make a longer or bigger pack the clear winner.",
        ],
      },
      { heading: "How to order", paragraphs: [HOW_TO_ORDER] },
      { heading: "Delivery time and support", paragraphs: [DELIVERY] },
      { heading: "Why players choose MSFTA SHOP", paragraphs: [WHY_US] },
    ],
    faq: [
      {
        q: "Which games can I top up?",
        a: "Browse the game top-up section for the current list. New titles are added regularly.",
      },
      {
        q: "Can I order without an account?",
        a: "You need an MSFTA SHOP account so your order, invoice and delivery status stay in one place.",
      },
    ],
  },
];

export function landingBySlug(path: string) {
  return LANDING_PAGES.find((p) => p.path === path);
}