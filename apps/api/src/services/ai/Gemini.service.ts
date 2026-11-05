import axios, { AxiosError } from "axios";
import { GEMINI_API_KEY, GEMINI_MODEL } from "@/lib/config";
import type { AIQueryPlan } from "@/validation/admin/chat/ChatValidation";

type GeminiGenerateResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
};

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_MS = 12000;
const MAX_RETRIES = 2;

const normalizeModelName = (value?: string | null) =>
  (value || "")
    .trim()
    .replace(/^models\//, "")
    .replace(/^['"]|['"]$/g, "")
    .replace(/\s+#.*$/, "");

const configuredModel = normalizeModelName(GEMINI_MODEL);
const MODEL_CANDIDATES = [
  configuredModel,
  "gemini-2.0-flash",
  "gemini-1.5-flash-latest",
  "gemini-flash-latest",
].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i) as string[];

const ensureGeminiConfig = () => {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
};

const extractText = (payload: GeminiGenerateResponse): string => {
  const text = payload.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" ").trim();
  if (!text) {
    throw new Error("Gemini returned an empty response");
  }
  return text;
};

const isNotFoundError = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404;

const requestWithModel = async (model: string, prompt: string): Promise<string> => {
  const url = `${BASE_URL}/${model}:generateContent`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await axios.post<GeminiGenerateResponse>(
        url,
        {
          contents: [
            {
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            topK: 1,
            topP: 0.9,
            maxOutputTokens: 1024,
          },
        },
        {
          timeout: REQUEST_TIMEOUT_MS,
          headers: {
            "Content-Type": "application/json",
            "X-goog-api-key": GEMINI_API_KEY,
          },
        },
      );
      return extractText(response.data);
    } catch (error) {
      lastError = error;
      // Model not found should not be retried here; caller can try next model.
      if (isNotFoundError(error)) {
        throw error;
      }
      if (attempt >= MAX_RETRIES) {
        break;
      }
    }
  }

  throw new Error(
    `Gemini API request failed after retries: ${
      lastError instanceof Error ? lastError.message : "Unknown error"
    }`,
  );
};

const callGemini = async (prompt: string): Promise<string> => {
  ensureGeminiConfig();

  let lastError: unknown;
  for (const model of MODEL_CANDIDATES) {
    try {
      return await requestWithModel(model, prompt);
    } catch (error) {
      lastError = error;
      // Continue trying next known model only when model is not found.
      if (!isNotFoundError(error)) {
        break;
      }
    }
  }

  if (axios.isAxiosError(lastError)) {
    const apiMessage =
      (lastError.response?.data as { error?: { message?: string } } | undefined)?.error?.message;
    throw new Error(
      `Gemini API request failed: ${apiMessage || lastError.message}`,
    );
  }

  throw new Error(
    `Gemini API request failed: ${
      lastError instanceof Error ? lastError.message : "Unknown error"
    }`,
  );
};

export const generateQueryPlanFromQuestion = async (input: {
  question: string;
  timezone?: string;
}): Promise<AIQueryPlan> => {
  const prompt = `
You convert business analytics questions into STRICT JSON query plans.
Return ONLY a JSON object. No markdown.

Allowed intent values:
- sales_summary
- top_products
- top_property_owners
- inventory_alerts
- recent_transactions
- revenue_breakdown

Allowed timeRange.type values:
- today
- yesterday
- this_week
- last_week
- this_month
- last_month
- custom

Rules:
- Prefer non-custom ranges unless explicitly asked.
- If intent needs a list, set limit between 1 and 100.
- Keep filters empty unless clearly requested.
- If a building (site) is implied, set filters.buildingId when provided externally.

Question: "${input.question}"
Timezone: "${input.timezone || "UTC"}"

Required JSON shape:
{
  "intent": "sales_summary",
  "timeRange": {
    "type": "today",
    "from": "optional ISO only for custom",
    "to": "optional ISO only for custom"
  },
  "filters": {
    "buildingId": "optional",
    "paymentMethod": "optional",
    "status": "optional",
    "locationKind": "optional RETAIL|WAREHOUSE",
    "warehouseId": "optional"
  },
  "limit": 5,
  "groupBy": "optional day|week|month"
}`.trim();

  const text = await callGemini(prompt);
  return JSON.parse(text) as AIQueryPlan;
};

export const formatResultWithGemini = async (input: {
  question: string;
  intent: string;
  data: unknown;
}): Promise<string> => {
  const prompt = `
You are a concise business analytics assistant.
Summarize results in clear plain English.
If lists are present, use short bullet-like lines with rank.
Include concrete numbers from the data.
Do not invent values.

User question: "${input.question}"
Intent: "${input.intent}"
Data JSON:
${JSON.stringify(input.data)}
`.trim();

  return callGemini(prompt);
};

export const getGeminiModel = () => MODEL_CANDIDATES[0] || "gemini-2.0-flash";
