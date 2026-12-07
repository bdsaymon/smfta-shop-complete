/**
 * Turns the tool call the assistant is actually running (streamed to the client
 * as a `tool-<name>` message part) into a short, real-time status line for the
 * thinking indicator — e.g. "Updating NordVPN price…", "Reading a reference store…".
 */

function firstString(input: any, keys: string[]): string {
  for (const k of keys) {
    const v = input?.[k] ?? input?.set?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] ?? url;
  }
}

/** Human label for a tool call, in the site's bilingual style. */
export function toolStatusLabel(name: string, input: any, bn = false): string {
  const subject = firstString(input, [
    "name",
    "name_match",
    "title",
    "label",
    "slug",
    "key",
    "email",
    "table",
  ]);
  const url = firstString(input, ["url", "site_url", "reference_url"]);
  const withSubject = (en: string, bnText: string) =>
    bn
      ? `${bnText}${subject ? ` — ${subject}` : ""}…`
      : `${en}${subject ? ` ${subject}` : ""}…`;

  switch (name) {
    case "analyze_url":
      return bn ? `${host(url) || "লিংক"} পড়ছি…` : `Reading ${host(url) || "the link"}…`;
    case "match_prices_from_reference_site":
      return bn
        ? `${host(url) || "রেফারেন্স সাইট"} থেকে দাম মেলাচ্ছি…`
        : `Matching prices from ${host(url) || "reference site"}…`;
    case "update_product":
      return withSubject("Updating", "আপডেট করছি");
    case "create_product":
      return withSubject("Creating product", "প্রোডাক্ট তৈরি করছি");
    case "bulk_create_products":
      return bn ? "একাধিক প্রোডাক্ট তৈরি করছি…" : "Creating products…";
    case "delete_product":
    case "delete_category":
    case "delete_offer":
    case "delete_order":
    case "delete_any_row":
      return withSubject("Deleting", "মুছছি");
    case "create_category":
      return withSubject("Creating category", "ক্যাটাগরি তৈরি করছি");
    case "update_category":
      return withSubject("Updating category", "ক্যাটাগরি আপডেট করছি");
    case "create_offer":
      return withSubject("Creating offer", "অফার তৈরি করছি");
    case "update_offer":
      return withSubject("Updating offer", "অফার আপডেট করছি");
    case "update_setting":
    case "get_setting":
      return withSubject(name === "get_setting" ? "Reading setting" : "Saving setting", "সেটিং সেভ করছি");
    case "update_branding":
      return bn ? "ব্র্যান্ডিং আপডেট করছি…" : "Updating branding…";
    case "update_order_status":
      return bn ? "অর্ডার স্টেটাস আপডেট করছি…" : "Updating order status…";
    case "list_orders":
      return bn ? "অর্ডার দেখছি…" : "Checking orders…";
    case "list_products":
      return bn ? "প্রোডাক্ট তালিকা দেখছি…" : "Checking products…";
    case "list_categories":
    case "list_offers":
    case "read_table":
    case "read_any_table":
    case "list_tables":
      return bn ? "ডেটা পড়ছি…" : "Reading data…";
    case "query_stats":
      return bn ? "স্ট্যাটস হিসাব করছি…" : "Crunching stats…";
    case "list_pending_topups":
      return bn ? "পেন্ডিং টপ-আপ দেখছি…" : "Checking pending top-ups…";
    case "verify_payment_sms":
      return bn ? "পেমেন্ট SMS মিলাচ্ছি…" : "Matching the payment SMS…";
    case "adjust_user_balance":
    case "set_user_balance":
      return bn ? "ওয়ালেট ব্যালেন্স আপডেট করছি…" : "Updating wallet balance…";
    case "execute_sql":
      return bn ? "ডেটাবেস কমান্ড চালাচ্ছি…" : "Running database command…";
    case "generate_product_image":
    case "generate_slider_image":
      return bn ? "ছবি তৈরি করছি…" : "Generating image…";
    case "navigate_to":
      return bn ? "পেজে যাচ্ছি…" : "Opening the page…";
    default:
      return bn
        ? `${name.replace(/_/g, " ")} চালাচ্ছি…`
        : `${name.replace(/_/g, " ")}…`;
  }
}

/**
 * Real-time status derived from the live message stream: the newest tool call
 * that has not finished yet, else null (so the caller can fall back).
 */
export function liveToolStatus(messages: any[], bn = false): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "assistant" || !Array.isArray(m.parts)) continue;
    for (let j = m.parts.length - 1; j >= 0; j--) {
      const p: any = m.parts[j];
      const type = typeof p?.type === "string" ? p.type : "";
      if (!type.startsWith("tool-")) continue;
      const name = type.slice(5);
      if (p.state === "output-available" || p.state === "output-error") {
        // Last tool finished — the model is composing the answer / verifying.
        return bn ? "পরিবর্তন যাচাই করছি…" : "Verifying the change…";
      }
      return toolStatusLabel(name, p.input ?? p.args ?? {}, bn);
    }
  }
  return null;
}