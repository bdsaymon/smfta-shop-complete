import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquareText, Send, X } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { DataTable, StatusPill } from "@/components/dashboard/ui";
import {
  AButton,
  AField,
  AModal,
  APageHeader,
  APanel,
  ASegmented,
  ASelect,
  ATextarea,
} from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/support-tickets")({ component: SupportTicketsPage });

type Ticket = { id: string; user_id: string | null; subject: string; description: string; status: string; priority: string; created_at: string; updated_at: string };
type TicketMessage = { id: string; sender_role: string; message: string; created_at: string };

const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "closed", label: "Closed" },
];

function SupportTicketsPage() {
  const { t } = useLang();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const ticketQuery = useQuery({ queryKey: ["admin-support-tickets", filter], staleTime: 15_000, queryFn: async () => {
    let request = (supabase as any).from("support_tickets").select("*").order("created_at", { ascending: false }).range(0, 49);
    if (filter !== "all") request = request.eq("status", filter);
    const { data, error } = await request;
    if (error) throw new Error(error.message);
    return (data ?? []) as Ticket[];
  }});
  const messageQuery = useQuery({ queryKey: ["admin-ticket-messages", selected?.id], enabled: Boolean(selected), staleTime: 0, queryFn: async () => {
    const { data, error } = await (supabase as any).from("support_ticket_messages").select("id,sender_role,message,created_at").eq("ticket_id", selected!.id).order("created_at", { ascending: true }).range(0, 99);
    if (error) throw new Error(error.message);
    return (data ?? []) as TicketMessage[];
  }});
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["admin-support-tickets"] }), queryClient.invalidateQueries({ queryKey: ["admin-ticket-messages", selected?.id] })]);

  const updateStatus = async (ticket: Ticket, status: string) => {
    const { error } = await (supabase as any).from("support_tickets").update({ status, updated_at: new Date().toISOString() }).eq("id", ticket.id);
    if (error) toast.error(error.message);
    else { toast.success(t("টিকিট আপডেট হয়েছে", "Ticket updated")); setSelected((current) => current?.id === ticket.id ? { ...current, status } : current); await refresh(); }
  };
  const sendReply = async () => {
    if (!selected || !user) return;
    const parsed = z.object({ message: z.string().trim().min(1, t("উত্তর লিখুন", "Enter a reply")).max(10000) }).safeParse({ message: replyText });
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message); return; }
    setReplyBusy(true);
    const { error } = await (supabase as any).from("support_ticket_messages").insert({ ticket_id: selected.id, sender_id: user.id, sender_role: "staff", message: parsed.data.message });
    if (error) { toast.error(error.message); setReplyBusy(false); return; }
    await (supabase as any).from("support_tickets").update({ status: selected.status === "closed" ? "closed" : "in_progress", last_reply_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", selected.id);
    setReplyText("");
    setReplyOpen(false);
    setReplyBusy(false);
    toast.success(t("উত্তর পাঠানো হয়েছে", "Reply sent"));
    await refresh();
  };

  const columns = [
    { key: "subject", label: "বিষয় / Subject", render: (ticket: Ticket) => <button type="button" onClick={() => setSelected(ticket)} className="text-left font-semibold text-primary hover:underline">{ticket.subject}</button> },
    { key: "priority", label: "অগ্রাধিকার / Priority", render: (ticket: Ticket) => <StatusPill status={ticket.priority} /> },
    { key: "status", label: "স্ট্যাটাস / Status", render: (ticket: Ticket) => <StatusPill status={ticket.status} /> },
    { key: "created_at", label: "তৈরি / Created", render: (ticket: Ticket) => <span className="whitespace-nowrap text-xs text-muted-foreground">{new Date(ticket.created_at).toLocaleString()}</span> },
  ];

  return <>
    <APageHeader
      crumbs={[{ label: "Admin" }, { label: "Support Tickets" }]}
      title="Support Tickets"
      description="গ্রাহকের অনুরোধের উত্তর দিন এবং ইতিহাস সংরক্ষণ করুন।"
    />
    <APanel title="Tickets">
      <div className="mb-4">
        <ASegmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("সব", "All") },
            { value: "open", label: t("খোলা", "Open") },
            { value: "in_progress", label: t("চলছে", "In progress") },
            { value: "closed", label: t("বন্ধ", "Closed") },
          ]}
        />
      </div>
      {ticketQuery.error && <p role="alert" className="mb-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{String(ticketQuery.error.message)} <button onClick={() => void ticketQuery.refetch()} className="font-semibold underline">{t("আবার চেষ্টা করুন", "Try again")}</button></p>}
      {ticketQuery.isLoading ? <DataTable<Ticket> columns={columns} rows={[]} rowKey={(row) => row.id} loading /> : <DataTable<Ticket> columns={columns} rows={ticketQuery.data ?? []} rowKey={(row) => row.id} menuFor={(ticket) => [
        { label: "চলমান করুন / Mark in progress", icon: <MessageSquareText className="h-3.5 w-3.5"/>, onClick: () => void updateStatus(ticket, "in_progress") },
        { label: "বন্ধ করুন / Close ticket", icon: <X className="h-3.5 w-3.5"/>, onClick: () => void updateStatus(ticket, "closed") },
      ]} />}
    </APanel>
    {selected && <APanel
      title="Ticket conversation"
      subtitle={`${selected.subject} · ${selected.id.slice(0, 8)}`}
      actions={<AButton variant="ghost" size="sm" onClick={() => setSelected(null)}><X className="h-4 w-4" /></AButton>}
    >
      <div className="mb-4 flex flex-wrap items-start gap-3 border-b border-border pb-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">{selected.subject}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{selected.description || t("কোনো অতিরিক্ত বিবরণ নেই", "No additional description")}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t("টিকিট", "Ticket")} · {selected.id.slice(0, 8)} · {selected.user_id?.slice(0, 8) ?? t("অজানা গ্রাহক", "Unknown customer")}</p>
        </div>
        <StatusPill status={selected.status} />
        <div className="w-44">
          <ASelect
            value={selected.status}
            onChange={(v) => void updateStatus(selected, v)}
            options={STATUS_OPTIONS}
          />
        </div>
        <AButton onClick={() => setReplyOpen(true)} disabled={selected.status === "closed"}>
          <Send className="h-3.5 w-3.5" />{t("উত্তর দিন", "Reply")}
        </AButton>
      </div>
      <div className="space-y-3">
        {messageQuery.error && <p role="alert" className="text-sm text-destructive">{String(messageQuery.error.message)}</p>}
        {messageQuery.isLoading && <div className="h-16 animate-pulse rounded-xl bg-muted" />}
        {!messageQuery.isLoading && !(messageQuery.data?.length) && <p className="rounded-xl bg-muted/50 py-8 text-center text-sm text-muted-foreground">{t("এখনো কোনো উত্তর নেই", "No replies yet")}</p>}
        {(messageQuery.data ?? []).map((message) => <div key={message.id} className={`max-w-[90%] rounded-xl border border-border p-3 sm:max-w-[75%] ${message.sender_role === "staff" ? "ml-auto bg-[#ED1C24]/5" : "bg-muted/60"}`}><div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><span>{message.sender_role === "staff" ? t("সাপোর্ট", "Support") : t("গ্রাহক", "Customer")}</span><time>{new Date(message.created_at).toLocaleString()}</time></div><p className="whitespace-pre-wrap text-sm">{message.message}</p></div>)}
      </div>
    </APanel>}
    <AModal
      open={replyOpen}
      onClose={() => setReplyOpen(false)}
      title={t("টিকিটের উত্তর", "Reply to ticket")}
      description={selected?.subject}
      footer={
        <>
          <AButton variant="ghost" onClick={() => setReplyOpen(false)}>
            {t("বাতিল", "Cancel")}
          </AButton>
          <AButton onClick={() => void sendReply()} disabled={replyBusy || !replyText.trim()}>
            <Send className="h-3.5 w-3.5" /> {replyBusy ? t("পাঠানো হচ্ছে…", "Sending…") : t("উত্তর পাঠান", "Send reply")}
          </AButton>
        </>
      }
    >
      <AField label={t("উত্তর / Reply", "Reply")} required>
        <ATextarea
          rows={5}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder={t("গ্রাহককে উত্তর লিখুন…", "Write a reply to the customer…")}
        />
      </AField>
    </AModal>
  </>;
}
