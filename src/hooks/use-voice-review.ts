import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/db";
import { apiUrl } from "@/lib/api-url";

type VoiceReviewState = "idle" | "recording" | "transcribing" | "review";

export function useVoiceReview() {
  const [state, setState] = useState<VoiceReviewState>("idle");
  const [transcript, setTranscript] = useState("");
  const [selectedText, setSelectedText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(44100);
  const transcriptRef = useRef("");

  const encodeWav = useCallback((chunks: Float32Array[], sourceRate: number) => {
    const sourceLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const source = new Float32Array(sourceLength);
    let offset = 0;
    for (const chunk of chunks) {
      source.set(chunk, offset);
      offset += chunk.length;
    }
    const targetRate = 16000;
    const ratio = sourceRate / targetRate;
    const outputLength = Math.max(1, Math.floor(source.length / ratio));
    const output = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(source.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j += 1) sum += source[j] ?? 0;
      output[i] = sum / Math.max(1, end - start);
    }
    const buffer = new ArrayBuffer(44 + output.length * 2);
    const view = new DataView(buffer);
    const write = (at: number, value: string) => {
      for (let i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i));
    };
    write(0, "RIFF");
    view.setUint32(4, 36 + output.length * 2, true);
    write(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, output.length * 2, true);
    for (let i = 0; i < output.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, output[i] ?? 0));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }, []);

  const release = useCallback(() => {
    recognitionRef.current?.stop?.();
    recognitionRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    processorRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context) void context.close().catch(() => {});
  }, []);

  const transcribeRecording = useCallback(async (blob: Blob) => {
    const form = new FormData();
    form.append("audio", blob, "voice.wav");
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const response = await fetch(apiUrl("/api/public/voice-assistant"), {
      method: "POST",
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const result = (await response.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!response.ok || !result.text?.trim()) throw new Error(result.error || "Voice could not be transcribed");
    return result.text.trim();
  }, []);

  const stop = useCallback(async () => {
    if (state !== "recording") return;
    setState("transcribing");
    recognitionRef.current?.stop?.();
    const wav = encodeWav(pcmRef.current, sampleRateRef.current);
    try {
      const text = wav.size >= 2048 ? await transcribeRecording(wav) : transcriptRef.current.trim();
      setTranscript(text);
      setSelectedText(text);
      setState(text ? "review" : "idle");
      if (!text) setError("No speech was detected. Please record for at least one second.");
    } catch (cause) {
      const nativeText = transcriptRef.current.trim();
      if (nativeText) {
        setTranscript(nativeText);
        setSelectedText(nativeText);
        setState("review");
      } else {
        setError(cause instanceof Error ? cause.message : "Voice could not be transcribed");
        setState("idle");
      }
    } finally {
      release();
    }
  }, [encodeWav, release, state, transcribeRecording]);

  const start = useCallback(async () => {
    setError(null);
    setTranscript("");
    setSelectedText("");
    transcriptRef.current = "";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      pcmRef.current = [];
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      const context = new AudioContextCtor();
      audioContextRef.current = context;
      sampleRateRef.current = context.sampleRate;
      const source = context.createMediaStreamSource(stream);
      sourceRef.current = source;
      const processor = context.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (event) => {
        pcmRef.current.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      };
      source.connect(processor);
      processor.connect(context.destination);

      const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (Recognition) {
        const recognition = new Recognition();
        recognition.lang = "bn-BD";
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event: any) => {
          let text = "";
          for (let i = 0; i < event.results.length; i += 1) text += `${event.results[i]?.[0]?.transcript ?? ""} `;
          transcriptRef.current = text.trim();
          setTranscript(transcriptRef.current);
        };
        recognitionRef.current = recognition;
        recognition.start();
      }
      setState("recording");
    } catch {
      release();
      setError("Microphone permission is required for voice input");
      setState("idle");
    }
  }, [release, transcribeRecording]);

  const reset = useCallback(() => {
    release();
    setState("idle");
    setTranscript("");
    setSelectedText("");
    setError(null);
  }, [release]);

  useEffect(() => release, [release]);

  // No translation step: the transcript is kept exactly as spoken (Bangla +
  // English mixed) and goes straight into the message box on confirm.
  return { state, transcript, selectedText, error, start, stop, reset };
}