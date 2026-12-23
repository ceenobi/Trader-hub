import { env } from "../../config/keys.js";
import {
  buildOrderExtractionPrompt,
  buildOrderImagePrompt,
  parseOrderExtraction,
  type OrderExtraction,
} from "./order-parser.js";

/**
 * The AI capability the app depends on, kept behind one small interface so the
 * vendor is a configuration detail. Phase 0 ships the extraction and embedding
 * calls; matching and drafting live in the order service.
 */
export type AiProvider = {
  name: string;
  /** Turns a trader's message into the extraction contract. */
  extractOrder(text: string): Promise<OrderExtraction>;
  /** Reads a photo of an order (notebook, chat screenshot, receipt). */
  extractOrderFromImage(photoDataUrl: string): Promise<OrderExtraction>;
  /** Speech to text for a recorded order note. */
  transcribe(audioDataUrl: string): Promise<string>;
  /** Dense vectors for the catalogue index (used from Phase 1). */
  embed(texts: string[]): Promise<number[][]>;
};

export class AiProviderError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AiProviderError";
    this.status = status;
  }
}

/** The feature is optional: without a key the route answers 503 and the UI hides it. */
export const isAiConfigured = (): boolean =>
  Boolean(env.AI_API_KEY && env.AI_MODEL);

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

const AUDIO_FILE_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
};

/** Decodes a data URL into the file part the transcription endpoint expects. */
const audioFileFromDataUrl = (
  value: string,
): { blob: Blob; filename: string } => {
  const match = /^data:(audio\/[a-z0-9.+-]+);base64,(.+)$/i.exec(value);
  const extension = match ? AUDIO_FILE_EXTENSIONS[match[1].toLowerCase()] : undefined;
  if (!match || !extension) {
    throw new AiProviderError("Unsupported audio format", 400);
  }
  const bytes = Buffer.from(match[2], "base64");
  return {
    blob: new Blob([bytes], { type: match[1] }),
    filename: `order.${extension}`,
  };
};

export const createOpenAiCompatibleProvider = ({
  fetchImpl = fetch,
  apiKey = env.AI_API_KEY,
  baseUrl = env.AI_BASE_URL || "https://api.openai.com/v1",
  model = env.AI_MODEL,
  embeddingModel = env.AI_EMBEDDING_MODEL,
  transcriptionModel = env.AI_TRANSCRIPTION_MODEL,
}: {
  fetchImpl?: FetchLike;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  embeddingModel?: string;
  transcriptionModel?: string;
} = {}): AiProvider => {
  const root = baseUrl.replace(/\/$/, "");

  const post = async (path: string, body: unknown): Promise<unknown> => {
    if (!apiKey) throw new AiProviderError("AI is not configured", 503);
    const response = await fetchImpl(`${root}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new AiProviderError(
        `AI provider answered ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
        response.status,
      );
    }
    return response.json();
  };

  const readExtraction = (payload: unknown): OrderExtraction => {
    const content = (
      payload as {
        choices?: Array<{ message?: { content?: string | null } }>;
      }
    ).choices?.[0]?.message?.content;
    if (!content) {
      throw new AiProviderError("AI provider returned no content");
    }
    let json: unknown;
    try {
      json = JSON.parse(content);
    } catch {
      throw new AiProviderError("AI provider returned invalid JSON");
    }
    const extraction = parseOrderExtraction(json);
    if (!extraction) {
      throw new AiProviderError("AI provider returned an unusable order");
    }
    return extraction;
  };

  const systemPrompt =
    "You extract wholesale orders. You answer with JSON only and never invent products, people or prices.";
  // A full extraction is a few hundred tokens; the cap is insurance against a
  // runaway completion, not a functional limit.
  const maxTokens = 800;

  return {
    name: "openai-compatible",

    async extractOrder(text: string): Promise<OrderExtraction> {
      return readExtraction(
        await post("/chat/completions", {
          model,
          temperature: 0,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: buildOrderExtractionPrompt(text) },
          ],
        }),
      );
    },

    async extractOrderFromImage(
      photoDataUrl: string,
    ): Promise<OrderExtraction> {
      return readExtraction(
        await post("/chat/completions", {
          model,
          temperature: 0,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: buildOrderImagePrompt() },
                { type: "image_url", image_url: { url: photoDataUrl } },
              ],
            },
          ],
        }),
      );
    },

    async transcribe(audioDataUrl: string): Promise<string> {
      if (!apiKey) throw new AiProviderError("AI is not configured", 503);
      if (!transcriptionModel) {
        throw new AiProviderError("No transcription model is configured", 503);
      }
      const { blob, filename } = audioFileFromDataUrl(audioDataUrl);
      const form = new FormData();
      form.append("file", blob, filename);
      form.append("model", transcriptionModel);

      const response = await fetchImpl(`${root}/audio/transcriptions`, {
        method: "POST",
        // No Content-Type: the runtime adds the multipart boundary.
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new AiProviderError(
          `AI provider answered ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
          response.status,
        );
      }
      const payload = (await response.json()) as { text?: string };
      const transcript = payload.text?.trim();
      if (!transcript) {
        throw new AiProviderError("AI provider returned no transcript");
      }
      return transcript;
    },

    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      if (!embeddingModel) {
        throw new AiProviderError("No embedding model is configured", 503);
      }
      const payload = (await post("/embeddings", {
        model: embeddingModel,
        input: texts,
      })) as {
        data?: Array<{ index?: number; embedding?: number[] }>;
      };
      const rows = [...(payload.data ?? [])].sort(
        (left, right) => (left.index ?? 0) - (right.index ?? 0),
      );
      if (rows.length !== texts.length || rows.some((row) => !row.embedding)) {
        throw new AiProviderError("AI provider returned incomplete embeddings");
      }
      return rows.map((row) => row.embedding as number[]);
    },
  };
};

let provider: AiProvider | null = null;

/** The configured provider, or null when the feature is switched off. */
export const getAiProvider = (): AiProvider | null => {
  if (!isAiConfigured()) return null;
  provider ??= createOpenAiCompatibleProvider();
  return provider;
};
