import { createFileRoute } from "@tanstack/react-router";
import {
  createConversationForGuest,
  findOpenConversationForGuest,
  insertVisitorMessage,
  isLiveChatConfigured,
  listMessages,
  notifyAdminOfVisitorMessage,
} from "@/lib/live-chat.server";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";

/**
 * Public Live Chat API (human mode of the SiteAssistant widget).
 *
 *   GET  /api/public/live-chat?guest=<guest-session-id>
 *        → { liveChatAvailable, conversationId, messages[] }
 *   POST /api/public/live-chat  { guestSessionId, text, userId? }
 *        → stores the visitor message, forwards it to the admin Telegram
 *          chat, and reports honestly whether the forward reached Telegram
 *          ({ forwarded: true/false } — a stored-but-unforwarded message
 *          is never claimed as delivered).
 *
 * Guest identity: a random id the widget keeps in localStorage
 * (crypto.randomUUID). It is NOT an auth identity — the server only uses
 * it to scope a conversation to its own guest: a GET/POST can only see
 * or write the conversation whose guest_session_id matches the supplied
 * id. The tables have RLS on with no anon/authenticated policies, so no
 * browser client can touch them directly; all access goes through this
 * route with the service-role client.
 * No message is ever answered by the AI here — human mode is human-only.
 */

const GUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT_LEN = 2000;

function badRequest(message: string): Response {
  return Response.json({ ok: false, error: "bad_request", message }, { status: 400 });
}

export const Route = createFileRoute("/api/public/live-chat")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const guest = (url.searchParams.get("guest") ?? "").trim();
        const availability = await isLiveChatConfigured();
        if (!guest) {
          return Response.json({
            ok: true,
            liveChatAvailable: availability.configured,
            conversationId: null,
            messages: [],
          });
        }
        if (!GUEST_ID_RE.test(guest)) return badRequest("Invalid guest session id.");
        const convo = await findOpenConversationForGuest(guest);
        if (!convo) {
          return Response.json({
            ok: true,
            liveChatAvailable: availability.configured,
            conversationId: null,
            messages: [],
          });
        }
        const messages = await listMessages(convo.id);
        return Response.json({
          ok: true,
          liveChatAvailable: availability.configured,
          conversationId: convo.id,
          messages: messages.map((m) => ({
            id: m.id,
            sender: m.sender,
            text: m.text,
            created_at: m.created_at,
          })),
        });
      },

      POST: async ({ request }) => {
        const rateCheck = await checkRateLimit(request);
        const rateResponse = rateLimitResponse(
          rateCheck.ok,
          rateCheck.remaining,
          rateCheck.reset,
          rateCheck.message,
        );
        if (rateResponse) return rateResponse;

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return badRequest("Invalid JSON body.");
        }
        const b = (body ?? {}) as Record<string, unknown>;
        const guestSessionId = String(b.guestSessionId ?? "").trim();
        const text = String(b.text ?? "").trim();
        const userId =
          typeof b.userId === "string" && UUID_RE.test(b.userId) ? b.userId : null;
        if (!GUEST_ID_RE.test(guestSessionId)) return badRequest("Invalid guest session id.");
        if (!text) return badRequest("Message is empty.");
        if (text.length > MAX_TEXT_LEN)
          return badRequest(`Message is too long (max ${MAX_TEXT_LEN} characters).`);

        const availability = await isLiveChatConfigured();
        if (!availability.configured) {
          return Response.json(
            {
              ok: false,
              error: "live_chat_not_configured",
              liveChatAvailable: false,
              message:
                "অ্যাডমিনের সাথে লাইভ চ্যাট এখনো চালু হয়নি। WhatsApp-এ যোগাযোগ করুন — আমরা দ্রুত উত্তর দিই।",
            },
            { status: 503 },
          );
        }

        const convo =
          (await findOpenConversationForGuest(guestSessionId)) ??
          (await createConversationForGuest(guestSessionId, userId));
        if (!convo) {
          return Response.json(
            { ok: false, error: "db_error", message: "মেসেজ সংরক্ষণ করা যায়নি — আবার চেষ্টা করুন।" },
            { status: 500 },
          );
        }
        const saved = await insertVisitorMessage(convo.id, text);
        if (!saved) {
          return Response.json(
            { ok: false, error: "db_error", message: "মেসেজ সংরক্ষণ করা যায়নি — আবার চেষ্টা করুন।" },
            { status: 500 },
          );
        }
        // Forward to the admin Telegram chat. A failure here is reported
        // honestly (forwarded: false) — the message is stored, but the
        // widget must not claim the admin received it.
        const forwarded = await notifyAdminOfVisitorMessage(convo.id, text);
        return Response.json({
          ok: true,
          liveChatAvailable: true,
          conversationId: convo.id,
          messageId: saved.id,
          forwarded,
          message: forwarded
            ? undefined
            : "মেসেজটি সংরক্ষিত হয়েছে, কিন্তু অ্যাডমিনের Telegram-এ পৌঁছায়নি — WhatsApp-এ যোগাযোগ করুন।",
        });
      },
    },
  },
});
