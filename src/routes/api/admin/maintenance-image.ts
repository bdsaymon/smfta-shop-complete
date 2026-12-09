import { randomUUID } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { authenticateAdminRequest } from "@/lib/admin-assistant.server";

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

        const url = `data:${file.type};base64,${bytes.toString("base64")}`;
        return Response.json({ url, path });
      },
    },
  },
});
