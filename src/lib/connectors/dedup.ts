/**
 * Chống trùng lặp 3 lớp cho dữ liệu connector.
 *
 * Loại trùng và cách xử lý:
 *   (a) Trùng do sync lại   → khoá theo externalId (id gốc nền tảng).
 *   (b) Trùng do chat 1-1   → hai bên giữ bản copy → contentHash giống nhau.
 *   (c) Trùng do group chat → cả nhóm có bản copy → canonical theo threadId,
 *                             hoặc contentHash (fallback).
 *
 * Module thuần (không I/O) để dễ test. Việc kiểm tra với DB (externalId đã
 * tồn tại chưa) do tầng sync đảm nhiệm, dùng `contentHash` xuất ra ở đây.
 */
import { createHash } from "node:crypto";
import type { RawEvent } from "./contracts";

/** Chuẩn hoá text để hash ổn định: bỏ khoảng trắng thừa, hạ thường, trim. */
export function normalizeForHash(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n") // bỏ space quanh xuống dòng
    .replace(/\n{2,}/g, "\n")
    .trim()
    .toLowerCase();
}

/**
 * Hash nội dung logic của một event. KHÔNG gồm externalId (vì hai bản copy
 * ở 1-1 / group có externalId khác nhau nhưng cùng nội dung).
 * Gồm: author + timestamp (phút) + text đã chuẩn hoá.
 */
export function contentHash(ev: RawEvent): string {
  const minute = Math.floor(ev.timestamp.getTime() / 60000); // gộp về phút
  const key = [
    ev.authorHandle ?? ev.authorDisplay ?? "",
    minute,
    normalizeForHash(ev.text),
  ].join("|");
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Lọc trùng TRONG một mẻ event (in-memory). Trả về danh sách đã khử trùng,
 * kèm hash gán sẵn cho từng event để tầng sau đối chiếu với DB.
 */
export function dedupBatch(
  events: RawEvent[],
): Array<RawEvent & { contentHash: string }> {
  const seenExternal = new Set<string>();
  const seenHash = new Set<string>();
  const out: Array<RawEvent & { contentHash: string }> = [];

  for (const ev of events) {
    // (a) trùng externalId trong mẻ
    if (ev.externalId && seenExternal.has(ev.externalId)) continue;
    const h = contentHash(ev);
    // (b)(c) trùng nội dung (1-1 / group copy)
    if (seenHash.has(h)) continue;

    if (ev.externalId) seenExternal.add(ev.externalId);
    seenHash.add(h);
    out.push({ ...ev, contentHash: h });
  }
  return out;
}
