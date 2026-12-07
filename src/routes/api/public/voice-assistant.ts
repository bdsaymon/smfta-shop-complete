import { createFileRoute } from "@tanstack/react-router";
import { createOpenAI } from "@ai-sdk/openai";
import { generateText, transcribe } from "ai";
import { loadAiChain } from "@/lib/ai-chain.server";
import { buildSiteModel, resolveWorkingSiteAi } from "@/lib/site-ai.server";
import { authenticateAdminRequest } from "@/lib/admin-assistant.server";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";

export const Route = createFileRoute("/api/public/voice-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rateCheck = await checkRateLimit(request);
        const rateResponse = rateLimitResponse(
          rateCheck.ok,
          rateCheck.remaining,
          rateCheck.reset,
          rateCheck.message,
        );
        if (rateResponse) return rateResponse;
        const auth = await authenticateAdminRequest(request);
        if (!auth.ok) return Response.json({ error: auth.message }, { status: auth.status });
        const contentType = request.headers.get("content-type") ?? "";
        if (contentType.includes("multipart/form-data")) {
          const form = await request.formData();
          const audio = form.get("audio");
          if (!(audio instanceof File) || audio.size === 0 || audio.size > 10 * 1024 * 1024) {
            return Response.json(
              { error: "A voice recording under 10MB is required" },
              { status: 400 },
            );
          }
          if (!audio.type.startsWith("audio/") || audio.type !== "audio/wav") {
            return Response.json(
              { error: "Voice recording must be a WAV audio file" },
              { status: 400 },
            );
          }
          // Transcription runs on an OpenAI key saved in /admin/ai-settings.
          // OpenAI-only by design (AI3): other providers have no transcription
          // endpoint wired here. Non-admin visitors never reach this branch —
          // authenticateAdminRequest above already returned 401/403 for them.
          const chain = await loadAiChain();
          const speechKey = chain.find((c) => c.provider === "openai" && c.apiKey)?.apiKey;
          if (!speechKey)
            return Response.json(
              {
                // `error` stays the human-readable message: use-voice-review.ts
                // shows it verbatim in the VoiceBar.
                error:
                  "এই সার্ভারে ভয়েস ট্রান্সক্রিপশন চালু নেই — চালু করতে /admin/ai-settings-এ একটি OpenAI key যোগ করুন। Voice transcription is not configured on this server. Add an OpenAI key in /admin/ai-settings to enable it.",
                code: "voice_not_configured",
              },
              { status: 503 },
            );
          try {
            const audioBytes = new Uint8Array(await audio.arrayBuffer());
            const result = await transcribe({
              model: createOpenAI({ apiKey: speechKey }).transcription("gpt-4o-mini-transcribe"),
              audio: audioBytes,
              maxRetries: 1,
            });
            return Response.json({ text: result.text ?? "" });
          } catch (e) {
            return Response.json(
              {
                error:
                  e instanceof Error
                    ? `Voice transcription failed: ${e.message}`
                    : "Voice transcription is temporarily unavailable",
              },
              { status: 502 },
            );
          }
        }

        const body = (await request.json().catch(() => ({}))) as { text?: string; target?: string };
        const text = body.text?.trim() ?? "";
        const target = body.target === "bn" ? "Bengali" : body.target === "en" ? "English" : null;
        if (!text || text.length > 4000 || !target) {
          return Response.json(
            { error: "Valid text and translation language are required" },
            { status: 400 },
          );
        }
        const { cfg, errors } = await resolveWorkingSiteAi(180);
        if (!cfg)
          return Response.json(
            {
              error:
                "অনুবাদ এখন সম্ভব হচ্ছে না — AI key কনফিগার্ড নেই। Translation is unavailable: no working AI key is configured.",
              code: "voice_not_configured",
              detail: errors[0] ?? null,
            },
            { status: 503 },
          );
        const result = await generateText({
          model: buildSiteModel(cfg),
          system: `Translate the user's speech transcript into natural ${target}. Preserve names, product names, numbers, and meaning. Mixed Bengali-English input is expected. Return only the translation.`,
          prompt: text,
          maxOutputTokens: 180,
          maxRetries: 0,
        });
        return Response.json({ text: result.text.trim() });
      },
    },
  },
});
