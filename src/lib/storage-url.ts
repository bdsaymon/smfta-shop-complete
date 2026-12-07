import { supabasePublicObjectUrl, getSupabasePublicEnv } from "@/integrations/supabase/env";

/** Public Supabase Storage bucket that holds every product + banner image. */
export const PRODUCT_IMAGES_BUCKET = "product-images";

/**
 * Legacy upload path: product/banner files uploaded before the move to
 * Supabase Storage live under `/uploads/<file>` on the old host. Any stored
 * URL with that path shape is remapped to the same file name in the bucket,
 * whatever host it points at — the bucket is the canonical store now.
 */
const LEGACY_UPLOAD_PATH = /^\/uploads\/[^/]+$/i;

/**
 * If the stored value is an absolute URL with a legacy `/uploads/<file>`
 * path that was remapped into the Storage bucket, returns the ORIGINAL url
 * so the UI can fall back to it when the file has not been copied into the
 * bucket yet. Otherwise undefined.
 */
export function legacyImageFallback(value: string | null | undefined): string | undefined {
  const raw = (value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return undefined;
  const resolved = resolveStorageImage(raw);
  return resolved && resolved !== raw ? raw : undefined;
}

/**
 * Turns whatever the database stores in an image column into a public Supabase
 * Storage URL:
 *  - bare file name            → <supabase>/storage/v1/object/public/product-images/<file>
 *  - "/storage/v1/object/public/<bucket>/<path>" (relative) → absolute Supabase URL
 *  - legacy `/uploads/<file>` URL → same file name served from the bucket
 *  - anything already absolute (Supabase or another host) is returned unchanged
 */
export function resolveStorageImage(
  value: string | null | undefined,
  bucket: string = PRODUCT_IMAGES_BUCKET,
): string | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return undefined;
  if (raw.startsWith("data:")) return raw;

  // Vite public assets shipped inside this source bundle stay on the
  // storefront origin; do not rewrite them into Supabase Storage URLs.
  if (raw.startsWith("/images/")) return raw;

  const supabaseUrl = (getSupabasePublicEnv().url ?? "").replace(/\/+$/, "");
  const clean = raw.split("?")[0].split("#")[0];

  if (/^https?:\/\//i.test(clean)) {
    if (supabaseUrl && clean.startsWith(supabaseUrl)) return raw;
    let path = "";
    try {
      path = new URL(clean).pathname;
    } catch {
      return raw;
    }
    // Legacy `/uploads/<file>` URLs were copied into the bucket — serve the
    // bucket copy. Any other absolute URL is an intentional third-party
    // image and is returned unchanged.
    if (!LEGACY_UPLOAD_PATH.test(path)) return raw;
    const file = path.split("/").filter(Boolean).pop();
    return file ? supabasePublicObjectUrl(bucket, file) : undefined;
  }

  const marker = `/storage/v1/object/public/${bucket}/`;
  const at = clean.indexOf(marker);
  if (at >= 0) return supabasePublicObjectUrl(bucket, clean.slice(at + marker.length));

  const file = clean.split("/").filter(Boolean).pop();
  return file ? supabasePublicObjectUrl(bucket, file) : undefined;
}
