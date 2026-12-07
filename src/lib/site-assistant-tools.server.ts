// Read-only tools for the public storefront assistant.
//
// Token strategy: instead of dumping the whole catalog into every system prompt
// (which cost thousands of tokens per message), the assistant now *looks up*
// only what it needs through these small tools.
import { tool } from "ai";
import { z } from "zod";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function publicClient(): SupabaseClient | null {
  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  const anon =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["SUPABASE_ANON_KEY"];
  if (!url || !anon) return null;
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function userClient(accessToken: string): SupabaseClient | null {
  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  const anon =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["SUPABASE_ANON_KEY"];
  if (!url || !anon) return null;
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

function compactProduct(p: any) {
  const pkgs = Array.isArray(p.packages)
    ? p.packages.slice(0, 8).map((k: any) => ({ label: k?.label ?? "", price: k?.price ?? null }))
    : [];
  return {
    name: p.name,
    slug: p.slug,
    category: p.category_key || p.categories?.slug || null,
    from_price: p.price,
    packages: pkgs,
    delivery: p.delivery_time ?? null,
    out_of_stock: Number(p.stock) === 0,
  };
}

/** Small, cheap, read-only tool set. `accessToken` unlocks the personal tools. */
export function buildSiteAssistantTools(accessToken: string | null) {
  const sb = publicClient();

  const tools: Record<string, any> = {
    search_products: tool({
      description:
        "Search the live catalog by keyword (product name). Returns exact packages and prices. Use this before quoting any price.",
      inputSchema: z.object({ query: z.string().describe("Product keyword, e.g. netflix, free fire") }),
      execute: async ({ query }) => {
        if (!sb) return { products: [] };
        const select =
          "name,slug,category_key,price,packages,delivery_time,stock,categories(slug)";
        // Try the whole phrase first, then each word, across name/slug/category —
        // "free fire" must still find "FF UID TOP UP" in category ff-top-up.
        const terms = [query.trim(), ...query.trim().split(/\s+/)].filter(
          (t, i, a) => t.length > 1 && a.indexOf(t) === i,
        );
        for (const term of terms) {
          const t = term.replace(/[%,()]/g, "");
          const { data } = await sb
            .from("products")
            .select(select)
            .eq("status", "active")
            .or(`name.ilike.%${t}%,slug.ilike.%${t}%,category_key.ilike.%${t}%`)
            .limit(8);
          if (data?.length) return { products: data.map(compactProduct) };
        }
        return { products: [] };
      },
    }),

    list_category_products: tool({
      description: "List the products inside one category slug (use list_categories first if unsure).",
      inputSchema: z.object({ category: z.string() }),
      execute: async ({ category }) => {
        if (!sb) return { products: [] };
        const { data } = await sb
          .from("products")
          .select("name,slug,category_key,price,packages,delivery_time,stock,categories(slug)")
          .eq("status", "active")
          .eq("category_key", category.trim().toLowerCase())
          .limit(20);
        return { products: (data ?? []).map(compactProduct) };
      },
    }),

    list_categories: tool({
      description: "List active store categories (slug + name).",
      inputSchema: z.object({}),
      execute: async () => {
        if (!sb) return { categories: [] };
        const { data } = await sb
          .from("categories")
          .select("name,slug,subtitle")
          .eq("status", "active")
          .order("sort_order")
          .limit(40);
        return { categories: data ?? [] };
      },
    }),

    list_offers: tool({
      description: "List currently active offers/discounts.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!sb) return { offers: [] };
        const { data } = await sb
          .from("offers")
          .select("title,discount,type,expires")
          .eq("status", "active")
          .limit(20);
        return { offers: data ?? [] };
      },
    }),

    payment_methods: tool({
      description: "List the payment methods the store accepts.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!sb) return { methods: [] };
        const { data } = await sb
          .from("payment_gateways")
          .select("name,type,fee,network")
          .eq("status", "active")
          .order("sort_order")
          .limit(20);
        return { methods: data ?? [] };
      },
    }),

    search_help: tool({
      description:
        "Search the store's knowledge base (policies, guides, rules) for a topic. Use for refund/terms/how-to questions.",
      inputSchema: z.object({ topic: z.string() }),
      execute: async ({ topic }) => {
        // Knowledge base is not publicly readable — query it server-side only,
        // and only ever return active documents.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const safe = String(topic ?? "").replace(/[%,()*]/g, " ").trim().slice(0, 100);
        if (!safe) return { docs: [] };
        const { data } = await (supabaseAdmin as any)
          .from("ai_knowledge_docs")
          .select("title,content")
          .eq("is_active", true)
          .or(`title.ilike.%${safe}%,content.ilike.%${safe}%`)
          .limit(3);
        return {
          docs: (data ?? []).map((d: any) => ({
            title: d.title,
            content: String(d.content ?? "").slice(0, 1200),
          })),
        };
      },
    }),
  };

  if (accessToken) {
    const asUser = userClient(accessToken);

    tools["my_orders"] = tool({
      description:
        "Look up the signed-in customer's recent orders (status, product, price, date). Use when they ask about their order or delivery.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!asUser) return { orders: [] };
        const { data, error } = await asUser
          .from("orders")
          .select("id,product_name,package_label,price,status,payment_method,created_at")
          .order("created_at", { ascending: false })
          .limit(10);
        if (error) return { error: "not_signed_in" };
        return {
          orders: (data ?? []).map((o: any) => ({
            ref: String(o.id).slice(0, 8).toUpperCase(),
            product: o.product_name,
            package: o.package_label,
            price: o.price,
            status: o.status,
            paid_with: o.payment_method,
            placed: String(o.created_at).slice(0, 10),
          })),
        };
      },
    });

    tools["my_wallet"] = tool({
      description: "Get the signed-in customer's wallet balance and last top-up requests.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!asUser) return { error: "not_signed_in" };
        const [{ data: profile }, { data: topups }] = await Promise.all([
          asUser.from("profiles").select("balance,name,referral_code").maybeSingle(),
          asUser
            .from("wallet_topups")
            .select("amount,method,status,created_at")
            .order("created_at", { ascending: false })
            .limit(5),
        ]);
        return {
          balance: (profile as any)?.balance ?? null,
          name: (profile as any)?.name ?? null,
          referral_code: (profile as any)?.referral_code ?? null,
          recent_topups: (topups ?? []).map((t: any) => ({
            amount: t.amount,
            method: t.method,
            status: t.status,
            date: String(t.created_at).slice(0, 10),
          })),
        };
      },
    });

    tools["my_referrals"] = tool({
      description: "Show the signed-in customer's referral progress and rewards.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!asUser) return { error: "not_signed_in" };
        const { data: me } = await asUser.auth.getUser();
        const uid = me?.user?.id;
        if (!uid) return { error: "not_signed_in" };
        const { data } = await asUser.rpc("get_my_referrals", { _user_id: uid });
        return { referrals: (data ?? []).slice(0, 10) };
      },
    });
  }

  return tools;
}
