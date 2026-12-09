// Read-only tools for the public storefront Website AI assistant.
// Strictly isolated from Admin AI and never performs mutations.
import { tool } from "ai";
import { z } from "zod";
import { getTableRows } from "@/lib/app-db.server";
import { verifyAnyBearerToken } from "@/lib/admin-session.server";

function compactProduct(p: any) {
  const pkgs = Array.isArray(p.packages)
    ? p.packages.slice(0, 8).map((k: any) => ({ label: k?.label ?? "", price: k?.price ?? null }))
    : [];
  return {
    name: p.name,
    slug: p.slug,
    category: p.category_key ?? null,
    from_price: p.price,
    packages: pkgs,
    delivery: p.delivery_time ?? null,
    out_of_stock: Number(p.stock ?? 1) === 0,
  };
}

/** Small, read-only tool set for Website AI. `accessToken` unlocks customer read-only tools. */
export function buildSiteAssistantTools(accessToken: string | null) {
  const tools: Record<string, any> = {
    search_products: tool({
      description:
        "Search the live SMFTA SHOP catalog by keyword (product name). Returns exact packages and prices. Use this before quoting any price.",
      inputSchema: z.object({ query: z.string().describe("Product keyword, e.g. netflix, free fire") }),
      execute: async ({ query }) => {
        const products = getTableRows("products").filter((p) => p.status === "active");
        const terms = [query.trim(), ...query.trim().split(/\s+/)].filter(
          (t, i, a) => t.length > 1 && a.indexOf(t) === i,
        );
        for (const term of terms) {
          const needle = term.toLowerCase();
          const matched = products.filter(
            (p) =>
              String(p.name ?? "").toLowerCase().includes(needle) ||
              String(p.slug ?? "").toLowerCase().includes(needle) ||
              String(p.category_key ?? "").toLowerCase().includes(needle),
          );
          if (matched.length) return { products: matched.slice(0, 8).map(compactProduct) };
        }
        return { products: [] };
      },
    }),

    list_category_products: tool({
      description: "List the products inside one category slug (use list_categories first if unsure).",
      inputSchema: z.object({ category: z.string() }),
      execute: async ({ category }) => {
        const key = category.trim().toLowerCase();
        const products = getTableRows("products").filter(
          (p) => p.status === "active" && String(p.category_key ?? "").toLowerCase() === key,
        );
        return { products: products.slice(0, 20).map(compactProduct) };
      },
    }),

    list_categories: tool({
      description: "List active store categories (slug + name).",
      inputSchema: z.object({}),
      execute: async () => {
        const categories = getTableRows("categories")
          .filter((c) => c.status === "active")
          .sort((a, b) => Number(a.sort_order ?? 99) - Number(b.sort_order ?? 99))
          .slice(0, 40)
          .map((c) => ({ name: c.name, slug: c.slug, subtitle: c.subtitle ?? null }));
        return { categories };
      },
    }),

    list_offers: tool({
      description: "List currently active offers/discounts.",
      inputSchema: z.object({}),
      execute: async () => {
        const offers = getTableRows("offers")
          .filter((o) => o.status === "active")
          .slice(0, 20)
          .map((o) => ({
            title: o.title,
            discount: o.discount,
            type: o.type,
            expires: o.expires ?? null,
          }));
        return { offers };
      },
    }),

    payment_methods: tool({
      description: "List the payment methods SMFTA SHOP accepts.",
      inputSchema: z.object({}),
      execute: async () => {
        const methods = getTableRows("payment_gateways")
          .filter((g) => g.status === "active")
          .sort((a, b) => Number(a.sort_order ?? 99) - Number(b.sort_order ?? 99))
          .slice(0, 20)
          .map((g) => ({
            name: g.name,
            type: g.type,
            fee: g.fee ?? null,
            network: g.network ?? null,
          }));
        return { methods };
      },
    }),

    search_help: tool({
      description:
        "Search SMFTA SHOP's active public help knowledge base (policies, guides, rules) for a topic.",
      inputSchema: z.object({ topic: z.string() }),
      execute: async ({ topic }) => {
        const safe = String(topic ?? "").trim().toLowerCase().slice(0, 100);
        if (!safe) return { docs: [] };
        const docs = getTableRows("ai_knowledge_docs")
          .filter(
            (d) =>
              d.is_active !== false &&
              (String(d.title ?? "").toLowerCase().includes(safe) ||
                String(d.content ?? "").toLowerCase().includes(safe)),
          )
          .slice(0, 3)
          .map((d) => ({
            title: d.title,
            content: String(d.content ?? "").slice(0, 1200),
          }));
        return { docs };
      },
    }),
  };

  if (accessToken) {
    const verified = verifyAnyBearerToken(accessToken);
    const uid = verified.valid ? verified.userId : null;

    tools["my_orders"] = tool({
      description:
        "Look up the signed-in customer's recent orders (status, product, price, date).",
      inputSchema: z.object({}),
      execute: async () => {
        if (!uid) return { error: "not_signed_in" };
        const orders = getTableRows("orders")
          .filter((o) => o.user_id === uid)
          .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
          .slice(0, 10)
          .map((o) => ({
            ref: String(o.id).slice(0, 8).toUpperCase(),
            product: o.product_name,
            package: o.package_label,
            price: o.price,
            status: o.status,
            paid_with: o.payment_method,
            placed: String(o.created_at ?? "").slice(0, 10),
          }));
        return { orders };
      },
    });

    tools["my_wallet"] = tool({
      description: "Get the signed-in customer's wallet balance and last top-up requests.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!uid) return { error: "not_signed_in" };
        const profile = getTableRows("profiles").find((p) => p.id === uid);
        const topups = getTableRows("wallet_topups")
          .filter((t) => t.user_id === uid)
          .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
          .slice(0, 5)
          .map((t) => ({
            amount: t.amount,
            method: t.method,
            status: t.status,
            date: String(t.created_at ?? "").slice(0, 10),
          }));
        return {
          balance: profile?.balance ?? 0,
          name: profile?.name ?? null,
          referral_code: profile?.referral_code ?? null,
          recent_topups: topups,
        };
      },
    });

    tools["my_referrals"] = tool({
      description: "Show the signed-in customer's referral progress and rewards.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!uid) return { error: "not_signed_in" };
        const referrals = getTableRows("referrals")
          .filter((r) => r.referrer_id === uid)
          .slice(0, 10);
        return { referrals };
      },
    });
  }

  return tools;
}
