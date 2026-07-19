/**
 * Ngữ cảnh "ép buộc" cho RAG — bù lại chỗ vector search (top-k theo độ giống
 * ngữ nghĩa) không đảm bảo đúng/đủ cho 2 loại câu hỏi quan trọng khi demo
 * theo vai trò PM/Vol:
 *
 * 1. Câu hỏi về TIẾN ĐỘ DỰ ÁN TỔNG THỂ (deadline/milestone/tiến độ tới đâu):
 *    cần liệt kê/đếm/so sánh thứ tự ĐẦY ĐỦ các milestone — không thể phó mặc
 *    "may rủi" của top-6 gần nhất về ngữ nghĩa.
 * 2. Câu hỏi CÁ NHÂN HOÁ ("tôi đang có task nào", "bạn A xong task chưa"):
 *    RAG thuần semantic không biết "tôi"/"bạn A" là user_id nào trong DB.
 *    Ta tận dụng lại getItemsForUser() (đã có sẵn cho dashboard "Của tôi")
 *    để lấy đúng các item mà người đó là owner/mentioned/raised_by.
 *
 * Nguyên tắc: đây là RULE thuần (không tốn thêm lượt gọi LLM), chỉ đọc DB có
 * cấu trúc — đúng tinh thần "DB có cấu trúc là nguồn chân lý" của hệ thống.
 */
import type { CurrentUser } from "@/lib/auth/session";
import { getAllRosterEntries, getItemsByType, getItemsForUser, type MyItemRow } from "@/lib/db/queries";
import { findRosterMentions } from "@/lib/extraction/resolve";
import type { RetrievedChunk } from "./retrieve";

const SELF_REF_RE =
  /\b(tôi|toi|mình|minh đang|của tôi|của mình|của em|em đang có|em có (?:những|mấy)|task của tôi|việc của tôi)\b/i;

const MILESTONE_RE =
  /\bmilestone|mốc|deadline|hạn chót|giai đoạn|tiến độ (dự án|chung|tổng)|dự án.*(tới đâu|đến đâu)|còn (bao lâu|mấy ngày)|xong chưa\b/i;

function relationLabel(rel: string): string {
  if (rel === "owner") return "phụ trách (owner)";
  if (rel === "raised_by") return "người nêu ra";
  return "được nhắc tới";
}

function myItemToChunk(row: MyItemRow, tag: string): RetrievedChunk {
  const relations = row.myRelations.map(relationLabel).join(", ");
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    sourceText: row.sourceText,
    attributes: { ...row.attributes, _vai_tro: relations },
    createdAt: row.createdAt,
    authorName: row.authorName,
    authorActive: row.authorActive,
    distance: 0,
    tag,
  };
}

function milestoneItemToChunk(row: {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  attributes: Record<string, unknown>;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
}): RetrievedChunk {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    sourceText: row.sourceText,
    attributes: row.attributes,
    createdAt: row.createdAt,
    authorName: row.authorName,
    authorActive: row.authorActive,
    distance: 0,
    tag: "📅 Milestone dự án (toàn bộ, không lọc theo độ liên quan)",
  };
}

/**
 * Gom các chunk "ép buộc" liên quan tới câu hỏi, dựa trên rule đọc thẳng DB.
 * Không phụ thuộc / không thay thế semantic search — chỉ BỔ SUNG để đảm bảo
 * đủ + đúng cho 2 nhóm câu hỏi ở trên. Trả về mảng rỗng nếu câu hỏi không
 * khớp rule nào (mọi câu hỏi khác vẫn chạy thuần semantic như cũ).
 */
export async function gatherForcedContext(
  question: string,
  currentUser: CurrentUser | null,
): Promise<RetrievedChunk[]> {
  const chunks: RetrievedChunk[] = [];
  const seen = new Set<string>();
  const push = (c: RetrievedChunk) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    chunks.push(c);
  };

  // ── 1) Tự nhắc tới bản thân ("tôi có task nào") ──
  if (currentUser && SELF_REF_RE.test(question)) {
    const mine = await getItemsForUser(currentUser.id);
    for (const row of mine) {
      push(myItemToChunk(row, `🎯 Việc/tri thức liên quan tới BẠN (${currentUser.name})`));
    }
  }

  // ── 2) Nhắc tên người khác trong roster ("bạn A xong task chưa") ──
  const roster = await getAllRosterEntries();
  const mentioned = findRosterMentions(question, roster).filter(
    (m) => m.id !== currentUser?.id,
  );
  for (const person of mentioned) {
    const items = await getItemsForUser(person.id);
    const activeNote = person.active === false ? " — đã rời tổ chức" : "";
    for (const row of items) {
      push(myItemToChunk(row, `👤 Việc/tri thức liên quan tới ${person.name}${activeNote}`));
    }
  }

  // ── 3) Câu hỏi tiến độ/milestone dự án — lấy TOÀN BỘ, không cắt top-k ──
  if (MILESTONE_RE.test(question)) {
    const milestones = await getItemsByType("milestone", 50);
    for (const row of milestones) push(milestoneItemToChunk(row));
  }

  return chunks;
}
