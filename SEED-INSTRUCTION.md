# SEED-INSTRUCTION — Hướng dẫn seed data thủ công

Hướng dẫn nạp / kiểm tra / xóa **data demo** cho hệ thống institutional memory
(kịch bản **AIV AI Workshop 2026**).

> ⚠️ Seed gọi Gemini API (extract + embed cho từng đoạn text). Có `sleep` giữa
> các call để tránh 429. **Chạy TỪ TRƯỚC buổi demo**, đừng seed lúc đang demo.

---

## 0. Điều kiện tiên quyết

1. Đã cài dependencies: `npm install`
2. File `.env.local` có đủ:
   - `DATABASE_URL` — Supabase Session pooler URI.
   - `GEMINI_API_KEY` — key từ aistudio.google.com/apikey.
3. Schema đã được tạo trên DB (nếu chưa): `npm run db:setup && npm run db:migrate`
4. Model đang dùng: `gemini-3.1-flash-lite` (cấu hình ở `src/lib/gemini/client.ts`).
   Nếu kịch RPD, xem mục 5 (Xử lý sự cố).

## 1. Nạp data seed

```bash
npm run seed
```

- Script `scripts/seed.ts` sẽ:
  1. **Dọn sạch** data cũ trước (items, links, people, users, teams).
  2. Tạo roster: 3 team (Program/Tech/Ops) + 4 user, trong đó **Minh Phạm**
     là tình nguyện viên **đã rời** (`active=false`, KHÔNG xóa).
  3. Chạy 17 “beat” — các đoạn tin nhắn rời rạc từ Slack / Zalo / Email /
     Meeting note (**có nhiễu**: chào hỏi, emoji, chuyện phiếm) qua
     `extract()` + `persistItems()`, đặt `created_at` lùi về 90→5 ngày để
     mô phỏng timeline 3 tháng.

- Mất khoảng **1–2 phút** (do sleep 1.5s/beat + thời gian gọi API).
- Log in ra từng beat được bóc thành item gì. Beat chỉ toàn chuyện phiếm
  sẽ hiện `(trống)` — đó là **bằng chứng lọc nhiễu hoạt động**.
- Kết thúc in `SEED OK`.

> Để seed nhanh **chỉ roster** (không câu chuyện, không gọi API):
> `npm run seed:users`

## 2. Kiểm tra data sau seed

```bash
npm run seed:verify
```

In ra:
- **Đếm theo type** (decision / blocker / status / action_item / risk / question).
- **Khoảng thời gian** (min→max `created_at`) — xác nhận trải đều 3 tháng.
- **Nguồn** (platform — context) — xác nhận data đa nền tảng.
- **item_people resolved/unresolved** — kỳ vọng `unresolved=0` (resolve hết tên).
- **User đã rời** — kỳ vọng thấy `Minh Phạm`.

Hoặc xem trực quan trong Drizzle Studio:

```bash
npm run db:studio
```

Hoặc vào Supabase Table Editor → bảng `knowledge_item`, `item_people`, `users`.

## 3. Xóa data seed

```bash
npm run seed:reset
```

- Xóa **toàn bộ** items, links, people, users, teams — đưa DB về trống.
- KHÔNG seed lại. Muốn có data lại thì chạy `npm run seed`.

> `npm run seed` cũng tự dọn sạch trước khi nạp, nên thường không cần
> chạy `seed:reset` rồi `seed`. Chỉ dùng `seed:reset` khi muốn DB trống hẳn.

## 4. Câu chuyện trong seed (để hiểu data)

**AIV AI Workshop 2026** — chuẩn bị trong ~3 tháng, chia 3 mốc:

| Mốc | Diễn biến chính |
|------|----------------|
| **Tháng 1** (day 90→78) | Chốt làm workshop, phân công, chọn địa điểm Bách Khoa, vendor catering **An Phú**, ngân sách 80tr (thiếu 30tr). |
| **Tháng 2** (day 60→40) | Nội dung 3 track, **blocker GPU** cho track RAG, Minh xin cloud credit, chốt đủ sponsor, **Minh báo sắp rời**. |
| **Tháng 3** (day 25→5) | Minh **đã rời** → lộ lỗ hổng trí nhớ; **đổi vendor sang Bình Minh** (mâu thuẫn với An Phú → supersedes); gỡ blocker GPU bằng Colab; rủi ro no-show; tổng kết. |

**Roster:**
- Hạnh Mai — Head of Program (active)
- Sơn Vũ — Tech Lead (active)
- Giang Nguyễn — People & Finance (active)
- Minh Phạm — TNV Logistics (**active=false, đã rời**)

Câu hỏi demo mẫu: xem `scripts/demo-questions.md`.

## 5. Xử lý sự cố

**`429 RESOURCE_EXHAUSTED` / kịch RPD:**
- Free tier có giới hạn requests/day (RPD), reset nửa đêm giờ Pacific, tính theo project.
- Đã có `generateWithRetry()` tự retry, nhưng nếu cạn hẳn thì phải chờ reset
  hoặc đổi model khác trong `src/lib/gemini/client.ts` (`CHAT_MODEL`).
- Mẹo: seed 1 lần rồi đừng seed lại — data đã lưu trong DB.

**`GEMINI_API_KEY is not set`:** kiểm tra `.env.local` có key và đang ở thư mục gốc.

**Lỗi kết nối DB / timeout:** Supabase free tier pause project sau ~1 tuần
không hoạt động. Vào Supabase dashboard bấm cho project “thức” rồi seed lại.

**Seed ra ít/nhiều item hơn log mẫu:** bình thường — LLM không tất định 100%,
số item mỗi lần có thể lệch nhẹ. Miễn là câu chuyện chính (địa điểm, đổi
vendor, blocker GPU) vẫn có là OK.

**Muốn đổi nội dung câu chuyện:** sửa các hàm `month1()/month2()/month3()`
trong `scripts/seed.ts` (mỗi beat có `day`, `author`, `platform`, `context`, `text`).
