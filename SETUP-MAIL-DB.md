# Tách DB riêng cho nhánh `mail-integration`

DB không có khái niệm "nhánh git" — mọi nhánh dùng chung `DATABASE_URL` sẽ
chung một database. Để cách ly, nhánh này dùng một Supabase project RIÊNG.

## Bước 1 — Tạo Supabase project mới
1. https://supabase.com → New project (vd tên `vaic2026-mail`)
2. Settings → Database → Connection string (URI)
3. Thay `[YOUR-PASSWORD]` bằng mật khẩu DB mới → copy chuỗi

## Bước 2 — Sửa `.env.local`
Đổi `DATABASE_URL` sang chuỗi DB mail mới.
> ⚠️ Khi quay về làm nhánh `main`, ĐỔI NGƯỢC LẠI về DATABASE_URL cũ.

Giữ nguyên `GEMINI_API_KEY`. Thêm phần Google OAuth (xem `.env.example`).

## Bước 3 — Dựng schema + seed trên DB mới (DB đang trống → an toàn)
Chạy tuần tự:

```bash
# 1) Bật pgvector
npm run db:setup

# 2) Tạo TẤT CẢ bảng từ schema.ts (gồm cả sync_state, email_message,
#    và 2 cột external_id/content_hash). DB trống nên KHÔNG hỏi truncate.
npm run db:push

# 3) Seed lại data kịch bản AIV
npm run seed

# 4) Kiểm tra kết nối + data
npm run db:check
```

> Trên DB mới KHÔNG cần `scripts/migrate-mail.ts` — `db:push` đã tạo đủ.
> `migrate-mail.ts` chỉ dùng để vá DB đang chạy mà không mất data.

## Kiểm tra nhanh
- `npm run seed:verify` — xác nhận data kịch bản đủ.
- Mọi thao tác Gmail (connect/sync/commit) từ giờ chỉ chạm DB mail này.
