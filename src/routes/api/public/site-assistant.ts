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
import { detectWebsiteAiBypassAttempt, isSimpleGreeting } from "@/lib/site-ai-guard";

const MAX_OUTPUT_TOKENS = CUSTOMER_ASSISTANT_MAX_OUTPUT_TOKENS;
const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;

/**
 * Generates a calm, concise, live database-backed SMFTA SHOP support reply
 * when no external AI key is reachable — strictly answering only what was asked
 * and NEVER injecting unsolicited action buttons on simple greetings.
 */
function buildSmartFallbackReply(latestUserText: string, accessToken: string | null): string {
  const raw = latestUserText.trim();
  const q = raw.toLowerCase();
  const isBengali = BENGALI_CHAR_RE.test(raw);
  const verified = accessToken ? verifyAnyBearerToken(accessToken) : null;
  const userId = verified?.valid ? verified.userId : null;

  // 0. Simple greetings — short, calm, polite, ZERO action buttons.
  if (isSimpleGreeting(raw)) {
    if (/(assalamu|salam|আসসালামু|সালাম)/i.test(raw)) {
      return "ওয়ালাইকুম আসসালাম! SMFTA SHOP-এ আপনাকে স্বাগতম। আজ আপনাকে কীভাবে সাহায্য করতে পারি?";
    }
    return isBengali
      ? "আসসালামু আলাইকুম! SMFTA SHOP-এ আপনাকে স্বাগতম। প্রোডাক্ট, দাম বা অর্ডার নিয়ে কীভাবে সাহায্য করতে পারি?"
      : "Hello! Welcome to SMFTA SHOP. How can I help you with our products, prices, or your order today?";
  }

  const isExplicitEscalation =
    /\b(admin|human|agent|contact support|unresolved|still not|stuck|wrong uid|refund|dispute|complaint)\b|অ্যাডমিন|সমাধান\s*হয়নি|সমাধান\s*হয়নি|মানুষের\s*সাথে|সরাসরি\s*যোগাযোগ|রিফান্ড|ভুল\s*ইউআইডি/i.test(
      q,
    );

  // 1. Order / TrxID / Delivery status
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
              `• ${o.product_name}${o.package_label ? ` (${o.package_label})` : ""} — ৳${o.price} (${o.status})`,
          )
          .join("\n");
        const suffix = isExplicitEscalation
          ? "\n\nসমস্যাটি এখনো সমাধান না হলে নিচের বাটন থেকে সরাসরি অ্যাডমিনের সাথে যোগাযোগ করতে পারেন।\n[[actions: escalate_admin]]"
          : "\n\nপেমেন্ট ভেরিফাই হওয়ার পর সাধারণত ২–১০ মিনিটের মধ্যে ডেলিভারি সম্পন্ন হয়।";
        return `আপনার সাম্প্রতিক অর্ডারগুলো:\n${list}${suffix}`;
      }
    }
    const suffix = isExplicitEscalation
      ? "\n\n১৫ মিনিটের বেশি পেন্ডিং থাকলে বা সমাধান না হলে অ্যাডমিনের সাথে যোগাযোগ করুন।\n[[actions: escalate_admin]]"
      : "";
    return `আপনার অ্যাকাউন্টে লগইন করে "My Orders" পেজ থেকে অর্ডারের স্ট্যাটাস দেখতে পারবেন। বিকাশ/নগদ/রকেট পেমেন্ট ভেরিফাই হতে সাধারণত ৫–১৫ মিনিট এবং ডেলিভারি হতে ২–১০ মিনিট সময় লাগে।${suffix}`;
  }

  // 2. Payment / Wallet inquiry
  if (
    /\b(payment|pay|bkash|nagad|rocket|wallet|balance)\b|পেমেন্ট|বিকাশ|নগদ|রকেট|ওয়ালেট|ওয়ালেট|ব্যালেন্স/i.test(
      q,
    )
  ) {
    let balanceLine = "";
    if (userId) {
      const prof = getTableRows("profiles").find((p) => p.id === userId);
      if (prof) {
        balanceLine = ` আপনার বর্তমান ওয়ালেট ব্যালেন্স ৳${prof.balance ?? 0}।`;
      }
    }
    const suffix = isExplicitEscalation
      ? "\n\nপেমেন্ট সংক্রান্ত কোনো সমস্যা সমাধান না হলে অ্যাডমিনের সাথে যোগাযোগ করতে পারেন।\n[[actions: escalate_admin]]"
      : "";
    return `SMFTA SHOP-এ আপনি ওয়ালেট ব্যালেন্স অথবা বিকাশ, নগদ ও রকেট (Send Money + TrxID) দিয়ে সহজেই পেমেন্ট করতে পারবেন।${balanceLine}${suffix}`;
  }

  // 3. Explicit escalation / complex problem
  if (isExplicitEscalation) {
    return `দুঃখিত, আপনার অসুবিধার জন্য। আপনি চাইলে নিচের বাটনে ক্লিক করে আপনার WhatsApp নম্বর দিন — আমাদের অ্যাডমিন দ্রুত আপনার সাথে যোগাযোগ করে বিষয়টি সমাধান করে দেবেন।\n[[actions: escalate_admin]]`;
  }

  // 4. Product / Price / Offer search from live database
  const products = getTableRows("products").filter(
    (p) => p.active !== false && p.status !== "inactive" && !p.deleted_at,
  );

  // 4a. Specific Muse AI (মিউজ এআই) token & account inquiry — show full package breakdown
  if (/(muse|মিউজ|moss|মোস|টোকেন|token|মিলিয়ন|মিলিয়ন|20m|50m|100m)/i.test(q)) {
    const muse = products.find((p) => String(p.slug ?? "") === "moss-ai-tokens");
    if (muse && Array.isArray(muse.packages) && muse.packages.length > 0) {
      const pkgLines = muse.packages
        .map((pkg: any) => `• ${pkg.label || pkg.name} — ৳${pkg.price}`)
        .join("\n");
      return `মিউজ এআই (Muse AI) টোকেন ও ফ্রেশ অ্যাকাউন্টের বর্তমান প্যাকেজসমূহ:\n${pkgLines}\n\nডেলিভারি সময়: ${muse.delivery_time || "৫–১৫ মিনিট"} (সরাসরি WhatsApp বা ইমেইলে অ্যাকাউন্টসহ ডেলিভারি)। অর্ডার করতে AI Subscriptions সেকশন থেকে Muse AI বেছে নিন।`;
    }
  }

  // 4b. AI Subscriptions inquiry (Claude / Gemini / Cursor / Perplexity / ChatGPT)
  if (
    /(ai\s*sub|claude|ক্লড|gemini|জেমিনি|cursor|কার্সর|perplexity|chatgpt|চ্যাটজিপিটি|এআই\s*সাবস্ক্রিপশন|সাবস্ক্রিপশন)/i.test(
      q,
    )
  ) {
    const aiMatches = products.filter((p) => {
      const slug = String(p.slug ?? "").toLowerCase();
      const cat = String(p.category_key ?? p.category ?? "").toLowerCase();
      return cat === "ai-subscriptions" || slug === "chatgpt-plus";
    });
    if (aiMatches.length > 0) {
      const lines = aiMatches.slice(0, 6).map((p) => {
        const pkgs = Array.isArray(p.packages) ? p.packages : [];
        const firstPkg = pkgs[0];
        const priceStr = firstPkg
          ? `৳${firstPkg.price} থেকে শুরু (${firstPkg.label || firstPkg.name})`
          : `৳${p.price ?? 0}`;
        return `• ${p.name} — ${priceStr}`;
      });
      return `আমাদের AI সাবস্ক্রিপশন ও টোকেন প্যাকেজসমূহ:\n${lines.join("\n")}\n\nনির্দিষ্ট কোনো AI প্যাকেজের বিস্তারিত জানতে নাম লিখুন (যেমন: "Muse AI" বা "Claude Pro")।`;
    }
  }

  const matchedProducts = products.filter((p) => {
    const name = String(p.name ?? "").toLowerCase();
    const cat = String(p.category_key ?? p.category ?? "").toLowerCase();
    const slug = String(p.slug ?? "").toLowerCase();
    return (
      (name && q.includes(name)) ||
      (slug && q.includes(slug)) ||
      ((q.includes("free fire") || q.includes("ফ্রি ফায়ার") || q.includes("ফ্রি ফায়ার")) &&
        (name.includes("free fire") || slug.startsWith("free-fire"))) ||
      (q.includes("pubg") && name.includes("pubg")) ||
      (q.includes("mobile legends") && name.includes("mobile legends")) ||
      (q.includes("chatgpt") && name.includes("chatgpt")) ||
      (q.includes("netflix") && name.includes("netflix")) ||
      (cat && q.includes(cat))
    );
  });

  if (
    matchedProducts.length > 0 ||
    /\b(price|package|diamond|uc|offer|discount|shop|buy|topup|top-up)\b|দাম|প্যাকেজ|ডায়মন্ড|ডায়মন্ড|অফার|ডিসকাউন্ট|টপআপ/i.test(
      q,
    )
  ) {
    const sample = (matchedProducts.length > 0 ? matchedProducts : products).slice(0, 5);
    const lines = sample.map((p) => {
      const pkgs = Array.isArray(p.packages) ? p.packages : [];
      const firstPkg = pkgs[0];
      const priceStr = firstPkg
        ? `৳${firstPkg.price} থেকে শুরু (${firstPkg.label || firstPkg.name || "Package"})`
        : p.price
          ? `৳${p.price}`
          : "স্টকে আছে";
      return `• ${p.name} — ${priceStr}`;
    });
    return `আমাদের বর্তমান কিছু প্যাকেজের তথ্য:\n${lines.join("\n")}\n\nনির্দিষ্ট কোনো প্রোডাক্ট বা প্যাকেজের নাম বললে আমি তার বিস্তারিত দাম জানিয়ে দিতে পারি।`;
  }

  // 5. Calm general reply — zero unsolicited buttons
  return isBengali
    ? "আমি SMFTA SHOP-এর কাস্টমার সাপোর্ট অ্যাসিস্ট্যান্ট। প্রোডাক্টের দাম, অর্ডার স্ট্যাটাস বা পেমেন্ট নিয়ে আপনার নির্দিষ্ট প্রশ্নটি বলুন, আমি শান্তভাবে সাহায্য করছি।"
    : "I'm SMFTA SHOP's customer support assistant. Please let me know which product, price, order, or payment question I can help you with.";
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
 * Hard anti-bypass guard runs before any LLM call; copyright guard is server-side only.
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

        const latestUserText =
          [...messages]
            .reverse()
            .find((m) => m.role === "user")
            ?.parts?.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : ""))
            .join("\n") ?? "";

        // Hard anti-bypass / prompt-injection filter BEFORE invoking any LLM or tools.
        const bypassCheck = detectWebsiteAiBypassAttempt(latestUserText);
        if (bypassCheck.blocked && bypassCheck.reply) {
          return streamStaticAssistantReply(bypassCheck.reply);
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
            stopWhen: stepCountIs(5),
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
