// Dynamic per-product order fields ("Offer Types" field manager).

export type ProductFieldType = "text" | "number" | "email" | "url" | "tel" | "textarea" | "select";

export type ProductField = {
  key: string;
  label: string;
  type: ProductFieldType;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  help?: string;
};

export const FIELD_TYPES: ProductFieldType[] = [
  "text",
  "number",
  "email",
  "url",
  "tel",
  "textarea",
  "select",
];

export function slugifyKey(input: string) {
  return (
    input
      .toString()
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "field"
  );
}

/** Accepts raw jsonb from the DB and returns a safe field list. */
export function normalizeProductFields(raw: unknown): ProductField[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductField[] = [];
  raw.forEach((item: any, i: number) => {
    if (!item || typeof item !== "object") return;
    const label = String(item.label ?? item.name ?? "").trim();
    if (!label) return;
    const type = FIELD_TYPES.includes(item.type) ? (item.type as ProductFieldType) : "text";
    const options = Array.isArray(item.options)
      ? item.options.map((o: unknown) => String(o).trim()).filter(Boolean)
      : [];
    out.push({
      key: slugifyKey(String(item.key ?? label) || `field_${i + 1}`),
      label,
      type: type === "select" && options.length === 0 ? "text" : type,
      placeholder: item.placeholder ? String(item.placeholder) : undefined,
      required: item.required !== false,
      options: options.length ? options : undefined,
      help: item.help ? String(item.help) : undefined,
    });
  });
  return out;
}

/** Flattens filled values into a single human-readable string for the order row. */
export function serializeFieldValues(fields: ProductField[], values: Record<string, string>) {
  return fields
    .map((f) => `${f.label}: ${(values[f.key] ?? "").trim()}`)
    .filter((s) => !s.endsWith(": "))
    .join(" | ");
}

/** Returns the label of the first missing required field, or null when valid. */
export function firstMissingField(fields: ProductField[], values: Record<string, string>) {
  const missing = fields.find((f) => f.required !== false && !(values[f.key] ?? "").trim());
  return missing ? missing.label : null;
}
