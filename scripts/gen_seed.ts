import { categories, products, banners } from "@/lib/catalog";

const sqlEscape = (s: unknown): string => {
  if (s === null || s === undefined) return "NULL";
  if (typeof s === "number") return s.toString();
  if (typeof s === "boolean") return s.toString();
  if (Array.isArray(s)) return sqlEscape(JSON.stringify(s));
  return "'" + String(s).replace(/'/g, "''") + "'";
};

const now = "now()";
let sql: string[] = [];

for (const c of categories) {
  const i = categories.indexOf(c);
  sql.push(`INSERT INTO public.categories (id, slug, name, title, subtitle, sort_order, status, created_at, updated_at)
  VALUES (gen_random_uuid(), ${sqlEscape(c.key)}, ${sqlEscape(c.title)}, ${sqlEscape(c.title)}, ${sqlEscape(c.subtitle ?? null)}, ${i * 10}, 'active', ${now}, ${now})
  ON CONFLICT (slug) DO NOTHING;`);
}
sql.push("");

for (const p of products) {
  sql.push(`INSERT INTO public.products (id, slug, name, category_key, icon, image, gradient, packages, price, input_label, input_placeholder, input_fields, rules, description, delivery_time, external_url, status, created_at, updated_at)
  VALUES (gen_random_uuid(), ${sqlEscape(p.slug)}, ${sqlEscape(p.name)}, ${sqlEscape(p.category)}, ${sqlEscape(p.icon)}, ${sqlEscape(p.image ?? null)}, ${sqlEscape(p.gradient)}, ${sqlEscape(JSON.stringify(p.packages))}, ${p.packages[0]?.price ?? 0}, ${sqlEscape(p.inputLabel)}, ${sqlEscape(p.inputPlaceholder)}, ${sqlEscape(JSON.stringify(p.inputFields ?? []))}, ${sqlEscape(JSON.stringify(p.rules))}, ${sqlEscape(p.description ?? null)}, ${sqlEscape(p.deliveryTime ?? null)}, ${sqlEscape(p.externalUrl ?? null)}, 'active', ${now}, ${now})
  ON CONFLICT (slug) DO NOTHING;`);
}
sql.push("");

for (let i = 0; i < banners.length; i++) {
  const b = banners[i];
  sql.push(`INSERT INTO public.sliders (id, title, image_url, link, sort_order, status, created_at, updated_at)
  VALUES (gen_random_uuid(), ${sqlEscape(b.alt)}, ${sqlEscape(b.src)}, NULL, ${i * 10}, 'active', ${now}, ${now})
  ON CONFLICT DO NOTHING;`);
}

console.log("-- Auto-generated catalog seed");
console.log(sql.join("\n"));
