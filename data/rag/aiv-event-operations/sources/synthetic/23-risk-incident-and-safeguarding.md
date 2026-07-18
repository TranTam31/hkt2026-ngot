# Risk Register, Incident Response và Safeguarding

**DỮ LIỆU SYNTHETIC:** Tài liệu chỉ dành cho kịch bản AIV-OID-2026. Không thay
thế tư vấn pháp lý, y tế hoặc chính sách chính thức của AIV.

**Owner:** Nam Demo
**Incident Commander ngày D:** Nam Demo
**Approver:** Mai Demo
**Phiên bản:** 2.4 - 20/08/2026

## 1. Thang đánh giá

Likelihood và impact dùng thang 1-5. Risk score bằng likelihood nhân impact.
Mức 15-25 là high, 8-14 là medium, 1-7 là low. Blocker được quản lý riêng: đó là
điều khiến một công việc không thể tiến cho tới khi được gỡ.

Incident severity:

- **Critical:** đe dọa tính mạng, sơ tán, vi phạm dữ liệu nghiêm trọng hoặc sự
  kiện phải dừng.
- **High:** ảnh hưởng lớn tới một khu vực/chương trình, cần lead response ngay.
- **Medium:** gián đoạn có kiểm soát, xử lý bởi workstream lead.
- **Low:** vấn đề dịch vụ nhỏ, ghi log và sửa tại chỗ.

## 2. Risk register hiện hành

| ID | Risk | L | I | Score | Owner | Giảm thiểu | Trigger |
|---|---|---:|---:|---:|---|---|---|
| R01 | Mất internet chính | 3 | 5 | 15 | Tech Lead | Hai ISP, local recording, slate | Packet loss >5% trong 2 phút |
| R02 | Speaker keynote hủy sát giờ | 3 | 4 | 12 | Program Lead | Remote option, fireside backup | Không xác nhận T-24h |
| R03 | Queue check-in quá 10 phút | 3 | 3 | 9 | Hà Demo | 6 line, pre-check, exception desk | >70 người trong queue |
| R04 | Mưa lớn làm attendee đến trễ | 3 | 3 | 9 | Nam Demo | Reminder, covered drop-off | Cảnh báo thời tiết màu cam |
| R05 | Lộ dữ liệu đăng ký | 2 | 5 | 10 | Data Lead | Least privilege, no export, audit | Link/file gửi sai người |
| R06 | Thiếu volunteer ca sáng | 3 | 3 | 9 | Hà Demo | Backup pool 20% | Dưới 30 người trained |
| R07 | Nội dung diễn giả có claim chưa nguồn | 3 | 4 | 12 | Program Lead | Slide review, moderator brief | Slide nộp sau freeze |
| R08 | Catering thiếu dietary meal | 2 | 3 | 6 | Logistics | Mã suất, buffer 10% | Count mismatch T-24h |
| R09 | Đối tác yêu cầu quyền lợi ngoài agreement | 3 | 3 | 9 | Partnerships | Benefit tracker, change control | Yêu cầu sau T-7 ngày |
| R10 | Người tham dự bị quấy rối | 2 | 5 | 10 | Safeguarding Lead | Code of conduct, reporting route | Báo cáo trực tiếp/ẩn danh |

## 3. Blocker hiện hành

**B01 - Technical sign-off livestream bị chặn.** Bộ chuyển nguồn dự phòng chưa
tương thích với encoder nên Tech Lead không thể ký technical readiness. Owner là
Nam Demo; deadline 24/08/2026 lúc 17:00; severity high. Điều kiện gỡ blocker là
test pass 45 phút có tải hoặc kích hoạt hợp đồng thuê encoder kit dự phòng.

Rủi ro mưa R04 không phải blocker vì mọi công việc vẫn có thể tiến. Thiếu người
biết ngôn ngữ ký hiệu cũng đang là risk về accessibility, không phải blocker cho
toàn bộ sự kiện.

## 4. Incident command

Người phát hiện báo Room/Workstream Captain. Captain thực hiện hành động an toàn
tức thời và báo Incident Commander. Incident Commander phân loại severity, mở
incident log, chỉ định owner và báo Event Director. Communications Lead chuẩn bị
thông điệp; chỉ phát hành khi fact được xác nhận.

Một incident log tối thiểu có: thời gian, người báo, địa điểm, fact đã biết, điều
chưa biết, hành động, quyết định, người bị ảnh hưởng, evidence, người phát ngôn
và follow-up.

## 5. Playbook mất điện hoặc AV

Stage Manager dừng cue mới và giữ MC ở thông điệp trung lập. Tech Lead xác định
phạm vi, chuyển UPS/backup và ước tính thời gian. Nếu khôi phục dưới 5 phút, MC
tiếp tục sau xác nhận. Nếu trên 5 phút, Event Director chuyển sang break hoặc
phiên không phụ thuộc AV. Nếu có khói, mùi cháy hoặc nguy cơ điện, Incident
Commander sơ tán khu vực; không ưu tiên giữ chương trình.

## 6. Playbook mất livestream

Tech Lead chuyển sang đường phụ và slate. Communications không đăng suy đoán.
Nếu mất cả hai đường trên 10 phút, dừng live, ghi local và cập nhật kênh chính
rằng recording sẽ được xử lý sau. Không dùng hotspot cá nhân cho production vì
không có kiểm soát bảo mật và chất lượng.

## 7. Playbook y tế

Người đầu tiên bảo đảm khu vực an toàn, gọi nhân viên sơ cứu/khẩn cấp và giữ lối
tiếp cận. Không di chuyển người bị nạn trừ khi có nguy hiểm trực tiếp. Một người
đón lực lượng y tế tại cửa, một người bảo vệ riêng tư, một người ghi timeline.
Không chụp ảnh hoặc đưa tên người bị nạn vào nhóm chat rộng.

## 8. Playbook safeguarding

Người nhận báo cáo lắng nghe, không chất vấn, không hứa giữ bí mật tuyệt đối và
không hòa giải tại chỗ. Hỏi nhu cầu an toàn trước mắt, ghi thông tin tối thiểu và
chuyển Safeguarding Lead. Người bị tố cáo có thể bị tách khỏi khu vực trong khi
đánh giá. Quyết định liên hệ cơ quan chức năng thuộc Incident Commander cùng
người có thẩm quyền và phải ưu tiên nghĩa vụ pháp lý/an toàn.

## 9. Playbook vi phạm dữ liệu

Data Lead thu hồi quyền, khóa link/file, bảo toàn log và xác định loại dữ liệu,
số người bị ảnh hưởng, người đã truy cập và thời gian. Không xóa evidence. Event
Director và Compliance quyết định thông báo theo nghĩa vụ áp dụng. Communications
chỉ dùng số liệu đã xác nhận.

## 10. Sơ tán

Khi venue hoặc Incident Commander ra lệnh, Stage Manager dừng chương trình và MC
đọc hướng dẫn ngắn. Volunteer chỉ đường, không quay lại lấy tài sản. Captain
kiểm tra khu mình nếu an toàn và báo headcount tại điểm tập kết. Chỉ venue hoặc
Incident Commander cho phép quay lại.

## 11. Business continuity

Thứ tự ưu tiên: an toàn con người, bảo vệ dữ liệu, duy trì thông tin chính xác,
duy trì chương trình cốt lõi, quyền lợi đối tác và chi phí. Event Director có thể
cắt booth activation, networking hoặc recording để giữ an toàn và chương trình
cốt lõi; mọi thay đổi phải được ghi trong decision log.

## 12. Post-incident

Incident high/critical cần hot debrief trong 24 giờ và review nguyên nhân trong
5 ngày làm việc. Action phải có owner/deadline. Tài liệu nhạy cảm được lưu hạn
chế; knowledge base chỉ nhận bài học đã ẩn thông tin cá nhân.
