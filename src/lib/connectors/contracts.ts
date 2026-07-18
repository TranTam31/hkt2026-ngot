/**
 * Hợp đồng chung cho MỌI connector (Gmail, Slack, Zalo-import, ...).
 *
 * Ý tưởng cốt lõi: tách CONNECTOR (lấy dữ liệu thô về, chuẩn hoá) khỏi
 * EXTRACTION (bóc tri thức) — vốn đã chạy tốt. Mọi nguồn phải quy về cùng
 * một định dạng `RawEvent` trước khi đưa vào extract().
 */

export type SourceType = "gmail" | "slack" | "zalo" | "manual";

/**
 * Một đơn vị dữ liệu thô đã chuẩn hoá từ một nguồn bất kỳ.
 * Đây là "ngôn ngữ chung" để dedup / resolve identity / extract dùng lại được.
 */
export type RawEvent = {
  sourceType: SourceType;
  /** ID gốc ổn định từ nền tảng (Gmail Message-ID, Slack ts...) → chống trùng. */
  externalId: string;
  /** ID luồng/hội thoại để gộp (Gmail threadId, Slack channel+thread). */
  threadId: string | null;
  /** Định danh máy: email / userId nền tảng → dùng map identity tầng 1. */
  authorHandle: string | null;
  /** Tên hiển thị người gửi → dùng match alias tầng 2. */
  authorDisplay: string | null;
  /** Người nhận (nếu có) — hữu ích cho ngữ cảnh + dedup 1-1. */
  recipients: string[];
  /** Tiêu đề/nhãn ngắn của luồng (subject email, tên kênh). */
  contextLabel: string | null;
  /** Thời điểm gốc của sự kiện. */
  timestamp: Date;
  /** Nội dung văn bản thuần đã làm sạch (bỏ chữ ký, quote lồng...). */
  text: string;
  /** Bản gốc để audit/không mất thông tin. */
  raw?: unknown;
};

/** Kết quả một lần lấy dữ liệu (một trang / một chu kỳ). */
export type FetchResult = {
  events: RawEvent[];
  /** Con trỏ mới để lưu vào sync_state cho lần sau (historyId/ts). */
  nextCursor: string | null;
};

/** Tham số cho một lần fetch incremental. */
export type FetchParams = {
  /** Con trỏ lần trước (null = backfill lần đầu). */
  cursor: string | null;
  /** Bộ lọc phạm vi (Gmail: tên label). */
  filterLabel?: string | null;
  /**
   * Email của các thành viên tổ chức. Lấy email có liên quan (from/to/cc)
   * tới bất kỳ địa chỉ nào trong danh sách này — chắc chắn hơn label
   * (không phụ thuộc việc người dùng nhớ gắn nhãn).
   */
  memberEmails?: string[];
  /** Backfill: số ngày lùi về khi chưa có cursor. */
  backfillDays?: number;
  /** Giới hạn số event mỗi lần (tránh quá tải / rate limit). */
  maxEvents?: number;
};

/**
 * Interface mọi connector phải hiện thực. Chỉ lo LẤY + CHUẨN HOÁ,
 * không đụng dedup/identity/extract (các tầng sau xử lý).
 */
export interface Connector {
  readonly sourceType: SourceType;
  /** Lấy các event mới kể từ `cursor`, trả kèm cursor mới. */
  fetch(params: FetchParams): Promise<FetchResult>;
}
