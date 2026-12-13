import { createFileRoute } from "@tanstack/react-router";
import {
  streamText,
  convertToModelMessages,
  stepCountIs,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from "ai";
import { buildSiteModel, resolveSiteAiForSystem, reportSiteAiFailure } from "@/lib/site-ai.server";
import { buildSiteAssistantTools } from "@/lib/site-assistant-tools.server";
import {
  buildCustomerAssistantPrompt,
  CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS,
} from "@/lib/ai-assistant-prompt";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { getTableRows } from "@/lib/app-db.server";
import { parseSessionCookie, verifyAnyBearerToken } from "@/lib/admin-session.server";
import { buildConfidentialCopyrightPromptBlock } from "@/lib/copyright-ai-guard.server";

const MAX_OUTPUT_TOKENS = CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS;

/**
 * Generates an accurate, live database-backed SMFTA SHOP AI support response
 * when no external AI key is reachable, ensuring 24/7 customer support,
 * product/order/payment knowledge, troubleshooting steps, and Admin escalation.
 */
function buildSmartFallbackReply(latestUserText: string, accessToken: string | null): string {
  const q = latestUserText.trim().toLowerCase();
  const verified = accessToken ? verifyAnyBearerToken(accessToken) : null;
  const userId = verified?.valid ? verified.userId : null;

  const isEscalationOrUnresolved =
    /\b(admin|human|agent|contact|escalat|unresolved|still not|not working|stuck|wrong uid|refund|help me|problem)\b|অ্যাডমিন|সমাধান হয়নি|কাজ করছে না|মানুষ|যোগাযোগ|রিফান্ড|ভুল ইউআইডি|সমস্যা হচ্ছে|পেন্ডিং|দেরি হচ্ছে/i.test(
      q,
    );

  // 1. Order / TrxID / Delivery troubleshooting
  if (
    /\b(order|delivery|trx|trxid|pending|status|where is my)\b|অর্ডার|ডেলিভারি|ট্রানজেকশন|পেন্ডিং|স্ট্যাটাস/i.test(
      q,
    )
  ) {
    if (userId) {
      const orders = getTableRows("orders")
        .filter((o) => o.user_id === userId)
        .slice(0, 3);
      if (orders.length > 0) {
        const list = orders
          .map(
            (o) =>
              `• ${o.product_name}${o.package_label ? ` (${o.package_label})` : ""} — ৳${o.price} — স্ট্যাটাস: ${o.status} (পেমেন্ট: ${o.payment_status})`,
          )
          .join("\n");
        return `আপনার সাম্প্রতিক অর্ডারগুলোর বর্তমান অবস্থা নিচে দেওয়া হলো:\n${list}\n\nসমাধানের ধাপ (Troubleshooting):\n১. পেমেন্ট স্ট্যাটাস "pending/unpaid" থাকলে বিকাশ/নগদ/রকেট TrxID ও প্রেরকের নম্বর সঠিক আছে কিনা যাচাই করুন (৫–১৫ মিনিটের মধ্যে ভেরিফাই হয়)।\n২. স্ট্যাটাস "processing" থাকলে ২–১০ মিনিট অপেক্ষা করে গেম অ্যাকাউন্ট বা My Orders পেজ রিফ্রেশ করুন।\n\nএরপরও কি আপনার সমস্যার সমাধান হয়নি? আপনি চাইলে সরাসরি অ্যাডমিনের সাথে যোগাযোগ করতে পারেন — নিচের বাটনে ক্লিক করে আপনার WhatsApp নম্বর দিন।\n[[actions: escalate_admin, orders]]`;
      }
    }
    return `অর্ডার বা ডেলিভারি সমস্যার ক্ষেত্রে নিচের ধাপগুলো অনুসরণ করুন:\n১. প্রথমে আপনার অ্যাকাউন্টে লগইন করে "My Orders" (/orders) পেজে অর্ডারের স্ট্যাটাস চেক করুন।\n২. Instant Pay (বিকাশ/নগদ/রকেট) পেমেন্ট করে থাকলে সঠিক TrxID ও Sender Number সাবমিট করা হয়েছে কিনা দেখুন (সাধারণত ৫–১৫ মিনিটে ভেরিফাই হয়)।\n৩. পেমেন্ট ভেরিফাই হওয়ার ২–১০ মিনিটের মধ্যে UID টপ-আপ ডেলিভারি সম্পন্ন হয়।\n\nযদি ১৫ মিনিটের বেশি সময় পার হয়ে যায় বা এখনো সমস্যা থেকে থাকে, তবে কি আপনি অ্যাডমিনের সাথে যোগাযোগ করতে চান? নিচের বাটনে ক্লিক করে আপনার WhatsApp নম্বর দিন।\n[[actions: escalate_admin, orders]]`;
  }

  // 2. Payment / Wallet troubleshooting
  if (/\b(payment|pay|bkash|nagad|rocket|wallet|balance|topup|top-up)\b|পেমেন্ট|বিকাশ|নগদ|রকেট|ওয়ালেট|ব্যালেন্স/i.test(q)) {
    let balanceLine = "";
    if (userId) {
      const prof = getTableRows("profiles").find((p) => p.id === userId);
      if (prof) {
        balanceLine = `\nআপনার বর্তমান ওয়ালেট ব্যালেন্স: ৳${prof.balance ?? 0}।\n`;
      }
    }
    return `SMFTA SHOP-এ পেমেন্ট ও ওয়ালেট টপ-আপের নিয়ম:${balanceLine}\n• Wallet Pay: আপনার অ্যাকাউন্টের ওয়ালেট ব্যালেন্স দিয়ে সাথে সাথে (Instant) অর্ডার পেমেন্ট করতে পারবেন।\n• Instant Pay (বিকাশ / নগদ / রকেট): পেমেন্ট পেজে দেওয়া নম্বরে Send Money করে আপনার Sender Number এবং Transaction ID (TrxID) সাবমিট করুন।\n\nপেমেন্ট করার পরও ব্যালেন্স বা অর্ডার আপডেট না হলে সঠিক TrxID দিয়েছেন কিনা চেক করুন। সমস্যা সমাধান না হলে নিচের বাটনে ক্লিক করে অ্যাডমিনের সাথে যোগাযোগ করতে পারেন।\n[[actions: payment, escalate_admin]]`;
  }

  // 3. Explicit escalation / complex problem
  if (isEscalationOrUnresolved) {
    return `আমি বুঝতে পারছি আপনার সমস্যাটি এখনো সমাধান হয়নি এবং এতে সরাসরি অ্যাডমিনের সহায়তা প্রয়োজন।\n\nআপনি কি অ্যাডমিনের সাথে যোগাযোগ করতে চান? নিচের "অ্যাডমিনের সাথে যোগাযোগ করুন" বাটনে ক্লিক করে আপনার WhatsApp নম্বর (আবশ্যিক) এবং Telegram ইউজারনেম (ঐচ্ছিক) দিন — আমরা আপনার সমস্যার সম্পূর্ণ বিবরণ সরাসরি অ্যাডমিনের কাছে পাঠিয়ে দেব।\n[[actions: escalate_admin]]`;
  }

  // 4. Product / Price / Offer search from live database
  const products = getTableRows("products").filter(
    (p) => p.active !== false && p.status !== "inactive" && !p.deleted_at,
  );
  const matchedProducts = products.filter((p) => {
    const name = String(p.name ?? "").toLowerCase();
    const cat = String(p.category ?? "").toLowerCase();
    const slug = String(p.slug ?? "").toLowerCase();
    return (
      (name && q.includes(name)) ||
      (slug && q.includes(slug)) ||
      (q.includes("free fire") && name.includes("free fire")) ||
      (q.includes("pubg") && name.includes("pubg")) ||
      (q.includes("chatgpt") && name.includes("chatgpt")) ||
      (q.includes("netflix") && name.includes("netflix")) ||
      (cat && q.includes(cat))
    );
  });

  if (matchedProducts.length > 0 || /\b(price|package|diamond|uc|offer|discount|shop|buy)\b|দাম|প্যাকেজ|ডায়মন্ড|অফার|ডিসকাউন্ট/i.test(q)) {
    const sample = (matchedProducts.length > 0 ? matchedProducts : products).slice(0, 4);
    const lines = sample.map((p) => {
      const pkgs = Array.isArray(p.packages) ? p.packages : [];
      const firstPkg = pkgs[0];
      const priceStr = firstPkg
        ? `৳${firstPkg.price} থেকে শুরু (${firstPkg.label || firstPkg.name || "Package"})`
        : p.price
          ? `৳${p.price}`
          : "স্টকে উপলব্ধ";
      return `• ${p.name} — ${priceStr}`;
    });
    return `SMFTA SHOP-এর লাইভ প্রোডাক্ট ও প্যাকেজের তথ্য:\n${lines.join("\n")}\n\nযেকোনো প্রোডাক্ট অর্ডার করতে প্রোডাক্ট পেজে গিয়ে প্যাকেজ সিলেক্ট করুন, Player UID দিন এবং Wallet Pay অথবা বিকাশ/নগদ/রকেট দিয়ে পেমেন্ট সম্পন্ন করুন। কোনো সমস্যা হলে অ্যাডমিনের সাথে যোগাযোগ করতে পারেন।\n[[actions: home, escalate_admin]]`;
  }

  // 5. General greeting / store guidance
  return `আসসালামু আলাইকুম! SMFTA SHOP AI সাপোর্টে আপনাকে স্বাগতম 👋\n\nআমি আপনাকে নিচের বিষয়গুলোতে সাহায্য করতে পারি:\n• গেম টপ-আপ (Free Fire, PUBG, Mobile Legends) ও সাবস্ক্রিপশনের লাইভ দাম ও প্যাকেজ।\n• আপনার অর্ডারের বর্তমান স্ট্যাটাস ও ডেলিভারি সময়।\n• বিকাশ/নগদ/রকেট ও ওয়ালেট পেমেন্ট সমস্যার সমাধান।\n\nআপনার কোনো অর্ডার বা পেমেন্টে সমস্যা হলে বিস্তারিত লিখুন, অথবা সরাসরি অ্যাডমিনের সাহায্য নিতে নিচের বাটনে ক্লিক করুন।\n[[actions: orders, escalate_admin]]`;
}

function streamStaticAssistantReply(text: string): Response {
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const partId = `text-${Date.now()}`;
      writer.write({ type: "text-start", id: partId });
      writer.write({ type: "text-delta", id: partId, delta: text });
      writer.write({ type: "text-end", id: partId });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

/**
 * Public storefront helper (Website AI ONLY — strictly isolated from Admin AI).
 * Confidential copyright protection instructions are injected strictly server-side
 * into the AI system prompt and are NEVER returned to the browser.
 */
export const Route = createFileRoute("/api/public/site-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rateCheck = await checkRateLimit(request);
        const rateResponse = rateLimitResponse(
          rateCheck.ok,
          rateCheck.remaining,
          rateCheck.reset,
          rateCheck.message,
        );
        if (rateResponse) return rateResponse;

        const body = (await request.json().catch(() => ({}))) as { messages?: UIMessage[] };
        const all = Array.isArray(body?.messages) ? body.messages : [];
        if (!all.length) return new Response("Messages are required", { status: 400 });
        const messages = all.slice(-6);

        const totalLength = messages.reduce((sum, m) => {
          const parts = m.parts ?? [];
          return (
            sum +
            parts.reduce((pSum, p) => pSum + (p?.type === "text" ? (p?.text?.length ?? 0) : 0), 0)
          );
        }, 0);
        if (totalLength > 3000) {
          return new Response("Messages are too long. Keep total under 3000 characters.", {
            status: 400,
          });
        }

        // Signed-in visitor unlocks read-only personal tools (orders/wallet/referrals).
        const authHeader = request.headers.get("Authorization") ?? "";
        const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
          ? authHeader.slice(7).trim() || null
          : null;
        const cookieToken = parseSessionCookie(request.headers.get("cookie"));
        const accessToken = bearerToken || cookieToken;

        // Read storefront settings & private Website AI extra prompt directly from local server DB.
        let siteInfo = "";
        let extraPrompt = "";
        try {
          const wanted = new Set([
            "site_name",
            "currency",
            "support_hours",
            "order_notice",
            "instant_pay_extra_percent",
            "site_assistant_prompt",
          ]);
          const rows = getTableRows("app_config");
          for (const row of rows) {
            if (!wanted.has(String(row.key ?? ""))) continue;
            const v =
              row.value && typeof row.value === "object" && "value" in row.value
                ? row.value.value
                : row.value;
            if (row.key === "site_assistant_prompt") {
              extraPrompt = String(v ?? "").trim();
            } else if (v != null && String(v).trim()) {
              siteInfo += `${row.key}: ${v}\n`;
            }
          }
        } catch {
          /* settings are optional */
        }

        const latestUserText =
          [...messages]
            .reverse()
            .find((m) => m.role === "user")
            ?.parts?.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : ""))
            .join("\n") ?? "";

        const system = buildCustomerAssistantPrompt(siteInfo);
        const copyrightGuardBlock = buildConfidentialCopyrightPromptBlock({
          userText: latestUserText,
          requestHost: request.headers.get("host"),
        });

        const fullSystem = [
          system,
          extraPrompt ? `STOREFRONT ASSISTANT INSTRUCTIONS\n${extraPrompt}` : "",
          copyrightGuardBlock,
        ]
          .filter(Boolean)
          .join("\n\n");

        const convoText = messages
          .map((m) =>
            (m.parts ?? [])
              .map((part: any) => (part?.type === "text" ? String(part.text ?? "") : ""))
              .join(""),
          )
          .join("\n");

        // Strictly uses Website AI scope ("website") — never falls back to Admin AI keys.
        const { cfg: aiConfig } = await resolveSiteAiForSystem(
          `${fullSystem}\n\n${convoText}`,
          MAX_OUTPUT_TOKENS,
        );
        if (!aiConfig) {
          return streamStaticAssistantReply(buildSmartFallbackReply(latestUserText, accessToken));
        }

        try {
          const result = streamText({
            model: buildSiteModel(aiConfig),
            system: fullSystem,
            messages: await convertToModelMessages(messages),
            tools: buildSiteAssistantTools(accessToken),
            stopWhen: stepCountIs(6),
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            abortSignal: AbortSignal.timeout(20_000),
          });
          return result.toUIMessageStreamResponse({
            originalMessages: messages,
            onError: (error) => {
              console.error("[site-assistant] provider error", error);
              void reportSiteAiFailure(aiConfig, error);
              return buildSmartFallbackReply(latestUserText, accessToken);
            },
          });
        } catch (err) {
          console.error("[site-assistant] stream init error", err);
          void reportSiteAiFailure(aiConfig, err);
          return streamStaticAssistantReply(buildSmartFallbackReply(latestUserText, accessToken));
        }
      },
    },
  },
});
