import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Base URL của app, dùng cho OAuth redirect + điều hướng tuyệt đối.
 * Thứ tự ưu tiên:
 *   1. APP_BASE_URL     — bạn tự đặt (domain chính thức, ổn định nhất)
 *   2. VERCEL_URL       — Vercel tự cấp (không có scheme → thêm https://)
 *   3. localhost:3000   — fallback khi chạy local
 * Lưu ý: VERCEL_URL đổi theo mỗi deployment preview, nên OAuth production
 * nên dùng APP_BASE_URL = domain cố định (khớp redirect URI đã khai ở Google).
 */
export function appBaseUrl(): string {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
