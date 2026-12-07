import { randomUUID } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { authenticateAdminRequest } from "@/lib/admin-assistant.server";

/**
 * v9.1 — Maintenance image upload (admin only).
 *
 * POST /api/admin/maintenance-image — multipart FormData with a
 * single `file` field. The caller must be an approved admin
 * (Supabase Bearer session + admin_access / super_admins, same
 * check as /api/admin-assistant). The file is uploaded with the
 * service-role client into the public `maintenance-images` bucket
 * (see migration 20261205180000_maintenance_images_bucket.sql) and
 * the public URL is returned as JSON: { url, path }.
 *
 * The URL is NOT saved to maintenance_settings here — the admin
 * page puts it into the image-URL field and the admin saves it
 * with the rest of the settings, so an upload alone never changes
 * the live maintenance page.
 *
 * Limits (mirrored by the bucket + the admin page's client check):
 * images only (JPEG / PNG / WebP / GIF), max 5 MB. Each upload gets
 * a unique path, so it never overwrites a previous banner; old
 * files stay in the bucket until removed from the Supabase
 * dashboard.
 */

const BUCKET = "maintenance-images";
const MAX_BYTES = 5 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export const Route = createFileRoute("/api/admin/maintenance-image")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticateAdminRequest(request);
        if (!auth.ok) {
          return jsonError(auth.message, auth.status);
        }

        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return jsonError("Could not read the uploaded file.", 400);
        }

        const file = form.get("file");
        if (!(file instanceof File)) {
          return jsonError("No image file was uploaded.", 400);
        }

        const ext = MIME_TO_EXT[file.type];
        if (!ext) {
          return jsonError("Only JPG, PNG, WebP or GIF images are allowed.", 400);
        }
        if (file.size <= 0) {
          return jsonError("The uploaded file is empty.", 400);
        }
        if (file.size > MAX_BYTES) {
          return jsonError("Image must be 5 MB or smaller.", 413);
        }

        const path = `maintenance-${Date.now()}-${randomUUID()}.${ext}`;

        let bytes: Buffer;
        try {
          bytes = Buffer.from(await file.arrayBuffer());
        } catch {
          return jsonError("Could not read the uploaded file.", 400);
        }

        const { error: uploadErr } = await supabaseAdmin.storage
          .from(BUCKET)
          .upload(path, bytes, { contentType: file.type, upsert: false });

        if (uploadErr) {
          console.error("[maintenance-image] upload failed", uploadErr.message);
          return jsonError(`Upload failed: ${uploadErr.message}`, 500);
        }

        const { data: urlData } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
        const url = urlData?.publicUrl;
        if (!url) {
          console.error("[maintenance-image] getPublicUrl returned nothing for", path);
          return jsonError("Upload succeeded but no public URL could be built.", 500);
        }

        return Response.json({ url, path });
      },
    },
  },
});
