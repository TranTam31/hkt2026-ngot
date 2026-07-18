# AGENTS.md

> Hướng dẫn cho coding agent làm việc trên dự án này.
> Đọc kỹ toàn bộ file trước khi viết code. File này chứa **bản chất bài toán**,
> **các quyết định thiết kế đã chốt**, và **những cái bẫy cần tránh**.

---

## 1. Bối cảnh & Bản chất bài toán

Dự án được xây cho hackathon (48h) theo đề bài **Cross Team Operation Management
and Communications** của một NPO (AIV) có nhiều team + đội tình nguyện viên luân
chuyển liên tục.

**Pain point trung tâm:** _Institutional memory hiện nằm trong đầu người, không
nằm trong hệ thống._ Khi người rời tổ chức / tình nguyện viên xoay vòng, tổ chức
mất context và tri thức lịch sử vì chúng chưa bao giờ được ghi lại bền vững.

Ba nỗi đau cụ thể:
1. **Status update thủ công** — tốn công, không chuẩn hóa, không real-time.
2. **Blocker nổi lên quá muộn** — khi phát hiện thì đã trễ.
3. **Quyết định phải giải thích lại nhiều lần** — context rải rác khắp
   chat/email/meeting notes; người mới không tra được "vì sao".

Hệ quả: vài người thành **single point of failure**; mỗi tuần phải dựng lại
"bức tranh chung" một cách thủ công.

**Bốn khâu của giải pháp (mental model xuyên suốt):**

```
CAPTURE  →  STRUCTURE  →  SURFACE  →  RETRIEVE
(bắt lấy)   (cấu trúc)    (đẩy lên)   (truy hồi)
   ↑ khâu khó & khác biệt nhất        ↑ đây mới là RAG (chỉ 1/4)
```

## 2. Định vị sản phẩm (đọc trước khi code bất cứ thứ gì)

**Sản phẩm KHÔNG phải một chatbot.** Nó là **một HỆ THỐNG trí nhớ tổ chức**
trong đó hỏi-đáp (RAG) chỉ là **một cửa ra ở khâu cuối**.

Câu định vị chính thức:

> "Một hệ thống biến những cuộc trò chuyện rải rác thành trí nhớ tổ chức có
> cấu trúc — tự bắt lấy quyết định & blocker, chủ động cảnh báo sớm, và không
> bao giờ mất đi khi người rời tổ chức. Và tất nhiên, bạn hỏi được bất cứ điều gì."

**Tài sản lõi = Extraction Engine + Kho tri thức có cấu trúc.** Chatbot chỉ
là bề mặt để show. Đừng nhầm bề mặt với lõi.

**Tiêu chí chấm nghiêng về IMPACT/ý tưởng** → ưu tiên khâu CAPTURE + cấu trúc hóa
+ proactive surfacing (nơi tạo khác biệt & giá trị), không phải chất lượng bot.

**Ba "wow" liên hoàn của demo:**
1. Dán đoạn chat lộn xộn → hệ thống bóc ra decision + blocker + status có cấu trúc.
2. Dashboard tự nổi bật blocker + digest tuần (proactive).
3. Hỏi "sao ta chọn vendor A" → trả lời **kèm trích dẫn nguồn** + "quyết định
   bởi Alice (đã rời tổ chức), tuần 3" — cú chốt cảm xúc.

## 3. Kiến trúc hệ thống (4 tầng)

```
TẦNG 1 — CAPTURE (đầu vào, "công sức ~0")
  • Paste-in (textarea)            ← làm TRƯỚC, chắc kèo demo
  • Extract-from-update (form)      ← status tuần đổ qua cùng engine
  • Slack/Discord /command + emoji  ← nếu dư giờ; "bằng chứng cắm được"
        ↓ (cả 3 nguồn đổ về CÙNG một engine)
TẦNG 2 — EXTRACTION ENGINE (trái tim)
  raw text → LLM (structured output) → validate schema → phân loại + bóc field
        ↓
TẦNG 3 — MEMORY STORE (kho có cấu trúc)
  Supabase Postgres (bảng knowledge_item + users...) + pgvector (embedding)
        ↓
TẦNG 4 — SURFACE & RETRIEVE (đầu ra)
  Dashboard | Weekly digest | Blocker alert | Ask (RAG + citation)
```

**Nguyên tắc kiến trúc (bắt buộc tuân thủ):**
1. **Một engine, nhiều nguồn** — mọi input đổ về 1 chỗ extract. Không viết
   logic riêng cho từng nguồn.
2. **Luôn lưu source gốc** — mọi bản ghi phải truy được về `source_text`
   (chống bịa + tạo citation).
3. **DB có cấu trúc là nguồn chân lý** — digest/dashboard/RAG đều đọc từ đây,
   KHÔNG xử lý lại raw.
4. **RAG dựng cuối cùng** — nó chỉ là view; hết giờ cắt nó câu chuyện vẫn nguyên.

## 4. Mô hình dữ liệu (Tầng 3 — Memory Store)

**Quyết định cốt lõi:** KHÔNG dùng nhiều bảng cứng (decision/blocker/status riêng).
Dùng **MỘT bảng `knowledge_item` với `type` mở + `attributes` JSONB + `embedding`**.
Lý do: vừa có sức mạnh query của RDB, vừa mềm dẻo (thêm type mới = 0 migration).
Tránh RDB "fix cứng" và tránh vector-only (mất query → không làm được dashboard).

```sql
-- Người: KHÔNG BAO GIỜ XÓA, chỉ set active=false khi rời đi
users(
  id, name, email, team_id, role,
  active      boolean,   -- false = đã rời tổ chức (vẫn giữ tri thức họ đóng góp)
  aliases     jsonb      -- ["Alice","chị Alice","A.N"] — tích lũy dần cho resolution
)

teams(id, name)

-- Kho tri thức chung: MỘT bảng cho MỌI loại tri thức
knowledge_item(
  id,
  type          text,   -- ENUM MỞ: 'decision'|'blocker'|'status'|'risk'|
                        --           'question'|'action_item'|'duplication'|... (thêm không cần đổi schema)
  title         text,
  body          text,   -- nội dung đã cấu trúc hóa
  attributes    jsonb,  -- field riêng theo type (xem §6)
  source_text   text,   -- RAW gốc (chống bịa + citation) — BẮT BUỘC
  source_link   text,
  authored_by   → users.id,   -- ai đóng góp (authorship = chống single-point-of-failure)
  team_id       → teams.id,
  visibility    text,   -- 'private' | 'org'   (3 tầng sở hữu gộp lại 1 cột)
  created_at    timestamptz,
  embedding     vector  -- pgvector, cho semantic search
)

-- Quan hệ người ↔ item; CHỊU ĐƯỢC null (entity resolution chưa xong)
item_people(
  item_id     → knowledge_item.id,
  user_id     → users.id  NULL,   -- null = chưa resolve được
  raw_name    text,               -- LUÔN giữ tên thô từ text (không mất thông tin)
  relation    text,               -- 'owner'|'mentioned'|'raised_by'
  resolved    boolean
)

-- Nối các mẩu tri thức với nhau (blocker↔decision, duplication↔duplication)
item_links(from_id, to_id, relation)  -- relation: 'blocks'|'caused_by'|'depends_on'|'duplicates'|'relates_to'
```

**DNA của "trí nhớ truy nguồn được":** mọi item luôn có `source_text` +
`authored_by` + `embedding`. Đừng bao giờ tạo item thiếu `source_text`.

## 5. Extraction Engine (Tầng 2 — trái tim)

> **CẬP NHẬT (context-aware capture):** luồng capture giờ là **2 bước có duyệt** (human-in-the-loop),
> KHÔNG lưu thẳng. Sau khi `extract()`, mỗi candidate được **đối chiếu với kho tri
> thức đã có** (`reconcile()`): embed candidate → vector search item cũ liên quan →
> LLM phân loại quan hệ: `new` | `duplicate` | `supersedes` (mâu thuẫn/thay thế) |
> `relates_to`. Kết quả hiện lên UI (`/capture`) kèm cảnh báo + item cũ liên quan;
> người dùng chọn item nào lưu rồi mới `commit()`.
>
> **Nguyên tắc sự thật:** DB là "nguồn sự thật đã GHI NHẬN", KHÔNG phải trọng tài
> đúng/sai. Data mới mâu thuẫn với quá khứ **VẪN được tạo** (vì phản ánh thực tế
> hiện tại), được gắn `item_link` quan hệ `supersedes` tới item cũ, và item cũ bị
> đánh dấu `attributes.superseded=true` (KHÔNG xóa — giữ lịch sử "vì sao đổi").
> Duplicate → không tạo bản sao. File: `extraction/reconcile.ts`, `extraction/pipeline.ts`
> (`analyze` = extract+reconcile không ghi DB; `commit` = ghi + tạo link + đánh dấu).

Lõi thực sự của sản phẩm. Luồng:

```
raw text
  → LLM call với STRUCTURED OUTPUT (JSON mode / function calling) — KHÔNG parse text tự do
  → nhúng ROSTER (danh bạ user + aliases) vào prompt để LLM đối chiếu
  → phân loại từng mẩu: decision | blocker | status | risk | ... | noise(bỏ)
  → bóc field theo type + nhận diện người (author/owner/mentioned)
  → validate bằng schema (Zod/Pydantic)
  → field thiếu → đánh dấu "needs review", KHÔNG bịa
  → lưu knowledge_item + tạo embedding
```

Output mong đợi (ví dụ):

```json
{
  "items": [{
    "type": "blocker",
    "title": "...",
    "body": "...",
    "attributes": {
      "blocked_thing": "Ra mắt landing page",
      "cause": "Chờ team Design duyệt banner",
      "cause_type": "decision",     // dependency|resource|decision|people
      "severity": "high"
    },
    "people": [
      {"user_id": "u2", "raw_name": "Bob", "relation": "owner", "resolved": true},
      {"user_id": null, "raw_name": "bạn bên design", "relation": "mentioned", "resolved": false}
    ],
    "source_span": "đoạn text gốc tương ứng"
  }]
}
```

**Quy tắc extraction bắt buộc:**
- `type` là enum **mở**: gợi ý vài loại phổ biến trong prompt nhưng cho phép LLM đề xuất loại mới.
- **Cho phép `user_id=null`** khi không chắc — ép đoán = gán sai người = tệ hơn null.
- **Luôn giữ `raw_name` và `source_span`.**
- Phân biệt blocker vs risk vs duplication (xem §6) — đừng gộp hết vào blocker.

### 5.1. Preflight cho kế hoạch/cam kết (work-intent workflow)

Luồng `/capture` có hai nhánh rõ nghĩa:

1. **Kiểm tra kế hoạch:** proposal chỉ là ý định nháp, CHƯA phải sự thật/cam kết
   của tổ chức nên không được ghi vào org RAG ngay.
2. **Ghi nhận nội dung đã xảy ra:** giữ luồng extract → reconcile → human review → commit.

Nhánh kế hoạch đi qua bốn bước bắt buộc:

```
PROPOSAL → EXTRACT PLAN → HYBRID IMPACT REVIEW → CONFIRM EACH FINDING → FINAL COMMIT
```

- Impact review kết hợp semantic retrieval với lát cắt có cấu trúc: blocker mở,
  action/commitment chưa xong, decision/risk/status hiện hành; hydrate author,
  team, item_people và item_links một bước.
- Mọi kết luận ảnh hưởng phải có `evidence_ids` trỏ tới `knowledge_item` thật.
  Suy luận phải ghi `grounding='inference'`; `hard_blocker` chỉ hợp lệ khi có
  blocker unresolved làm nguồn. Không gọi kết quả là "an toàn/được duyệt" — chỉ
  được nói "chưa thấy xung đột trong tri thức hiện có".
- Proposal/review được ràng buộc bằng token HMAC theo user + hash proposal + expiry.
  Client không thể tự bật bước final bằng một boolean. Mọi finding
  `requires_resolution=true` cần disposition + note; hard blocker critical chỉ
  chấp nhận `resolved`.
- Chỉ sau final mới lưu: một `work_intent` giữ proposal gốc + review/resolution
  audit, và nội dung final vẫn chạy qua `analyze()`/`commit()` chung để tạo các
  item nghiệp vụ. Các item được nối bằng `item_links` (`derived_from`,
  `finalized_as`, `depends_on`, `constrained_by`, `overlaps`, `affects`, ...).
- Contract JSONB phải có `schema_version` + `workflow_id`; source proposal và
  source final đều phải giữ nguyên văn. Draft/finalizing để `private`, chỉ chuyển
  `work_intent` sang `org` sau khi workflow hoàn tất.

### 5.2. Raw context không phải tri thức chuẩn

Email/chat/file được lưu ở lane `source_document → version → source_chunk`, mặc
định `private`; version/chunk kế thừa ACL từ document và không có quyền độc lập.
Generic Ask chỉ đọc `knowledge_item`. Plan Review được dùng raw context của đúng
viewer nhưng phải giữ `origin=raw_context`, `trust=unverified`; raw evidence không
được tự tạo hard blocker, decision constraint hoặc gate bắt buộc.

AI được tự động chunk/embed/extract, nhưng **không được auto-promote theo
confidence**. Chỉ candidate user chọn mới thành knowledge org và phải có provenance
chunk/version. Raw source gốc vẫn private; không copy surrounding text, tên/link
document private vào citation org. Mọi query phải lọc ACL + lifecycle + expiry
trong SQL trước khi text/vector rời DB. Quy tắc đầy đủ:
[`docs/RAW-CONTEXT-SECURITY.md`](docs/RAW-CONTEXT-SECURITY.md).

## 6. Định nghĩa nghiệp vụ quan trọng

### Blocker
> **Blocker = bất cứ điều gì khiến một công việc KHÔNG THỂ tiến triển cho tới
> khi nó được gỡ bỏ.** Hai chữ khóa: "không thể tiến" + "cho tới khi được gỡ".

Phân biệt rõ (KHÔNG gộp lẫn — gộp sẽ làm dashboard blocker mất giá trị cảnh báo):
| Thực thể | Định nghĩa | Ví dụ |
|---|---|---|
| **blocker** | bị chặn cứng, không tiến được | chờ team B duyệt mới làm tiếp được |
| **risk** | có thể chậm/hỏng nhưng vẫn tiến | task khó, làm chậm |
| **capacity** | quá tải | việc nhiều quá làm không kịp |
| **duplication** | phí công, 2 người làm trùng | — đây là pain "duplicates effort" |

### "Hai task chồng chéo" có phải blocker?
Phần lớn **KHÔNG**. "Chồng chéo" là triệu chứng, không phải loại thực thể:
- trùng lặp công việc → `duplication`
- xung đột tài nguyên → `conflict`
- phụ thuộc (A trước B) → `dependency`; **chỉ khi dependency trễ thì HÓA THÀNH blocker.**

### Blocker liên quan thực thể khác
- `blocks` → cái bị chặn (task/team/goal)
- `caused_by` → nguyên nhân (task khác / decision đang chờ / resource thiếu / người chưa phản hồi)
- `owner` / `raised_by` → user

**QUAN TRỌNG cho 48h — ĐỪNG BUILD JIRA:** KHÔNG tạo thực thể `Task` riêng,
KHÔNG dependency graph, KHÔNG conflict detection. Để `blocked_thing` là **text tự do**
trong `attributes`. Nếu dư giờ thì dùng `item_links` để nối blocker↔decision. Lõi là
**trí nhớ tổ chức**, không phải task-tracker.

## 7. Con người & Entity Resolution

**Kho chung KHÔNG tách biệt khỏi cá nhân.** Kho chung = tổng hợp các đóng góp
của từng cá nhân, mỗi mẩu gắn `authored_by` + quan hệ người. Mối liên hệ chính
là **authorship** — đây là thứ biến "tri thức kẹt trong đầu người" thành "tri thức
bền vững trong hệ thống".

**Ba tầng sở hữu thông tin** (giải quyết bằng 1 cột `visibility`):
- `private`: ghi chú riêng, chỉ author xem.
- authored (tự động): tri thức chung do 1 người tạo → `visibility='org'` + `authored_by`.
- org: toàn bộ kho.

### Entity Resolution (bài toán khó — xử lý đúng, đừng né)
Text viết "giao cho người A" → model KHÔNG tự biết A là `user_id` nào. Giải pháp:
1. **Roster trong prompt:** nhúng danh bạ user (id + tên + aliases + team) vào prompt
   để LLM đối chiếu → trả `user_id` khi khớp.
2. **Cho phép null:** không chắc → `user_id=null` + giữ `raw_name`. **Không đoán bừa.**
3. **Human-in-the-loop:** ca mơ hồ → hỏi lại "'người A' là ai?" với dropdown user.
   Đây là điểm demo đẹp (cho thấy hiểu giới hạn của AI), không phải điểm yếu.
4. **Tích lũy alias:** mỗi lần user xác nhận → lưu alias mới vào `users.aliases` → lần
   sau tự nhận.

**Graceful degradation:** người tồn tại ở 2 mức — `resolved=true` (nối được
user_id) hoặc `resolved=false` (chỉ có raw_name, nâng cấp sau). Hệ thống KHÔNG sụp
khi gặp mơ hồ, nó giữ thô và nâng cấp dần.

**Tính năng ăn tiền từ authorship:** (1) Expertise mapping "ai biết về X?",
(2) Chống lặp "việc này Alice đã quyết rồi", (3) Blocker có chủ (owner + số tuần chờ).

## 8. Phạm vi MVP (48h) — Làm / Cắt

### 🟢 CORE — bắt buộc xong (~24h đầu)
1. **Paste-in capture** + Extraction Engine (structured output) → knowledge_item.
2. **Memory Store** (Postgres + pgvector, bảng knowledge_item + users + item_people).
3. **Ask-anything (RAG)** kèm **citation** về source_text + author.
4. **Decision log** hiển thị các decision đã bóc ra.

### 🟡 NẾU CÒN GIỜ (~12h giữa)
5. **Auto weekly digest** (LLM tổng hợp status trong tuần từ DB có cấu trúc).
6. **Blocker highlight/alert** (query severity=high hoặc lặp nhiều tuần → dashboard).
7. **Human-in-the-loop** resolve người mơ hồ.
8. **Slack/Discord slash-command** (bằng chứng cắm được vào đời thực).

### 🔴 CẮT KHÔNG THƯƠNG TIẾC
- Tích hợp Slack/email/Google **thật** qua OAuth (ngốn thời gian).
- Phân quyền RBAC phức tạp, multi-tenant, admin panel. Chỉ `private` vs `org`.
- Real-time websocket, notifications, mobile app.
- Task entity riêng, dependency graph, conflict detection (xem §6 — KHÔNG build Jira).

**Chiến thuật data:** seed sẵn 20-30 update + decision **có tính liên kết câu
chuyện** + 3-4 user mẫu (1 người `active=false`) để demo trả lời trúng. Chuẩn bị
4-5 câu hỏi demo biết chắc data trả lời được.

## 9. Tech stack & Quy ước code

**Đã CHỐT (không chọn lại stack):** Gemini free tier + Supabase Postgres.

| Thành phần | Lựa chọn đã chốt | Lý do |
|---|---|---|
| Frontend | **Next.js + Tailwind + shadcn/ui** | UI đẹp nhanh, 1 repo full-stack |
| Backend/API | **Next.js API routes** | Đỡ tách service |
| LLM (extraction + RAG + reconcile) | **`gemini-3.1-flash-lite`** | Đã ĐỔI từ `gemini-2.5-flash` → `gemini-3.1-flash-lite` vì free tier `2.5-flash` có RPD (requests/day) rất thấp (~20/ngày, reset nửa đêm Pacific, tính theo project) → dễ cạn khi demo/test. `3.1-flash-lite` có RPD cao hơn nhiều, chất lượng vẫn đủ tốt cho extraction/RAG/reconcile (đã verify bằng `extract:check` + `reconcile:check`). CÙNG model cho mọi việc LLM. Config: `CHAT_MODEL` trong `gemini/client.ts`. |
| Embeddings | **`gemini-embedding-001`** | Free, cùng hệ sinh thái Gemini |
| DB + Vector | **Supabase Postgres + pgvector** | JSONB thật + vector native trong 1 DB. Bật extension `vector`. KHÔNG dùng SQLite (không có JSONB thật). |
| ORM/Client | Drizzle hoặc Prisma (+ pgvector) hoặc Supabase SDK | Tuỳ team; nối qua connection string |
| Deploy | Vercel + Supabase cloud | Deploy nhanh, có link demo, không cần cài local |

**⚠️ Hai lưu ý phòng hỏ lúc demo (đừng bỏ qua):**
1. **Seed data TỪ TRƯỚC, chạy chậm.** Gemini free tier giới hạn RPM/RPD
   (RPD reset nửa đêm Pacific, TÍNH THEO PROJECT chứ không theo key).
   Gọi extraction cho 20-30 đoạn text trong một loop nhanh → dễ dính
   `429 RESOURCE_EXHAUSTED`. Chạy seed có `sleep` giữa các call, lưu sẵn vào DB.
   Lúc demo KHÔNG gọi lại extraction cho data đã seed.
   **Đã có `generateWithRetry()` trong `gemini/client.ts`**: tự retry khi 429,
   đọc `retryDelay` Gemini gợi ý. Mọi call LLM (extract/reconcile/answer) dùng nó.
   Lưu ý: reconcile đã gộp 1 call classify cho MỌI candidate (không phải N call)
   → giảm mạnh số request. Embedding (`gemini-embedding-001`) có quota RIÊNG,
   không tính vào RPD của chat model.
2. **Wake Supabase project trước khi demo.** Free tier pause project sau ~1 tuần
   không hoạt động. Nếu demo trễ vài ngày, vào dashboard bấm cho nó "thức" trước.

**Quy ước code:**
- Validate mọi LLM output bằng **Zod (TS) / Pydantic (Py)** trước khi ghi DB.
- Mọi truy vấn RAG PHẢI trả kèm nguồn; không tìm thấy → trả "không tìm thấy",
  KHÔNG bịa.
- 1 workspace/org duy nhất cho demo — đừng giải quyết multi-tenant.
- Giữ code luồng capture thống nhất: tất cả nguồn gọi cùng 1 hàm `extract()`.

## 10. Bẫy cần tránh (đã học từ thảo luận)

1. **Đừng biến sản phẩm thành "một con RAG chatbot".** RAG chỉ là 1/4 khâu cuối.
   Lõi là CAPTURE + cấu trúc hóa.
2. **Đừng cố "hút tự động toàn bộ chat".** Đó là ngõ cụt kỹ thuật + quyền riêng
   tư — và là lý do bài toán chưa ai giải. Capture tại điểm phát sinh/tổng kết.
3. **Đừng dùng RDB nhiều bảng cứng.** Dùng 1 bảng `knowledge_item` + type mở + JSONB.
4. **Đừng build Jira.** Không Task entity / dependency graph / conflict detection.
5. **Đừng ép model đoán người.** Cho phép user_id=null + raw_name + human-in-the-loop.
6. **Đừng xóa user.** Set `active=false` — giữ authorship khi người rời tổ chức.
7. **Đừng để RAG bịa.** Không nguồn → nói "không tìm thấy". Citation TĂNG độ tin.
8. **Đừng gộp blocker/risk/duplication.** Phân biệt rõ (§6) để cảnh báo có giá trị.
9. **Đừng bỏ `source_text`.** Mọi item phải truy được về gốc.
10. **Đừng ôm đồm.** Xong CORE (🟢) trước, rồi mới 🟡. Cắt thẳng tay khi thiếu giờ.

---

_File này là nguồn chân lý cho mọi quyết định thiết kế. Nếu phát sinh mâu thuẫn,
ưu tiên: (1) giữ đúng định vị §2, (2) khả thi trong 48h §8, (3) đơn giản hóa._
