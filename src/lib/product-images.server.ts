import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { products } from "@/lib/catalog";

const BUCKET = "product-images";

export async function migrateProductImages(): Promise<{ uploaded: string[]; skipped: string[]; failed: string[] }> {
  const uploaded: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const product of products) {
    const url = product.image;
    if (!url) continue;

    let fileName: string;
    try {
      const parsed = new URL(url);
      fileName = parsed.pathname.split("/").pop() ?? "";
    } catch {
      continue;
    }
    if (!fileName) continue;

    const destPath = fileName;

    const { data: existing } = await supabaseAdmin.storage
      .from(BUCKET)
      .list("", { search: fileName });

    if (existing && existing.length > 0) {
      skipped.push(fileName);
      continue;
    }

    try {
      const res = await fetch(url);
      if (!res.ok) {
        failed.push(`${fileName}: HTTP ${res.status}`);
        continue;
      }
      const blob = await res.blob();
      const buffer = Buffer.from(await blob.arrayBuffer());
      const { error: uploadErr } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(destPath, buffer, {
          contentType: blob.type || "application/octet-stream",
          upsert: true,
        });
      if (uploadErr) {
        failed.push(`${fileName}: ${uploadErr.message}`);
      } else {
        uploaded.push(fileName);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failed.push(`${fileName}: ${msg}`);
    }
  }

  return { uploaded, skipped, failed };
}

export function localProductImage(fileName: string): string {
  return `${process.env.SUPABASE_URL || ""}/storage/v1/object/public/${BUCKET}/${fileName}`;
}
