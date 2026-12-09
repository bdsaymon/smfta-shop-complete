// Resilient streaming helper with adaptive token-budget & model/provider fallback.
// Retries seamlessly BEFORE emitting to the UI stream if a model/provider rejects
// an initial request (e.g. HTTP 413/429 "Request too large ... on output tokens per minute").

import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  stepCountIs,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai";
import {
  buildChainModel,
  clearAiChainCache,
  markChainFailure,
  markChainSuccess,
  type AiScope,
  type ChainCandidate,
} from "@/lib/ai-chain.server";

export type StreamAttempt = {
  candidate: ChainCandidate;
  model: string;
  maxOutputTokens: number;
  compact: boolean;
};

const SIZE_OR_TPM_ERROR_RE =
  /request too large|tokens per min|output tokens per|token limit|too large for model|context_length|max_tokens|413/i;

export function isTokenSizeOrRateLimitError(message: string): boolean {
  return SIZE_OR_TPM_ERROR_RE.test(message);
}

/** Trim heavy tool-call parts & older turns to keep token usage lean. */
export function compactUiMessages(messages: UIMessage[], maxTurns = 4): UIMessage[] {
  return messages
    .slice(-maxTurns)
    .map((m) => {
      if (!Array.isArray(m.parts)) return m;
      const textParts = m.parts.filter((p) => p.type === "text");
      if (textParts.length > 0) {
        return { ...m, parts: textParts };
      }
      return m;
    })
    .filter((m) => !Array.isArray(m.parts) || m.parts.length > 0);
}

export function buildStreamAttempts(params: {
  primaryCandidate: ChainCandidate;
  primaryModel: string;
  fallbackChain: ChainCandidate[];
  initialMaxOutputTokens?: number;
  compactMaxOutputTokens?: number;
}): StreamAttempt[] {
  const initialTokens = params.initialMaxOutputTokens ?? 600;
  const compactTokens = params.compactMaxOutputTokens ?? 260;
  const attempts: StreamAttempt[] = [];
  const seen = new Set<string>();

  const add = (candidate: ChainCandidate, model: string, maxOutputTokens: number, compact: boolean) => {
    const key = `${candidate.rowId ?? candidate.label}::${model}::${maxOutputTokens}::${compact}`;
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ candidate, model, maxOutputTokens, compact });
  };

  // 1. Primary model at standard token budget (600 tokens)
  add(params.primaryCandidate, params.primaryModel, initialTokens, false);

  // 2. Same provider's alternative models (e.g. switch qwen3 -> llama-3.1-8b-instant)
  for (const m of params.primaryCandidate.models) {
    if (m !== params.primaryModel) {
      add(params.primaryCandidate, m, initialTokens, false);
    }
  }

  // 3. Compact low-token retry on primary + best alt model (handles single-provider OTPM caps)
  add(params.primaryCandidate, params.primaryModel, compactTokens, true);
  if (params.primaryCandidate.models[1]) {
    add(params.primaryCandidate, params.primaryCandidate.models[1], compactTokens, true);
  }

  // 4. Other active providers in the SAME isolated chain
  for (const cand of params.fallbackChain) {
    if (cand.rowId && cand.rowId === params.primaryCandidate.rowId) continue;
    if (cand.apiKey === params.primaryCandidate.apiKey && cand.baseUrl === params.primaryCandidate.baseUrl) {
      continue;
    }
    for (const m of cand.models.slice(0, 2)) {
      add(cand, m, initialTokens, false);
    }
  }

  return attempts;
}

const PRE_OUTPUT_CHUNK_TYPES = new Set(["start", "start-step"]);

export function createResilientAiStreamResponse(params: {
  scope: AiScope;
  attempts: StreamAttempt[];
  system: string;
  messages: UIMessage[];
  tools: ToolSet;
  maxSteps?: number;
  onSuccessEnd?: (info: {
    messages: UIMessage[];
    candidate: ChainCandidate;
    model: string;
  }) => Promise<void>;
}) {
  let winningAttempt: StreamAttempt | null = params.attempts[0] ?? null;

  const stream = createUIMessageStream({
    originalMessages: params.messages,
    execute: async ({ writer }) => {
      let lastErrorMessage = "No AI provider responded.";

      for (let i = 0; i < params.attempts.length; i++) {
        const attempt = params.attempts[i]!;
        let model: LanguageModel;
        try {
          model = buildChainModel(attempt.candidate, attempt.model);
        } catch (err) {
          lastErrorMessage = err instanceof Error ? err.message : String(err);
          continue;
        }

        const attemptMessages = attempt.compact
          ? compactUiMessages(params.messages, 4)
          : params.messages;

        const modelMessages = await convertToModelMessages(attemptMessages);

        const bufferedMeta: any[] = [];
        let hasEmittedContent = false;
        let failedBeforeContent = false;
        let attemptErrorText: string | null = null;

        try {
          const result = streamText({
            model,
            system: params.system,
            messages: modelMessages,
            tools: params.tools,
            stopWhen: stepCountIs(params.maxSteps ?? 8),
            maxOutputTokens: attempt.maxOutputTokens,
            // Avoid wasting 3 retries on identical oversized/OTPM failures when fallbacks exist
            maxRetries: i === params.attempts.length - 1 ? 1 : 0,
          });

          const uiStream = result.toUIMessageStream({
            sendStart: true,
            onError: (streamErr) => {
              const msg = streamErr instanceof Error ? streamErr.message : String(streamErr ?? "error");
              attemptErrorText = msg;
              return msg;
            },
          });

          const reader = uiStream.getReader();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value || typeof value !== "object") continue;

            if (!hasEmittedContent) {
              if (value.type === "error") {
                failedBeforeContent = true;
                attemptErrorText = (value as { errorText?: string }).errorText ?? attemptErrorText ?? "Provider error";
                await reader.cancel().catch(() => {});
                break;
              }
              if (PRE_OUTPUT_CHUNK_TYPES.has(String(value.type))) {
                bufferedMeta.push(value);
                continue;
              }
              // First substantive output chunk arrived — flush metadata and stream live
              hasEmittedContent = true;
              winningAttempt = attempt;
              for (const meta of bufferedMeta) {
                writer.write(meta);
              }
              bufferedMeta.length = 0;
            }

            writer.write(value as any);
          }
        } catch (err) {
          attemptErrorText = err instanceof Error ? err.message : String(err);
          if (!hasEmittedContent) {
            failedBeforeContent = true;
          } else {
            throw err;
          }
        }

        if (failedBeforeContent || !hasEmittedContent) {
          const errMsg = attemptErrorText || "Empty stream before output";
          lastErrorMessage = errMsg;
          // Report failure on this candidate only if it's NOT simply a recoverable token-size step-down
          // that will be retried with a smaller budget on the same candidate next.
          const hasSmallerSameKeyNext = params.attempts
            .slice(i + 1)
            .some(
              (next) =>
                next.candidate.apiKey === attempt.candidate.apiKey &&
                next.candidate.baseUrl === attempt.candidate.baseUrl,
            );
          if (!hasSmallerSameKeyNext || !isTokenSizeOrRateLimitError(errMsg)) {
            void markChainFailure(attempt.candidate, attempt.model, 0, errMsg, params.scope);
            clearAiChainCache(params.scope);
          }
          continue;
        }

        // Completed cleanly with emitted output
        void markChainSuccess(
          { candidate: attempt.candidate, model: attempt.model },
          params.scope,
        );
        return;
      }

      throw new Error(lastErrorMessage);
    },
    onEnd: async ({ messages: finalMessages }) => {
      if (params.onSuccessEnd && winningAttempt) {
        await params.onSuccessEnd({
          messages: finalMessages,
          candidate: winningAttempt.candidate,
          model: winningAttempt.model,
        });
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err ?? "unknown error");
      console.error(`[${params.scope}-ai-stream]`, msg);
      if (isTokenSizeOrRateLimitError(msg)) {
        return `Admin AI error: Provider output token limit exceeded (${msg.slice(0, 140)}). Switched models & trimmed context—please try again or select a lightweight model (e.g. llama-3.1-8b-instant).`;
      }
      return `Admin AI error: ${msg.slice(0, 200)}`;
    },
  });

  return createUIMessageStreamResponse({ stream });
}
