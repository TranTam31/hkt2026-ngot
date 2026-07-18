# 🎬 Bộ đoạn chat demo — paste vào `/capture`

> Data nền hiện tại: **AIV AI Workshop 2026**, địa điểm **ĐH Bách Khoa**,
> vendor catering **Bình Minh** (đã đổi từ An Phú), GPU dùng **Google Colab**,
> ngân sách **80 triệu**. Roster active: Hạnh Mai (Program), Sơn Vũ (Tech),
> Giang Nguyễn (Ops), **Minh Trần (Tech)** + **Minh Lê (Program)** — hai "Minh"
> active → trùng tên. Minh Phạm (đã rời, không trong roster live).
>
> ⚠️ Mỗi đoạn dưới đây là text MỚI (không trùng seed) → tránh verdict "trùng lặp".
> User demo: hanh / son / giang / minhtran / minhle — đều pass `123456`.

---

## 1️⃣ Nhiễu bị lọc — "hệ thống biết bỏ cái gì"

Paste đoạn này vào `/capture` → **Phân tích**:

```
Hạnh: chào cả nhà buổi sáng ☀️
Sơn: morning 😄 cuối tuần ai đi cà phê không
Giang: hehe để cuối tuần tính
Hạnh: à mà nhắc mới nhớ — chốt luôn nhé: giờ mở cửa sự kiện là 8h sáng, cửa đóng đăng ký lúc 8h30 để kịp khai mạc 9h.
Sơn: ok 👍
Giang: 👌 ngon
```

**Kết quả mong đợi:** chỉ ra **1 item** loại `decision` (giờ mở cửa/đăng ký 8h–8h30, khai mạc 9h). Toàn bộ chào hỏi, cà phê, emoji, "ok/ngon" → **bị bỏ**.

👉 Điểm nhấn: *"Nó không lưu lại tiếng ồn. Chỉ giữ tri thức đáng nhớ."*

---

## 2️⃣ Đổi quyết định — CONTEXT-AWARE (supersedes)

> Data nền: workshop tổ chức ở **ĐH Bách Khoa**. Đoạn này đổi địa điểm.

```
Hạnh: mọi người ơi có thay đổi lớn — hội trường ĐH Bách Khoa báo bận đúng ngày mình tổ chức 😩
Hạnh: mình đã liên hệ và CHỐT chuyển địa điểm sang hội trường ĐH Khoa học Tự nhiên, sức chứa tương đương và còn trống ngày đó.
Sơn: ok vậy update lại thông tin cho sinh viên nhé
Giang: để mình sửa lại poster
```

**Kết quả mong đợi:** item `decision` mới (địa điểm = ĐH KHTN), verdict **`supersedes`** — hệ thống nhận ra nó **mâu thuẫn với quyết định cũ** (Bách Khoa) và đề xuất thay thế. Khi commit → quyết định cũ bị gắn cờ "đã bị thay thế", KHÔNG xóa.

👉 Điểm nhấn: *"Nó không chỉ lưu — nó đối chiếu với trí nhớ cũ và biết đây là thay đổi, không phải thông tin mới."*

---

## 3️⃣ Trùng tên — hệ thống KHÔNG đoán bừa

```
Giang: vụ chụp ảnh sự kiện giao Minh phụ trách nhé, Minh mang máy tới sớm 30 phút setup
Hạnh: ok nhờ Minh
```

**Kết quả mong đợi:** tạo item `action_item` (chụp ảnh sự kiện). Người "Minh" → sau khi commit sẽ vào **hàng đợi `/resolve`** với nhãn **"trùng tên"** (vì có 2 Minh active: Minh Trần + Minh Lê).

👉 Sang tab **/resolve** → thấy "Minh" ở mục ⚠️ Trùng tên, dropdown gợi ý 2 người.
Chọn **Minh Trần** (hoặc Minh Lê) → bấm **Gán** (giữ tick "Học tên gọi này").

👉 Điểm nhấn: *"Có 2 người tên Minh. Hệ thống không đoán — nó hỏi. Và khi bạn trả lời, nó học."*

---

## 4️⃣ Người ngoài tổ chức — không cần gán user

```
Hạnh: phần quay phim sự kiện mình thuê anh Dũng bên studio ngoài nhé, anh Dũng sẽ tới quay toàn bộ workshop và dựng video sau
Sơn: ok gửi anh Dũng lịch chạy chương trình
```

**Kết quả mong đợi:** item `action_item` (quay phim). "anh Dũng" → hàng đợi `/resolve` mục **👤 Ngoài danh bạ**.

👉 Ở `/resolve`, thay vì gán, bấm **"Đánh dấu người ngoài tổ chức"** → ca biến mất khỏi hàng đợi, KHÔNG gán sai vào ai nội bộ, vẫn giữ tên "anh Dũng".

👉 Điểm nhấn (chính là câu hỏi của bạn): *"Không phải ai được nhắc cũng là người trong tổ chức. Vendor, khách mời — hệ thống giữ tên nhưng không ép gán."*

---

## 5️⃣ Hỏi đáp có trích nguồn — không bịa (`/ask`)

Sang trang **/ask**, hỏi lần lượt:

| Câu hỏi | Mong đợi |
|---|---|
| `Địa điểm tổ chức workshop cuối cùng ở đâu?` | Trả lời theo quyết định mới nhất (nếu đã commit #2 → **ĐH KHTN**), kèm `[Nguồn N]`. |
| `Vì sao đổi vendor catering?` | Bình Minh thay An Phú (do An Phú không liên lạc được sau khi Minh rời), có trích nguồn. |
| `Ngân sách workshop là bao nhiêu?` | 80 triệu, trích nguồn. |
| `Ai là nhà tài trợ chính?` (nếu data không đủ) | **"Không tìm thấy trong kho tri thức"** — KHÔNG bịa. |

👉 Điểm nhấn cuối: *"Mọi câu trả lời đều dẫn nguồn. Không có trong trí nhớ thì nó nói thẳng là không biết — không bịa."*

---

## Thứ tự demo gợi ý
Dashboard (tab Của tôi → Toàn tổ chức + Blocker Radar) → Capture #1 (lọc nhiễu)
→ Capture #2 (supersedes) → Capture #3 (trùng tên) → Resolve (#3 + #4) → Ask.
