import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Continuous speech-to-text that never auto-sends: the transcript is handed
 * back to the caller so it can be placed in the input box for review/editing.
 * Listening keeps running (auto-restarting after each pause) until the caller
 * explicitly stops it.
 */
export function useVoiceInput(onTranscript: (text: string) => void, lang = "bn-BD") {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const recRef = useRef<any>(null);
  const wantRef = useRef(false);
  const cbRef = useRef(onTranscript);
  cbRef.current = onTranscript;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSupported(
      Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition),
    );
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    try {
      if (recRef.current) recRef.current.onend = null;
      recRef.current?.stop();
    } catch {}
    recRef.current = null;
    setListening(false);
  }, []);

  const start = useCallback(() => {
    if (typeof window === "undefined") return;
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) return;
    if (recRef.current) {
      stop();
      return;
    }
    wantRef.current = true;

    const spawn = () => {
      const rec = new Ctor();
      rec.lang = lang;
      // Keep the mic open across pauses; each final result is appended.
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (e: any) => {
        let text = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r?.isFinal) text += `${r[0]?.transcript ?? ""} `;
        }
        text = text.trim();
        if (text) cbRef.current(text);
      };
      rec.onerror = (e: any) => {
        // "no-speech"/"aborted" are just pauses — keep listening.
        const fatal = e?.error === "not-allowed" || e?.error === "service-not-allowed";
        if (fatal) {
          wantRef.current = false;
          recRef.current = null;
          setListening(false);
        }
      };
      rec.onend = () => {
        recRef.current = null;
        if (wantRef.current) {
          // Browsers end the session on silence — restart so the admin can
          // keep speaking without clicking the mic again.
          setTimeout(() => {
            if (wantRef.current && !recRef.current) spawn();
          }, 150);
        } else {
          setListening(false);
        }
      };
      recRef.current = rec;
      try {
        rec.start();
        setListening(true);
      } catch {
        recRef.current = null;
        wantRef.current = false;
        setListening(false);
      }
    };

    spawn();
  }, [lang, stop]);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  useEffect(() => () => stop(), [stop]);

  return { listening, supported, toggle };
}
