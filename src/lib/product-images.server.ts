import { createAppDbAdminClient } from "@/lib/app-db.server";
import { products } from "@/lib/catalog";

const supabaseAdmin = createAppDbAdminClient();
const BUCKET = "products";

export async function migrateProductImages(): Promise<{ uploaded: string[]; skipped: string[]; failed: string[] }> {
  const uploaded: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const product of products) {
    const url = product.image;
    if (!url) continue;

    let fileName: string;
    try {
      const parsed = new URL(url, "http://localhost:3000");
      fileName = parsed.pathname.split("/").pop() ?? "";
    } catch {
      continue;
    }
    if (!fileName) continue;

    const destPath = `products/${fileName}`;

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
          contentType: blob.type || "image/webp",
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
  return `/firebase-storage/products/${fileName}`;
}
