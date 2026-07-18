/**
 * Định danh: khớp người trong nguồn ngoài (Gmail...) ↔ user hệ thống.
 *
 * Chiến lược 3 tầng, dừng ở tầng chắc chắn nhất:
 *   1. Email cứng   — users.email == authorHandle (email người gửi).
 *                     Đây là manh mối MẠNH sau khi user connect Gmail.
 *   2. Alias/tên    — authorDisplay khớp users.name hoặc users.aliases.
 *                     Cần cho "giao việc mồm" trong nhóm: người ta NHẮC TÊN
 *                     chứ không dùng địa chỉ email ("A làm việc này giúp chị").
 *   3. Không chắc   — trả null + lý do → con người duyệt (không đoán liều).
 *
 * Lưu ý: người đã rời tổ chức (active=false) VẪN được match, để tri thức cũ
 * quy đúng về họ (vd Minh Phạm).
 */

export type RosterPerson = {
  id: string;
  name: string;
  email: string | null;
  aliases: string[];
  active: boolean;
};

export type ResolveResult = {
  userId: string | null;
  /** Cách khớp được: dùng để hiển thị độ tin cậy khi duyệt. */
  method: "email" | "alias" | "name" | "unresolved";
  /** Tên/handle thô luôn được giữ lại kể cả khi không map được. */
  rawHandle: string;
};

function norm(s: string): string {
  return s.trim().toLowerCase();
}

/** Bỏ dấu tiếng Việt để so tên khoan dung hơn (Sơn ~ Son). */
function stripDiacritics(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function nameKey(s: string): string {
  return stripDiacritics(norm(s));
}

/**
 * Khớp một người (theo email + tên hiển thị) với roster.
 * @param email   authorHandle (địa chỉ email) — có thể null.
 * @param display authorDisplay (tên hiển thị)  — có thể null.
 */
export function resolvePerson(
  email: string | null,
  display: string | null,
  roster: RosterPerson[],
): ResolveResult {
  const rawHandle = email ?? display ?? "(không rõ)";

  // Tầng 1 — email cứng.
  if (email) {
    const e = norm(email);
    const byEmail = roster.find((p) => p.email && norm(p.email) === e);
    if (byEmail) return { userId: byEmail.id, method: "email", rawHandle };
  }

  // Tầng 2 — alias / tên hiển thị.
  if (display) {
    const d = nameKey(display);
    // 2a. alias khớp chính xác (sau khi bỏ dấu)
    const byAlias = roster.find((p) =>
      p.aliases.some((a) => nameKey(a) === d),
    );
    if (byAlias) return { userId: byAlias.id, method: "alias", rawHandle };
    // 2b. tên đầy đủ khớp
    const byName = roster.find((p) => nameKey(p.name) === d);
    if (byName) return { userId: byName.id, method: "name", rawHandle };
  }

  // Tầng 3 — không chắc → để con người duyệt.
  return { userId: null, method: "unresolved", rawHandle };
}
