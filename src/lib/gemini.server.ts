import { GoogleGenAI } from "@google/genai";
import { getTableRows } from "@/lib/app-db.server";

export const DEFAULT_GEMINI_MODELS = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.1-pro-preview",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

export function createGeminiSdkClient(apiKey?: string | null): GoogleGenAI {
  const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || "").trim();
  return new GoogleGenAI({
    apiKey: resolvedKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

/**
 * Dynamically resolves configured Gemini model IDs from `ai_model_configs`
 * in Firestore/DB or environment variables so model IDs are never hardcoded.
 */
export function getConfiguredGeminiModels(scope: "admin" | "website" = "website"): string[] {
  try {
    const configs = getTableRows("ai_model_configs")
      .filter((c) => (!c.ai_scope || c.ai_scope === scope) && c.is_available !== false)
      .sort((a, b) => Number(a.fallback_order ?? 100) - Number(b.fallback_order ?? 100))
      .map((c) => String(c.model_id || "").trim())
      .filter(Boolean);
    if (configs.length > 0) {
      return Array.from(new Set([...configs, ...DEFAULT_GEMINI_MODELS]));
    }
  } catch {
    // fallback to defaults
  }
  const envModel =
    scope === "admin"
      ? (process.env.ADMIN_AI_MODEL || process.env.GEMINI_MODEL || "").trim()
      : (process.env.AI_MODEL || process.env.GEMINI_MODEL || "").trim();
  return Array.from(new Set([...(envModel ? [envModel] : []), ...DEFAULT_GEMINI_MODELS]));
}

export async function probeGeminiModelWithSdk(
  apiKey: string,
  model: string,
): Promise<{ ok: boolean; status: number; latencyMs: number; error: string | null }> {
  const started = Date.now();
  try {
    const ai = createGeminiSdkClient(apiKey);
    const cleanModel = model.replace(/^models\//, "");
    const response = await ai.models.generateContent({
      model: cleanModel,
      contents: "Hi",
      config: {
        maxOutputTokens: 8,
      },
    });
    const text = response?.text ?? "";
    return {
      ok: Boolean(response && typeof text === "string"),
      status: 200,
      latencyMs: Date.now() - started,
      error: null,
    };
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    const statusMatch = msg.match(/\b(400|401|402|403|404|429|500|503)\b/);
    return {
      ok: false,
      status: statusMatch ? Number(statusMatch[1]) : 500,
      latencyMs: Date.now() - started,
      error: msg.slice(0, 240),
    };
  }
}

export async function generateGeminiTextWithSdk(params: {
  apiKey?: string | null;
  model?: string | null;
  systemInstruction?: string;
  prompt: string;
}): Promise<{ ok: boolean; text: string; model: string; error?: string }> {
  const model = (params.model || getConfiguredGeminiModels("admin")[0] || "gemini-3-flash-preview").replace(
    /^models\//,
    "",
  );
  try {
    const ai = createGeminiSdkClient(params.apiKey);
    const response = await ai.models.generateContent({
      model,
      contents: params.prompt,
      config: params.systemInstruction
        ? { systemInstruction: params.systemInstruction }
        : undefined,
    });
    return {
      ok: true,
      text: response.text || "",
      model,
    };
  } catch (err) {
    return {
      ok: false,
      text: "",
      model,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
