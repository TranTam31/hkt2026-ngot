import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";
import { retrieve, type RetrievedChunk } from "./retrieve";
import { isCanonicalKnowledge } from "@/lib/knowledge/metadata";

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
      const contextAttributes = Object.fromEntries(
        Object.entries(c.attributes).filter(
          ([key]) => key !== "curation_approval_id" && key !== "verified_by",
        ),
      );
      const attrs = Object.keys(contextAttributes).length
        ? `\n  Chi tiết: ${JSON.stringify(contextAttributes)}`
        : "";
      const truthStatus =
        typeof c.attributes.truth_status === "string"
          ? c.attributes.truth_status
          : "không gắn nhãn";
      const sourceLink = c.sourceLink ? `\n  Tài liệu gốc: ${c.sourceLink}` : "";
      const canonical = isCanonicalKnowledge(c.attributes);
      const authority = canonical
        ? "TRI THỨC CHUẨN — chuyên gia đã xác nhận, đang có hiệu lực"
        : "Nguồn ghi nhận thông thường";
      const effectiveDate =
        typeof c.attributes.effective_date === "string"
          ? `\n  Hiệu lực từ: ${c.attributes.effective_date}`
          : "";
      return `[Nguồn ${i + 1}] (id=${c.id})
  Loại: ${c.type}
  Thẩm quyền: ${authority}
  Độ xác thực: ${truthStatus}
  Tiêu đề: ${c.title}
  Nội dung: ${c.body || c.sourceText}${attrs}
  Người đóng góp: ${author}
  Ngày: ${fmtDate(c.createdAt)}
  Trích gốc: "${c.sourceText}"${effectiveDate}${sourceLink}`;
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
4. Nguồn có độ xác thực "synthetic" là KỊCH BẢN TEST, không phải sự thật công
   khai về tổ chức. Khi dùng nguồn này, phải nói rõ "theo kịch bản demo".
5. Nguồn "hybrid" là quy trình đề xuất. Không mô tả nó như chính sách đã được
   AI for Vietnam chính thức phê duyệt.
6. Nếu câu hỏi hỏi về sự thật công khai, ưu tiên nguồn "factual" và không dùng
   nguồn synthetic để lấp chỗ trống.
7. Với câu hỏi về chính sách, quy trình, định nghĩa hoặc hướng dẫn HIỆN HÀNH:
   nếu nguồn mâu thuẫn, ưu tiên nguồn có nhãn "TRI THỨC CHUẨN". Nêu rõ đây là
   nội dung chuyên gia đã xác nhận và vẫn phải trích dẫn nguồn đó.
8. Với câu hỏi về lịch sử/sự kiện tại một thời điểm, dùng nguồn đúng thời điểm;
   không dùng policy hiện hành để viết lại điều đã xảy ra trong quá khứ.
9. Không thêm thông tin ngoài nguồn.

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
