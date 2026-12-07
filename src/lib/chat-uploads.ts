import { supabase } from "@/integrations/supabase/client";

export type ChatUpload = { url: string; mime: string; name: string; storagePath: string };

/**
 * Upload a file for the assistant chat and register it for automatic deletion
 * 1 hour after upload (privacy: payment screenshots are never kept).
 */
export async function uploadChatFile(
  file: File,
  uid: string,
  chatId: string,
): Promise<{ upload?: ChatUpload; error?: string }> {
  if (file.size > 10 * 1024 * 1024) return { error: `${file.name}: larger than 10MB` };
  const path = `${uid}/${chatId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
  const { error } = await supabase.storage
    .from("ai-chat-uploads")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) return { error: error.message || "upload failed" };

  const { data: signed, error: urlErr } = await supabase.storage
    .from("ai-chat-uploads")
    .createSignedUrl(path, 60 * 60);
  if (urlErr || !signed?.signedUrl) return { error: urlErr?.message ?? "signed URL failed" };

  await (supabase as any)
    .from("chat_uploads")
    .insert({ user_id: uid, bucket: "ai-chat-uploads", path, mime: file.type })
    .then(() => {})
    .catch(() => {});

  return {
    upload: {
      url: signed.signedUrl,
      mime: file.type || "application/octet-stream",
      name: file.name,
      storagePath: path,
    },
  };
}