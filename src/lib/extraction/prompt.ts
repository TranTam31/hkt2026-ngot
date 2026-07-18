import { Type, type Schema } from "@google/genai";

// Một dòng roster để nhúng vào prompt cho entity resolution.
export type RosterEntry = {
  id: string;
  name: string;
  aliases: string[];
  team?: string | null;
};

export type ExtractionSourceKind = "capture" | "expert_curated";

export function buildRoster(entries: RosterEntry[]): string {
  if (entries.length === 0) return "(danh bạ trống)";
  return entries
    .map((e) => {
      const aliases = e.aliases.length ? ` | biệt danh: ${e.aliases.join(", ")}` : "";
      const team = e.team ? ` | team: ${e.team}` : "";
      return `- id=${e.id}, tên: ${e.name}${aliases}${team}`;
    })
    .join("\n");
}

export function buildExtractionPrompt(
  rawText: string,
  roster: string,
  sourceKind: ExtractionSourceKind = "capture",
): string {
  const sourceGuidance =
    sourceKind === "expert_curated"
      ? `NGUỒN ĐẦU VÀO LÀ TÀI LIỆU TRI THỨC ĐÃ ĐƯỢC CHUYÊN GIA DUYỆT.
- Ưu tiên type policy (chính sách/ràng buộc), procedure (các bước thực hiện),
  guideline (hướng dẫn/khuyến nghị), definition (định nghĩa), reference (thông
  tin tham chiếu bền vững). Vẫn dùng decision/risk/... nếu tài liệu thực sự ghi
  một quyết định hoặc sự kiện thuộc loại đó.
- Câu nêu ví dụ, giả định, tình huống minh hoạ KHÔNG phải blocker/status/action
  đang xảy ra. Hãy giữ nó trong body/attributes của policy hoặc procedure liên quan.
- Bóc các quy tắc/định nghĩa có thể truy hồi độc lập, nhưng không băm vụn từng câu
  nếu chúng cần nhau để giữ đúng nghĩa. Không làm thay đổi tính chuẩn tắc của nguồn.`
      : `NGUỒN ĐẦU VÀO LÀ CHAT/NOTES/MEETING CÓ THỂ LỘN XỘN.
Chỉ giữ thông tin nghiệp vụ bền vững; loại bỏ hội thoại xã giao và nhiễu.`;

  return `Bạn là engine trích xuất TRI THỨC NGHIỆP VỤ của một tổ chức. Nhiệm vụ:
đọc nguồn đầu vào và bóc ra những mẩu thông tin CÓ GIÁ TRỊ LÂU DÀI cho tổ chức,
dưới dạng CÓ CẤU TRÚC.

${sourceGuidance}

DANH BẠ THÀNH VIÊN (dùng để nhận diện người):
${roster}

─── TIÊU CHÍ ĐÁNG LƯU (bắt buộc) ───
Chỉ tạo item khi thông tin thoả ÍT NHẤT MỘT trong số sau:
- Ảnh hưởng đến công việc/sản phẩm/quyết định của tổ chức.
- Là tri thức mà 6 tháng sau ai đó quay lại vẫn cần biết ("vì sao làm thế", "ai biết về X").
- Là cam kết, rủi ro, trở ngại, hoặc thay đổi trạng thái thực sự.
Nếu chỉ là trò chuyện xã giao / cảm xúc / khen ngợi / nói đùa → KHÔNG tạo item.

─── LOẠI NHIỄU (tuyệt đối bỏ qua) ───
chào hỏi ("hi", "chào team"), xác nhận suông ("ok", "được", "👍", "thanks",
"cảm ơn"), đùa giỡn/emoji, chuyện phiếm ngoài công việc (ăn trưa, thời tiết),
câu hỏi đã được trả lời ngay sau đó (gộp thành 1 tri thức, không tách câu hỏi riêng),
lặp lại ý người khác vừa nói.

─── ĐỊ NHẦN LOẠI (type) ───
- decision: một lựa chọn đã được chốt ("chốt dùng X", "quyết định Y"). Bắt buộc
  có tính "đã quyết", không phải đang bàn.
- blocker: việc KHÔNG THỂ tiến cho tới khi được gỡ ("kẹt", "chờ", "không làm tiếp được").
- risk: có thể chậm/hỏng nhưng VẪN tiến được ("cẩn thận", "có thể gặp vấn đề").
- status: cập nhật tiến độ thực tế ("đã xong X", "đang làm Y, dự kiến thứ 6").
- action_item: việc ai đó CAM KẾT sẽ làm ("mình sẽ", "B lo phần...").
- duplication: hai bên làm TRÙNG, phí công (KHÔNG phải blocker).
- question: câu hỏi/khoảng trống kiến thức CHƯA được giải đáp (nếu còn treo).
- policy: quy tắc/ràng buộc chính thức. procedure: quy trình/các bước thực hiện.
- guideline: hướng dẫn hoặc khuyến nghị. definition: định nghĩa chuẩn.
- reference: thông tin tham chiếu bền vững không thuộc các loại trên.
Nếu không loại nào hợp, tự đặt type snake_case mô tả ngắn.

─── QUY TẮC NỘI DUNG ───
1. "title": ngắn gọn, khách quan (không cảm thán).
2. "body": tóm tắt đầy đủ ý chính, TRUNG THÀNH với text gốc. TUYỆT ĐỐI
   KHÔNG thêm thông tin không có trong text (không bịa số liệu, lý do, tên).
3. "attributes": field riêng theo type. Gợi ý:
   - blocker: {blocked_thing, cause, cause_type (dependency|resource|decision|people),
     severity (low|medium|high), resolved (true/false)}.
   - decision: {reason, alternatives}.
   - risk: {impact, likelihood}. status: {progress, eta}.
   Chỉ điền field NẾU có căn cứ trong text; thiếu thì bỏ field đó (không bịa).
4. "people": người liên quan. Với mỗi người:
   - KHỚP danh bạ (tên hoặc biệt danh) → user_id = id đó, resolved = true.
   - KHÔNG chắc / không khớp → user_id = null, resolved = false.
   - LUÔN giữ raw_name = tên gốc trong text. KHÔNG đoán bừa danh tính.
   - relation: owner (người chịu trách nhiệm) | raised_by (người nêu ra) | mentioned.
5. "source_span": TRÍCH NGUYÊN VĂN đoạn text gốc tương ứng (để truy nguồn).
6. Nếu không có tri thức nào đáng bóc, trả về {"items": []} — Đừng cố tạo item cho đủ số.

VĂN BẢN CẦN TRÍCH XUẤT:
"""
${rawText}
"""`;
}

// JSON schema cho Gemini structured output (responseSchema).
export const extractionResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING },
          title: { type: Type.STRING },
          body: { type: Type.STRING },
          // attributes: JSON string vì Gemini schema không hỗ trợ object tự do.
          attributes_json: { type: Type.STRING },
          people: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                user_id: { type: Type.STRING, nullable: true },
                raw_name: { type: Type.STRING },
                relation: {
                  type: Type.STRING,
                  format: "enum",
                  enum: ["owner", "mentioned", "raised_by"],
                },
                resolved: { type: Type.BOOLEAN },
              },
              required: ["user_id", "raw_name", "relation", "resolved"],
            },
          },
          source_span: { type: Type.STRING },
        },
        required: ["type", "title", "body", "attributes_json", "people", "source_span"],
      },
    },
  },
  required: ["items"],
};
