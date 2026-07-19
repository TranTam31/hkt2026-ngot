# Demo script — Bộ nhớ tổ chức cho PM & Tình nguyện viên (TNV)

Kịch bản: **Đêm Nhạc Gây Quỹ AIV 2026** (charity gala). Data đã seed sẵn
(`npm run seed`). Demo **CHỈ thao tác trên `/ask`** (+ 1 lần ghé `/capture` để
chứng minh nạp dữ liệu mới đổi ngay câu trả lời).

**Roster:**
| Tên | Vai trò | Username | Ghi chú |
|---|---|---|---|
| Hạnh Mai | PM — điều phối chung | `hanh` | |
| Khôi Nguyễn | TNV — Sân khấu, Âm thanh, Ánh sáng | `khoi` | |
| Trang Lê | TNV — Hậu cần & TNV hiện trường | `trang` | |
| Bình An Võ | TNV — Truyền thông & Gây quỹ | `binhan` | **đã rời tổ chức** giữa dự án |

Mật khẩu tất cả: `123456`. Ngân sách tổng 150 triệu, địa điểm Nhà hát Hòa Bình,
4 milestone (M1, M2 đã xong; M3 đang chạy — bán vé; M4 = đêm diễn = deadline
cuối dự án).

> ⚠️ Chạy `npm run seed` TỪ TRƯỚC buổi demo (tốn API + có sleep ~1.5s/beat).
> Lúc demo KHÔNG seed lại. Chạy `npm run demo:check` để xác nhận đoạn paste
> "đổi người phụ trách sân khấu" ở Wow moment 3 cho verdict đúng TRƯỚC khi lên demo.

---

## 🎬 Phần 1 — Góc nhìn PM (đăng nhập `hanh`)

Đăng nhập bằng `hanh` / `123456`, vào `/ask`.

### Q1. "Dự án này deadline là ngày bao nhiêu, có mấy milestone, hiện tại đang ở milestone nào rồi, tiến độ tới đâu?"
**Kỳ vọng:** liệt kê đủ **4 milestone** theo đúng thứ tự (M1, M2 đã xong; M3
đang chạy — bán vé; M4 = đêm diễn, ghi rõ ngày cụ thể = deadline cuối cùng của
dự án), kèm trích nguồn `[Nguồn N]`.

👉 Điểm nhấn: câu hỏi này cần liệt kê/đếm **chính xác tuyệt đối** — hệ thống có
lớp riêng đọc thẳng toàn bộ milestone từ DB (không phó mặc may rủi của
semantic search top-k) để đảm bảo không thiếu/sai milestone nào.

### Q2. "Ai phụ trách phần sân khấu?"
**Kỳ vọng:** trả lời **Khôi Nguyễn**, kèm trích nguồn.

*(Giữ câu trả lời này lại — sẽ quay lại hỏi y hệt câu này ở Wow moment 3 sau
khi nạp dữ liệu mới, để so sánh trước/sau.)*

### Q3. "Có blocker nào đang tồn tại không?"
**Kỳ vọng:** hệ thống nêu blocker "dàn âm thanh không đủ công suất" — và nếu
hỏi tiếp "blocker đó xử lý thế nào rồi" sẽ trả lời đã gỡ (thuê thêm loa từ Sao
Việt), thể hiện đúng vòng đời blocker: phát sinh → tiếp quản sau khi người cũ
rời → gỡ.

### Q4. "Bình An đã bàn giao những gì trước khi rời tổ chức?" ⭐ (câu chốt cảm xúc)
**Kỳ vọng:** nêu được Bình An từng phụ trách truyền thông + gây quỹ + liên hệ
tài trợ âm thanh, **và nêu rõ Bình An đã rời tổ chức**. Đây là khoảnh khắc "trí
nhớ vẫn còn dù người đã đi".

### Q5. "Vậy bạn Khôi xong task chưa? Khôi đang có mấy việc đang chờ?"
**Kỳ vọng:** liệt kê các việc gắn với Khôi (owner) — địa điểm/sân khấu (đã
xong), rà soát kỹ thuật đợt 1 (đã xong), việc còn treo (buổi chạy thử cuối
cùng trước đêm diễn). Đây là câu hỏi cá nhân hóa theo TÊN NGƯỜI KHÁC (không
phải người đang hỏi) — hệ thống dò tên "Khôi" trong roster và ưu tiên lấy
đúng các việc Khôi là owner, không phụ thuộc độ giống ngữ nghĩa.

---

## 🎬 Phần 2 — Góc nhìn Tình nguyện viên (đăng nhập `khoi`)

Đăng xuất, đăng nhập lại bằng `khoi` / `123456`, vào `/ask`.

### Q6. "Tôi đang có những task nào?"
**Kỳ vọng:** liệt kê các việc mà **Khôi** là owner (khảo sát địa điểm, chốt
sân khấu Nhà hát Hòa Bình, blocker âm thanh, rà soát kỹ thuật, buổi chạy thử
cuối). Đây là câu hỏi "tôi" — hệ thống biết ai đang đăng nhập (không qua vector
search chung chung) để trả lời đúng góc nhìn cá nhân.

### Q7. "Task rà soát kỹ thuật sân khấu này tôi cần liên hệ với ai để báo cáo tiến độ?"
**Kỳ vọng:** dẫn lại quy ước làm việc đã chốt (báo cáo tuần trong kênh
`#aiv-gala-2026`, PM là Hạnh Mai tổng hợp cuối tuần), kèm trích nguồn.

### Q8. "Nếu tôi muốn nhận thêm task mới ở mảng hậu cần, tôi cần liên hệ ai?"
**Kỳ vọng:** trả lời **Trang Lê** (phụ trách hậu cần & TNV hiện trường) — vì
quy ước đã chốt "liên hệ trực tiếp người phụ trách mảng đó, không cần qua PM".

---

## 🎬 Wow moment 3 — Nạp dữ liệu mới → đổi NGAY câu trả lời chatbot

Đây là màn chứng minh **institutional memory sống**, không phải chatbot tĩnh.

**Bước 1.** Đã hỏi ở Q2 (đăng nhập `hanh`): *"Ai phụ trách phần sân khấu?"* →
hệ thống trả lời **Khôi Nguyễn**.

**Bước 2.** Vào `/capture`, dán đoạn sau rồi bấm **Phân tích**:

```
Hạnh: cả nhà ơi có thay đổi nhân sự gấp — Khôi vừa báo bận đột xuất tuần
cuối, không thể trực tiếp túc trực sân khấu hôm diễn được nữa. Mình CHỐT
chuyển giao toàn bộ phần phụ trách sân khấu - âm thanh - ánh sáng cho Trang
đảm nhiệm từ hôm nay, Khôi sẽ bàn giao lại checklist kỹ thuật cho Trang.
Trang: dạ em nhận ạ, anh Khôi gửi em checklist nhé
Khôi: ok để anh gửi ngay
```

**Kỳ vọng:** trích ra 1 item `decision`/`action_item` "chuyển giao phụ trách
sân khấu cho Trang", verdict **`supersedes`** (hoặc `relates_to`) — hệ thống
cảnh báo ⚠️ nó liên quan/mâu thuẫn với phân công cũ (Khôi phụ trách sân khấu).
Bấm **Xác nhận lưu**.

**Bước 3.** Quay lại `/ask`, hỏi **lại y hệt Q2**: *"Ai phụ trách phần sân
khấu?"*

**Kỳ vọng:** hệ thống trả lời **Trang Lê** — đổi ngay theo dữ liệu mới nhất,
có thể nêu rõ "trước đó là Khôi Nguyễn, đã chuyển giao cho Trang Lê".

👉 Điểm nhấn: *"Không cần deploy lại, không cần sửa code — chỉ cần dán 1 đoạn
hội thoại thật, và trí nhớ của cả tổ chức được cập nhật ngay lập tức, mọi
người hỏi lại đều nhận câu trả lời mới nhất."*

---

## 🎬 Phần 2.5 — `/summary`: báo cáo tuần CHUẨN HÓA, TỰ ĐỘNG (không ai phải ngồi tổng hợp tay)

Đánh đúng challenge đề bài: *"Weekly status updates are gathered by hand...
 no standardized format, no automated aggregation, no real-time visibility"*.

Đăng nhập `hanh` (PM), vào `/ask`, gõ:

```
/summary
```

**Kỳ vọng:** một báo cáo tuần theo **1 FORMAT CỐ ĐỊNH** (không đổi giữa các
lần chạy) gồm:
1. 📅 Khung thời gian (7 ngày gần nhất)
2. 📌 Tiến độ dự án (4 milestone + đang Ở milestone nào)
3. 🚧 Blocker tồn đọng (toàn bộ, không chỉ trong tuần)
4. 👥 Cập nhật theo TừNG NGƯờI PHỤ TRÁCH (Khôi / Trang / Hạnh...): quyết
   định đã chốt, cập nhật tiến độ, việc đã cam kết, blocker, rủi ro
5. 🔢 Bảng số liệu tổng hợp (đếm quyết định/status/action item/blocker/risk)

Tất cả trích nguồn `[Nguồn N]` như chat bình thường — không LLM bịa, chỉ
đọc thẳng dữ liệu có cấu trúc trong DB (nhanh, không tốn quota, lặp lại bao
nhiêu lần cũng ra kết quả như nhau).

👉 Có thể thử thêm `/summary 30` để xem báo cáo 30 ngày gần nhất (cả hành
trình sau khi Bình An rời tổ chức) — minh họa tham số khoảng thời gian linh\hoạt.

---

## 🎬 Phần 2.6 — `/plan`: rà tác động TRƯỚC khi chốt kế hoạch

Đăng nhập `khoi` (Vol — phụ trách sân khấu), vào `/ask`, bật toggle **Plan**
(hoặc gõ thẳng `/plan ...`), rồi gõ:

```
/plan Tuần này em muốn đổi kế hoạch: bỏ buổi chạy thử âm thanh cuối cùng
để dành thời gian làm việc khác, vi ệc đó em thấy không cần thiết lắm.
```

**Kỳ vọng:** hệ thống **KHÔNG cho qua dễ dàng** — trả về cảnh báo dạng
⚠️/🛑 việc bỏ buổi chạy thử liên quan trực tiếp tới checklist trước đêm
diễn đã chiết Hạnh liệt kê (xem lại beat "Checklist trước đêm diễn"), nêu
rõ tác động + gợi ý xác minh, kèm trích nguồn.

👉 Điểm nhấn: `/plan` khác `/summary` Ở chỗ `/plan` DÙNG LLM để suy luận tác
động (có hậu kiểm chống bịa), còn `/summary` thuần RULE đọc DB — hai công
cụ bổ sung nhau: một để NHÌ N LẠI (báo cáo), một để NHÌN TỚI (rà trước khi hành động).

---

## 🎬 Wow moment 4 — Gmail THẬT: nhận tri thức từ 1 email THÔNG BÁO (không phải hội thoại)

Khác với Wow moment 3 (paste đoạn chat vào `/capture`), ở đây nguồn là **1 email
thật**, viết theo văn phong thông báo hành chính — KHÔNG phải hội thoại qua lại,
chỉ là 1 đoạn text báo tin 1 chiều. Mục đích: chứng minh hệ thống không chỉ
đọc được chat nội bộ, mà còn đọc được email thật gửi đi từ bất kỳ ai, miễn
có gắn nhãn **AIV**.

### Vì sao chỉ cần nhãn "AIV" là đủ, không cần đúng tên người gửi/nhận
Gmail connector lọc email bằng query dạng `{from:x to:x label:AIV} after:...`
— các điều kiện trong `{}` là **OR**, nên **chỉ cần gắn nhãn AIV** là email sẽ
được lấy về, KHÔNG cần người gửi/nhận trùng email thành viên trong hệ thống.
Sau đó `extract()` chỉ đọc **NỘI DUNG** email để bóc tri thức và nhận diện
tên người được NHẮC TỚI trong text (Khôi Nguyễn, Trang Lê...) so với roster
— không liên quan gì tới địa chỉ người gửi email thật. Nên bạn có thể dùng bất
kỳ tài khoản Gmail nào (email cá nhân của bạn) để gửi/nhận.

### Chuẩn bị (làm TRƯỚC buổi demo)
1. Đăng nhập `hanh`, vào `/capture`, bấm **Kết nối Gmail** — xác thực bằng
   chính tài khoản Gmail thật của bạn (cần `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`
   đã cấu hình — xem `SETUP-MAIL-DB.md`).
2. Tạo 1 nhãn (label) tên đúng **`AIV`** trong hộp Gmail đó.
3. Gửi 1 email THẬT từ chính tài khoản đó tới **bất kỳ địa chỉ nào** (gửi cho
chính mình là nhanh nhất), nội dung theo văn phong **thông báo**, không phải chat:

```
Tiêu đề: [AIV] Thông báo thay đổi nhân sự — Phụ trách Sân khấu Gala 2026

Kính gửi các bộ phận liên quan,

Ban tổ chức Đêm Nhạc Gây Quỹ AIV 2026 xin thông báo về việc điều chỉnh nhân
sự phụ trách như sau:

Do phát sinh công việc đột xuất, bạn Khôi Nguyễn sẽ không thể tiếp tục đảm
nhiệm vai trò phụ trách Sân khấu - Âm thanh - Ánh sáng cho đêm diễn chính thức.

Ban tổ chức CHỐT quyết định chuyển giao toàn bộ trách nhiệm phụ trách Sân
khấu - Âm thanh - Ánh sáng cho bạn Trang Lê kể từ hôm nay. Bạn Khôi Nguyễn có
trách nhiệm bàn giao đầy đủ checklist kỹ thuật cho bạn Trang Lê trước cuối tuần.

Mọi thắc mắc xin liên hệ Ban điều phối.

Trân trọng,
Ban tổ chức AIV Gala 2026
```

4. Vào Gmail, gắn nhãn **AIV** cho email vừa gửi (kéo thả hoặc chọn nhãn).

### Chạy lúc demo
1. Đăng nhập `hanh`, vào `/capture`, bấm **Đồng bộ** ở panel Gmail.
2. **Kỳ vọng:** xuất hiện 1 đề xuất (proposal) với ít nhất 1 item loại
   `decision`/`action_item` — nội dung đúng về việc chuyển giao phụ trách sân
   khấu từ Khôi sang Trang. Badge tác giả có thể hiện “CHƯA khớp — cần kiểm
   tra” (vì email thật không trùng địa chỉ nào trong roster) — không sao, vẫn
   chọn được để lưu; người đóng góp sẽ tự động gán cho **Hạnh** (người đang
   đăng nhập và bấm lưu) — hợp lý vì Hạnh (PM) chính là người ra thông báo này.
3. Tích chọn đề xuất, bấm **Lưu đề xuất đã chọn**.
4. Quay lại `/ask`, hỏi lại: *"Ai phụ trách phần sân khấu?"*
5. **Kỳ vọng:** câu trả lời đổi thành **Trang Lê**, kèm trích dẫn nguồn là
   chính email vừa đồng bộ (không phải tin nhắn Slack).

👉 Điểm nhấn khi nói với giám khảo: *"Hệ thống không chỉ đọc được chat nội
bộ do team tự dán vào, mà còn TỰ ĐỘNG hút được tri thức từ email thật đang nằm
rải rác trong hộp thư từng người — chỉ cần gắn 1 nhãn, không cần định dạng đặc
biệt gì, vẫn phát hiện được thay đổi nhân sự và phản ánh ngay vào câu trả lời."*

⚠️ **Lưu ý:** nếu không kịp cấu hình OAuth Gmail thật trước demo, có thể bỏ qua
Wow moment 4 và chỉ dùng Wow moment 3 (`/capture` dán text) — vẫn truyền tải đúng
điểm mấu chốt: nhập dữ liệu mới → câu trả lời đổi ngay.

---

## 🎬 Phần 3 — Không bịa khi không có dữ liệu

### Q9 (âm tính). "Kế hoạch tiệc after-party sau đêm diễn là gì?"
**Kỳ vọng:** *"Không tìm thấy thông tin trong bộ nhớ tổ chức."* — chứng minh
hệ thống không bịa khi không có căn cứ.

---

## Thứ tự chạy khi pitch (gợi ý ~8-9 phút)

1. Đăng nhập `hanh` (PM) → Q1 (deadline/milestone) — cho thấy hệ thống nắm
   toàn cảnh dự án chính xác.
2. Q2 (ai phụ trách sân khấu — ghi nhớ câu trả lời "Khôi").
3. Q4 (Bình An đã rời) — cú đấm cảm xúc institutional memory.
4. **`/summary`** — báo cáo tuần chuẩn hóa tự động, đánh đúng đề bài "không
   ai phải ngồi tổng hợp tay".
5. Đăng nhập `khoi` (Vol) → Q6, Q7, Q8 — cho thấy góc nhìn cá nhân hóa của
   tình nguyện viên: task của tôi, liên hệ ai để báo cáo/nhận việc.
6. **`/plan`** (vẫn đăng nhập `khoi`) — thử đề xuất bỏ buổi chạy thử âm thanh,
   bị hệ thống cảnh báo tác động — cho thấy không phải chỉ đọc lại, mà còn
   CHỦ ĐỘNG rà trước khi hành động.
7. Wow moment 3: `/capture` dán đoạn đổi người phụ trách sân khấu → quay lại
   `/ask` hỏi lại Q2 → câu trả lời đổi ngay — cú đấm kỹ thuật.
8. *(Tùy chọn, chỉ khi đã setup Gmail OAuth thật trước)* Wow moment 4:
   sync email có nhãn AIV → duyệt đề xuất → hỏi lại Q2 lần nữa — cho thấy
   cả email thật cũng nuôi được bộ nhớ tổ chức, không chỉ riêng chat dán tay.
9. Q9 (âm tính) — chốt niềm tin "không bịa".
