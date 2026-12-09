// Admin-chat uploads (payment screenshots etc.) are privacy-sensitive: every
// tracked file is removed from storage exactly 1 hour after upload.
import { createAppDbAdminClient } from "@/lib/app-db.server";

const supabaseAdmin = createAppDbAdminClient();

export async function purgeExpiredChatUploads(): Promise<{ removed: number }> {
  try {
    const { data } = await supabaseAdmin
      .from("chat_uploads")
      .select("id,bucket,path")
      .lte("expires_at", new Date().toISOString())
      .limit(200);
    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) return { removed: 0 };

    const byBucket = new Map<string, string[]>();
    for (const r of rows as any[]) {
      const bucket = r.bucket || "ai-chat-uploads";
      byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), r.path]);
    }
    for (const [bucket, paths] of byBucket) {
      await supabaseAdmin.storage.from(bucket).remove(paths);
    }
    await supabaseAdmin
      .from("chat_uploads")
      .delete()
      .in(
        "id",
        (rows as any[]).map((r) => r.id),
      );
    return { removed: rows.length };
  } catch {
    return { removed: 0 };
  }
}