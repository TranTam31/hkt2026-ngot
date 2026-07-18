import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";
import { retrieve, type RetrievedChunk } from "./retrieve";

export type AnswerResult = {
  answer: string;
  sources: RetrievedChunk[];
  found: boolean;
};

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function buildContext(chunks: RetrievedChunk[]): string {
  return chunks
    .map((c, i) => {
      const author = c.authorName
        ? c.authorActive === false
          ? `${c.authorName} (đã rời tổ chức)`
          : c.authorName
        : "không rõ";
      const attrs = Object.keys(c.attributes).length
        ? `\n  Chi tiết: ${JSON.stringify(c.attributes)}`
        : "";
      return `[Nguồn ${i + 1}] (id=${c.id})
  Loại: ${c.type}
  Tiêu đề: ${c.title}
  Nội dung: ${c.body || c.sourceText}${attrs}
  Người đóng góp: ${author}
  Ngày: ${fmtDate(c.createdAt)}
  Trích gốc: "${c.sourceText}"`;
    })
    .join("\n\n");
}

const NOT_FOUND = "Không tìm thấy thông tin trong bộ nhớ tổ chức.";

export async function answer(question: string): Promise<AnswerResult> {
  const chunks = await retrieve(question, 6);

  if (chunks.length === 0) {
    return { answer: NOT_FOUND, sources: [], found: false };
  }

  const context = buildContext(chunks);

  const prompt = `Bạn là trợ lý bộ nhớ tổ chức. Trả lời câu hỏi CHỈ dựa trên các
nguồn dưới đây. TUYỆT ĐỐI KHÔNG bịa thông tin không có trong nguồn.

QUY TẮC:
1. Nếu các nguồn KHÔNG chứa thông tin trả lời được, trả lời đúng câu:
   "${NOT_FOUND}"
2. Nếu trả lời được, viết ngắn gọn bằng tiếng Việt, và LUÔN trích dẫn nguồn
   dạng [Nguồn N] ngay sau ý dùng nguồn đó.
3. Nếu người đóng góp đã rời tổ chức, nêu rõ điều đó (VD: "theo Alice, đã rời tổ chức").
4. Không thêm thông tin ngoài nguồn.

CÁC NGUỒN:
${context}

CÂU HỎI: ${question}

TRẢ LỜI:`;

  const result = await generateWithRetry({
    model: CHAT_MODEL,
    contents: prompt,
  });
  const text = (result.text ?? "").trim();

  const found = !text.includes(NOT_FOUND) && text.length > 0;
  return {
    answer: text || NOT_FOUND,
    sources: found ? chunks : [],
    found,
  };
}
