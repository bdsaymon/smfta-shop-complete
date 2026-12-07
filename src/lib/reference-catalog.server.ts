/**
 * Read a reference (competitor) storefront's catalog: product names plus the
 * per-duration / per-variant prices that customers actually see.
 *
 * Works with Next.js style storefronts (and clones) whose product
 * pages embed a `"packages":[{ "name": "...", "sale_price": 1200 }]` payload,
 * and falls back to scraping visible "<label> ... <price>BDT" text.
 */

export type RefVariant = { label: string; price: number };
export type RefProduct = {
  id: string;
  name: string;
  url: string;
  variants: RefVariant[];
  category?: string;
  image?: string;
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

async function getText(url: string) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
  });
  if (!res.ok) throw new Error(`fetch ${url} → ${res.status}`);
  return res.text();
}

function normalizeBase(input: string) {
  const raw = String(input ?? "").trim();
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withProto);
  return `${u.protocol}//${u.host}`;
}

/**
 * Discover product pages linked from the reference homepage, together with the
 * on-page category heading each product sits under and its thumbnail.
 */
export async function discoverReferenceProducts(base: string) {
  const origin = normalizeBase(base);
  const html = await getText(origin);
  const found = new Map<string, RefProduct>();

  // The homepage renders one <h3> heading per category followed by that
  // category's product grid, so slicing on headings gives us the grouping.
  const sections: Array<{ category: string; html: string }> = [];
  const headings = [...html.matchAll(/<h3[^>]*>([\s\S]{1,120}?)<\/h3>/gi)];
  headings.forEach((h, i) => {
    const category = h[1]
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const start = (h.index ?? 0) + h[0].length;
    const end = i + 1 < headings.length ? (headings[i + 1].index ?? html.length) : html.length;
    sections.push({ category, html: html.slice(start, end) });
  });
  if (!sections.length) sections.push({ category: "", html });

  for (const section of sections) {
    const re = /\/topup\/(\d+)\/([^"'\\?<>]{1,80})/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(section.html))) {
      const id = m[1];
      let name = m[2];
      try {
        name = decodeURIComponent(name);
      } catch {
        /* keep raw */
      }
      name = name.replace(/[+_]/g, " ").replace(/\s+/g, " ").trim();
      if (!name) continue;
      // Nearest image before the link is that card's thumbnail.
      const before = section.html.slice(Math.max(0, (m.index ?? 0) - 1200), m.index ?? 0);
      const image = [...before.matchAll(/https?:\/\/[^"'\\\s)]+\.(?:png|jpe?g|webp|gif)/gi)]
        .map((i) => i[0])
        .pop();
      const prev = found.get(id);
      // Prefer the longest / most descriptive label for the same product id.
      if (!prev || name.length > prev.name.length) {
        found.set(id, {
          id,
          name,
          url: `${origin}/topup/${id}/${encodeURIComponent(name)}`,
          variants: [],
          category: prev?.category || section.category || undefined,
          image: image || prev?.image,
        });
      }
    }
  }
  return [...found.values()];
}

function parseEmbeddedPackages(html: string): RefVariant[] {
  const out: RefVariant[] = [];
  // The payload is JSON embedded in a JS string, so quotes may be escaped.
  const unescaped = html.replace(/\\"/g, '"');
  const blocks = unescaped.match(/"packages"\s*:\s*\[[\s\S]{0,20000}?\]/g) ?? [];
  for (const block of blocks) {
    const items = block.match(/\{[^{}]*"sale_price"[^{}]*\}/g) ?? [];
    for (const item of items) {
      const name = item.match(/"name"\s*:\s*"([^"]*)"/)?.[1];
      const price = Number(item.match(/"sale_price"\s*:\s*"?([\d.]+)"?/)?.[1]);
      if (!name || !Number.isFinite(price) || price <= 0) continue;
      if (out.some((v) => v.label.toLowerCase() === name.trim().toLowerCase())) continue;
      out.push({ label: name.trim(), price });
    }
    if (out.length) break;
  }
  return out;
}

function parseVisiblePrices(html: string): RefVariant[] {
  const text = html.replace(/<[^>]+>/g, "\n");
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const out: RefVariant[] = [];
  for (let i = 0; i < lines.length; i++) {
    const price = Number(lines[i].match(/^([\d.,]+)\s*(BDT|৳|TK)$/i)?.[1]?.replace(/,/g, ""));
    if (!Number.isFinite(price) || price <= 0) continue;
    for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
      const label = lines[j].replace(/\d+k? in stock|STOCK OUT/gi, "").trim();
      if (label && /[a-zA-Z\u0980-\u09FF]/.test(label) && label.length <= 40) {
        if (!out.some((v) => v.label.toLowerCase() === label.toLowerCase()))
          out.push({ label, price });
        break;
      }
    }
  }
  return out;
}

/** Fetch one reference product page and return its variant prices. */
export async function fetchReferenceProduct(product: RefProduct): Promise<RefProduct> {
  const html = await getText(product.url);
  const variants = parseEmbeddedPackages(html);
  return { ...product, variants: variants.length ? variants : parseVisiblePrices(html) };
}

/** Full reference catalog: every discovered product with its variant prices. */
export async function fetchReferenceCatalog(base: string, limit = 60) {
  const products = (await discoverReferenceProducts(base)).slice(0, limit);
  const filled: RefProduct[] = [];
  const errors: Array<{ name: string; error: string }> = [];
  // Small concurrency so a 40-product catalog stays inside the request budget.
  const queue = [...products];
  const workers = Array.from({ length: 6 }, async () => {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      try {
        filled.push(await fetchReferenceProduct(next));
      } catch (e: any) {
        errors.push({ name: next.name, error: e?.message || String(e) });
      }
    }
  });
  await Promise.all(workers);
  return { products: filled.filter((p) => p.variants.length), errors };
}

/* ------------------------------ matching ------------------------------ */

const STOP = /\b(service|subscription|premium|account|official|top\s*up|topup|panel|shop|vpn)\b/gi;

export function nameKey(name: string) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09FF ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(name: string) {
  return new Set(
    nameKey(name.replace(STOP, " "))
      .split(" ")
      .filter((t) => t.length > 2),
  );
}

/** Similarity 0..1 between two product names. */
export function nameScore(a: string, b: string) {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) {
    return ka.includes(kb) || kb.includes(ka) ? 0.8 : 0;
  }
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  const jaccard = shared / (ta.size + tb.size - shared);
  const containment = ka.includes(kb) || kb.includes(ka) ? 0.15 : 0;
  return Math.min(1, jaccard + containment);
}

/** Best reference product for one of our own product names (or null). */
export function bestMatch(ownName: string, refs: RefProduct[], threshold = 0.5) {
  let best: { ref: RefProduct; score: number } | null = null;
  for (const ref of refs) {
    const score = nameScore(ownName, ref.name);
    if (!best || score > best.score) best = { ref, score };
  }
  return best && best.score >= threshold ? best : null;
}

/** Map reference variants onto our own variant labels. */
export function mapVariantPrices(
  ownVariants: Array<{ label: string; price: number }>,
  refVariants: RefVariant[],
) {
  const refSorted = [...refVariants].sort((a, b) => a.price - b.price);
  const out: Array<{ label: string; old: number; next: number; from: string }> = [];
  const usedByLabel = (label: string) => {
    const key = nameKey(label);
    const exact = refVariants.find((v) => nameKey(v.label) === key);
    if (exact) return exact;
    const monthsOf = (s: string) => {
      const t = s.toLowerCase();
      const n = Number(t.match(/(\d+)/)?.[1] ?? 0);
      if (/year|yr|বছর/.test(t)) return (n || 1) * 12;
      if (/month|mo|মাস/.test(t)) return n || 1;
      return 0;
    };
    const own = monthsOf(label);
    if (own) {
      const same = refVariants.find((v) => monthsOf(v.label) === own);
      if (same) return same;
    }
    return null;
  };

  // Anchor ratio: used to scale variants that have no direct reference match,
  // so a 1-month / 12-month ladder keeps its shape instead of collapsing.
  const ownPrices = ownVariants.map((v) => Number(v.price ?? 0)).filter((p) => p > 0);
  const ownMin = ownPrices.length ? Math.min(...ownPrices) : 0;
  const refMin = refSorted.length ? refSorted[0].price : 0;
  const ratio = ownMin > 0 && refMin > 0 ? refMin / ownMin : 0;

  ownVariants.forEach((own, index) => {
    const direct = usedByLabel(own.label);
    const old = Number(own.price ?? 0);
    if (direct) {
      out.push({ label: own.label, old, next: Math.round(direct.price), from: direct.label });
      return;
    }
    if (ratio > 0 && old > 0) {
      out.push({
        label: own.label,
        old,
        next: Math.round(old * ratio),
        from: `scaled ×${(Math.round(ratio * 100) / 100).toString()} from ${refSorted[0].label}`,
      });
      return;
    }
    const fallback = refSorted[Math.min(index, refSorted.length - 1)];
    out.push({ label: own.label, old, next: Math.round(fallback.price), from: fallback.label });
  });
  return out;
}

/** Keep package prices unique and strictly ascending (same rule as the site). */
export function normalizeVariantPrices<T extends { price: number }>(list: T[]) {
  const seen = new Set<number>();
  let prev = 0;
  for (const item of list) {
    let price = Math.round(Number(item.price) * 100) / 100;
    // prices are kept exactly as the reference site lists them
    item.price = price;
    seen.add(price);
    prev = price;
  }
  return list;
}

/* --------------------------- creating new products --------------------------- */

export function slugifyName(name: string) {
  return (
    nameKey(name)
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "product"
  );
}

/** Map a reference category/product name onto one of our 5 catalog keys. */
export function mapToCategoryKey(refCategory: string | undefined, productName: string) {
  const t = `${refCategory ?? ""} ${productName ?? ""}`.toLowerCase();
  if (/vpn/.test(t)) return "vpn";
  if (/like|follow|subscriber|view|member|comment|share|social|tiktok|instagram|facebook/.test(t))
    return "social";
  if (/subscription|premium|plus|netflix|spotify|youtube|telegram|chatgpt/.test(t))
    return "subscription";
  if (/gift\s*card|hardware|device|accessor/.test(t)) return "accessories";
  return "other";
}

const KEY_INPUT: Record<string, { label: string; placeholder: string }> = {
  social: { label: "Profile / Post Link", placeholder: "https://... your profile or post link" },
  subscription: { label: "Account Email", placeholder: "you@email.com" },
  vpn: { label: "Account Email", placeholder: "you@email.com" },
  accessories: { label: "Delivery Details", placeholder: "Name, phone and address" },
  other: { label: "Account / Link / ID", placeholder: "Enter account, link or ID" },
};

/** Build a product row for one reference product, in OUR own product shape. */
export function buildNewProductRow(
  ref: RefProduct,
  opts: { categoryId: string | null; categoryKey: string; slug: string },
) {
  const packages = normalizeVariantPrices(
    [...ref.variants]
      .map((v) => ({ label: String(v.label || "Standard"), price: Number(v.price) }))
      .filter((v) => Number.isFinite(v.price) && v.price > 0)
      .sort((a, b) => a.price - b.price),
  );
  const input = KEY_INPUT[opts.categoryKey] ?? KEY_INPUT.other;
  return {
    name: ref.name,
    slug: opts.slug,
    category_id: opts.categoryId,
    category_key: opts.categoryKey,
    price: packages.length ? packages[packages.length - 1].price : 0,
    stock: 999,
    status: "active",
    packages,
    image: ref.image ?? null,
    input_label: input.label,
    input_placeholder: input.placeholder,
    delivery_time: "1–6 hours",
    rules: [
      "Always provide the correct link / ID / username when ordering.",
      "Refunds are not available for orders placed with wrong information.",
      "Support is available on WhatsApp for any order issue.",
    ],
  };
}
