import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";

export type AiProvider = "google" | "openai" | "anthropic" | "xai" | "groq" | "custom";

/**
 * Resolve a model for the AI SDK from provider + model id + optional user key.
 * - google/openai/anthropic/xai/groq/custom: uses userKey supplied from the admin's chat header
 */
export function resolveModel(
  provider: AiProvider,
  modelId: string,
  _reserved: string | undefined,
  userKey: string | undefined,
  baseUrl?: string | null,
) {
  const cleanModelId = (modelId || "").trim();
  switch (provider) {
    case "google": {
      if (!userKey) throw new Error("Google API key প্রয়োজন — /admin/ai-settings-এ set করো");
      return createGoogleGenerativeAI({ apiKey: userKey })(cleanModelId || "gemini-flash-latest");
    }
    case "openai": {
      if (!userKey) throw new Error("OpenAI API key প্রয়োজন");
      return createOpenAI({ apiKey: userKey })(cleanModelId || "gpt-4o-mini");
    }
    case "anthropic": {
      if (!userKey) throw new Error("Anthropic API key প্রয়োজন");
      return createAnthropic({ apiKey: userKey })(cleanModelId || "claude-3-5-sonnet-latest");
    }
    case "xai": {
      if (!userKey) throw new Error("xAI/Grok API key প্রয়োজন");
      return createOpenAICompatible({
        name: "xai",
        baseURL: "https://api.x.ai/v1",
        apiKey: userKey,
      })(cleanModelId || "grok-2-latest");
    }
    case "groq": {
      if (!userKey) throw new Error("Groq API key প্রয়োজন");
      return createOpenAICompatible({
        name: "groq",
        baseURL: "https://api.groq.com/openai/v1",
        apiKey: userKey,
      })(cleanModelId || "llama-3.3-70b-versatile");
    }
    case "custom": {
      if (!userKey) throw new Error("Custom provider API key প্রয়োজন");
      const url = baseUrl?.trim().replace(/\/$/, "");
      if (!url) throw new Error("Custom provider base URL প্রয়োজন");
      return createOpenAICompatible({
        name: "custom-ai-provider",
        baseURL: url,
        apiKey: userKey,
      })(cleanModelId || "gpt-4o-mini");
    }
    default: {
      throw new Error(
        `Unsupported AI provider "${provider}". Add a supported provider key in /admin/ai-settings.`,
      );
    }
  }
}
