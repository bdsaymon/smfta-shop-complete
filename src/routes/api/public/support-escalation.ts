import { createFileRoute } from "@tanstack/react-router";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parseSessionCookie, verifyAnyBearerToken } from "@/lib/admin-session.server";
import { getTableRows, saveStoreNow } from "@/lib/app-db.server";
import { syncRowsToFirestore } from "@/lib/firestore-bridge.server";
import { notifyCustomerEscalationTelegram } from "@/lib/telegram-bot.server";

const escalationSchema = z.object({
  whatsappNumber: z.string().trim().min(6, "সঠিক WhatsApp নম্বর দিন").max(40),
  telegramUsername: z.string().trim().max(80).optional().nullable(),
  issue: z.string().trim().max(1500).optional().nullable(),
  conversation: z
    .array(
      z.object({
        role: z.string().max(32),
        text: z.string().max(2000),
      }),
    )
    .max(30)
    .optional(),
});

function resolveAuthenticatedVisitor(request: Request): {
  userId: string | null;
  email: string | null;
  name: string | null;
} {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim() || null
    : null;
  const cookieToken = parseSessionCookie(request.headers.get("cookie"));
  const token = bearerToken || cookieToken;
  if (!token) {
    return { userId: null, email: null, name: null };
  }
  const verified = verifyAnyBearerToken(token);
  if (!verified.valid || !verified.userId) {
    return { userId: null, email: null, name: null };
  }
  const profile = getTableRows("profiles").find((p) => p.id === verified.userId);
  return {
    userId: verified.userId,
    email: verified.email || (profile?.email as string | null) || null,
    name: String(profile?.full_name || profile?.name || "").trim() || null,
  };
}

export const Route = createFileRoute("/api/public/support-escalation")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const raw = await request.json().catch(() => null);
          const parsed = escalationSchema.safeParse(raw);
          if (!parsed.success) {
            return Response.json(
              {
                ok: false,
                error: "invalid_input",
                message: "অনুগ্রহ করে আপনার সঠিক WhatsApp নম্বর দিন।",
              },
              { status: 400 },
            );
          }

          const { whatsappNumber, telegramUsername, issue, conversation } = parsed.data;
          const visitor = resolveAuthenticatedVisitor(request);
          const now = new Date().toISOString();
          const ticketId = randomUUID();

          const cleanWhatsapp = whatsappNumber.trim();
          const cleanTelegram = telegramUsername?.trim()
            ? telegramUsername.trim().startsWith("@")
              ? telegramUsername.trim()
              : `@${telegramUsername.trim()}`
            : null;

          const transcriptLines = (conversation ?? [])
            .filter((m) => m.text && m.text.trim())
            .map((m) => `${m.role === "user" ? "Customer" : "SMFTA SHOP AI"}: ${m.text.trim()}`);
          const conversationTranscript = transcriptLines.join("\n");

          const latestCustomerMsg =
            [...(conversation ?? [])]
              .reverse()
              .find((m) => m.role === "user" && m.text.trim())
              ?.text.trim() || "";

          const issueSummary =
            (issue && issue.trim()) ||
            latestCustomerMsg ||
            "কাস্টমার সাপোর্ট AI থেকে অ্যাডমিনের সাহায্য চাওয়া হয়েছে।";

          const ticketRow = {
            id: ticketId,
            user_id: visitor.userId,
            subject: `AI Support Escalation — ${issueSummary.slice(0, 72)}`,
            category: "ai_escalation",
            status: "open",
            priority: "high",
            whatsapp_number: cleanWhatsapp,
            telegram_username: cleanTelegram,
            customer_name: visitor.name,
            customer_email: visitor.email,
            issue_summary: issueSummary,
            conversation_transcript: conversationTranscript,
            created_at: now,
            updated_at: now,
          };

          getTableRows("support_tickets").unshift(ticketRow);

          const ticketMessageRow = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_id: visitor.userId,
            sender_role: "customer",
            message: [
              `সমস্যার বিবরণ: ${issueSummary}`,
              `WhatsApp: ${cleanWhatsapp}`,
              cleanTelegram ? `Telegram: ${cleanTelegram}` : null,
              visitor.userId ? `User ID: ${visitor.userId}` : "User ID: Guest Visitor",
              conversationTranscript ? `\n--- AI Conversation ---\n${conversationTranscript}` : null,
            ]
              .filter(Boolean)
              .join("\n"),
            created_at: now,
          };
          getTableRows("support_ticket_messages").unshift(ticketMessageRow);

          const adminNotifRow = {
            id: randomUUID(),
            user_id: visitor.userId,
            title: "নতুন কাস্টমার সাপোর্ট এসকালেশন",
            message: `WhatsApp: ${cleanWhatsapp}${cleanTelegram ? ` | Telegram: ${cleanTelegram}` : ""} — ${issueSummary.slice(0, 120)}`,
            type: "support_escalation",
            is_read: false,
            created_at: now,
          };
          getTableRows("notifications").unshift(adminNotifRow);

          saveStoreNow();
          void syncRowsToFirestore("support_tickets", [ticketRow]);
          void syncRowsToFirestore("support_ticket_messages", [ticketMessageRow]);
          void syncRowsToFirestore("notifications", [adminNotifRow]);

          const tgResult = await notifyCustomerEscalationTelegram({
            ticketId,
            userId: visitor.userId,
            customerName: visitor.name,
            customerEmail: visitor.email,
            whatsappNumber: cleanWhatsapp,
            telegramUsername: cleanTelegram,
            issueSummary,
            conversationTranscript,
          });

          return Response.json({
            ok: true,
            ticketId,
            telegramForwarded: tgResult.sent,
            message:
              "আপনার অনুরোধ সফলভাবে অ্যাডমিনের কাছে পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই আপনার WhatsApp বা Telegram-এ যোগাযোগ করবেন। অনুগ্রহ করে একটু অপেক্ষা করুন।",
          });
        } catch (err) {
          console.error("[/api/public/support-escalation] error:", err);
          return Response.json(
            {
              ok: false,
              error: "server_error",
              message: "অনুরোধ পাঠাতে সাময়িক সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।",
            },
            { status: 500 },
          );
        }
      },
    },
  },
});
