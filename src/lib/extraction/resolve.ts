/**
 * Hậu kiểm entity resolution bằng LUẬT (deterministic) — KHÔNG phó mặc LLM.
 * Đối chiếu raw_name với roster:
 *   - 0 ứng viên khớp  → resolved=false (tên lạ, ngoài danh bạ).
 *   - 1 ứng viên khớp  → resolved=true, gán đúng id đó (kể cả khi LLM đoán sai).
 *   - ≥2 ứng viên khớp → resolved=false + ambiguous=true (trùng tên → hỏi người).
 * Đây là lớp bảo đảm "thà để trống còn hơn gán sai".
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

export type ResolveResult = {
  userId: string | null;
  resolved: boolean;
  ambiguous: boolean; // true khi ≥2 ứng viên khớp
  candidateIds: string[]; // các ứng viên khớp (để Phase 8 gợi ý)
};

/** Đối chiếu 1 raw_name với roster. */
export function resolveName(rawName: string, roster: RosterEntry[]): ResolveResult {
  // Loại đại từ (so khớp GIỮ DẤU): "mình"≠"Minh".
  if (PRONOUNS.has(rawName.trim().toLowerCase())) {
    return { userId: null, resolved: false, ambiguous: false, candidateIds: [] };
  }
  const target = normalizeName(rawName);
  if (!target) {
    return { userId: null, resolved: false, ambiguous: false, candidateIds: [] };
  }

  const matches: string[] = [];
  for (const e of roster) {
    const forms = candidateForms(e);
    if (forms.has(target)) matches.push(e.id);
  }

  if (matches.length === 1) {
    return { userId: matches[0], resolved: true, ambiguous: false, candidateIds: matches };
  }
  if (matches.length >= 2) {
    return { userId: null, resolved: false, ambiguous: true, candidateIds: matches };
  }
  return { userId: null, resolved: false, ambiguous: false, candidateIds: [] };
}
