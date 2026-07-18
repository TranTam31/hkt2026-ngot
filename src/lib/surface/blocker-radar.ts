/**
 * Blocker Radar — CHỦ ĐỘNG nổi bật blocker đáng lo, bằng RULE thuần (không LLM).
 *
 * Đánh trúng nỗi đau #2: "blocker nổi lên quá muộn". Thay vì chỉ liệt kê,
 * ta chấm điểm mức độ đáng lo dựa trên các tín hiệu đọc từ DB có cấu trúc:
 *   - Tuổi (kẹt càng lâu càng đỏ)
 *   - Owner đã rời tổ chức (single-point-of-failure)
 *   - Lặp lại (nhiều blocker cùng chủ đề → vấn đề dai dẳng)
 *   - Chưa có ai nhận (dễ rơi)
 *   - Severity high (LLM đã đánh trong attributes)
 *
 * Rule minh bạch, giải thích được → an toàn khi demo, không rủi ro 429.
 */
import { getBlockerSignals, type BlockerWithSignals } from "@/lib/db/queries";
import { operationalTimestamp } from "@/lib/surface/operational-time";

export type RadarLevel = "critical" | "warning" | "normal";

export type RadarBlocker = {
  item: BlockerWithSignals;
  score: number;
  level: RadarLevel;
  ageDays: number;
  resolved: boolean;
  reasons: string[]; // lý do hiển thị cho người dùng
  ownerLeft: boolean; // có người liên quan đã rời tổ chức
  repeatCount: number; // số blocker cùng cụm (gồm chính nó)
};

const DAY_MS = 24 * 60 * 60 * 1000;

function ageInDays(item: BlockerWithSignals): number {
  const t = operationalTimestamp(item.attributes, item.createdAt);
  if (t <= 0) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / DAY_MS));
}

function isResolved(item: BlockerWithSignals): boolean {
  return item.attributes?.resolved === true;
}

function severityHigh(item: BlockerWithSignals): boolean {
  const s = String(item.attributes?.severity ?? "").toLowerCase();
  return s === "high" || s === "cao";
}

// Gom blocker theo "cụm chủ đề" thô để phát hiện lặp lại.
// Rule đơn giản, minh bạch: chuẩn hoá blocked_thing/title, so từ khoá chung.
function topicKey(item: BlockerWithSignals): string {
  const raw =
    String(item.attributes?.blocked_thing ?? "") + " " + item.title;
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // bỏ dấu tiếng Việt
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .join(" ");
}

// Từ quá chung trong ngữ cảnh workshop → không dùng để xét "cùng chủ đề".
const GENERIC = new Set([
  "cho", "cua", "va", "khoa", "hoc", "vien", "thuc", "hanh", "track",
  "workshop", "su", "kien", "cac", "mot", "chua", "xong", "van", "de",
  "bai", "giai", "quyet", "thieu",
]);

// Lấy từ khoá đặc trưng (bỏ từ chung) của 1 blocker.
function strongWords(item: BlockerWithSignals): Set<string> {
  return new Set(
    topicKey(item)
      .split(" ")
      .filter((w) => w && !GENERIC.has(w)),
  );
}

// Đếm blocker cùng cụm: chia sẻ ít nhất 1 từ khoá ĐẶC TRƯNG.
function countRepeats(target: BlockerWithSignals, all: BlockerWithSignals[]): number {
  const strong = [...strongWords(target)];
  if (strong.length === 0) return 1;
  let n = 0;
  for (const b of all) {
    const bw = strongWords(b);
    if (strong.some((w) => bw.has(w))) n++;
  }
  return Math.max(1, n);
}

// ── Chấm điểm 1 blocker ──
function scoreOne(
  item: BlockerWithSignals,
  all: BlockerWithSignals[],
): RadarBlocker {
  const resolved = isResolved(item);
  const ageDays = ageInDays(item);
  const reasons: string[] = [];
  let score = 0;

  // Tín hiệu: người liên quan đã rời tổ chức (single-point-of-failure).
  const ownerLeft = item.people.some((p) => p.userActive === false);
  if (ownerLeft && !resolved) {
    score += 40;
    const who = item.people.find((p) => p.userActive === false);
    reasons.push(`người liên quan đã rời tổ chức${who?.userName ? ` (${who.userName})` : ""}`);
  }

  // Tín hiệu: lặp lại (nhiều blocker cùng chủ đề).
  const repeatCount = countRepeats(item, all);
  if (repeatCount >= 2 && !resolved) {
    score += 25;
    reasons.push(`vấn đề lặp lại ${repeatCount} lần`);
  }

  // Tín hiệu: tuổi (kẹt lâu). Chỉ tính khi chưa gỡ.
  if (!resolved) {
    if (ageDays >= 21) {
      score += 30;
      reasons.push(`kẹt ${ageDays} ngày`);
    } else if (ageDays >= 7) {
      score += 15;
      reasons.push(`kẹt ${ageDays} ngày`);
    } else if (ageDays > 0) {
      reasons.push(`kẹt ${ageDays} ngày`);
    }
  }

  // Tín hiệu: severity high do LLM đánh.
  if (severityHigh(item) && !resolved) {
    score += 15;
    reasons.push("mức độ cao");
  }

  // Tín hiệu: chưa có ai nhận (không có owner).
  const hasOwner = item.people.some((p) => p.relation === "owner");
  if (!hasOwner && !resolved) {
    score += 10;
    reasons.push("chưa có người nhận");
  }

  // Đã gỡ: điểm về 0, ghi nhận lịch sử.
  if (resolved) {
    score = 0;
    reasons.push("đã được gỡ");
  }

  const level: RadarLevel =
    resolved ? "normal" : score >= 55 ? "critical" : score >= 25 ? "warning" : "normal";

  return { item, score, level, ageDays, resolved, reasons, ownerLeft, repeatCount };
}

/**
 * Chấm điểm & sắp xếp mọi blocker. Đỏ (critical) → vàng (warning) → còn lại.
 * Trong cùng mức: điểm cao trước, rồi mới nhất trước.
 */
export async function scoreBlockers(): Promise<RadarBlocker[]> {
  const all = await getBlockerSignals();
  const scored = all.map((b) => scoreOne(b, all));
  const rank: Record<RadarLevel, number> = { critical: 0, warning: 1, normal: 2 };
  return scored.sort((a, b) => {
    if (rank[a.level] !== rank[b.level]) return rank[a.level] - rank[b.level];
    if (a.score !== b.score) return b.score - a.score;
    return (
      new Date(b.item.createdAt).getTime() - new Date(a.item.createdAt).getTime()
    );
  });
}
