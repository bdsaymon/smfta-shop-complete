import { createFileRoute } from "@tanstack/react-router";
import { getTableRows } from "@/lib/app-db.server";

const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{6,100}$/;
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export const Route = createFileRoute("/api/public/maintenance-image")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const id = (url.searchParams.get("id") || "").trim();
        if (!SAFE_ASSET_ID_RE.test(id)) {
          return new Response("Invalid image id", { status: 400 });
        }

        const row = getTableRows("uploaded_assets").find(
          (r) => String(r.id) === id && String(r.bucket) === "maintenance-images",
        );
        if (!row || typeof row.data_base64 !== "string" || !row.data_base64) {
          return new Response("Image not found", { status: 404 });
        }

        const contentType = ALLOWED_MIMES.has(String(row.content_type))
          ? String(row.content_type)
          : "image/png";
        const buf = Buffer.from(row.data_base64, "base64");
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
