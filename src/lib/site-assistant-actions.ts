import type { LucideIcon } from "lucide-react";
import {
  Package,
  Search,
  FileText,
  Wallet,
  PlusCircle,
  Receipt,
  Headphones,
  MessageCircle,
  Send,
  User,
  ShieldCheck,
  KeyRound,
  Lock,
  BadgeDollarSign,
  Scale,
  Home,
  Gift,
  CreditCard,
  BookOpen,
} from "lucide-react";

export type AssistantActionId =
  | "orders"
  | "track_order"
  | "invoice"
  | "wallet"
  | "add_balance"
  | "wallet_history"
  | "support"
  | "escalate_admin"
  | "whatsapp"
  | "telegram"
  | "profile"
  | "security"
  | "reset_password"
  | "privacy"
  | "refund"
  | "terms"
  | "home"
  | "payment"
  | "referral"
  | "guide_chatgpt"
  | "guide_netflix";

export type AssistantAction = {
  id: AssistantActionId;
  label: string;
  icon: LucideIcon;
  /** route = in-app navigation, external = new tab, escalate = open in-chat admin escalation form */
  kind: "route" | "external" | "escalate";
  target: string;
  /** external contacts resolve from public site config at render time */
  contact?: "whatsapp" | "telegram";
};

export const ASSISTANT_ACTIONS: Record<AssistantActionId, AssistantAction> = {
  orders: { id: "orders", label: "View My Orders", icon: Package, kind: "route", target: "/orders" },
  track_order: {
    id: "track_order",
    label: "Track Order",
    icon: Search,
    kind: "route",
    target: "/orders",
  },
  invoice: {
    id: "invoice",
    label: "Download Invoice",
    icon: FileText,
    kind: "route",
    target: "/orders",
  },
  wallet: { id: "wallet", label: "Open Wallet", icon: Wallet, kind: "route", target: "/wallet" },
  add_balance: {
    id: "add_balance",
    label: "Add Balance",
    icon: PlusCircle,
    kind: "route",
    target: "/wallet",
  },
  wallet_history: {
    id: "wallet_history",
    label: "Wallet History",
    icon: Receipt,
    kind: "route",
    target: "/wallet",
  },
  support: {
    id: "support",
    label: "Contact Support",
    icon: Headphones,
    kind: "route",
    target: "/support",
  },
  escalate_admin: {
    id: "escalate_admin",
    label: "অ্যাডমিনের সাথে যোগাযোগ করুন",
    icon: Headphones,
    kind: "escalate",
    target: "#escalate",
  },
  whatsapp: {
    id: "whatsapp",
    label: "WhatsApp",
    icon: MessageCircle,
    kind: "external",
    target: "",
    contact: "whatsapp",
  },
  telegram: {
    id: "telegram",
    label: "Telegram",
    icon: Send,
    kind: "external",
    target: "",
    contact: "telegram",
  },
  profile: { id: "profile", label: "My Profile", icon: User, kind: "route", target: "/profile" },
  security: {
    id: "security",
    label: "Security Settings",
    icon: ShieldCheck,
    kind: "route",
    target: "/profile",
  },
  reset_password: {
    id: "reset_password",
    label: "Reset Password",
    icon: KeyRound,
    kind: "route",
    target: "/auth",
  },
  privacy: {
    id: "privacy",
    label: "Privacy Policy",
    icon: Lock,
    kind: "route",
    target: "/privacy-policy",
  },
  refund: {
    id: "refund",
    label: "Refund Policy",
    icon: BadgeDollarSign,
    kind: "route",
    target: "/refund-policy",
  },
  terms: {
    id: "terms",
    label: "Terms & Conditions",
    icon: Scale,
    kind: "route",
    target: "/terms-of-service",
  },
  home: { id: "home", label: "Browse Services", icon: Home, kind: "route", target: "/" },
  payment: {
    id: "payment",
    label: "Payment Methods",
    icon: CreditCard,
    kind: "route",
    target: "/payment",
  },
  referral: {
    id: "referral",
    label: "Referral & Rewards",
    icon: Gift,
    kind: "route",
    target: "/profile",
  },
  guide_chatgpt: {
    id: "guide_chatgpt",
    label: "ChatGPT Plus Guide",
    icon: BookOpen,
    kind: "route",
    target: "/blog/chatgpt-plus-guide",
  },
  guide_netflix: {
    id: "guide_netflix",
    label: "Netflix Plans Guide",
    icon: BookOpen,
    kind: "route",
    target: "/blog/netflix-plans-saudi-arabia",
  },
};

export const ASSISTANT_ACTION_IDS = Object.keys(ASSISTANT_ACTIONS) as AssistantActionId[];

const MARKER = /\[\[\s*actions?\s*:\s*([^\]]*)\]\]/gi;

/** Split an assistant reply into clean prose + up to 4 resolved actions. */
export function parseAssistantActions(raw: string): { text: string; actions: AssistantAction[] } {
  const ids: AssistantActionId[] = [];
  let match: RegExpExecArray | null;
  MARKER.lastIndex = 0;
  while ((match = MARKER.exec(raw))) {
    for (const part of match[1].split(/[,\s]+/)) {
      const id = part.trim().toLowerCase() as AssistantActionId;
      if (id in ASSISTANT_ACTIONS && !ids.includes(id)) ids.push(id);
    }
  }
  const text = raw.replace(MARKER, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text, actions: ids.slice(0, 4).map((id) => ASSISTANT_ACTIONS[id]) };
}

/** Hide a partially streamed marker so users never see raw syntax. */
export function stripPartialMarker(text: string): string {
  const open = text.lastIndexOf("[[");
  if (open === -1) return text;
  return text.slice(open).includes("]]") ? text : text.slice(0, open).trimEnd();
}
