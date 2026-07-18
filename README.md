# VAIC 2026 — Trí nhớ tổ chức

Dự án hackathon cho đề bài **Cross Team Operation Management and
Communications**. Giải quyết pain point: tri thức tổ chức (quyết định,
blocker, status) nằm trong đầu người và rải rác khắp chat/email, mất đi khi
người rời tổ chức.

**Đây KHÔNG phải một chatbot.** Đây là một hệ thống trí nhớ tổ chức có cấu
trúc — chatbot chỉ là một cửa ra ở khâu cuối. Chi tiết bài toán, kiến trúc,
và các quyết định thiết kế xem tại [`AGENTS.md`](./AGENTS.md).

## Mô hình 4 khâu

```
CAPTURE  →  STRUCTURE  →  SURFACE  →  RETRIEVE
(bắt lấy)   (cấu trúc)    (đẩy lên)   (truy hồi, chỉ là RAG)
```

Dán đoạn chat/update lộn xộn vào → LLM bóc ra decision/blocker/status có cấu
trúc → lưu vào kho tri thức chung → dashboard tự nổi bật blocker + digest
tuần → hỏi được bất cứ điều gì, trả lời kèm trích dẫn nguồn.

## Tech stack

- **Next.js + Tailwind + shadcn/ui** — frontend + API routes chung 1 repo.
- **Gemini (`gemini-3.1-flash-lite`)** — extraction, reconcile, RAG.
- **`gemini-embedding-001`** — embedding cho semantic search.
- **Supabase Postgres + pgvector** — kho tri thức (1 bảng `knowledge_item`
  với `type` mở + `attributes` JSONB + `embedding`).

## Bắt đầu

### 1. Cài đặt

```bash
npm install
```

### 2. Cấu hình môi trường

Sao chép `.env.example` thành `.env.local` và điền:

```
DATABASE_URL=...        # Supabase Postgres connection string
GEMINI_API_KEY=...      # https://aistudio.google.com/apikey
```

> Nếu dùng Gmail connector: xem thêm `GOOGLE_CLIENT_ID`,
> `GOOGLE_CLIENT_SECRET`, `APP_BASE_URL` trong `.env.example` và hướng dẫn
> tách DB riêng ở [`SETUP-MAIL-DB.md`](./SETUP-MAIL-DB.md).

### 3. Dựng database

```bash
npm run db:setup   # bật pgvector
npm run db:push    # tạo bảng từ schema.ts
npm run seed       # seed data demo
npm run seed:verify
```

### 4. Chạy dev server

```bash
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000).

## Test

```bash
npm test                  # toàn bộ test
npm run test:work-intent
npm run test:ingestion
npm run test:connectors
```

## Lưu ý khi demo

- Seed data **từ trước**, không gọi extraction trực tiếp lúc demo (Gemini
  free tier giới hạn request/ngày).
- Supabase free tier tự pause sau ~1 tuần không hoạt động — nhớ "đánh thức"
  project trước khi demo.

Chi tiết đầy đủ về nghiệp vụ, mô hình dữ liệu, và các bẫy cần tránh: xem
[`AGENTS.md`](./AGENTS.md).
