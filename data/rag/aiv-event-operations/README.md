# AI for Vietnam - Event Operations RAG Corpus

Bộ tài liệu này cung cấp nguồn tri thức nghiệp vụ về tổ chức sự kiện cho
OrgMemory. Nó được thiết kế để phục vụ đồng thời ba mục đích:

1. Làm dữ liệu tham chiếu có truy nguồn cho RAG.
2. Tạo tình huống có decision, blocker, risk, status, action item và duplication
   để kiểm thử Extraction Engine.
3. Cung cấp sổ tay và workbook có thể dùng như bộ mẫu vận hành sự kiện.

## Ranh giới sự thật

Mỗi tài liệu trong `manifest.json` có một trong ba nhãn:

- `factual`: chỉ tóm tắt thông tin công khai, kèm URL nguồn và ngày kiểm chứng.
- `hybrid`: khung nghiệp vụ được suy diễn từ bối cảnh công khai của AI for
  Vietnam, nhưng các quy tắc vận hành chỉ là đề xuất tham chiếu.
- `synthetic`: kịch bản, nhân sự demo, ngân sách, nhà cung cấp, địa điểm và sự cố
  hoàn toàn dùng cho test. Không được trình bày như sự thật công khai về AIV.

Ngày khóa dữ liệu công khai: **2026-07-18**.

## Cấu trúc

```text
data/rag/aiv-event-operations/
  manifest.json                # danh mục, provenance và thứ tự ingest
  expected-qa.json             # bộ câu hỏi kiểm thử RAG
  sources/factual/             # thông tin có nguồn công khai
  sources/hybrid/              # SOP đề xuất dựa trên bối cảnh AIV
  sources/synthetic/           # kịch bản vận hành và lịch sử thay đổi để test
  artifacts/                   # DOCX/XLSX dành cho người dùng
```

Markdown trong `sources/` là nguồn ingest. DOCX và XLSX là artefact phái sinh,
không ingest lại để tránh tạo bản sao semantic.

## Kiểm tra và nạp vào RAG

Kiểm tra corpus mà không cần DB hay Gemini:

```bash
npm run seed:aiv-events -- --dry-run
```

Nạp theo từng lô để giữ quota Gemini:

```bash
npm run seed:aiv-events -- --only factual --limit 2
npm run seed:aiv-events -- --only hybrid --limit 3
npm run seed:aiv-events -- --only synthetic --delay-ms 12000
```

Script sử dụng đúng luồng `analyze()` (extract + reconcile, chưa ghi DB), loại bỏ
candidate có verdict `duplicate`, sau đó mới gọi `commit()`. Mỗi item được gắn:

- `attributes.source_doc_id`
- `attributes.truth_status`
- `attributes.source_file`
- `attributes.event_id` nếu có
- `source_link` trỏ về tài liệu gốc

Nếu một tài liệu đã có item trong DB, script bỏ qua theo mặc định để có thể
resume. Dùng `--force` khi cần phân tích lại; reconcile vẫn ngăn duplicate được
commit.

## Nhân sự demo

Script tạo roster riêng cho các tài liệu synthetic: Mai Demo, Nam Demo, Linh
Demo, Hà Demo và Quang Demo. Quang Demo được đặt `active=false` để kiểm thử truy
hồi tri thức của người đã rời tổ chức. Đây không phải nhân sự thật của AIV.

## Nguyên tắc sử dụng

- Khi trả lời từ nguồn `synthetic`, phải nói rõ "theo kịch bản demo".
- Không dùng tên người thật làm owner cho decision synthetic.
- Không sửa nhãn provenance để biến nội dung giả lập thành factual.
- Khi cập nhật thông tin công khai, bổ sung URL, ngày kiểm chứng và đổi
  `factual_cutoff` trong manifest.
