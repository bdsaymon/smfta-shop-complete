import { resolveFirebaseStorageFolder } from "@/lib/firebase";

/** Default Firebase Storage namespace for product + banner images. */
export const PRODUCT_IMAGES_BUCKET = "products";

const LEGACY_UPLOAD_PATH = /^\/uploads\/[^/]+$/i;

export function legacyImageFallback(value: string | null | undefined): string | undefined {
  const raw = (value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return undefined;
  const resolved = resolveStorageImage(raw);
  return resolved && resolved !== raw ? raw : undefined;
}

/**
 * Resolves database image paths into Firebase Storage or local bundled asset URLs.
 * External hotlinked images are not automatically rewritten to external domains;
 * approved images live under Firebase Storage (`firebasestorage.googleapis.com` or `/firebase-storage/...`)
 * or bundled `/images/...` assets.
 */
export function resolveStorageImage(
  value: string | null | undefined,
  bucket: string = PRODUCT_IMAGES_BUCKET,
): string | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return undefined;
  if (raw.startsWith("data:")) return raw;

  // Bundled assets and Firebase Storage mirror paths stay on origin
  if (raw.startsWith("/images/") || raw.startsWith("/firebase-storage/")) return raw;

  const clean = raw.split("?")[0]!.split("#")[0]!;

  if (/^https?:\/\//i.test(clean)) {
    if (clean.includes("firebasestorage.googleapis.com")) return raw;
    let pathname = "";
    try {
      pathname = new URL(clean).pathname;
    } catch {
      return raw;
    }
    if (!LEGACY_UPLOAD_PATH.test(pathname)) return raw;
    const file = pathname.split("/").filter(Boolean).pop();
    const folder = resolveFirebaseStorageFolder(bucket, file);
    return file ? `/firebase-storage/${folder}/${file}` : undefined;
  }

  const file = clean.split("/").filter(Boolean).pop();
  const folder = resolveFirebaseStorageFolder(bucket, file);
  return file ? `/firebase-storage/${folder}/${file}` : undefined;
}
