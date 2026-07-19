/**
 * Khớp tên bằng LUẬT (deterministic) — KHÔNG phó mặc LLM.
 * Giả định: mỗi người trong tổ chức có định danh DUY NHẤT, không trùng tên.
 * Đối chiếu raw_name với roster:
 *   - Khớp 1 người  → trả userId (kể cả khi LLM đoán sai).
 *   - Không khớp    → null (tên lạ/đại từ → giữ nguyên raw_name, không gán user).
 */
import type { RosterEntry } from "./prompt";

const PREFIXES = [
  "anh", "chi", "chị", "em", "ban", "bạn", "co", "cô", "chu", "chú",
  "bac", "bác", "ong", "ông", "ba", "bà", "thay", "thầy",
];

// Đại từ (GIỮ DẤU để phân biệt "mình" vs tên "Minh"). Nếu raw_name là đại từ
// → không coi là tên, trả không khớp (LLM đã gán relation cho tác giả rồi).
const PRONOUNS = new Set([
  "mình", "em", "anh", "chị", "tôi", "tớ", "tao", "ta", "nó", "họ", "chúng",
]);

/** Bỏ dấu tiếng Việt + lowercase. */
function stripAccents(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

/** Chuẩn hóa tên để so khớp: bỏ tiền tố xưng hô + dấu + khoảng trắng thừa. */
function normalizeName(raw: string): string {
  let s = raw.trim();
  // Bỏ tiền tố xưng hô ở đầu (lặp: "anh bạn Minh").
  let changed = true;
  while (changed) {
    changed = false;
    const low = stripAccents(s);
    for (const p of PREFIXES) {
      const pfx = stripAccents(p) + " ";
      if (low.startsWith(pfx)) {
        s = s.slice(pfx.length).trim();
        changed = true;
        break;
      }
    }
  }
  return stripAccents(s).replace(/\s+/g, " ").trim();
}

/** Tất cả biến thể chuẩn hóa của 1 user (tên + alias). */
function candidateForms(e: RosterEntry): Set<string> {
  const forms = new Set<string>();
  const add = (x: string) => {
    const n = normalizeName(x);
    if (n) forms.add(n);
    // Thêm cả "từ cuối" (tên riêng): "minh pham" → "minh".
    const parts = n.split(" ");
    if (parts.length > 1) forms.add(parts[parts.length - 1]);
  };
  add(e.name);
  for (const a of e.aliases) add(a);
  return forms;
}

/** Khớp 1 raw_name với roster → userId hoặc null. */
export function matchName(rawName: string, roster: RosterEntry[]): string | null {
  // Loại đại từ (so khớp GIỮ DẤU): "mình"≠"Minh".
  if (PRONOUNS.has(rawName.trim().toLowerCase())) return null;
  const target = normalizeName(rawName);
  if (!target) return null;

  for (const e of roster) {
    if (candidateForms(e).has(target)) return e.id;
  }
  return null;
}

/**
 * Quét MỘT CÂU HỎI TỰ DO (không phải 1 tên đơn lẻ) để tìm những thành viên
 * roster được nhắc tới — dùng cho RAG cá nhân hoá (VD: "bạn Lan xong task chưa?").
 * Chỉ khớp theo TỪ TRỌN VẸN (word boundary) sau khi bỏ dấu, tránh khớp nhầm
 * vào một phần của từ khác.
 */
export function findRosterMentions<T extends RosterEntry>(
  text: string,
  roster: T[],
): T[] {
  const normalizedText = ` ${stripAccents(text)} `;
  const hits: T[] = [];
  for (const e of roster) {
    const forms = [...candidateForms(e)].filter((f) => f.length >= 2);
    const found = forms.some((f) => normalizedText.includes(` ${f} `));
    if (found) hits.push(e);
  }
  return hits;
}
