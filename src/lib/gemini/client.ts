import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error(
    "GEMINI_API_KEY is not set. Add it to .env.local (see .env.example).",
  );
}

export const ai = new GoogleGenAI({ apiKey });

// Model dùng cho extraction + RAG (theo AGENTS.md §9).
export const CHAT_MODEL = "gemini-2.5-flash";

// Model embeddings — 768 chiều (khớp cột vector(768) trong schema).
export const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIM = 768;
