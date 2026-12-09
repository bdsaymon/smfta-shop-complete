import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Trash2, Upload, Loader2, Power, RefreshCw, Plus } from "lucide-react";
import { PageHeader, GlassCard, TextInput, TextArea, InkButton } from "@/components/dashboard/ui";
import { AConfirm } from "@/components/admin/controls";
import { supabase } from "@/lib/db";

export const Route = createFileRoute("/admin/knowledge")({
  head: () => ({
    meta: [
      { title: "Knowledge Base | SMFTA SHOP Admin" },
      {
        name: "description",
        content:
          "Upload Markdown, PDF, DOCX or TXT documents that the homepage AI assistant uses to answer customers.",
      },
    ],
  }),
  component: KnowledgePage,
});

type Doc = {
  id: string;
  title: string;
  file_name: string | null;
  mime_type: string | null;
  char_count: number;
  is_active: boolean;
  created_at: string;
};

const TEXT_EXT = ["txt", "md", "markdown", "csv", "json", "html", "htm", "yml", "yaml", "log"];

async function extractText(file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "pdf") {
    const pdfjs: any = await import("pdfjs-dist");
    try {
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = (worker as any).default;
    } catch {
      // fall back to pdf.js default worker resolution
    }
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let out = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      out += content.items.map((it: any) => it.str ?? "").join(" ") + "\n\n";
    }
    return out;
  }
  if (ext === "docx") {
    const mammoth: any = await import("mammoth/mammoth.browser");
    const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return res?.value ?? "";
  }
  if (TEXT_EXT.includes(ext) || file.type.startsWith("text/")) return await file.text();
  throw new Error(`Unsupported file type: .${ext} — use PDF, DOCX, MD, TXT, CSV or JSON`);
}

function KnowledgePage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [manual, setManual] = useState({ title: "", content: "" });
  const [deleteTarget, setDeleteTarget] = useState<Doc | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await (supabase as any)
      .from("ai_knowledge_docs")
      .select("id,title,file_name,mime_type,char_count,is_active,created_at")
      .order("created_at", { ascending: false });
    setDocs((data ?? []) as Doc[]);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const save = async (row: {
    title: string;
    content: string;
    file_name?: string | null;
    mime_type?: string | null;
  }) => {
    const content = row.content.trim();
    if (!row.title.trim() || !content) throw new Error("Title and content are required");
    const { error } = await (supabase as any).from("ai_knowledge_docs").insert({
      title: row.title.trim(),
      content,
      char_count: content.length,
      file_name: row.file_name ?? null,
      mime_type: row.mime_type ?? null,
      is_active: true,
    });
    if (error) throw new Error(error.message);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg("Reading documents…");
    let ok = 0;
    for (const file of Array.from(files)) {
      try {
        const text = await extractText(file);
        if (!text.trim()) throw new Error("No readable text found");
        await save({
          title: file.name.replace(/\.[^.]+$/, ""),
          content: text,
          file_name: file.name,
          mime_type: file.type || null,
        });
        ok++;
      } catch (e: any) {
        setMsg(`${file.name}: ${e?.message ?? String(e)}`);
      }
    }
    setBusy(false);
    if (ok) setMsg(`${ok} document(s) added ✓`);
    if (fileRef.current) fileRef.current.value = "";
    void load();
  };

  const addManual = async () => {
    setBusy(true);
    try {
      await save({ title: manual.title, content: manual.content });
      setManual({ title: "", content: "" });
      setMsg("Saved ✓");
      void load();
    } catch (e: any) {
      setMsg(e?.message ?? String(e));
    }
    setBusy(false);
  };

  const toggle = async (d: Doc) => {
    await (supabase as any)
      .from("ai_knowledge_docs")
      .update({ is_active: !d.is_active, updated_at: new Date().toISOString() })
      .eq("id", d.id);
    void load();
  };

  const confirmRemove = async () => {
    if (!deleteTarget) return;
    const d = deleteTarget;
    setDeleteTarget(null);
    await (supabase as any).from("ai_knowledge_docs").delete().eq("id", d.id);
    void load();
  };

  return (
    <>
      <PageHeader
        bn="নলেজ বেস"
        en="Knowledge Base"
        description="Upload Markdown, PDF, DOCX, TXT, CSV or JSON files. The homepage AI assistant automatically answers customers using these documents."
        actions={
          <button
            onClick={load}
            aria-label="Reload documents"
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />

      <GlassCard bn="ডকুমেন্ট আপলোড" en="Upload Documents">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-border/70 bg-card/50 px-4 py-8 text-center">
          <Upload className="h-6 w-6 text-muted-foreground" />
          <span className="text-sm font-semibold">Choose files</span>
          <span className="text-xs text-muted-foreground">
            PDF, DOCX, MD, TXT, CSV, JSON — multiple files supported
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.docx,.md,.markdown,.txt,.csv,.json,.html,.yml,.yaml,text/*"
            className="hidden"
            onChange={(e) => onFiles(e.target.files)}
          />
        </label>
        {busy && (
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Processing…
          </div>
        )}
        {msg && <div className="mt-3 text-xs text-muted-foreground">{msg}</div>}
      </GlassCard>

      <GlassCard bn="ম্যানুয়াল এন্ট্রি" en="Write a Document">
        <div className="space-y-3">
          <TextInput
            value={manual.title}
            onChange={(e) => setManual((s) => ({ ...s, title: e.target.value }))}
            placeholder="Title, e.g. Delivery & refund rules"
          />
          <TextArea
            rows={6}
            value={manual.content}
            onChange={(e) => setManual((s) => ({ ...s, content: e.target.value }))}
            placeholder="Paste any information the assistant should know…"
          />
          <InkButton onClick={addManual} disabled={busy}>
            <Plus className="h-3.5 w-3.5" /> Add document
          </InkButton>
        </div>
      </GlassCard>

      <GlassCard bn="ডকুমেন্ট তালিকা" en={`Documents (${docs.length})`}>
        {docs.length === 0 && !loading ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            No documents yet. Upload a file above.
          </div>
        ) : (
          <div className="space-y-2">
            {docs.map((d) => (
              <div
                key={d.id}
                className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 px-3 py-2.5"
              >
                <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{d.title}</div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {d.file_name ? `${d.file_name} • ` : ""}
                    {d.char_count.toLocaleString()} chars •{" "}
                    {d.is_active ? "Active" : "Disabled"}
                  </div>
                </div>
                <button
                  onClick={() => toggle(d)}
                  aria-label={d.is_active ? "Disable document" : "Enable document"}
                  className={`grid h-8 w-8 place-items-center rounded-full ${
                    d.is_active ? "bg-brand/15 text-brand" : "bg-muted text-muted-foreground"
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setDeleteTarget(d)}
                  aria-label="Delete document"
                  className="grid h-8 w-8 place-items-center rounded-full bg-destructive/10 text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
      <AConfirm
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmRemove()}
        title={`Delete "${deleteTarget?.title ?? ""}"?`}
        message="This knowledge base document will be permanently removed."
        confirmLabel="Delete document"
        danger
      />
    </>
  );
}
