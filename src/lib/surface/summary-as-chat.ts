/**
 * Cầu nối "/summary" → chat: dựng weekly summary (rule thuần, không LLM) rồi
 * đóng gói về ĐÚNG shape { answer: markdown, sources } mà luồng chat/RAG đang
 * dùng — để render giống hệt câu trả lời chat (markdown + pill [Nguồn N]).
 *
 * FORMAT CHUẨN HÓA (không đổi giữa các lần chạy — đúng tinh thần
 * "standardized format" trong đề bài):
 *   1. 🗓 Khung thời gian
 *   2. 📌 Tiến độ dự án (milestone hiện tại + toàn cảnh)
 *   3. 🚧 Blocker tồn đọng (toàn bộ, không giới hạn theo tuần)
 *   4. 👤 Theo từng người phụ trách: Quyết định / Cập nhật / Việc cam kết / Rủi ro
 *   5. 🔢 Số liệu tổng hợp
 */
import { buildWeeklySummary, type OwnerBucket, type SummaryEvidence, type WeeklySummary } from "./weekly-summary";

export type SummaryChatSource = {
  id: string;
  type: string;
  title: string;
  sourceText: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
};

export type SummaryChatResult = {
  answer: string;
  sources: SummaryChatSource[];
  found: boolean;
};

const MS_STATUS_LABEL: Record<string, string> = {
  done: "✅ đã xong",
  in_progress: "🔵 đang chạy",
  upcoming: "⏳ sắp tới",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

function evToSource(e: SummaryEvidence): SummaryChatSource {
  return {
    id: e.id,
    type: e.type,
    title: e.title,
    sourceText: e.sourceText,
    createdAt: e.createdAt,
    authorName: e.authorName,
    authorActive: e.authorActive,
  };
}

// Chèn 1 mục danh sách kèm trích dẫn [Nguồn N] theo index đã đánh sẵn.
function line(prefix: string, ev: SummaryEvidence, indexById: Map<string, number>): string {
  const n = indexById.get(ev.id);
  const cite = n ? ` [Nguồn ${n}]` : "";
  return `- ${prefix}${ev.title}${cite}`;
}

function renderOwnerSection(bucket: OwnerBucket, indexById: Map<string, number>): string[] {
  const staleMark = bucket.ownerActive === false ? " ⚠️ *(đã rời tổ chức)*" : "";
  const out = [`### 👤 ${bucket.ownerName}${staleMark}`];
  const groups: Array<[string, SummaryEvidence[], string]> = [
    ["Quyết định đã chốt", bucket.decisions, "✔️ "],
    ["Cập nhật tiến độ", bucket.statuses, "🔵 "],
    ["Việc đã cam kết", bucket.actionItems, "📝 "],
    ["Blocker phát sinh", bucket.blockers, "🚧 "],
    ["Rủi ro cần lưu ý", bucket.risks, "⚠️ "],
  ];
  let any = false;
  for (const [label, items, prefix] of groups) {
    if (items.length === 0) continue;
    any = true;
    out.push(``, `**${label}:**`);
    for (const ev of items) out.push(line(prefix, ev, indexById));
  }
  if (!any) out.push(``, "_Không có cập nhật nào trong kỳ này._");
  return out;
}

function summaryToMarkdown(summary: WeeklySummary, indexById: Map<string, number>): string {
  const parts: string[] = [];

  parts.push(
    `## 📋 Báo cáo tuần — chuẩn hóa tự động`,
    ``,
    `🗓 **Khung thời gian:** ${fmtDate(summary.rangeFrom)} → ${fmtDate(summary.rangeTo)} (${summary.sinceDays} ngày gần nhất)`,
  );

  // 1) Tiến độ dự án.
  parts.push(``, `---`, ``, `### 📌 Tiến độ dự án`);
  if (summary.milestones.length === 0) {
    parts.push(`_Chưa có milestone nào được ghi nhận._`);
  } else {
    for (const m of summary.milestones) {
      const label = MS_STATUS_LABEL[m.status] ?? m.status;
      const deadline = m.isDeadline ? " 🎯 *(deadline cuối dự án)*" : "";
      const date = m.targetDate ? ` — hạn ${fmtDate(m.targetDate)}` : "";
      parts.push(`- **M${m.order}.** ${m.title} — ${label}${date}${deadline}`);
    }
    if (summary.currentMilestone) {
      parts.push(``, `➡️ **Đang ở:** ${summary.currentMilestone.title}`);
    }
  }

  // 2) Blocker tồn đọng (toàn cảnh thật, không chỉ trong tuần).
  parts.push(``, `---`, ``, `### 🚧 Blocker đang tồn đọng (toàn bộ)`);
  if (summary.openBlockersAll.length === 0) {
    parts.push(`✅ Hiện không có blocker nào đang mở.`);
  } else {
    for (const ev of summary.openBlockersAll) parts.push(line("", ev, indexById));
  }

  // 3) Theo người phụ trách.
  parts.push(``, `---`, ``, `### 👥 Cập nhật theo người phụ trách`);
  if (summary.byOwner.length === 0 && !summary.unowned) {
    parts.push(`_Không có cập nhật nào trong kỳ này._`);
  } else {
    for (const bucket of summary.byOwner) {
      parts.push(``, ...renderOwnerSection(bucket, indexById));
    }
    if (summary.unowned) {
      parts.push(``, ...renderOwnerSection(summary.unowned, indexById));
    }
  }

  // 4) Số liệu tổng hợp — chuẩn hóa, dễ so sánh tuần-qua-tuần.
  const t = summary.totals;
  parts.push(
    ``,
    `---`,
    ``,
    `### 🔢 Số liệu tổng hợp`,
    `| Chỉ số | Số lượng |`,
    `|---|---|`,
    `| Quyết định mới | ${t.decisions} |`,
    `| Cập nhật tiến độ | ${t.statuses} |`,
    `| Việc cam kết mới | ${t.actionItems} |`,
    `| Blocker phát sinh trong kỳ | ${t.blockersNew} |`,
    `| Rủi ro nêu ra | ${t.risks} |`,
    `| Blocker tồn đọng (tổng) | ${t.blockersOpenTotal} |`,
  );

  parts.push(
    ``,
    `---`,
    ``,
    `*Báo cáo được dựng tự động từ dữ liệu đã ghi nhận trong bộ nhớ tổ chức — không cần ai ngồi tổng hợp thủ công.*`,
  );

  return parts.join("\n");
}

/**
 * Chạy weekly summary và trả về dạng chat. sinceDays lấy từ câu lệnh /summary
 * (mặc định 7 ngày — đúng nhịp "weekly status update").
 */
export async function buildSummaryAsChat(sinceDays = 7): Promise<SummaryChatResult> {
  const summary = await buildWeeklySummary(sinceDays);

  // Đánh index 1-based trên MỌI evidence xuất hiện trong report (kể cả blocker
  // tồn đọng ngoài kỳ) để [Nguồn N] khớp đúng pill sources[N-1].
  const indexById = new Map(summary.evidence.map((e, i) => [e.id, i + 1]));
  const answer = summaryToMarkdown(summary, indexById);
  const sources = summary.evidence.map(evToSource);

  return { answer, sources, found: true };
}
