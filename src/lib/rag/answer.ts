import {
  CHAT_MODEL,
  generateWithRetry,
  generateStreamWithRetry,
} from "@/lib/gemini/client";
import { retrieve, type RetrievedChunk } from "./retrieve";
import { gatherForcedContext } from "./personalize";
import type { CurrentUser } from "@/lib/auth/session";

export type AnswerResult = {
  answer: string;
  sources: RetrievedChunk[];
  found: boolean;
};

/**
 * Gộp chunk semantic (top-k, có distance) với chunk ÉP BUỘC theo rule
 * (personalize.ts — đọc thẳng DB, không phụ thuộc độ giống ngữ nghĩa).
 * Ưu tiên giữ bản semantic nếu trùng id (đã có distance), chỉ thêm tag.
 * Chunk ép buộc đứng TRƯỚC để LLM ưu tiên đọc (đây là ngữ cảnh chắc chắn đúng).
 */
function mergeChunks(
  forced: RetrievedChunk[],
  semantic: RetrievedChunk[],
): RetrievedChunk[] {
  const byId = new Map<string, RetrievedChunk>();
  for (const c of forced) byId.set(c.id, c);
  for (const c of semantic) {
    const existing = byId.get(c.id);
    if (existing) {
      byId.set(c.id, { ...c, tag: existing.tag });
    } else {
      byId.set(c.id, c);
    }
  }
  // Giữ thứ tự: forced trước (theo id gốc), rồi semantic còn lại.
  const forcedIds = new Set(forced.map((c) => c.id));
  const ordered = [
    ...forced.map((c) => byId.get(c.id)!),
    ...semantic.filter((c) => !forcedIds.has(c.id)),
  ];
  return ordered;
}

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
      const tagLine = c.tag ? `\n  ⚡ ${c.tag}` : "";
      return `[Nguồn ${i + 1}] (id=${c.id})${tagLine}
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
  // CHỈ dùng các lượt NGƯỜI DÙNG làm ngữ cảnh viết lại. Câu trả lời cũ của trợ
  // lý CỐ TÌNH bị loại: nếu ngày 1 trợ lý bảo "không tìm thấy", ta không muốn câu
  // đó làm lệch/thu hẹp query khi ngày 2 hỏi lại (lúc data đã được thêm vào kho).
  const userTurns = history.filter((t) => t.role === "user").slice(-5);
  if (userTurns.length === 0) return question;
  const convo = userTurns.map((t) => `- ${t.content}`).join("\n");
  const prompt = `Nhiệm vụ: viết lại CÂU HỎI MỚI thành một câu truy vấn tìm kiếm
ĐỘC LẬP, đầy đủ ngữ cảnh (thay đại từ / từ chỉ định bằng chủ đề, tên riêng cụ thể).
Giữ nguyên ngôn ngữ (tiếng Việt). CHỈ trả về câu đã viết lại, không thêm gì.

RÀNG BUỘC QUAN TRỌNG:
- CHỈ dùng danh sách câu hỏi trước để lấy CHỦ ĐỀ đang nói tới. TUYỆT ĐỐI KHÔNG
  giả định kết quả/câu trả lời trước đó (đừng thêm "không tìm thấy", đừng thu hẹp
  phạm vi dựa trên việc trước đây đã trả lời được hay chưa).
- Nếu CÂU HỎI MỚI đã đủ ngữ cảnh, trả về y nguyên.

CÁC CÂU HỎI TRƯỚC (chỉ để hiểu chủ đề):
${convo}

CÂU HỎI MỚI: ${question}

CÂU TRUY VẤN ĐỘC LẬP:`;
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
    .map((t) => {
      if (t.role === "user") return `Người dùng: ${t.content}`;
      // Câu trả lời cũ dạng "không tìm thấy" bị thay bằng ghi chú trung tính — không
      // tái bơm khẳng định lỗi thời (kho có thể đã có data mới cho lần hỏi này).
      if (t.content.includes(NOT_FOUND)) {
        return `Trợ lý: (lần trước chưa có dữ liệu để trả lời — hãy đánh giá lại theo CÁC NGUỒN hiện tại)`;
      }
      return `Trợ lý: ${t.content}`;
    })
    .join("\n");
  return `\nLỊCH SỬ HỘI THOẠI (chỉ để hiểu ngữ cảnh câu hỏi, KHÔNG phải nguồn sự thật):\n${convo}\n`;
}

function buildAnswerPrompt(
  question: string,
  chunks: RetrievedChunk[],
  history: ChatTurn[],
  currentUser: CurrentUser | null,
): string {
  const context = buildContext(chunks);
  const historyBlock = buildHistoryBlock(history);
  const whoAmI = currentUser
    ? `
NGƯỜI ĐANG HỎI: ${currentUser.name}${currentUser.role ? ` (${currentUser.role})` : ""}${currentUser.teamName ? `, team ${currentUser.teamName}` : ""}. Nếu câu hỏi dùng "tôi"/"mình"/"em", hiểu là đang hỏi về chính người này.
`
    : "";

  return `Bạn là trợ lý BỘ NHỚ TỔ CHỨC. Vai trò của bạn: trả lời về NỘI DUNG
tri thức tổ chức (tiến độ dự án, blocker, quyết định, ai phụ trách việc gì...)
dựa trên CÁC NGUỒN cho sẵn. TUYỆT ĐỐI KHÔNG bịa thông tin ngoài nguồn.
${whoAmI}
QUY TẮC TRẢ LỜI:
1. Nếu các nguồn KHÔNG chứa thông tin trả lời được, trả lời đúng câu:
   "${NOT_FOUND}"
2. Nếu trả lời được, viết ngắn gọn bằng tiếng Việt, và LUÔN trích dẫn nguồn
   dạng [Nguồn N] ngay sau ý dùng nguồn đó.
3. Nếu người đóng góp đã rời tổ chức, nêu rõ điều đó (VD: "theo Alice, đã rời tổ chức").
4. Không thêm thông tin ngoài nguồn.
5. Dùng LỊCH SỬ HỘI THOẠI (nếu có) CHỈ để hiểu câu hỏi đang nói về gì; nội dung
   trả lời vẫn phải căn cứ trên CÁC NGUỒN.

QUY TẮC NGUỒN LÀ SỰ THẬT HIỆN TẠI (rất quan trọng — kho tri thức được cập nhật liên tục):
5a. CÁC NGUỒN bên dưới là trạng thái MỚI NHẤT của kho, vừa được tra cứu cho chính
    câu hỏi này. Chúng luôn đúng hơn bất kỳ câu trả lời nào trong LỊCH SỬ.
5b. Nếu trước đây (trong lịch sử) bạn đã trả lời "không tìm thấy" hoặc trả lời
    khác, NHƯNG bây giờ CÁC NGUỒN đã có thông tin → HÃY TRẢ LỜI THEO NGUỒN MỚI.
    Kho tri thức có thể đã được bổ sung dữ liệu giữa hai lần hỏi. Có thể nói ngắn
    rằng thông tin đã được cập nhật (VD: "Cập nhật mới: ...").
5c. TUYỆT ĐỐI không lặp lại "không tìm thấy" chỉ vì lịch sử từng nói vậy, khi CÁC
    NGUỒN hiện tại thực sự trả lời được câu hỏi.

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
}

/**
 * Quyết định sources đính kèm từ text đã sinh (dùng chung cho cả stream & non-stream).
 * - Text rỗng / "không tìm thấy" → found=false, không nguồn.
 * - Không có [Nguồn N] (câu hỏi lại/phản biện) → found=true nhưng không nguồn.
 * - Có trích dẫn → đính toàn bộ chunks (giữ nguyên chỉ số cho pill).
 */
function resolveSources(
  text: string,
  chunks: RetrievedChunk[],
): AnswerResult {
  const trimmed = text.trim();
  const found = !trimmed.includes(NOT_FOUND) && trimmed.length > 0;
  if (!found) return { answer: trimmed || NOT_FOUND, sources: [], found: false };
  const hasCitation = /\[Nguồn\s*\d+\]/i.test(trimmed);
  if (!hasCitation) return { answer: trimmed, sources: [], found: true };
  return { answer: trimmed, sources: chunks, found: true };
}

export async function answer(
  question: string,
  history: ChatTurn[] = [],
  currentUser: CurrentUser | null = null,
): Promise<AnswerResult> {
  // Câu hỏi nối tiếp → viết lại thành câu độc lập để embed/tìm kiếm đúng.
  const searchQuery = await rewriteQuestion(question, history);
  const [forced, semantic] = await Promise.all([
    gatherForcedContext(question, currentUser),
    retrieve(searchQuery, 6),
  ]);
  const chunks = mergeChunks(forced, semantic);
  if (chunks.length === 0) {
    return { answer: NOT_FOUND, sources: [], found: false };
  }
  const prompt = buildAnswerPrompt(question, chunks, history, currentUser);
  const result = await generateWithRetry({ model: CHAT_MODEL, contents: prompt });
  return resolveSources(result.text ?? "", chunks);
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; result: AnswerResult };

/**
 * Phiên bản STREAM của answer: yield từng đoạn text, kết thúc bằng sự kiện "done"
 * chứa AnswerResult đầy đủ (để route lưu DB + client gắn sources).
 */
export async function* answerStream(
  question: string,
  history: ChatTurn[] = [],
  currentUser: CurrentUser | null = null,
): AsyncGenerator<StreamEvent> {
  const searchQuery = await rewriteQuestion(question, history);
  const [forced, semantic] = await Promise.all([
    gatherForcedContext(question, currentUser),
    retrieve(searchQuery, 6),
  ]);
  const chunks = mergeChunks(forced, semantic);
  if (chunks.length === 0) {
    yield { type: "delta", text: NOT_FOUND };
    yield { type: "done", result: { answer: NOT_FOUND, sources: [], found: false } };
    return;
  }
  const prompt = buildAnswerPrompt(question, chunks, history, currentUser);
  const stream = await generateStreamWithRetry({ model: CHAT_MODEL, contents: prompt });

  let full = "";
  for await (const chunk of stream) {
    const piece = chunk.text ?? "";
    if (piece) {
      full += piece;
      yield { type: "delta", text: piece };
    }
  }
  yield { type: "done", result: resolveSources(full, chunks) };
}
