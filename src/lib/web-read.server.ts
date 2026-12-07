/**
 * General-purpose "read any website" helper for the admin assistant.
 * Read-only: it fetches a public page and returns clean text plus any prices
 * and product-looking structures found on it. It never writes anything.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

const BLOCKED_HOST = /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$)/i;

export function normalizeUrl(input: string) {
  const raw = String(input ?? "").trim();
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withProto);
  if (!/^https?:$/i.test(u.protocol)) throw new Error("Only http/https links can be read.");
  if (BLOCKED_HOST.test(u.hostname)) throw new Error("That address is not a public website.");
  return u;
}

function htmlToText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

function pricesFrom(text: string) {
  const out: Array<{ label: string; price: number }> = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?:৳|BDT|TK|Rs\.?|\$|USD|SAR)\s*([\d.,]{1,12})|([\d.,]{1,12})\s*(?:৳|BDT|TK|USD|SAR)\b/i);
    if (!m) continue;
    const price = Number(String(m[1] ?? m[2] ?? "").replace(/,/g, ""));
    if (!Number.isFinite(price) || price <= 0) continue;
    const label =
      lines[i].replace(m[0], "").trim() ||
      [...lines.slice(Math.max(0, i - 3), i)].reverse().find((l) => /[a-z\u0980-\u09FF]/i.test(l)) ||
      "";
    if (out.some((p) => p.label === label && p.price === price)) continue;
    out.push({ label: label.slice(0, 60), price });
    if (out.length >= 60) break;
  }
  return out;
}

/** Fetch and summarise one page: title, description, text, prices, links. */
export async function analyzeUrl(input: string, maxChars = 6000) {
  const u = normalizeUrl(input);
  const res = await fetch(u.toString(), {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,*/*" },
    redirect: "follow",
  });
  const type = res.headers.get("content-type") ?? "";
  const body = await res.text();
  if (!res.ok) throw new Error(`Could not open ${u.host} (status ${res.status}).`);

  if (/json/i.test(type)) {
    return {
      url: u.toString(),
      host: u.host,
      kind: "json" as const,
      title: u.host,
      text: body.slice(0, maxChars),
      prices: [],
      links: [],
      truncated: body.length > maxChars,
    };
  }

  const title = htmlToText(body.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i)?.[1] ?? "");
  const description =
    body.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{0,300})/i)?.[1] ?? "";
  const text = htmlToText(body);
  const links = [...new Set([...body.matchAll(/href=["'](\/[^"'#?]{2,90}|https?:\/\/[^"'\s]{5,120})/gi)].map((m) => m[1]))]
    .slice(0, 60);

  return {
    url: u.toString(),
    host: u.host,
    kind: "page" as const,
    title,
    description,
    text: text.slice(0, maxChars),
    truncated: text.length > maxChars,
    prices: pricesFrom(text),
    links,
  };
}
