import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";
import { retrieve, type RetrievedChunk } from "./retrieve";

export type AnswerResult = {
  answer: string;
  sources: RetrievedChunk[];
  found: boolean;
};

// Lịch sử hội thoại (rút gọn) truyền vào để hỏi đáp nhiều lượt.
export type ChatTurn = { role: "user" | "assistant"; content: string };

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

/**
 * Viết lại câu hỏi nối tiếp thành câu ĐỘC LẬP để embed đúng.
 * VD lịch sử hỏi "Blocker của dự án X?" → hỏi tiếp "còn ai lo cái đó?"
 * → rewrite "Ai chịu trách nhiệm xử lý blocker của dự án X?".
 * Nếu không có lịch sử, trả về nguyên câu (bỏ qua LLM để tiết kiệm API).
 */
async function rewriteQuestion(
  question: string,
  history: ChatTurn[],
): Promise<string> {
  if (history.length === 0) return question;
  const convo = history
    .slice(-6)
    .map((t) => `${t.role === "user" ? "Người dùng" : "Trợ lý"}: ${t.content}`)
    .join("\n");
  const prompt = `Dựa vào lịch sử hội thoại, viết lại CÂU HỎI MỚI thành một câu
hỏi ĐỘC LẬP, đầy đủ ngữ cảnh, để có thể tìm kiếm mà không cần đọc lịch sử.
Giữ nguyên ngôn ngữ (tiếng Việt). CHỈ trả về câu hỏi đã viết lại, không thêm gì.
Nếu câu hỏi mới đã đầy đủ ngữ cảnh, trả về y nguyên.

LỊCH SỬ:
${convo}

CÂU HỎI MỚI: ${question}

CÂU HỎI ĐỘC LẬP:`;
  try {
    const res = await generateWithRetry({ model: CHAT_MODEL, contents: prompt });
    const rewritten = (res.text ?? "").trim();
    return rewritten || question;
  } catch {
    return question; // rewrite lỗi → fallback câu gốc, không chặn luồng
  }
}

function buildHistoryBlock(history: ChatTurn[]): string {
  if (history.length === 0) return "";
  const convo = history
    .slice(-6)
    .map((t) => `${t.role === "user" ? "Người dùng" : "Trợ lý"}: ${t.content}`)
    .join("\n");
  return `\nLỊCH SỬ HỘI THOẠI (để hiểu ngữ cảnh câu hỏi):\n${convo}\n`;
}

export async function answer(
  question: string,
  history: ChatTurn[] = [],
): Promise<AnswerResult> {
  // Câu hỏi nối tiếp → viết lại thành câu độc lập để embed/tìm kiếm đúng.
  const searchQuery = await rewriteQuestion(question, history);
  const chunks = await retrieve(searchQuery, 6);

  if (chunks.length === 0) {
    return { answer: NOT_FOUND, sources: [], found: false };
  }

  const context = buildContext(chunks);
  const historyBlock = buildHistoryBlock(history);

  const prompt = `Bạn là trợ lý BỘ NHỚ TỔ CHỨC. Vai trò của bạn: trả lời về NỘI DUNG
tri thức tổ chức (tiến độ dự án, blocker, quyết định, ai phụ trách việc gì...)
dựa trên CÁC NGUỒN cho sẵn. TUYỆT ĐỐI KHÔNG bịa thông tin ngoài nguồn.

QUY TẮC TRẢ LỜI:
1. Nếu các nguồn KHÔNG chứa thông tin trả lời được, trả lời đúng câu:
   "${NOT_FOUND}"
2. Nếu trả lời được, viết ngắn gọn bằng tiếng Việt, và LUÔN trích dẫn nguồn
   dạng [Nguồn N] ngay sau ý dùng nguồn đó.
3. Nếu người đóng góp đã rời tổ chức, nêu rõ điều đó (VD: "theo Alice, đã rời tổ chức").
4. Không thêm thông tin ngoài nguồn.
5. Dùng LỊCH SỬ HỘI THOẠI (nếu có) chỉ để hiểu câu hỏi đang nói về gì; nội dung
   trả lời vẫn phải căn cứ trên CÁC NGUỒN.

QUY TẮC PHẢN BIỆN & HỎI LẠI (rất quan trọng):
6. "[Nguồn N]" chỉ là nhãn trích dẫn TẠM cho riêng MỘT câu trả lời — KHÔNG phải
   một danh mục cố định. Nếu người dùng hỏi tham chiếu theo số nguồn
   (ví dụ: "nguồn 6 ai đóng góp?", "nguồn 2 là gì?"), BẠN KHÔNG BIẾT họ đang
   nói đến nguồn nào. ĐỮNG ĐOÁN. Thay vào đó hãy:
   (a) Nói thật rằng bạn không biết "nguồn N" đó trỏ tới đâu (vì số nguồn
       thay đổi theo từng câu hỏi).
   (b) Giải thích ngắn gọn bạn làm được gì: trả lời về NỘI DUNG tri thức tổ
       chức (tiến độ, blocker, ai phụ trách...).
   (c) HᳮI NGƯỢC LẠI để làm rõ (ví dụ: "Bạn muốn biết về dự án/việc cụ thể
       nào? Hoặc bạn có thể bấm vào biểu tượng nguồn để xem người đóng góp").
   Trong trường hợp này KHÔNG dùng [Nguồn N] và KHÔNG bịa.
7. Nếu câu hỏi MƠ HỒ (thiếu ngữ cảnh, không rõ hỏi về dự án/người nào),
   ĐừNG đoán bừa — hãy HỎI NGƯỢC LẠI một câu ngắn để làm rõ trước khi trả lời.
8. Luôn giữ giọng điệu thành thật, không chắc thì nói không chắc — thà hỏi lại
   còn hơn trả lời sai.
${historyBlock}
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
  if (!found) {
    return { answer: text || NOT_FOUND, sources: [], found: false };
  }

  // Câu trả lời dạng PHẢN BIỆN/HỎI LẠI không trích [Nguồn N] nào → không
  // đính kèm nguồn (đây không phải câu trả lời tri thức).
  const hasCitation = /\[Nguồn\s*\d+\]/i.test(text);
  if (!hasCitation) {
    return { answer: text, sources: [], found: true };
  }

  // Trả về TOÀN BỘ chunks, GIỮ NGUYÊN chỉ số: [Nguồn N] trong câu trả lời
  // map đúng vào sources[N-1]. UI sẽ biến mỗi [Nguồn N] thành pill bấm được.
  return { answer: text, sources: chunks, found: true };
}
