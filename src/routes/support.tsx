import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  MessageCircle,
  Send,
  Clock,
  ShieldCheck,
  MapPin,
  ExternalLink,
  TicketPlus,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/db";
import { useAuth } from "@/lib/auth";
import { AInput, ASelect, ATextarea } from "@/components/admin/controls";
import {
  useCompanyAddress,
  useSupportHours,
  useSupportTelegram,
  useSupportWhatsapp,
  useShowSupportChannels,
  useShowSupportTelegram,
  useShowSupportWhatsapp,
} from "@/lib/price";
import { siteUrl } from "@/lib/site-url";
import { getTrustContent } from "@/lib/trust.functions";

export const Route = createFileRoute("/support")({
  // L-9 — FAQ JSON-LD-র সাপোর্ট ঘণ্টা অ্যাডমিনের support_hours সেটিংস থেকে
  // আসে (loaderData), হার্ডকোড "9:00 AM to 12:00 AM" নয়।
  loader: async () => getTrustContent(),
  head: ({ loaderData }) => ({
    meta: [
      { title: "Support & Helpline — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Contact SMFTA SHOP support on WhatsApp or Telegram for orders, wallet payments, refunds and account help. Response hours and office address included.",
      },
      { property: "og:title", content: "Support & Helpline — SMFTA SHOP" },
      {
        property: "og:description",
        content: "WhatsApp and Telegram helpline for orders, payments, wallet balance and delivery.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/support") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/support") }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "What are SMFTA SHOP support hours?",
              acceptedAnswer: {
                "@type": "Answer",
                text: `Support is usually available ${loaderData?.support_hours?.trim() || "9:00 AM to 12:00 AM"} every day.`,
              },
            },
            {
              "@type": "Question",
              name: "How are wallet and instant payments reviewed?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Wallet and instant payment requests are checked automatically against the payment SMS; if the details do not match, our team reviews them manually.",
              },
            },
            {
              "@type": "Question",
              name: "How do I contact support about an order?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Message us on WhatsApp or Telegram with your order ID or transaction ID so support can check it quickly.",
              },
            },
          ],
        }),
      },
    ],
  }),
  component: SupportPage,
});

type SupportLink = { id: string; label: string; type: string; url: string };

type Ticket = {
  id: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  created_at: string;
};

type TicketMessage = {
  id: string;
  sender_role: string;
  message: string;
  created_at: string;
};

// support_tickets টেবিলে category কলাম নেই (মাইগ্রেশনে যোগ করা হয়নি) — তাই
// বিভাগটি description-এর প্রথম লাইনে "বিভাগ: X" আকারে রাখা হয়; অ্যাডমিন
// ইনবক্সে সেটা টিকিটের বিবরণেই দেখা যায়। আলাদা category কলাম চাইলে
// মাইগ্রেশন লাগবে।
const TICKET_CATEGORIES = [
  { value: "order", label: "অর্ডার" },
  { value: "payment", label: "পেমেন্ট" },
  { value: "wallet", label: "ওয়ালেট" },
  { value: "account", label: "অ্যাকাউন্ট" },
  { value: "other", label: "অন্যান্য" },
] as const;

function extractTicketCategory(description: string): string | null {
  const m = /^বিভাগ:\s*(.+)\n/.exec(description ?? "");
  return m ? m[1]!.trim() : null;
}

function ticketBody(description: string): string {
  return (description ?? "").replace(/^বিভাগ:\s*.+\n\n?/, "");
}

const STATUS_LABEL: Record<string, string> = {
  open: "খোলা",
  in_progress: "চলছে",
  closed: "বন্ধ",
};

function normalizeWhatsapp(v: string) {
  const raw = v.trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://wa.me/${raw.replace(/[^\d]/g, "")}`;
}

function normalizeTelegram(v: string) {
  const raw = v.trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://t.me/${raw.replace(/^@/, "")}`;
}

function SupportPage() {
  const whatsapp = useSupportWhatsapp();
  const telegram = useSupportTelegram();
  const hours = useSupportHours();
  const address = useCompanyAddress();
  const showWhatsapp = useShowSupportWhatsapp();
  const showTelegram = useShowSupportTelegram();
  const showChannels = useShowSupportChannels();
  const [links, setLinks] = useState<SupportLink[]>([]);

  useEffect(() => {
    supabase
      .from("support_links")
      .select("id,label,type,url")
      .eq("status", "active")
      .order("sort_order")
      .then(({ data }: { data: any }) => setLinks((data as SupportLink[]) ?? []));
  }, []);

  const waFromLinks = links.find((l) => l.type === "WhatsApp")?.url ?? "";
  const tgFromLinks = links.find((l) => l.type === "Telegram")?.url ?? "";
  const waUrl = normalizeWhatsapp(whatsapp || waFromLinks);
  const tgUrl = normalizeTelegram(telegram || tgFromLinks);

  const visibleLinks = links.filter(
    (l) =>
      (showWhatsapp || l.type !== "WhatsApp") && (showTelegram || l.type !== "Telegram"),
  );

  // ── I6: সাপোর্ট টিকিট — গ্রাহকের ফর্ম + নিজের টিকিট ও উত্তর দেখা ──
  const { user } = useAuth();
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketCategory, setTicketCategory] = useState<string>("order");
  const [ticketMessage, setTicketMessage] = useState("");
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);
  const [ticketMessages, setTicketMessages] = useState<Record<string, TicketMessage[]>>({});
  const [replyText, setReplyText] = useState("");
  const [replying, setReplying] = useState(false);

  const loadTickets = async () => {
    if (!user) return;
    const { data, error } = await (supabase as any)
      .from("support_tickets")
      .select("id,subject,description,status,priority,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) setTicketsError(error.message);
    else setTickets((data ?? []) as Ticket[]);
  };

  useEffect(() => {
    if (user) void loadTickets();
    else setTickets([]);
  }, [user]);

  const loadTicketMessages = async (ticketId: string) => {
    const { data, error } = await (supabase as any)
      .from("support_ticket_messages")
      .select("id,sender_role,message,created_at")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: true })
      .limit(100);
    if (!error) setTicketMessages((prev) => ({ ...prev, [ticketId]: (data ?? []) as TicketMessage[] }));
  };

  const toggleTicket = (ticket: Ticket) => {
    if (openTicketId === ticket.id) {
      setOpenTicketId(null);
      return;
    }
    setOpenTicketId(ticket.id);
    setReplyText("");
    void loadTicketMessages(ticket.id);
  };

  const submitTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const subject = ticketSubject.trim();
    const message = ticketMessage.trim();
    if (subject.length < 3 || message.length < 3) {
      setTicketError("বিষয় ও বার্তা দুটোই কমপক্ষে ৩ অক্ষরের হতে হবে।");
      return;
    }
    setTicketSubmitting(true);
    setTicketError(null);
    setTicketNotice(null);
    const categoryLabel =
      TICKET_CATEGORIES.find((c) => c.value === ticketCategory)?.label ?? ticketCategory;
    const { error } = await (supabase as any).from("support_tickets").insert({
      user_id: user.id,
      subject,
      description: `বিভাগ: ${categoryLabel}\n\n${message}`,
      status: "open",
      priority: "normal",
    });
    setTicketSubmitting(false);
    if (error) {
      setTicketError(`টিকিট খোলা যায়নি: ${error.message}`);
      return;
    }
    setTicketSubject("");
    setTicketMessage("");
    setTicketNotice("✅ টিকিট খোলা হয়েছে — সাপোর্ট টিম উত্তর দিলে এখানেই দেখতে পাবেন।");
    await loadTickets();
  };

  const sendTicketReply = async (ticket: Ticket) => {
    if (!user || ticket.status === "closed") return;
    const message = replyText.trim();
    if (message.length < 1) return;
    setReplying(true);
    const { error } = await (supabase as any).from("support_ticket_messages").insert({
      ticket_id: ticket.id,
      sender_id: user.id,
      sender_role: "customer",
      message,
    });
    setReplying(false);
    if (error) {
      setTicketError(`উত্তর পাঠানো যায়নি: ${error.message}`);
      return;
    }
    setReplyText("");
    await loadTicketMessages(ticket.id);
  };

  const helplines = [
    {
      key: "whatsapp",
      icon: MessageCircle,
      title: "WhatsApp helpline",
      body: "Fastest channel for order status, delivery and payment verification.",
      action: "Chat on WhatsApp",
      url: waUrl,
      display: whatsapp || waFromLinks,
      show: showWhatsapp,
    },
    {
      key: "telegram",
      icon: Send,
      title: "Telegram helpline",
      body: "Send your order ID or transaction ID and our team will reply here.",
      action: "Message on Telegram",
      url: tgUrl,
      display: telegram || tgFromLinks,
      show: showTelegram,
    },
  ].filter((h) => h.show);

  return (
    <main className="bg-background">
      <section className="relative overflow-hidden bg-gradient-to-br from-[#ED1C24] via-[#DC2626] to-[#991B1B] px-4 py-10 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -end-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl"
        />
        <div className="container relative mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-100">
            Help centre
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight md:text-4xl">
            Support &amp; helpline
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-red-50">
            Get help with orders, payments, wallet balance and account issues.
          </p>
        </div>
      </section>

      <section className="container mx-auto max-w-4xl px-4 pt-6">
        <article className="flex flex-col justify-between gap-4 rounded-2xl border border-[#ED1C24]/25 bg-gradient-to-r from-[#ED1C24]/10 via-card to-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)] sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ED1C24] text-white shadow-md shadow-[#ED1C24]/30">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold tracking-tight text-foreground">
                SMFTA SHOP Website AI সাপোর্ট (২৪/৭)
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                প্রোডাক্টের লাইভ দাম, অর্ডার স্ট্যাটাস, বিকাশ/নগদ পেমেন্ট সহায়তা বা অ্যাডমিনের সাথে যোগাযোগ করতে তাৎক্ষণিক AI সাপোর্ট চালু করুন।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("smfta:open-ai-support"))}
            data-testid="support-open-ai-btn"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#ED1C24] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-95"
          >
            <Sparkles className="h-4 w-4" />
            <span>Website AI চালু করুন</span>
          </button>
        </article>
      </section>

      <section className="container mx-auto grid max-w-4xl gap-4 px-4 py-6 md:grid-cols-2">
        {helplines.map((h) => {
          const Icon = h.icon;
          return (
            <article
              key={h.key}
              className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]"
            >
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
                <Icon className="h-6 w-6" />
              </span>
              <h2 className="mt-4 text-lg font-bold">{h.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{h.body}</p>
              {h.display && (
                <p className="mt-2 text-sm font-semibold text-foreground">{h.display}</p>
              )}
              {h.url ? (
                <a
                  href={h.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#ED1C24] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-95"
                >
                  {h.action} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <p className="mt-4 text-xs text-muted-foreground">
                  Helpline number will be published soon.
                </p>
              )}
            </article>
          );
        })}
      </section>

      <section className="container mx-auto grid max-w-4xl gap-4 px-4 pb-6 md:grid-cols-3">
        <article className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <Clock className="h-5 w-5" />
          </span>
          <h2 className="mt-3 text-base font-bold">Response hours</h2>
          <p className="mt-1 text-sm text-muted-foreground">{hours}</p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <h2 className="mt-3 text-base font-bold">Payment review</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Wallet and instant payments are checked automatically against the
            payment SMS — if the details don&apos;t match, our team reviews them
            manually.
          </p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <MapPin className="h-5 w-5" />
          </span>
          <h2 className="mt-3 text-base font-bold">Office address</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {address || "Address will be published soon."}
          </p>
        </article>
      </section>

      {/* ── সাপোর্ট টিকিট ফর্ম + আমার টিকিট ── */}
      <section id="ticket-form" className="container mx-auto max-w-4xl scroll-mt-24 px-4 pb-6">
        <article className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
          <div className="flex items-center gap-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
              <TicketPlus className="h-5 w-5" />
            </span>
            <h2 className="text-base font-bold">সাপোর্ট টিকিট খুলুন</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            অর্ডার, পেমেন্ট বা অ্যাকাউন্ট নিয়ে সমস্যা জানান — সাপোর্ট টিমের উত্তর এই
            পেজেই আপনার টিকিটে দেখতে পাবেন।
          </p>
          {!user ? (
            <p className="mt-4 rounded-xl bg-muted/60 px-4 py-3 text-sm">
              টিকিট খুলতে প্রথমে{" "}
              <a href="/auth" className="font-semibold text-primary hover:underline">
                লগইন করুন
              </a>
              ।
            </p>
          ) : (
            <form onSubmit={submitTicket} className="mt-4 space-y-3">
              <div>
                <label htmlFor="ticket-subject" className="mb-1 block text-sm font-semibold">
                  বিষয়
                </label>
                <AInput
                  id="ticket-subject"
                  type="text"
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  maxLength={200}
                  placeholder="যেমন: আমার অর্ডার ডেলিভারি হয়নি"
                />
              </div>
              <div>
                <label htmlFor="ticket-category" className="mb-1 block text-sm font-semibold">
                  বিভাগ
                </label>
                <ASelect
                  value={ticketCategory}
                  onChange={setTicketCategory}
                  options={TICKET_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                />
              </div>
              <div>
                <label htmlFor="ticket-message" className="mb-1 block text-sm font-semibold">
                  বার্তা
                </label>
                <ATextarea
                  id="ticket-message"
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  rows={4}
                  maxLength={10000}
                  placeholder="সমস্যাটি বিস্তারিত লিখুন — অর্ডার আইডি বা TrxID থাকলে সেটাও দিন।"
                  className="resize-y"
                />
              </div>
              {ticketError && (
                <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {ticketError}
                </p>
              )}
              {ticketNotice && (
                <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                  {ticketNotice}
                </p>
              )}
              <button
                type="submit"
                disabled={ticketSubmitting}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition active:scale-95 disabled:opacity-50"
              >
                <Send className="h-4 w-4" /> {ticketSubmitting ? "পাঠানো হচ্ছে…" : "টিকিট খুলুন"}
              </button>
            </form>
          )}
        </article>

        {user && (
          <article className="mt-4 rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
            <h2 className="text-base font-bold">আমার টিকিট</h2>
            {ticketsError && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                টিকিট লোড করা যায়নি: {ticketsError}
              </p>
            )}
            {!ticketsError && tickets.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                এখনো কোনো টিকিট খোলেননি।
              </p>
            )}
            <div className="mt-3 space-y-2">
              {tickets.map((ticket) => {
                const open = openTicketId === ticket.id;
                const category = extractTicketCategory(ticket.description);
                const messages = ticketMessages[ticket.id] ?? [];
                return (
                  <div key={ticket.id} className="rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => toggleTicket(ticket)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">
                          {ticket.subject}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {category ? <span>{category}</span> : null}
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${
                              ticket.status === "closed"
                                ? "bg-[#F3F4F6] text-[#374151] ring-[#E5E7EB]"
                                : ticket.status === "in_progress"
                                  ? "bg-[#3B82F6]/10 text-[#2563EB] ring-[#3B82F6]/25"
                                  : "bg-amber-500/10 text-amber-700 ring-amber-500/25"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                ticket.status === "closed"
                                  ? "bg-[#6B7280]"
                                  : ticket.status === "in_progress"
                                    ? "bg-[#3B82F6]"
                                    : "bg-amber-500"
                              }`}
                            />
                            {STATUS_LABEL[ticket.status] ?? ticket.status}
                          </span>
                          <span>{new Date(ticket.created_at).toLocaleString()}</span>
                        </span>
                      </span>
                      {open ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                    {open && (
                      <div className="border-t border-border px-4 py-3">
                        <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                          {ticketBody(ticket.description) || "কোনো অতিরিক্ত বিবরণ নেই।"}
                        </p>
                        <div className="mt-3 space-y-2">
                          {messages.length === 0 && (
                            <p className="rounded-xl bg-muted/50 py-4 text-center text-sm text-muted-foreground">
                              এখনো কোনো উত্তর নেই — সাপোর্ট টিম উত্তর দিলে এখানে দেখা যাবে।
                            </p>
                          )}
                          {messages.map((m) => (
                            <div
                              key={m.id}
                              className={`max-w-[90%] rounded-xl border border-border p-3 ${
                                m.sender_role === "staff" ? "bg-primary/5" : "ml-auto bg-muted/60"
                              }`}
                            >
                              <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                <span>{m.sender_role === "staff" ? "সাপোর্ট" : "আপনি"}</span>
                                <time>{new Date(m.created_at).toLocaleString()}</time>
                              </div>
                              <p className="whitespace-pre-wrap text-sm">{m.message}</p>
                            </div>
                          ))}
                        </div>
                        {ticket.status === "closed" ? (
                          <p className="mt-3 text-sm text-muted-foreground">
                            এই টিকিটটি বন্ধ করা হয়েছে। নতুন সমস্যার জন্য উপরে নতুন টিকিট খুলুন।
                          </p>
                        ) : (
                          <div className="mt-3 flex items-end gap-2">
                            <ATextarea
                              value={replyText}
                              onChange={(e) => setReplyText(e.target.value)}
                              rows={2}
                              maxLength={10000}
                              placeholder="উত্তর লিখুন…"
                              className="flex-1 resize-y"
                            />
                            <button
                              type="button"
                              onClick={() => void sendTicketReply(ticket)}
                              disabled={replying || !replyText.trim()}
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground transition active:scale-95 disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" /> পাঠান
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </article>
        )}
      </section>

      {showChannels && visibleLinks.length > 0 && (
        <section className="container mx-auto max-w-4xl px-4 pb-12">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-muted-foreground">
            All contact channels
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {visibleLinks.map((l) => (
              <a
                key={l.id}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm font-semibold transition hover:bg-muted"
              >
                <span>
                  {l.label} <span className="text-muted-foreground">· {l.type}</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
              </a>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
