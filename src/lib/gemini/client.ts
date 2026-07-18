import { GoogleGenAI } from "@google/genai";
import type {
  GenerateContentParameters,
  GenerateContentResponse,
} from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error(
    "GEMINI_API_KEY is not set. Add it to .env.local (see .env.example).",
  );
}

export const ai = new GoogleGenAI({ apiKey });

// Model dùng cho extraction + RAG.
// gemini-3.1-flash-lite: hạn ngạch free tier (RPD) cao hơn nhiều so với 2.5-flash → an toàn cho demo.
export const CHAT_MODEL = "gemini-3.1-flash-lite";

// Model embeddings — 768 chiều (khớp cột vector(768) trong schema).
export const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIM = 768;

// ── Retry khi dính 429 (RESOURCE_EXHAUSTED) ──
const MAX_RETRIES = 2;
const DEFAULT_DELAY_MS = 8000;
const MAX_DELAY_MS = 40000;

function parseRetryDelayMs(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : String(err);
  // Gemini trả "Please retry in 32.5s" hoặc field retryDelay: "32s".
  const m = msg.match(/retry(?:Delay)?["\s:]*in?\s*"?(\d+(?:\.\d+)?)s/i)
    ?? msg.match(/"?retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/i);
  if (m) return Math.min(Math.ceil(parseFloat(m[1]) * 1000) + 500, MAX_DELAY_MS);
  return null;
}

function isRateLimit(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate/i.test(msg);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Gọi generateContent với retry tự động khi 429.
 * Đọc retryDelay Gemini gợi ý; nếu không có thì dùng default.
 */
export async function generateWithRetry(
  params: GenerateContentParameters,
): Promise<GenerateContentResponse> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      if (!isRateLimit(err) || attempt === MAX_RETRIES) break;
      const delay = parseRetryDelayMs(err) ?? DEFAULT_DELAY_MS;
      await sleep(delay);
    }
  }
  throw lastErr;
}

/**
 * Như generateWithRetry nhưng TRẢ VỀ STREAM token dần. Retry 429 chỉ áp dụng cho
 * bước MỞ stream (trước khi token đầu tiên về); một khi đã stream thì không
 * retry giữa chừng. Trả về async iterator của các chunk.
 */
export async function generateStreamWithRetry(
  params: GenerateContentParameters,
): Promise<AsyncGenerator<GenerateContentResponse>> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await ai.models.generateContentStream(params);
    } catch (err) {
      lastErr = err;
      if (!isRateLimit(err) || attempt === MAX_RETRIES) break;
      const delay = parseRetryDelayMs(err) ?? DEFAULT_DELAY_MS;
      await sleep(delay);
    }
  }
  throw lastErr;
}
