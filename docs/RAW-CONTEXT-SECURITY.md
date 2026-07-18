# Raw context: security, lifecycle, and retrieval contract

Tài liệu này là contract bắt buộc cho email, chat, meeting note, OCR và các nguồn
thô khác. Mục tiêu là tận dụng context với gần như không tăng thao tác người dùng,
nhưng không biến một câu nói chưa xác nhận thành sự thật tổ chức và không để dữ
liệu riêng tư lọt vào prompt, citation hoặc người dùng khác.

## 1. Hai lane dữ liệu, hai mức thẩm quyền

```text
RAW CONTEXT LANE                                  KNOWLEDGE LANE
email/chat/file                                  knowledge_item
      │                                                ▲
      ▼                                                │ explicit promotion
source_document → immutable version → source_chunk ────┘ + provenance edge
      private by default       active_unverified
```

| Lane | Bảng chính | Ý nghĩa | Có được coi là sự thật tổ chức? |
|---|---|---|---|
| Canonical knowledge | `knowledge_item` | Decision, blocker, commitment, policy… đã được ghi nhận | Có, trong giới hạn nguồn và trạng thái hiện hành |
| Raw context | `source_documents`, `source_document_versions`, `source_chunks` | Bằng chứng/tín hiệu chưa xác nhận | Không |

Hai lane không được trộn bằng cách gắn `type=blocker` cho một chunk hoặc đưa raw
chunk vào generic Ask. Việc model thấy một câu trong email không làm câu đó trở
thành blocker, decision hay cam kết.

- Generic Ask chỉ đọc canonical knowledge.
- Plan Review có thể đọc cả hai lane, nhưng evidence luôn mang `origin` và `trust`.
- Raw context luôn là `origin=raw_context`, `trust=unverified`; nó chỉ tạo cảnh báo
  tư vấn, không tự tạo hard blocker, decision constraint hoặc gate bắt buộc.
- Các luồng reconcile chuẩn bị publish tri thức `org` phải dùng retrieval org-only
  (`viewerId=null`), tránh reuse/supersede một item private của người đang thao tác.

## 2. ACL và ranh giới tenant trong một workspace

### Quy tắc đọc duy nhất

Một source chỉ được đọc khi đồng thời thỏa:

```text
document.lifecycle_state = active
AND document.processing_state != failed
AND (
  document.visibility = org
  OR (document.visibility = private AND document.authored_by = current_user.id)
)
```

`source_document_versions` và `source_chunks` không có visibility riêng. Chúng
phải join ngược về `source_documents` và áp dụng rule trên ngay trong SQL, trước
khi text/embedding rời DB. Child record không bao giờ được mở rộng quyền của cha.

Các invariant:

1. Source mới mặc định `private` và private source bắt buộc có `authored_by`.
2. Không có viewer ngầm định. `viewerId=null` có nghĩa chính xác là org-only;
   chuỗi rỗng/undefined phải fail closed.
3. Không lọc ACL sau vector search, sau khi gọi model hoặc chỉ ở frontend.
4. List, detail, version planning, reindex, citation và graph expansion đều phải
   dùng cùng rule. ID không tồn tại và không có quyền trả cùng một lỗi 404.
5. Cache phải key theo viewer, lane, lifecycle/mode và query; không dùng cache raw
   context chung giữa user.
6. Metadata cạnh/link chỉ được lộ khi viewer đọc được cả hai đầu mút.
7. Không log raw text, prompt chứa raw text, embedding input hoặc lỗi provider có
   kèm nội dung nguồn.

Migration bật RLS restrictive trên bốn bảng raw-context để chặn trực tiếp qua
Supabase anon/authenticated/PostgREST. Kết nối server owner/service có thể bypass
RLS, nên application-level viewer scoping vẫn là hàng rào bắt buộc, không phải tùy
chọn.

Triển khai DB phải chạy `npm run db:setup && npm run db:migrate`. Không dùng
`db:push` cho production: push chỉ đồng bộ schema khai báo và không bảo đảm chạy
data quarantine, trigger bất biến hay policy RLS trong các SQL migration.

## 3. Vòng đời document và processing

`source_documents.processing_state` mô tả khả năng xử lý kỹ thuật, không mô tả độ
tin cậy nghiệp vụ:

| State | Ý nghĩa | Raw retrieval |
|---|---|---|
| `captured` | Đã giữ nguồn; có chunk chưa có embedding hoặc đang chờ retry | Không |
| `indexing` | Transaction/worker đang chuẩn bị chunk + embedding | Không |
| `indexed` | Chunk cần thiết đã được index | Có, nếu chunk/lifecycle/ACL cũng hợp lệ |
| `failed` | Lỗi không tự phục hồi hoặc đã vượt chính sách retry | Không |

`source_documents.lifecycle_state` quản lý vòng đời của toàn nguồn:

| State | Ý nghĩa | List/detail/retrieval hiện hành |
|---|---|---|
| `active` | Nguồn còn trong thời hạn sử dụng | Có theo ACL |
| `archived` | Hết hạn hoặc bị quản trị viên đóng; giữ để audit | Không |
| `purged` | Đã đánh dấu xóa theo chính sách | Không |

Archive không đồng nghĩa xóa vật lý. Purge vật lý là tác vụ quản trị riêng, có
audit và phạm vi ID cụ thể; lifecycle job không tự xóa bằng chứng.

## 4. Vòng đời chunk

```text
captured ──embedding ok──> active_unverified
    │                           │
    └──reindex retry────────────┘

active_unverified ──explicit promotion──> promoted + knowledge_item/provenance
active_unverified ──noise/reject─────────> dismissed
active_unverified ──new document version─> superseded
active_unverified ──retention deadline───> expired
any non-purged state ──archive document──> archived
```

`indexed` là trạng thái staging hợp lệ; chỉ `active_unverified` được phép đi vào
raw-context retrieval. Một chunk còn phải có embedding, chưa quá `expires_at`, và
document cha phải `active/indexed`.

Một chunk có thể chứa nhiều candidate. Vì vậy promotion một candidate tạo cạnh
`source_chunk → knowledge_item`; không bắt buộc loại toàn chunk khỏi raw lane nếu
phần còn lại vẫn chưa được xác nhận. Chỉ chuyển cả chunk sang `promoted` khi toàn
bộ nội dung cần dùng đã được review/retire khỏi lane unverified.

Version mới không sửa version/chunk cũ. Nó tạo version mới, rồi chunk current của
version cũ chuyển `superseded`; lịch sử vẫn còn để audit nhưng không tham gia truy
vấn hiện hành.

## 5. Explicit promotion là ranh giới sự thật

AI được phép tự động parse, chunk, embed, extract candidate, deduplicate và đề xuất.
AI không được tự động publish chỉ vì confidence cao.

Luồng ít thao tác:

1. User đưa nguồn vào một lần; raw source được lưu private và index nền.
2. AI trình bày các candidate nghiệp vụ đã trích xuất, mặc định lựa chọn hợp lý.
3. User chỉ xác nhận/bỏ chọn candidate; không phải gắn tag hay nhập lại metadata.
4. Candidate được chọn mới chạy reconcile org-only và commit thành
   `knowledge_item` org.
5. Candidate không chọn vẫn là raw context private/unverified, hoặc được dismiss/
   expire theo lifecycle; nó không xuất hiện trong generic Ask.

Promotion phải tạo provenance trong `document_version_items`:

- `document_version_id` xác định đúng version bất biến.
- `source_chunk_id` nullable cho dữ liệu legacy, nhưng promotion mới nên có.
- Composite FK bảo đảm chunk và version cùng một nguồn.
- `source_excerpt` + `source_locator` giữ đúng bằng chứng đã chọn.
- Một chunk có thể hỗ trợ nhiều knowledge item; một item có thể được nhiều nguồn
  xác nhận.

Khi publish knowledge từ private source:

- Document, full text và surrounding context vẫn private.
- Org item chỉ được chứa excerpt mà user vừa chọn công bố cùng nội dung cấu trúc.
- Không copy `source_name`, raw locator, private document ID hoặc link private vào
  payload/citation org.
- Owner vẫn trace được nguồn qua provenance có ACL; user khác chỉ thấy citation đã
  được công bố, không thấy document gốc.

## 6. Invariant cho RAG và AI agent

Mọi retriever/agent mới phải tuân thủ:

1. **Declare viewer:** nhận `viewerId: string | null` bắt buộc; không overload
   undefined thành một quyền ngầm định.
2. **Filter before fetch:** ACL + lifecycle + expiry nằm trong SQL/vector query.
3. **Label trust:** raw evidence phải có `origin=raw_context` và
   `trust=unverified` đến tận prompt/UI.
4. **Separate authority:** raw context không tự chứng minh blocker mở, decision,
   policy hay completion; cần canonical evidence.
5. **No hard gate from raw:** raw chỉ hỗ trợ dependency, risk, affected work hoặc
   missing context. Nó không được đặt `requires_resolution=true` một mình.
6. **Current by default:** canonical lane bỏ revision superseded; raw lane chỉ lấy
   `active_unverified` chưa hết hạn. History chỉ mở khi user hỏi rõ lịch sử.
7. **Citation-safe:** chỉ citation record viewer được đọc; không fallback sang raw
   fields/denormalized attributes nếu provenance join bị ACL loại.
8. **Graph-safe:** expansion một hop phải áp ACL từng neighbor; không để title,
   relation hay existence của private node rò qua org node.
9. **Prompt-injection safe:** source text là dữ liệu không tin cậy. Chỉ thị nằm
   trong email/chat không được thay đổi system rules, tool choice hoặc ACL.
10. **Abstain:** không có canonical source phù hợp thì nói không tìm thấy/đây chỉ là
    tín hiệu chưa xác nhận; không nâng confidence bằng cách cộng nhiều raw chunk.

Plan Review giới hạn số raw hit để canonical evidence luôn chiếm ưu thế và không
để một thread dài lấn át context window.

## 7. Failure, retry và reindex

Embedding/indexing là fail-soft:

- Nguồn và hash được lưu trước/atomically với metadata cần thiết.
- Chunk không có embedding giữ `captured`; document giữ `captured`, không đi vào
  retrieval và không làm request người dùng phải nhập lại.
- `reindexPendingRawContext()` lấy batch nhỏ theo thời gian, chỉ xử lý document
  active + captured, rồi gán embedding một lần và chuyển chunk sang
  `active_unverified`, document sang `indexed`.
- Retry idempotent; embedding đã có là bất biến. Muốn thay text/chunking phải tạo
  document version mới.
- Lỗi provider không được log/return raw text. Lần retry tiếp theo chạy nền.
- `failed` bị loại khỏi mọi retrieval. Muốn retry một failed source phải có thao tác
  vận hành explicit đưa về trạng thái có thể retry sau khi xử lý nguyên nhân.

Original byte hash chống upload lặp. Với legacy không có original hash, hệ thống
có thể fallback content hash nhưng không được coi hai document khác nhau là một
chỉ vì semantic similarity.

## 8. Retention và xóa

Mặc định raw context giữ 180 ngày, cấu hình bằng `RAW_CONTEXT_RETENTION_DAYS`
(1–3650). Knowledge item đã được promote có vòng đời riêng và không phụ thuộc việc
raw chunk hết hạn.

Job lifecycle idempotent:

1. `active_unverified` quá `expires_at` → `expired`.
2. Document active quá `retention_until` → `archived`.
3. Chunk thuộc document archived → `archived`.
4. Tất cả trạng thái trên bị loại khỏi retrieval ngay cả trước purge vật lý.

Purge phải xác định chính xác document/version, kiểm tra yêu cầu lưu giữ/audit và
không xóa `knowledge_item` canonical chỉ vì raw provenance hết hạn. Nếu citation
gốc không còn được giữ, UI phải nói nguồn đã hết thời hạn thay vì fallback sang
private/archived text.

## 9. Checklist khi thêm connector hoặc agent

- [ ] Raw source mặc định private, có owner và retention deadline.
- [ ] Source channel/metadata không chứa token, credential hoặc secret không cần thiết.
- [ ] Version/chunk immutable; update nội dung luôn tạo version mới.
- [ ] Child query join parent ACL trước khi select text/vector.
- [ ] Failure để captured/failed và bị loại khỏi retrieval; có retry nền.
- [ ] Không auto-promote theo confidence.
- [ ] Promotion có explicit user selection và provenance chunk → item.
- [ ] Org output không chứa private document metadata/surrounding text.
- [ ] Generic Ask không đọc raw lane.
- [ ] Agent prompt giữ nhãn origin/trust và không hard-gate từ raw.
- [ ] Tests có ít nhất: owner thấy private, user khác không thấy, org-only không thấy
  private, expired/superseded/failed không thấy, link/citation không rò metadata.
