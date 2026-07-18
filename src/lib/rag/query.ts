export type RetrievalMode = "current" | "history";

const HISTORY_HINT =
  /(lịch sử|trước đây|ban đầu|phiên bản|đã thay đổi|đổi từ|thay thế|vì sao đổi|diễn tiến|qua các bản)/i;

const LEXICAL_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "bị",
  "bởi",
  "các",
  "cho",
  "có",
  "của",
  "đã",
  "đang",
  "đến",
  "được",
  "for",
  "gì",
  "how",
  "in",
  "is",
  "không",
  "là",
  "một",
  "nào",
  "như",
  "những",
  "of",
  "or",
  "sao",
  "sẽ",
  "tại",
  "the",
  "theo",
  "thế",
  "to",
  "trong",
  "từ",
  "và",
  "về",
  "vì",
  "với",
  "what",
  "why",
]);

export function inferRetrievalMode(question: string): RetrievalMode {
  return HISTORY_HINT.test(question) ? "history" : "current";
}

/**
 * Tạo tsquery OR an toàn từ những từ mang nội dung. Giá trị này luôn được truyền
 * vào Postgres dưới dạng bind parameter; không bao giờ nối trực tiếp vào SQL.
 */
export function buildLexicalTsQuery(question: string): string | null {
  const tokens = question
    .normalize("NFC")
    .toLocaleLowerCase("vi")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(
      (token) => token.length >= 2 && !LEXICAL_STOP_WORDS.has(token),
    );

  const unique = [...new Set(tokens)].slice(0, 16);
  return unique.length > 0 ? unique.join(" | ") : null;
}
