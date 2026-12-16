import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Save, RefreshCw, Wrench, Clock3, ImageIcon, AlertTriangle, Upload, Loader2, X } from "lucide-react";
import {
  AButton,
  AField,
  AInput,
  APageHeader,
  APanel,
  ASwitch,
  ATextarea,
} from "@/components/admin/controls";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/db";
import { apiUrl } from "@/lib/api-url";
import { useLang } from "@/lib/lang";
import { toast } from "sonner";
import {
  getMaintenanceSettingsAdmin,
  saveMaintenanceSettings,
  type MaintenanceSettings,
} from "@/lib/maintenance.functions";

export const Route = createFileRoute("/admin/maintenance")({
  head: () => ({ meta: [{ title: "মেইনটেন্যান্স / Maintenance" }] }),
  component: MaintenanceAdminPage,
});

/** ISO timestamptz → `datetime-local` input value (local time). */
function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/** `datetime-local` input value → ISO timestamptz (or null when empty). */
function fromLocalInputValue(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function quickEndsAt(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatRemaining(endsAt: string | null, now: number): string | null {
  if (!endsAt) return null;
  const ms = Date.parse(endsAt) - now;
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return "0";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const hhmmss = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return d > 0 ? `${d} দিন ${hhmmss}` : hhmmss;
}

const QUICK_SETS: { label: string; minutes: number }[] = [
  { label: "+৩০ মিনিট", minutes: 30 },
  { label: "+১ ঘণ্টা", minutes: 60 },
  { label: "+৩ ঘণ্টা", minutes: 180 },
  { label: "+৬ ঘণ্টা", minutes: 360 },
  { label: "+২৪ ঘণ্টা", minutes: 1440 },
];

/** v9.1 — maintenance image upload limits (must match the bucket + API route). */
const UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
const UPLOAD_ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function MaintenanceAdminPage() {
  const { t } = useLang();
  const { session } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [endsAtInput, setEndsAtInput] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const s: MaintenanceSettings = await getMaintenanceSettingsAdmin();
      setEnabled(s.enabled);
      setImageUrl(s.image_url);
      setEndsAtInput(toLocalInputValue(s.ends_at));
      setNote(s.note);
      setUpdatedAt(s.updated_at);
    } catch (e) {
      // Form still renders with empty defaults so the admin can see the
      // controls (and retry) instead of a blank page.
      setLoadError(e instanceof Error ? e.message : "Could not load maintenance settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Re-read when another admin changes the settings.
  useAdminRealtime(["maintenance_settings"], () => void load());

  // Live countdown preview while the page is open.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const onSave = async () => {
    setSaving(true);
    try {
      const saved = await saveMaintenanceSettings({
        data: {
          enabled,
          image_url: imageUrl.trim(),
          ends_at: fromLocalInputValue(endsAtInput),
          note: note.trim(),
        },
      });
      setUpdatedAt(saved.updated_at);
      toast.success(
        saved.enabled
          ? t("মেইনটেন্যান্স মোড চালু হয়েছে — ইউজার সাইডে এখন শুধু মেইনটেন্যান্স পেজ দেখাবে", "Maintenance mode is ON — visitors now see only the maintenance page")
          : t("সংরক্ষিত হয়েছে — মেইনটেন্যান্স মোড বন্ধ, সাইট স্বাভাবিক", "Saved — maintenance mode is OFF, the site is back to normal"),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("সংরক্ষণ করা যায়নি", "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  /**
   * v9.1 — Upload an image to Supabase Storage (bucket
   * `maintenance-images`) via the admin API route and put the
   * returned public URL into the image field. The live page only
   * changes after the admin clicks Save — uploading alone does
   * not touch maintenance_settings.
   */
  const onUploadFile = async (file: File) => {
    setUploadError(null);
    if (!UPLOAD_ALLOWED_TYPES.has(file.type)) {
      const msg = t("শুধু JPG, PNG, WebP বা GIF ছবি আপলোড করা যায়", "Only JPG, PNG, WebP or GIF images can be uploaded");
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    if (file.size <= 0 || file.size > UPLOAD_MAX_BYTES) {
      const msg = t("ছবি ৫ MB বা তার ছোট হতে হবে", "Image must be 5 MB or smaller");
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    setUploading(true);
    try {
      let token = session?.access_token ?? "";
      if (!token) {
        const { data: sessionData } = await supabase.auth.getSession();
        token = sessionData.session?.access_token ?? "";
      }
      const form = new FormData();
      form.append("file", file);
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(apiUrl("/api/admin/maintenance-image"), {
        method: "POST",
        credentials: "include",
        headers,
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !body.url) {
        throw new Error(body.error || t("আপলোড করা যায়নি", "Upload failed"));
      }
      setImageUrl(body.url);
      toast.success(
        t("ছবি আপলোড হয়েছে — সংরক্ষণ করলে লাইভ হবে", "Image uploaded — save to make it live"),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("আপলোড করা যায়নি", "Upload failed");
      setUploadError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      // Allow picking the same file again after a failure.
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const remaining = formatRemaining(fromLocalInputValue(endsAtInput), now);
  const endsPassed = remaining === "0";

  return (
    <>
      <APageHeader
        crumbs={[
          { label: t("অ্যাডমিন", "Admin"), to: "/admin" },
          { label: t("মেইনটেন্যান্স", "Maintenance") },
        ]}
        title={t("মেইনটেন্যান্স মোড", "Maintenance Mode")}
        description={t(
          "চালু করলে ইউজার সাইডের সব পেজ বন্ধ হয়ে শুধু সিস্টেম আপডেট পেজ দেখাবে — অর্ডার বা নেভিগেশন চলবে না। অ্যাডমিন প্যানেল খোলা থাকবে। বন্ধ করলেই সাইট আবার স্বাভাবিক হবে।",
          "When ON, every user-side page is replaced by the system-update page — no ordering or navigation. The admin panel stays open. Turning it OFF restores the site.",
        )}
        actions={
          <button
            onClick={() => void load()}
            className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm hover:bg-muted"
            aria-label={t("রিফ্রেশ", "Refresh")}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t("সেটিংস লোড করা যায়নি", "Could not load settings")}: {loadError}
          </span>
        </div>
      )}

      {/* Current status */}
      <APanel title={t("বর্তমান অবস্থা", "Current status")}>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
              enabled
                ? "bg-[#ED1C24]/10 text-[#ED1C24]"
                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${enabled ? "animate-pulse bg-[#ED1C24]" : "bg-emerald-500"}`} />
            {enabled
              ? t("মেইনটেন্যান্স চালু — ইউজাররা শুধু আপডেট পেজ দেখছে", "Maintenance ON — visitors see only the update page")
              : t("সাইট স্বাভাবিক — মেইনটেন্যান্স বন্ধ", "Site is live — maintenance OFF")}
          </span>
          {enabled && remaining !== null && !endsPassed && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold">
              <Clock3 className="h-3.5 w-3.5 text-[#ED1C24]" />
              {t("বাকি", "Remaining")}: <span className="font-mono tabular-nums">{remaining}</span>
            </span>
          )}
          {enabled && endsPassed && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ED1C24]/10 px-3 py-1.5 text-xs font-semibold text-[#ED1C24]">
              <Clock3 className="h-3.5 w-3.5" />
              {t("সময় শেষ — অ্যাডমিন বন্ধ না করা পর্যন্ত মেইনটেন্যান্স চলবে", "Time is up — maintenance stays on until the admin turns it off")}
            </span>
          )}
          {updatedAt && (
            <span className="text-[11px] text-muted-foreground">
              {t("সর্বশেষ পরিবর্তন", "Last changed")}: {new Date(updatedAt).toLocaleString()}
            </span>
          )}
        </div>
      </APanel>

      <APanel
        title={t("মেইনটেন্যান্স সেটিংস", "Maintenance settings")}
        subtitle={t("ছবি, কাউন্টডাউন ও নোট — ইউজাররা এগুলোই দেখবে", "Image, countdown and note — this is what visitors will see")}
      >
        <div className="space-y-6">
          <div data-testid="maintenance-toggle">
            <ASwitch
              checked={enabled}
              onChange={setEnabled}
              label={t("মেইনটেন্যান্স মোড চালু করুন", "Enable maintenance mode")}
              hint={t(
                "চালু করলে সেভ করার সাথে সাথেই ইউজার সাইড বন্ধ হয়ে যাবে। /admin/* রুট কখনো আটকায় না।",
                "Saving with this ON blocks the user side immediately. /admin/* routes are never blocked.",
              )}
            />
          </div>

          <AField
            label={t("ছবি", "Image")}
            hint={t(
              "মেইনটেন্যান্স পেজে দেখানো ছবি — নিচে থেকে আপলোড করুন অথবা https:// লিংক / দিয়ে শুরু হওয়া সাইটের পাথ বসান। খালি রাখলে ছবি ছাড়াই পেজ দেখাবে।",
              "Image shown on the maintenance page — upload one below, or paste an https:// link or a site path starting with /. Leave empty for no image.",
            )}
          >
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <AInput
                data-testid="maintenance-image-url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://…/update-banner.jpg"
                inputMode="url"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                data-testid="maintenance-file-input"
                type="file"
                accept={UPLOAD_ACCEPT}
                className="hidden"
                aria-label={t("ছবি বাছাই করুন", "Choose an image")}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onUploadFile(file);
                }}
              />
              <button
                type="button"
                data-testid="maintenance-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || loading}
                className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#ED1C24]" />
                ) : (
                  <Upload className="h-4 w-4 text-[#ED1C24]" />
                )}
                {uploading
                  ? t("আপলোড হচ্ছে…", "Uploading…")
                  : t("ছবি আপলোড করুন", "Upload image")}
              </button>
              {imageUrl.trim() && (
                <button
                  type="button"
                  onClick={() => setImageUrl("")}
                  disabled={uploading || loading}
                  className="flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X className="h-3.5 w-3.5" />
                  {t("ছবি সরান", "Remove image")}
                </button>
              )}
              <span className="text-[11px] text-muted-foreground">
                {t(
                  "JPG / PNG / WebP / GIF, সর্বোচ্চ ৫ MB — Supabase যুক্ত থাকলে Supabase Storage-এ যাবে, নইলে সরাসরি ডাটাবেসে সেভ হবে। সংরক্ষণ না করা পর্যন্ত লাইভ হবে না।",
                  "JPG / PNG / WebP / GIF, max 5 MB — uploads to Supabase Storage when connected, or stores in app DB automatically. Not live until you save.",
                )}
              </span>
            </div>
            {uploadError && (
              <p className="mt-2 text-xs text-destructive">{uploadError}</p>
            )}
            {imageUrl.trim() && !imgFailed ? (
              <div className="mt-3 overflow-hidden rounded-xl border border-border">
                <img
                  data-testid="maintenance-preview-img"
                  src={imageUrl.trim()}
                  alt={t("ছবির প্রিভিউ", "Image preview")}
                  className="max-h-56 w-full object-cover"
                  onError={() => setImgFailed(true)}
                />
              </div>
            ) : imageUrl.trim() && imgFailed ? (
              <p className="mt-2 text-xs text-destructive">
                {t("ছবিটি লোড করা যায়নি — URL টি ঠিক আছে কি না দেখুন", "Could not load that image — check the URL")}
              </p>
            ) : null}
          </AField>

          <AField
            label={t("আপডেট শেষ হওয়ার সময়", "Update ends at")}
            hint={t(
              "কাউন্টডাউন এই সময় পর্যন্ত চলবে। সময় শেষ হলেও সাইট নিজে থেকে খুলবে না — অ্যাডমিন বন্ধ না করা পর্যন্ত মেইনটেন্যান্স চলবে। খালি রাখলে কাউন্টডাউন ছাড়াই পেজ দেখাবে।",
              "The countdown runs until this time. When it hits zero the site does NOT reopen by itself — maintenance stays on until the admin turns it off. Leave empty for no countdown.",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <AInput
                type="datetime-local"
                value={endsAtInput}
                onChange={(e) => setEndsAtInput(e.target.value)}
                className="max-w-xs"
              />
              <button
                type="button"
                onClick={() => setEndsAtInput("")}
                className="h-10 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-muted"
              >
                {t("সাফ করুন", "Clear")}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {QUICK_SETS.map((q) => (
                <button
                  key={q.minutes}
                  type="button"
                  onClick={() => setEndsAtInput(quickEndsAt(q.minutes))}
                  className="rounded-full border border-border bg-muted/60 px-3 py-1.5 text-xs font-semibold hover:border-[#ED1C24]/50 hover:text-[#ED1C24]"
                >
                  {t("এখন থেকে", "From now")} {q.label}
                </button>
              ))}
            </div>
            {remaining !== null && !endsPassed && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5 text-[#ED1C24]" />
                {t("লাইভ প্রিভিউ — বাকি", "Live preview — remaining")}:{" "}
                <span className="font-mono tabular-nums">{remaining}</span>
              </p>
            )}
          </AField>

          <AField
            label={t("নোট", "Note")}
            hint={t("মেইনটেন্যান্স পেজে ছবি ও কাউন্টডাউনের নিচে দেখানো হবে।", "Shown on the maintenance page, below the image and countdown.")}
          >
            <ATextarea
              data-testid="maintenance-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t(
                "যেমন: সাইট আপডেট করা হচ্ছে, কিছুক্ষণ পর আবার আসুন।",
                "e.g. The shop is being updated — please come back in a while.",
              )}
              maxLength={500}
            />
            <p className="mt-1 text-right text-[11px] text-muted-foreground">{note.length}/500</p>
          </AField>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <AButton
              data-testid="maintenance-save-btn"
              onClick={() => void onSave()}
              disabled={saving || loading}
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? t("সংরক্ষণ হচ্ছে…", "Saving…") : t("সংরক্ষণ করুন", "Save")}
            </AButton>
            {enabled && (
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#ED1C24]">
                <Wrench className="h-3.5 w-3.5" />
                {t("সেভ করলেই মেইনটেন্যান্স চালু হবে", "Saving will turn maintenance ON")}
              </span>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "দ্রষ্টব্য: Settings → System-এর পুরনো “Maintenance mode” টগলটি আর ব্যবহৃত হয় না — এই পেজই এখন মেইনটেন্যান্স নিয়ন্ত্রণ করে। আপলোড করা ছবি Supabase Storage-এর `maintenance-images` বাকেটে যায়।",
              "Note: the old “Maintenance mode” toggle in Settings → System is no longer used — this page controls maintenance now. Uploaded images go to the `maintenance-images` bucket in Supabase Storage.",
            )}
          </p>
        </div>
      </APanel>
    </>
  );
}
