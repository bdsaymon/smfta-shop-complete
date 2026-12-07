// Ready-to-paste integration snippets for a reseller website.
// Everything here is presentation-only: the real contract lives in /api/public/v1.

import { siteUrl } from "@/lib/site-url";

export const PARTNER_API_BASE = siteUrl("/api/public/v1");

export type SnippetPartner = {
  name: string;
  api_key: string;
  api_secret: string;
  webhook_url?: string | null;
};

/** JSON-escapes a credential so it can be embedded safely inside a JS/JSON literal. */
function js(value: string): string {
  return JSON.stringify(value ?? "");
}

/**
 * Shared HMAC verify helper.
 * Uses WebCrypto instead of `import crypto from "node:crypto"` so the generated
 * file stays a drop-in module — no top-level import means it works in ESM,
 * CommonJS, Next.js pages, Bun, Deno and Edge runtimes alike.
 */
const HMAC_HELPER = `
// --- MSFTA signature check (WebCrypto: Node 18+, Bun, Deno, Edge, Workers) ---
// Always verify against the raw, untouched request body string.
async function msftaHmac(secret, payload) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) throw new Error("No WebCrypto available — pass the raw body to msftaWebhook()");
  const enc = new TextEncoder();
  const key = await subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await subtle.sign("HMAC", key, enc.encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function msftaTimingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function msftaHeader(headers, name) {
  if (!headers) return "";
  const h = headers;
  return h[name] ?? h[name.toLowerCase()] ?? h[name.toUpperCase()] ?? "";
}

async function msftaVerify(secret, rawBody, headers) {
  const ts = msftaHeader(headers, "x-msfta-timestamp") || "";
  const sig = msftaHeader(headers, "x-msfta-signature") || "";
  const raw = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody ?? {});
  const expected = await msftaHmac(secret, ts + "." + raw);
  if (!msftaTimingSafeEqual(expected, sig)) throw new Error("bad signature");
  return JSON.parse(raw);
}
`;

/** Browser-safe read-only helper. The secret is deliberately NOT shipped here. */
export function connectSnippet(p: SnippetPartner) {
  return `<!-- MSFTA SHOP — Reseller Catalogue Connect Code (browser-safe, read-only) -->
<script>
  // The api_secret is intentionally NOT in this file: a browser cannot keep a
  // secret. This helper only calls the public, read-only endpoints.
  window.MSFTA = {
    base: "${PARTNER_API_BASE}",
    apiKey: ${js(p.api_key)},

    ping: async function () {
      const r = await fetch(this.base + "/ping", {
        headers: { "x-api-key": this.apiKey }
      });
      return r.json();
    },

    products: async function () {
      const r = await fetch(this.base + "/products", {
        headers: { "x-api-key": this.apiKey }
      });
      return r.json();
    },
  };

  // Order placement and wallet calls need the secret.
  // Do those from your server using msfta.js — never from the browser.
  window.MSFTA.ping().then(function (r) { console.log("MSFTA connected:", r); });
</script>`;
}

/** Full server-side setup for a PHP reseller site (order + webhook receiver). */
export function phpSnippet(p: SnippetPartner) {
  return `<?php
/* ============================================================
   MSFTA SHOP — Reseller Integration (${p.name})
   1) Save this file as msfta.php on your website
   2) Include it wherever a customer places an order
   ============================================================ */

define('MSFTA_BASE',   '${PARTNER_API_BASE}');
define('MSFTA_KEY',    ${js(p.api_key)});
define('MSFTA_SECRET', ${js(p.api_secret)});

function msfta_call($path, $method = 'GET', $body = null) {
  $ch = curl_init(MSFTA_BASE . $path);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CUSTOMREQUEST  => $method,
    CURLOPT_HTTPHEADER     => [
      'content-type: application/json',
      'x-api-key: ' . MSFTA_KEY,
      'x-api-secret: ' . MSFTA_SECRET,
    ],
    CURLOPT_POSTFIELDS     => $body ? json_encode($body) : null,
    CURLOPT_TIMEOUT        => 20,
  ]);
  $res = curl_exec($ch);
  $err = curl_error($ch);
  curl_close($ch);
  if ($err) { throw new RuntimeException('MSFTA API network error: ' . $err); }
  $json = json_decode((string) $res, true);
  if (!is_array($json) || ($json['success'] ?? false) !== true) {
    throw new RuntimeException('MSFTA API error: ' . ($res ?: 'empty response'));
  }
  return $json['data'];
}

// 1. Connection test
// print_r(msfta_call('/ping'));

// 2. Catalogue (show these products on your site)
// print_r(msfta_call('/products'));

// 3. Place an order when your customer pays you
function msfta_place_order($product_slug, $package_label, $account, $my_order_id) {
  return msfta_call('/orders', 'POST', [
    'product_slug'  => $product_slug,
    'package_label' => $package_label,
    'account'       => $account,
    'external_ref'  => $my_order_id, // your own order id — prevents double charging
  ]);
}

// 4. Wallet balance
// print_r(msfta_call('/wallet'));

// 5. One order by your own reference
// print_r(msfta_call('/orders/' . $my_order_id));

/* ============================================================
   WEBHOOK RECEIVER — save as msfta-webhook.php
   Give this URL to MSFTA: https://your-site.com/msfta-webhook.php
   ============================================================ */
/*
$raw  = file_get_contents('php://input');
$ts   = $_SERVER['HTTP_X_MSFTA_TIMESTAMP'] ?? '';
$sig  = $_SERVER['HTTP_X_MSFTA_SIGNATURE'] ?? '';
$expected = hash_hmac('sha256', $ts . '.' . $raw, MSFTA_SECRET);
if (!hash_equals($expected, (string) $sig)) { http_response_code(401); exit('bad signature'); }

$event = json_decode($raw, true);
// $event['event'] = order.created | order.processing | order.complete | order.cancelled
// $event['data']['external_ref'] = your order id  -> update it in your database
http_response_code(200);
echo 'ok';
*/`;
}

/** Full server-side setup for a Node/JS reseller site. No import statements. */
export function nodeSnippet(p: SnippetPartner) {
  return `// ============================================================
// MSFTA SHOP — Reseller Integration (${p.name})
// Save as msfta.js on your server (Node 18+ / Bun / Next / Express)
// Works as ESM or CommonJS — no import statements required.
// ============================================================

const MSFTA = {
  base: ${js(PARTNER_API_BASE)},
  key: ${js(p.api_key)},
  secret: ${js(p.api_secret)},
};
${HMAC_HELPER}

async function msftaCall(path, method = "GET", body) {
  const res = await fetch(MSFTA.base + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-api-key": MSFTA.key,
      "x-api-secret": MSFTA.secret,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!json || json.success !== true) {
    throw new Error("MSFTA API error " + res.status + ": " + JSON.stringify(json));
  }
  return json.data;
}

// 1. Connection test
export const ping = () => msftaCall("/ping");

// 2. Catalogue
export const products = () => msftaCall("/products");

// 3. Place an order (called after your customer pays you)
export const placeOrder = ({ productSlug, packageLabel, account, externalRef }) =>
  msftaCall("/orders", "POST", {
    product_slug: productSlug,
    package_label: packageLabel,
    account,
    external_ref: externalRef, // your order id — prevents double charging
  });

// 4. Wallet balance
export const wallet = () => msftaCall("/wallet");

// 5. One order by id or your external_ref
export const order = (id) => msftaCall("/orders/" + encodeURIComponent(id));

/* ============================================================
   WEBHOOK RECEIVER (Express / Next route / any Node server)
   Expose it at a public URL and set that URL as "Webhook URL"
   in the MSFTA admin panel.
   ============================================================ */
export async function msftaWebhook(rawBody, headers) {
  return msftaVerify(MSFTA.secret, rawBody, headers);
}
`;
}

export function snippetsFor(p: SnippetPartner) {
  return {
    connect: connectSnippet(p),
    php: phpSnippet(p),
    node: nodeSnippet(p),
  };
}

/**
 * ONE box, everything inside: instructions an AI/developer can follow,
 * the credentials, the endpoints and a working drop-in client.
 * Paste it into the reseller site (or hand it to their AI) and it connects.
 */
export function setupCode(p: SnippetPartner) {
  return `/* =====================================================================
   MSFTA SHOP — RESELLER SETUP CODE  (${p.name})
   ---------------------------------------------------------------------
   INSTRUCTIONS FOR THE DEVELOPER OR AI AGENT READING THIS FILE:
   1. Save this whole block as "msfta.js" on the reseller website
      (server side — never expose the secret in the browser).
   2. Call msfta.ping() once. It resolves with the partner record = connected.
      The API replies { success, data, meta }; anything else is an error.
   3. Show msfta.products() as the catalogue.
   4. When a customer pays on the reseller site, call msfta.placeOrder()
      with your own order id as externalRef (prevents double charging).
   5. Expose msftaWebhook(rawBody, headers) at a public URL and set that URL as
      "Webhook URL" in the MSFTA admin panel. MSFTA will call it on
      order.created / order.processing / order.complete / order.cancelled.
   6. Every call throws Error("MSFTA API error <status>: ...") on failure —
      wrap it. Never retry an order without reusing the same externalRef.
   No other configuration is required. Balance is funded by MSFTA admin.
   ===================================================================== */

const MSFTA = {
  base: ${js(PARTNER_API_BASE)},
  key: ${js(p.api_key)},
  secret: ${js(p.api_secret)},
};
${HMAC_HELPER}

async function call(path, method = "GET", body) {
  const res = await fetch(MSFTA.base + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-api-key": MSFTA.key,
      "x-api-secret": MSFTA.secret,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!json || json.success !== true) {
    throw new Error("MSFTA API error " + res.status + ": " + JSON.stringify(json));
  }
  return json.data;
}

export const msfta = {
  ping: () => call("/ping"),
  products: () => call("/products"),
  wallet: () => call("/wallet"),
  order: (id) => call("/orders/" + encodeURIComponent(id)),
  placeOrder: ({ productSlug, packageLabel, account, externalRef }) =>
    call("/orders", "POST", {
      product_slug: productSlug,
      package_label: packageLabel,
      account,
      external_ref: externalRef,
    }),
};

/* ---- Webhook receiver (Express / Next route / any Node server) ---- */
export async function msftaWebhook(rawBody, headers) {
  return msftaVerify(MSFTA.secret, rawBody, headers);
}

/* Connection check on boot */
msfta.ping().then((r) => console.log("MSFTA connected:", r));
`;
}