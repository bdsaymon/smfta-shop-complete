import { randomUUID } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { authenticateAdminRequest } from "@/lib/admin-assistant.server";
import {
  getActivePrimarySupabaseConfig,
  getTableRows,
  saveStoreNow,
  syncStoreToPrimarySupabase,
} from "@/lib/app-db.server";
import {
  detectImageMagicBytes,
  uploadImageToSupabaseStorage,
} from "@/lib/supabase-sync.server";

const MAX_BYTES = 5 * 1024 * 1024;
const MAINTENANCE_BUCKET = "maintenance-images";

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

        if (file.size <= 0) {
          return jsonError("The uploaded file is empty.", 400);
        }
        if (file.size > MAX_BYTES) {
          return jsonError("Image must be 5 MB or smaller.", 413);
        }

        let bytes: Buffer;
        try {
          bytes = Buffer.from(await file.arrayBuffer());
        } catch {
          return jsonError("Could not read the uploaded file.", 400);
        }

        if (bytes.length <= 0 || bytes.length > MAX_BYTES) {
          return jsonError("Image must be between 1 byte and 5 MB.", 400);
        }

        // Verify actual file header bytes (blocks spoofed MIME types and SVGs)
        const detected = detectImageMagicBytes(bytes);
        if (!detected.valid || !detected.mime || !detected.ext) {
          return jsonError("Only valid JPG, PNG, WebP or GIF images are allowed.", 400);
        }

        const filename = `maintenance-${Date.now()}-${randomUUID().slice(0, 8)}.${detected.ext}`;

        // 1. Prefer Supabase Storage bucket `maintenance-images` when Primary Supabase is connected
        const supaCfg = getActivePrimarySupabaseConfig();
        if (supaCfg) {
          const uploaded = await uploadImageToSupabaseStorage(
            supaCfg,
            MAINTENANCE_BUCKET,
            filename,
            bytes,
            detected.mime,
          );
          if (uploaded.ok && uploaded.publicUrl) {
            return Response.json({
              url: uploaded.publicUrl,
              path: filename,
              storage: "supabase",
            });
          }
        }

        // 2. Fallback: persist verified binary in `uploaded_assets` and serve via short public URL
        //    (Automatically syncs to Supabase `smfta_kv_store` too and passes 500-char URL validation.)
        const assetId = `maint_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
        const assets = getTableRows("uploaded_assets");
        assets.unshift({
          id: assetId,
          bucket: MAINTENANCE_BUCKET,
          filename,
          content_type: detected.mime,
          size_bytes: bytes.length,
          data_base64: bytes.toString("base64"),
          created_at: new Date().toISOString(),
        });

        // Keep only the 5 most recent maintenance images so the DB stays compact
        let maintCount = 0;
        for (let i = 0; i < assets.length; ) {
          if (assets[i]?.bucket === MAINTENANCE_BUCKET) {
            maintCount += 1;
            if (maintCount > 5) {
              assets.splice(i, 1);
              continue;
            }
          }
          i += 1;
        }

        saveStoreNow();
        if (supaCfg) {
          await syncStoreToPrimarySupabase(["uploaded_assets"]).catch(() => {});
        }

        const url = `/api/public/maintenance-image?id=${assetId}`;
        return Response.json({
          url,
          path: filename,
          storage: "app_db",
        });
      },
    },
  },
});
