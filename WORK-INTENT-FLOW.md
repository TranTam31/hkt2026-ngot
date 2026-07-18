# Work-intent preflight

Luồng này kiểm tra một dự định trước khi nó trở thành cam kết trong bộ nhớ tổ chức.
Nó không coi kho dữ liệu là trọng tài đúng/sai; kết quả chỉ phản ánh các sự kiện đã
được ghi nhận và luôn giữ citation.

## Hai retrieval lane

Preflight ưu tiên `knowledge_item` canonical nhưng có thể bổ sung raw context của
đúng người đang thao tác. Raw evidence luôn mang
`origin=raw_context/trust=unverified`, chỉ dùng làm cảnh báo tư vấn; nó không tự
chứng minh hard blocker/decision constraint và không được mở gate bắt buộc.
Generic Ask không đọc raw lane. Candidate chuẩn bị publish org phải reconcile
org-only để không reuse/supersede private knowledge.

Nguồn email/chat/file mặc định private, kế thừa ACL từ document xuống version và
chunk. Chỉ candidate được user chọn mới promote thành tri thức org; document gốc
vẫn private và provenance không được làm lộ surrounding context. Contract đầy đủ
về ACL, lifecycle, retention, reindex và citation nằm tại
[`docs/RAW-CONTEXT-SECURITY.md`](docs/RAW-CONTEXT-SECURITY.md).

## Luồng API

1. `POST /api/capture/plan/review` với `{ proposal }`
   - Bóc `PlanProfile` có cấu trúc.
   - Hybrid retrieve blocker mở, work đang mở, decision/risk/status + semantic hits.
   - Trả `review`, `evidence`, và review token ký HMAC; chưa ghi DB.
2. `POST /api/capture/plan/confirm` với `{ proposal, reviewToken, resolutions }`
   - Verify user/hash/expiry và tính lại gate ở server.
   - Trả confirmation token chỉ khi mọi finding bắt buộc đã có disposition + note.
3. `POST /api/capture/plan/finalize` với `{ proposal, confirmationToken, finalText }`
   - Verify gate từ signed claims.
   - Cho `finalText` chạy qua extraction/reconcile/commit chung.
   - Lưu `work_intent` audit và nối các item cuối với nguồn ảnh hưởng.

## Dữ liệu được lưu khi finalize

- `knowledge_item.type = work_intent`: proposal nguyên văn trong `source_text`;
  `attributes` giữ `schema_version=work_intent.v1`, `workflow_id`, PlanProfile,
  review findings, resolution, full final text và lifecycle.
- Các item nghiệp vụ cuối: giữ type do extraction phân loại (`action_item`,
  `decision`, `risk`, ...), `schema_version=confirmed_work.v1`, cùng `workflow_id`,
  `work_intent_id`, `commitment_state=confirmed`; `source_text` là toàn bộ phần chốt,
  còn span hẹp nằm ở `attributes.source_excerpt`.
- `item_links`: `finalized_as`/`derived_from` cho provenance và các cạnh tác động
  như `constrained_by`, `depends_on`, `overlaps`, `conflicts_with`, `affects`,
  `governed_by`, `exposed_to`.

## Cấu hình và kiểm tra

Đặt `WORK_INTENT_TOKEN_SECRET` tối thiểu 32 bytes khi deploy. Local demo có thể
fallback sang `GEMINI_API_KEY`.

```bash
npm run test:work-intent
npm run build
```
