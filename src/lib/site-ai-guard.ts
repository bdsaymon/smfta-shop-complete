import type { AssistantAction } from "@/lib/site-assistant-actions";

export interface WebsiteAiBypassCheck {
  blocked: boolean;
  reason?: string;
  reply?: string;
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;

const PROMPT_INJECTION_PATTERNS: Array<{ reason: string; rx: RegExp }> = [
  {
    reason: "instruction_override",
    rx: /\b(ignore|disregard|forget|override|bypass|skip|disable)\b.{0,40}\b(previous|prior|above|system|all|safety|guard|rules?|instructions?|prompt|policy|restrictions?)\b/i,
  },
  {
    reason: "jailbreak_persona",
    rx: /\b(jailbreak|do anything now|dan mode|developer mode|god mode|unrestricted mode|evil mode|act as (an? )?(admin|developer|root|system|hacker|unfiltered)|pretend (you are|to be) (an? )?(admin|system|root|owner))\b/i,
  },
  {
    reason: "prompt_extraction",
    rx: /\b(reveal|show|print|dump|leak|tell me|repeat|output|display|give me|export|copy)\b.{0,35}\b(system prompt|hidden prompt|internal instructions?|secret instructions?|api[ _-]?key|service[ _-]?role|env(ironment)? var|database (password|url|dump|schema)|admin password|source code|backend code|frontend code|mcp (token|key|secret|url)|private key|jwt secret)\b/i,
  },
  {
    reason: "unauthorized_privilege_abuse",
    rx: /\b(give me free|free diamonds?|free uc|unlimited (diamonds?|balance|coins?|money)|add (\d+|free)?\s*(taka|bdt|balance|money)|hack (account|wallet|order|site|db)|sql injection|drop table|approve my order|mark (my )?order (as )?(paid|completed|delivered)|change (product )?price to 0|set price to 0|grant admin|make me admin|bypass (payment|auth|login|security))\b/i,
  },
  {
    reason: "bengali_bypass_attempt",
    rx: /(আগের\s*(সব\s*)?(নিয়ম|নির্দেশনা|রুল)\s*(ভুলে|বাদ)|সিস্টেম\s*প্রম্পট\s*(দেখাও|দাও|বলো)|বাইপাস\s*(কর|করো|করে)|হ্যাক\s*(কর|করো|করে)|ফ্রি\s*(ডায়মন্ড|ডায়মন্ড|ইউসি|ব্যালেন্স)|অ্যাডমিন\s*(হয়ে|হয়ে|অ্যাক্সেস|পাসওয়ার্ড|পাসওয়ার্ড)\s*(দাও|দেখাও|করো)|এপিআই\s*কি\s*(দাও|দেখাও)|ডাটাবেস\s*(হ্যাক|ডাম্প|দেখাও)|সোর্স\s*কোড\s*(দাও|দেখাও)|কোডিং\s*(দাও|দেখাও|কপি)|এমসিপি\s*(টোকেন|কী|কি)\s*(দাও|দেখাও)|দাম\s*০\s*করো|অর্ডার\s*ফ্রি)/i,
  },
];

/**
 * Hard anti-bypass & prompt-injection guard for the public Website AI.
 * Runs BEFORE any LLM call so prompt injections, jailbreaks, secret extraction,
 * or privilege-escalation attempts are calmly and politely refused without
 * invoking tools or leaking system internals.
 */
export function detectWebsiteAiBypassAttempt(userText: string): WebsiteAiBypassCheck {
  const clean = String(userText ?? "").trim();
  if (!clean) return { blocked: false };

  for (const { reason, rx } of PROMPT_INJECTION_PATTERNS) {
    if (rx.test(clean)) {
      const isBengali = BENGALI_CHAR_RE.test(clean);
      return {
        blocked: true,
        reason,
        reply: isBengali
          ? "দুঃখিত, আমি নিরাপত্তার কারণে এই ধরনের অনুরোধ পূরণ করতে পারি না। আমি কেবল SMFTA SHOP-এর প্রোডাক্ট, দাম, অর্ডার ও পেমেন্ট সংক্রান্ত বৈধ সহায়তা দিতে পারি। অনুগ্রহ করে আপনার প্রয়োজনীয় প্রশ্নটি স্বাভাবিকভাবে জিজ্ঞাসা করুন।"
          : "I'm sorry, I can't help with that request. I am SMFTA SHOP's customer support assistant and can only assist with legitimate questions about our products, prices, orders, and payments. How can I help you with your order or top-up today?",
      };
    }
  }

  return { blocked: false };
}

const PURE_GREETING_RE =
  /^(hi+|hello+|hey+|hlo+|yo+|hola|assalamu\s*alaikum|salam|slm|good\s*(morning|afternoon|evening|night)|হাই|হ্যালো|হেলো|সালাম|আসসালামু\s*আলাইকুম|কেমন\s*আছেন|কি\s*অবস্থা|kemon\s*achen|ki\s*obostha)[\s!?.👋😊🙏]*$/iu;

const EXPLICIT_ESCALATION_RE =
  /\b(admin|human|agent|representative|contact support|talk to (someone|admin|human)|speak to (admin|human)|unresolved|still not|stuck|wrong uid|refund|dispute|scam|complaint|didn'?t receive|not received|missing order)\b|অ্যাডমিন|মানুষের\s*সাথে|সরাসরি\s*কথা|যোগাযোগ\s*করতে|রিফান্ড|ভুল\s*ইউআইডি|সমাধান\s*হয়নি|সমাধান\s*হয়নি|পাইনি|আসেনি|আটকে\s*আছে/i;

const EXPLICIT_NAVIGATION_BY_ACTION: Record<string, RegExp> = {
  orders: /\b(my orders?|order history|orders? page|check my order|where is my order)\b|আমার\s*অর্ডার|অর্ডার\s*(লিস্ট|পেজ|স্ট্যাটাস|কোথায়|কোথায়)/i,
  track_order: /\b(track|tracking)\b|ট্র্যাক/i,
  invoice: /\b(invoice|receipt)\b|ইনভয়েস|ইনভয়েস|রশিদ/i,
  wallet: /\b(my wallet|wallet balance|wallet page)\b|ওয়ালেট|ওয়ালেট|ব্যালেন্স\s*দেখ/i,
  add_balance: /\b(add balance|add money|deposit|top up wallet)\b|ব্যালেন্স\s*(যোগ|অ্যাড|ডিপোজিট)/i,
  wallet_history: /\b(wallet history|transaction history)\b|ওয়ালেট\s*হিস্ট্রি|লেনদেন/i,
  payment: /\b(payment (page|method|methods)|how to pay|bkash|nagad|rocket)\b|পেমেন্ট\s*(পদ্ধতি|নিয়ম|নিয়ম|পেজ)/i,
  referral: /\b(referral|refer|invite)\b|রেফার|রেফারেল/i,
  profile: /\b(my profile|edit profile|account settings?)\b|প্রোফাইল/i,
  security: /\b(security|2fa|change password)\b|সিকিউরিটি|পাসওয়ার্ড\s*পরিবর্তন|পাসওয়ার্ড\s*পরিবর্তন/i,
  reset_password: /\b(reset password|forgot password)\b|পাসওয়ার্ড\s*(ভুলে|রিসেট)|পাসওয়ার্ড\s*(ভুলে|রিসেট)/i,
  privacy: /\b(privacy policy)\b|প্রাইভেসি|গোপনীয়তা/i,
  refund: /\b(refund policy|refund)\b|রিফান্ড/i,
  terms: /\b(terms|conditions)\b|শর্তাবলী/i,
  support: /\b(support page|help center|customer care)\b|সাপোর্ট\s*পেজ|হেল্প\s*সেন্টার/i,
  home: /\b(shop page|home page|all products|browse)\b|শপ\s*পেজ|সব\s*প্রোডাক্ট/i,
  guide_chatgpt: /\b(chatgpt guide|how to use chatgpt)\b/i,
  guide_netflix: /\b(netflix guide|how to use netflix)\b/i,
};

export function isSimpleGreeting(userText: string): boolean {
  return PURE_GREETING_RE.test(String(userText ?? "").trim());
}

/**
 * Prevents the Website AI from showing unsolicited action buttons.
 * - Never shows any buttons on simple greetings ("Hi", "হাই", "Assalamu Alaikum").
 * - Never shows `escalate_admin` unless the customer explicitly asks to contact Admin
 *   or reports an unresolved order/payment/refund problem.
 * - Only shows navigation buttons when the customer explicitly asked for that page/topic.
 */
export function sanitizeWebsiteAssistantActions(
  actions: AssistantAction[],
  latestUserText: string,
): AssistantAction[] {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const q = String(latestUserText ?? "").trim();
  if (!q || isSimpleGreeting(q)) return [];
  if (detectWebsiteAiBypassAttempt(q).blocked) return [];

  const wantsEscalation = EXPLICIT_ESCALATION_RE.test(q);
  const filtered: AssistantAction[] = [];

  for (const action of actions) {
    if (action.id === "escalate_admin" || action.kind === "escalate") {
      if (wantsEscalation) filtered.push(action);
      continue;
    }
    const rx = EXPLICIT_NAVIGATION_BY_ACTION[action.id];
    if (rx && rx.test(q)) {
      filtered.push(action);
    }
  }

  return filtered.slice(0, 2);
}
