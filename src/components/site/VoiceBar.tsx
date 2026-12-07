import { Check, Loader2, Mic, Square, X } from "lucide-react";
import { useMicLevel } from "@/hooks/use-mic-level";

const BARS = 22;

/**
 * Dictation strip: animated waveform while the mic is open, plus an explicit
 * confirm (keeps the transcript in the box for review) and discard action.
 */
export function VoiceBar({
  state,
  transcript,
  selectedText,
  error,
  onStop,
  onConfirm,
  onDiscard,
}: {
  state: "idle" | "recording" | "transcribing" | "review";
  transcript: string;
  selectedText: string;
  error: string | null;
  onStop: () => void;
  onConfirm: () => void;
  onDiscard: () => void;
}) {
  const recording = state === "recording";
  const loading = state === "transcribing";
  const level = useMicLevel(recording);
  if (state === "idle" && !error) return null;

  return (
    <div className="mb-2 space-y-2 rounded-2xl border border-primary/30 bg-primary/5 p-3">
      <div className="flex items-center gap-2">
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <Mic className="h-4 w-4 animate-pulse text-primary" />}
        <div className="flex h-6 flex-1 items-center gap-[3px] overflow-hidden">
          {recording ? Array.from({ length: BARS }).map((_, i) => {
            const wave = 0.35 + 0.65 * Math.abs(Math.sin((i / BARS) * Math.PI));
            const height = Math.max(3, Math.round(level * 24 * wave));
            return <span key={i} className="w-[3px] rounded-full bg-primary/80 transition-[height] duration-75" style={{ height: `${height}px` }} />;
          }) : <span className="text-xs font-semibold text-muted-foreground">{loading ? "Processing your voice…" : "Review before adding to message"}</span>}
        </div>
        {recording && (
          <button type="button" onClick={onStop} aria-label="Stop voice recording" className="grid h-8 w-8 place-items-center rounded-full bg-primary text-primary-foreground">
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        )}
      </div>
      {transcript && !recording && (
        <>
          <div className="max-h-24 overflow-y-auto rounded-xl border border-border/70 bg-background px-3 py-2 text-sm text-foreground">{selectedText || transcript}</div>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] font-medium text-muted-foreground">যা বলেছেন হুবহু (বাংলা+English মিশ্রণ) — টিক দিলে message box-এ বসবে</span>
            <button type="button" onClick={onDiscard} aria-label="Discard voice input" className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background"><X className="h-4 w-4" /></button>
            <button type="button" disabled={loading || !selectedText.trim()} onClick={onConfirm} aria-label="Add voice text to message" className="grid h-8 w-8 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"><Check className="h-4 w-4" /></button>
          </div>
        </>
      )}
      {error && <div className="text-xs font-medium text-destructive">{error}</div>}
    </div>
  );
}
