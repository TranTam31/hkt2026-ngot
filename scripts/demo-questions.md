# Demo script — AIV Institutional Memory

Kịch bản: **AIV AI Workshop 2026** — chuẩn bị trong ~3 tháng. Data đã seed sẵn
(`npm run seed`). Roster: **Hạnh Mai** (Head of Program), **Sơn Vũ** (Tech Lead),
**Giang Nguyễn** (People & Finance), **Minh Phạm** (TNV Logistics — ĐÃ RỜI, active=false).

> Chạy `npm run seed` TỪ TRƯỚC buổi demo (tốn API + có sleep). Lúc demo KHÔNG seed lại.

---

## 🎬 Wow moment 1 — Paste chat lộn xộn → cấu trúc hoá + phát hiện mâu thuẫn

Vào `/capture`, dán đoạn dưới (mâu thuẫn với quyết định "An Phú" đã có trong kho):

```
Hạnh: Do An Phú không liên lạc được nữa, mình chốt đổi hẳn sang vendor
Bình Minh Catering cho workshop nhé, họ đã xác nhận rồi.
```

→ Bấm **Phân tích**. Kỳ vọng:
- Trích ra 1 `decision` "đổi vendor catering".
- Verdict **`supersedes`** với cảnh báo ⚠️ chỉ tới quyết định cũ (An Phú).
- Bấm **Xác nhận lưu** → quyết định cũ được đánh dấu `superseded`, tạo link.

**Điểm nhấn:** hệ thống KHÔNG chỉ lưu — nó BIẾT cái mới mâu thuẫn cái cũ.

---

## 🎬 Wow moment 2 — Dashboard proactive + blocker

Vào `/dashboard`:
- Đếm theo loại (decision / blocker / action_item / risk / status).
- `/decisions` liệt kê các quyết định + ai chốt + khi nào.
- Blocker "GPU cho track RAG" nổi lên như việc cần chú ý.

**Điểm nhấn:** không ai phải hỏi — hệ thống tự nổi bật cái đang kẹt.

---

## 🎬 Wow moment 3 — RAG hỏi đáp có trích nguồn + "đã rời tổ chức"

Vào `/ask`. Các câu hỏi có đáp án đã biết:

### Q1. "Địa điểm tổ chức workshop là ở đâu?"
- **Đáp:** Hội trường ĐH Bách Khoa (250 chỗ, miễn phí cho NPO). Trích `[Nguồn N]`.

### Q2. "Vendor catering cuối cùng là ai?"
- **Đáp:** Bình Minh Catering (đã đổi từ An Phú). Nếu model tốt sẽ nêu cả lý do đổi.

### Q3. "Blocker về GPU được giải quyết thế nào?"
- **Đáp:** Chuyển sang dùng Google Colab free, không cần phòng lab GPU.

### Q4. "Minh đã bàn giao những gì trước khi rời?" ⭐ (câu chốt)
- **Đáp:** Nhắc tới địa điểm + vendor Minh từng ghép nối, VÀ nêu rõ Minh
  **đã rời tổ chức**. Đây là khoảnh khắc "trí nhớ vẫn còn dù người đã đi".

### Q5. "Ngân sách workshop là bao nhiêu và đủ chưa?"
- **Đáp:** 80 triệu, ban đầu thiếu 30tr, sau đã chốt đủ 2 sponsor.

### Q6 (âm tính). "Kế hoạch cho tiệc gala sau workshop?"
- **Đáp:** "Không tìm thấy..." — chứng minh KHÔNG bịa khi không có dữ liệu.

---

## Thứ tự chạy khi pitch (gợi ý)
1. Mở `/dashboard` — "đây là trí nhớ tổ chức sau 3 tháng chuẩn bị".
2. `/ask` Q4 (Minh đã rời) — cú đấm cảm xúc.
3. `/capture` wow moment 1 (supersedes) — cú đấm kỹ thuật.
4. `/ask` Q6 (âm tính) — chốt niềm tin "không bịa".
