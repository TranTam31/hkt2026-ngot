# PLAN.md — Kế hoạch triển khai chi tiết

> Đọc `AGENTS.md` trước. File này chia nhỏ việc thành các **bước tuần tự**.
> **Quy tắc bắt buộc cho coding agent:**
>
> 1. Làm **tuần tự** từng bước. Không nhảy cóc.
> 2. Sau mỗi bước, **cập nhật mục "✅ Tiến độ"** ở cuối file: đã làm gì, tới đâu,
>    file nào đã tạo/sửa.
> 3. Khi gặp bước có dấu 🛑 **CHECKPOINT (cần user verify)**: **DỪNG LẠI**,
>    thông báo cho user biết cần thêm biến nào vào `.env`, và chờ user xác nhận
>    "đã chạy được" trước khi đi tiếp.
> 4. Ưu tiên hoàn thành CORE (🟢) trước khi làm 🟡. Cắt 🔴.

---

## Tổng quan các Phase

| Phase | Nội dung                              | Loại           | Có checkpoint? |
| ----- | ------------------------------------- | -------------- | -------------- |
| 0     | Khởi tạo project + cấu hình           | Setup          | 🛑             |
| 1     | Database schema + Supabase + pgvector | 🟢 Core        | 🛑             |
| 2     | Gemini client + Extraction Engine     | 🟢 Core        | 🛑             |
| 3     | Capture UI (paste-in) nối engine → DB | 🟢 Core        | 🛑             |
| 4     | RAG hỏi-đáp + citation                | 🟢 Core        | 🛑             |
| 5     | Dashboard + Decision log              | 🟢 Core        | —              |
| 6     | Seed data (kịch bản demo)             | 🟢 Core        | ✅ seed OK, 🛑 chờ user verify browser |
| 7     | Weekly digest + Blocker alert         | 🟡 Nếu còn giờ | —              |
| 8     | Human-in-the-loop resolve người       | ⛔ Đã gỡ khỏi main | → nhánh `resolve-name` |
| 9     | Đánh bóng UI + chuẩn bị pitch         | 🟡             | —              |

---

## Phase 0 — Khởi tạo project + cấu hình

**Triển khai:**

- [ ] `npx create-next-app@latest` (App Router, TypeScript, Tailwind, ESLint).
- [ ] Cài shadcn/ui (`npx shadcn@latest init`) + vài component cơ bản
      (button, input, textarea, card, badge).
- [ ] Cài deps: `@google/generative-ai` (Gemini SDK), `drizzle-orm`,
      `drizzle-kit`, `postgres` (driver).
- [ ] Tạo cấu trúc thư mục: `src/lib/` (db, gemini, extraction),
      `src/app/` (routes), `src/components/`.
- [ ] Tạo `.env.example` + `.env.local` (rỗng, điền sau).
- [ ] Thêm `.env.local` vào `.gitignore`.

**✅ Checkpoint nội bộ (agent tự kiểm):**

- `npm run dev` chạy được, mở `localhost:3000` thấy trang mặc định.
- `npm run build` không lỗi type.

🛑 **CHECKPOINT (cần user verify):**

> Thông báo user: project đã dựng xong. **Chưa cần biến .env nào ở bước này.**
> Chỉ cần user xác nhận `npm run dev` lên được trước khi sang Phase 1.

## Phase 1 — Database schema + Supabase + pgvector

**Triển khai:**

- [ ] User tạo project Supabase (xem checkpoint). Agent bật extension `vector`
      (SQL: `create extension if not exists vector;`).
- [ ] Viết Drizzle schema trong `src/lib/db/schema.ts` theo §4 AGENTS.md:
      `users`, `teams`, `knowledge_item`, `item_people`, `item_links`. - `knowledge_item.attributes` kiểu `jsonb`. - `knowledge_item.embedding` kiểu `vector(768)` (khớp gemini-embedding-001). - `users.aliases` kiểu `jsonb`, `users.active` boolean default true. - `item_people.user_id` **nullable**, có `raw_name`, `resolved`.
- [ ] Cấu hình `drizzle.config.ts` + connection trong `src/lib/db/index.ts`.
- [ ] Chạy migration (`drizzle-kit push` hoặc generate + migrate).
- [ ] Tạo index cho pgvector (ivfflat/hnsw) + index JSONB `attributes`.

**✅ Checkpoint nội bộ:**

- Migration chạy không lỗi; các bảng xuất hiện trong Supabase Table Editor.
- Viết 1 script nhỏ `scripts/db-check.ts` insert + select 1 row thử → xóa.

🛑 **CHECKPOINT (cần user verify) — CẦN BIẾN .env:**

> User cần:
>
> 1. Tạo project trên supabase.com (region gần nhất).
> 2. Lấy **connection string** (Settings → Database → Connection string, chọn
>    URI, dùng **Session pooler** hoặc direct).
> 3. Điền vào `.env.local`:
>    - `DATABASE_URL=postgresql://...` (connection string đầy đủ kèm password)
>      Sau khi điền, chạy `npx tsx scripts/db-check.ts` → phải in "DB OK".
>      **Dừng lại, chờ user xác nhận DB kết nối được.**

## Phase 2 — Gemini client + Extraction Engine

**Triển khai:**

- [ ] `src/lib/gemini/client.ts`: khởi tạo Gemini SDK từ `GEMINI_API_KEY`.
- [ ] `src/lib/gemini/embed.ts`: hàm `embed(text)` dùng `gemini-embedding-001`
      → trả vector 768 chiều.
- [ ] `src/lib/extraction/schema.ts`: định nghĩa Zod schema cho output
      (items[]: type, title, body, attributes, people[], source_span) theo §5.
- [ ] `src/lib/extraction/prompt.ts`: prompt extraction, **nhúng roster**
      (danh sách user + aliases) vào; yêu cầu structured output; cho phép
      `user_id=null`; phân biệt blocker/risk/duplication.
- [ ] `src/lib/extraction/extract.ts`: hàm `extract(rawText)`:
      gọi `gemini-2.5-flash` với structured output → validate Zod → trả items.
      **Đây là hàm dùng chung cho MỌI nguồn capture.**
- [ ] `src/lib/extraction/persist.ts`: nhận items → tạo embedding → ghi
      `knowledge_item` + `item_people` (giữ `source_text`, `raw_name`).

**✅ Checkpoint nội bộ:**

- Script `scripts/extract-check.ts`: paste 1 đoạn chat mẫu → in JSON bóc ra +
  xác nhận ghi được vào DB kèm embedding.
- Validate Zod pass; không item nào thiếu `source_text`.

🛑 **CHECKPOINT (cần user verify) — CẦN BIẾN .env:**

> User cần:
>
> 1. Lấy **Gemini API key** tại https://aistudio.google.com/apikey (free).
> 2. Điền vào `.env.local`:
>    - `GEMINI_API_KEY=...`
>      Sau khi điền, chạy `npx tsx scripts/extract-check.ts` → phải in JSON bóc tách
>      hợp lệ và "EXTRACT OK".
>      **Dừng lại, chờ user xác nhận Gemini gọi được.** (Lưu ý 429 nếu gọi quá nhanh.)

## Phase 3 — Capture UI (paste-in) nối engine → DB

**Triển khai:**

- [ ] API route `src/app/api/capture/route.ts`: nhận `{ rawText, authorId }`
      → gọi `extract()` → `persist()` → trả các item đã tạo.
- [ ] Trang `src/app/capture/page.tsx`: textarea dán chat + nút "Extract".
      Sau khi extract, hiển thị **preview các item bóc ra** (type, title,
      attributes, người liên quan) trước/sau khi lưu.
- [ ] Hiển rõ item nào có người `resolved=false` (đánh dấu để Phase 8 xử).
- [ ] Toast/thông báo lỗi nếu Gemini 429 hoặc validate fail.

**✅ Checkpoint nội bộ:**

- Dán đoạn chat qua UI → thấy item hiện ra → kiểm tra DB có row mới.

🛑 **CHECKPOINT (cần user verify):**

> Không cần biến .env mới (dùng lại DATABASE_URL + GEMINI_API_KEY).
> User mở `localhost:3000/capture`, dán thử 1 đoạn chat, xác nhận thấy
> item bóc ra đúng. **Dừng lại chờ xác nhận.**

## Phase 4 — RAG hỏi-đáp + citation

**Triển khai:**

- [ ] `src/lib/rag/retrieve.ts`: embed câu hỏi → vector search top-k trên
      `knowledge_item.embedding` (pgvector `<=>`), lấy kèm `source_text`,
      `authored_by`, `created_at`.
- [ ] `src/lib/rag/answer.ts`: đưa các đoạn retrieve vào prompt
      `gemini-2.5-flash` → trả lời **BẮT BUỘC kèm citation** (id/title +
      author + tuần). Nếu không có nguồn → trả "không tìm thấy", KHÔNG bịa.
- [ ] API route `src/app/api/ask/route.ts`.
- [ ] Trang `src/app/ask/page.tsx`: ô hỏi + hiển câu trả lời + **danh sách
      nguồn click được** (hiện author, nếu `active=false` thì ghi "đã rời tổ chức").

**✅ Checkpoint nội bộ:**

- Hỏi 1 câu về data đã có → câu trả lời đúng + có citation.
- Hỏi 1 câu không có data → trả "không tìm thấy" (không bịa).

🛑 **CHECKPOINT (cần user verify):**

> Không cần biến .env mới. User mở `/ask`, hỏi thử, xác nhận câu trả lời
> có trích dẫn nguồn. **Dừng lại chờ xác nhận.**

## Phase 5 — Dashboard + Decision log

**Triển khai:**

- [ ] `src/app/dashboard/page.tsx`: đọc từ DB có cấu trúc (KHÔNG xử lý raw): - Timeline decisions (mới nhất trước). - Danh sách blockers đang mở (`attributes.resolved != true`), sắp theo severity. - Đếm nhanh: số decision / blocker / status theo team.
- [ ] `src/app/decisions/page.tsx`: list decision + lý do (reason) + author + nguồn.
- [ ] Component `KnowledgeCard` dùng chung (hiển type badge, title, author, nguồn).

**✅ Checkpoint nội bộ:**

- Dashboard hiển đúng data đã seed/capture; filter theo team chạy được.
- (Không có checkpoint user riêng — gộp verify ở Phase 6 sau khi có seed data.)

## Phase 6 — Seed data (kịch bản demo)

> Đây là bước quyết định demo có "wow" hay không. Làm kỹ.

**Triển khai:**

- [x] `scripts/seed.ts` (npm `seed`): kịch bản **AIV AI Workshop 2026**, 3 team
      (Program/Tech/Ops) + 4 user (**Minh Phạm `active=false`** — TNV đã rời).
      16 beats kể câu chuyện 3 tháng theo mốc (`createdAt` lùi 90→5 ngày):
      chọn vendor An Phú → **đổi sang Bình Minh** (supersedes); blocker GPU **lặp lại**
      rồi được gỡ (Colab). Chạy qua `extract(text, rosterEntries)` + `persistItems`
      với `createdAt` + `sleep(1500ms)`. **Roster gồm CẢ người đã rời** để resolve
      đúng tên Minh (khác `getRoster()` production chỉ lấy active).
      Thêm `createdAt?` vào `PersistOptions` để mô phỏng timeline.
- [x] `scripts/demo-questions.md`: 6 câu hỏi demo (5 có đáp án + 1 âm tính "không bịa"),
      map vào 3 wow moment + thứ tự pitch gợi ý.
- Verify: 17 items rải đều 19/4→13/7, `item_people resolved=24 / unresolved=0`, Minh đã rời.
- [x] **Enrich (theo yêu cầu user):** mỗi beat giờ là khối tin nhắn **rời rạc, đa
      nền tảng** (Slack #aiv-general/#aiv-workshop-2026, Zalo, Email, Meeting note)
      **có nhiễu** (chào hỏi, emoji, chuyện phiếm ăn bún chả). Thêm `platform`+`context`
      vào `Beat`, lưu vào `sourceLink`. Kết quả: **24 items**, beat toàn chuyện
      phiếm → `(trống)` (lọc nhiễu hoạt động), `resolved=36/unresolved=0`, 8 nguồn.
- [x] Thêm script: `seed:reset` (xóa sạch, `scripts/seed-reset.ts`),
      `seed:verify` (`scripts/seed-verify.ts`). File **`SEED-INSTRUCTION.md`** (hướng
      dẫn nạp/kiểm tra/xóa/xử lý sự cố).
- [x] **`DEMO-SCRIPT.md`** — chiến lược demo 7-10 phút (arc: nỗi đau → lọc nhiễu →
      supersedes → người đã rời → không bịa → chốt), lời nói từng phút, DATA A/B
      paste sẵn, chống sự cố 429 (phương án ảnh chụp dự phòng), checklist.
- [x] `scripts/demo-check.ts` + npm `demo:check` — verify DATA A/B (analyze-only).
      **Phát hiện & sửa:** DATA B ban đầu “đổi vendor” → bị `duplicate` (seed đã có);
      đổi sang “đổi địa điểm” → ra `supersedes` đúng. DATA A ra `relates_to` (điểm cộng).

**✅ Checkpoint nội bộ:**

- Sau seed: dashboard đầy đủ, `/ask` trả lời 4-5 câu demo đúng + citation.

🛑 **CHECKPOINT (cần user verify):**

> Không cần biến .env mới. Chạy `npx tsx scripts/seed.ts` (chạy CHẬM, có sleep).
> User mở dashboard + `/ask`, thử 4-5 câu trong `demo-questions.md`, xác nhận
> trả lời trúng và có cú "đã rời tổ chức". **Đây là mốc CORE hoàn chỉnh.**
> **Dừng lại chờ xác nhận trước khi sang phần 🟡.**

## Phase 7 — Proactive Surface: Blocker Radar + Catch Me Up (🟡) ✅

> **Đã thảo luận lại & chốt:** thay "weekly digest" bằng hướng sát nỗi đau hơn.
> Quyết định: **Blocker Radar** (đánh nỗi đau #2 "blocker nổi lên quá muộn"),
> **rule-based thuần** (không LLM → không lo 429 lúc demo), đơn vị thời gian
> **"kể từ lần xem cuối" (catch-me-up)** thay vì weekly cứng.

**Triển khai (đã xong):**

- [x] `src/lib/surface/blocker-radar.ts` — `scoreBlockers()`: chấm điểm rule thuần
      theo tín hiệu: **owner đã rời** (+40), **lặp lại** (+25), **tuổi kẹt** (7d/21d),
      **severity high** (+15), **chưa có owner** (+10) → 🔴critical/🟡warning/⚪normal +
      lý do bằng chữ. `topicKey`+`strongWords` (bỏ dấu + bỏ từ chung) để đếm lặp.
- [x] `src/lib/surface/catch-up.ts` — `getChangesSince(days)`: gom quyết định mới /
      blocker mới / đã gỡ / **supersede** (đọc `item_links`) trong 7/30/90 ngày.
- [x] `src/components/blocker-radar.tsx` + `catch-up.tsx`; `/dashboard` đặt **Radar
      trên cùng**, rồi Catch-me-up (nav range 7/30/90 qua `?since=`).
- [x] `getBlockerSignals()` trong queries.ts (blocker + người liên quan + active).
- [x] Seed thêm 1 **blocker đang mở** (day-6, diễn giả ethics chưa ai nhận) → radar
      có cái báo đỏ live. `scripts/radar-check.ts` verify.

**✅ Verify:** radar đứng đầu = GPU day-22 [120] với "người liên quan đã rời
(Minh Phạm) · lặp 2 lần · kẹt 22 ngày · mức cao · chưa có người nhận" — nối
thẳng cú "người đã rời". build + tsc pass.

> ⚠️ **Lưu ý demo:** catch-up "đổi quyết định (supersede)" = 0 với data seed
> (seed chạy từng beat độc lập, không tạo link). Supersede sẽ hiện sau khi
> commit DATA B live ở /capture lúc demo — đúng luồng human-in-the-loop.

## Phase 8 — Human-in-the-loop resolve người (🟡) — ⛔ ĐÃ GỠ KHỎI MAIN

> **QUYẾT ĐỊỌNH (về sau):** Toàn bộ Phase 8 (8a + 8b + external-person) đã được
> **gỡ khỏi nhánh `main`** để thu gọn scope demo. Giả định mới: mỗi người có
> định danh DUY NHẤT, không trùng tên → chỉ cần `matchName()` đơn giản. Toàn bộ code
> Phase 8 (trang `/resolve`, actions, cột DB ambiguous/candidate_ids/external, học
> alias) còn nguyên ở nhánh **`resolve-name`** để tham khảo. Phần dưới đây giữ
> lại làm lịch sử thiết kế, KHÔNG còn đúng với `main`.

### 8a — HẬU KIỂM entity resolution bằng LUẬT ✅ (đã xong — nay gỡ khỏi main)

> **Vấn đề phát hiện:** chỉ dựa LLM tuân prompt KHÔNG đủ — gặp trùng tên
> ("Minh") LLM đoán bừa resolved=true; gặp tên lạ ("anh Tuấn") LLM nuốt luôn.

- [x] `src/lib/extraction/resolve.ts` — `resolveName(raw, roster)`: chuẩn hóa
      (bỏ tiền tố xưng hô anh/chị/em… + bỏ dấu), loại đại từ ("mình"≠"Minh",
      so khớp GIỮ DẤU), đếm ứng viên: 0→false, 1→gán đúng (kể cả LLM sai),
      ≥2→false+ambiguous+candidateIds.
- [x] Schema `item_people` +`ambiguous` +`candidate_ids` (jsonb).
      `scripts/add-resolve-cols.ts`.
- [x] `persist.ts` + `pipeline.commit()` dùng `resolveName` (có roster) ghi đè LLM.
- [x] Prompt siết: LIỆT KÊ MỌI người (kể cả ngoài danh bạ); ≥2 khớp → đừng đoán.
- [x] Seed: +user **Minh Trần** (Tech, alias "Minh") → tạo trùng tên; beat day-8
      "Minh" (mơ hồ), day-7 "anh Tuấn" (tên lạ). Beat cũ dùng "Minh Phạm" để
      resolve đúng (giữ cú "người đã rời" ở radar).

**✅ Verify:** 48 people, unresolved=4 — 3 ca "Minh" ambiguous + 1 "anh Tuấn" tên
lạ; Minh Phạm resolve đúng 8 item; radar vẫn hiện "người đã rời (Minh Phạm)".

### 8b — Màn resolve (hàng đợi) + học alias ✅ (đã xong)

- [x] `getUnresolvedPeople()` + `getAllUsers()` trong queries.ts (types
      `UnresolvedPerson`, `UserOption`).
- [x] `src/lib/resolve/actions.ts` — `resolvePersonAction`: update item_people
      (userId, resolved=true, ambiguous=false, candidateIds=[]) + **học alias**
      (thêm rawName đã làm gọn vào users.aliases). `revalidatePath`.
- [x] `/resolve` (server) + `resolve-row.tsx` (client, `useActionState`): chia
      **Trùng tên** (gợi ý candidate_ids lên đầu dropdown) và **Ngoài danh bạ**
      (chọn tự do). Checkbox "Học tên gọi này" mặc định bật.
- [x] Nav +link "Gán danh tính".

**✅ Verify:** trang 200; gán "anh Tuấn"→Sơn Vũ → item_people resolved=true +
alias "Tuấn" được thêm vào users.aliases (đã undo về trạng thái demo sạch: 4 ca chờ).
tsc + build pass.

## Phase 7.5 — Auth tối giản + multi-user (🟡) ✅

> **Yêu cầu user:** đăng ký/đăng nhập đơn giản (KHÔNG hash pass), phân tách user
> ở UI, capture tự gán tác giả = người đăng nhập (bỏ dropdown thủ công).
> **KHÔNG phân quyền** (không admin/member) — chỉ danh tính.

**Đã triển khai:**

- [x] Schema: +`username` (unique) +`password` (plaintext) vào `users`.
      `scripts/add-auth-cols.ts` (ALTER không truncate) + `scripts/backfill-auth.ts`
      (gán cred cho user seed: hanh/son/giang/minh, pass `123456`).
- [x] `src/lib/auth/session.ts`: cookie `uid` httpOnly, `getCurrentUser()` (kèm team).
- [x] `src/lib/auth/actions.ts`: server actions `register/login/logout` +`listTeamsForSignup`.
- [x] `/login`, `/register` (+`register-form.tsx`) dùng `useActionState`.
- [x] `src/middleware.ts`: chưa login → redirect `/login`; đã login vào login/register
      → `/dashboard`. Bỏ qua static + `/api`.
- [x] `Nav` nhận `user`, ẩn khi chưa login, hiện tên+team+nút đăng xuất. Layout async.
- [x] Capture tách server `page.tsx` (lấy user) + client `capture-form.tsx`; bỏ dropdown,
      hiện "Đóng góp với tư cách: <tên>". Commit route lấy author từ session + teamId.

**✅ Verify (curl, server :3100):** chưa login `/`→307 `/login`; có cookie →
`/dashboard` 200, `/capture` 200, `/login`→307 `/dashboard`. build + tsc pass.

> ⚠️ `/api/users` + `listUsers()` giờ không còn dùng (capture bỏ fetch users) —
> giữ lại vô hại. `/` cũng bị chặn (đúng "chặn toàn bộ").

## Phase 9 — Đánh bóng UI + chuẩn bị pitch (🟡)

**Triển khai:**

- [ ] Navbar nối các trang (capture / dashboard / decisions / ask).
- [ ] Empty states, loading states, lỗi gọn gàng.
- [ ] Deploy lên Vercel (nối env production).
- [ ] Rà lại kịch bản demo 3 màn (capture → dashboard → ask) cho mượt.

🛑 **CHECKPOINT (cần user verify) — nếu deploy:**

> User cần thêm **các biến .env trên Vercel** (giống `.env.local`:
> `DATABASE_URL`, `GEMINI_API_KEY`). Xác nhận link production chạy được.

## 🔑 Tham chiếu biến .env (tổng hợp)

Tất cả biến cần thiết, kèm bước nào dùng. Xem `.env.example` để copy.

| Biến             | Phần cần       | Lấy ở đâu                                                |
| ---------------- | -------------- | -------------------------------------------------------- |
| `DATABASE_URL`   | Phase 1 trở đi | Supabase → Settings → Database → Connection string (URI) |
| `GEMINI_API_KEY` | Phase 2 trở đi | https://aistudio.google.com/apikey (free)                |

**Nguyên tắc:** mỗi khi đến checkpoint cần biến mới, agent **dừng lại**, liệt kê
đúng biến cần thêm và cách lấy, rồi chờ user điền + xác nhận chạy được.

## ✅ Tiến độ (agent CẬP NHẬT sau MỖI bước)

> Sau khi hoàn thành mỗi Phase, agent ghi vào đây: trạng thái, file đã
> tạo/sửa, đã verify chưa. Giữ ngắn gọn, cập nhật liên tục.

| Phase | Trạng thái | File chính đã tạo/sửa                                                                                                       | User đã verify?      | Ghi chú                         |
| ----- | ---------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------- |
| 0     | ✅ xong    | Next.js scaffold, shadcn (button/input/textarea/card/badge), src/lib/{db,gemini,extraction,rag}, scripts/, page.tsx landing | ✅ đã verify         | build + tsc pass, dev chạy OK   |
| 1     | ✅ xong    | schema.ts, db/index.ts, drizzle.config.ts, scripts/_env.ts, db-setup.ts, db-check.ts, drizzle/0000_\*.sql                   | ✅ đã verify (DB OK) | 5 bảng trên Supabase, CRUD chạy |
| 2     | ✅ xong    | gemini/client.ts, gemini/embed.ts, extraction/{schema,prompt,extract,persist}.ts, scripts/extract-check.ts | ✅ EXTRACT OK | đổi SDK @google/genai; guard UUID |
| 3     | 🛑 chờ user verify | api/capture, api/users, app/capture/page.tsx, db/queries.ts, scripts/seed-users.ts | ⏳ đang chờ | HTTP test OK (decision+blocker, resolve "chị Alice") |
| 4     | 🛑 chờ user verify | rag/retrieve.ts, rag/answer.ts, api/ask/route.ts, app/ask/page.tsx | ⏳ đang chờ | HTTP test OK: có data → có citation; không data → "không tìm thấy" |
| 5     | 🛑 chờ user verify | queries (getItemsByType/getOpenBlockers/countByType), components/knowledge-card.tsx, nav.tsx, lib/types.ts, app/dashboard+decisions, layout nav | ⏳ đang chờ | HTTP: /dashboard + /decisions render 200, hiện đúng data |
| 6     | ⏳         |                                                                                                                             |                      |                                 |
| 7     | ⏳         |                                                                                                                             |                      |                                 |
| 8     | ⏳         |                                                                                                                             |                      |                                 |
| 9     | ⏳         |                                                                                                                             |                      |                                 |

**Nhật ký chi tiết (append theo thời gian):**

- **Phase 0:** Scaffold Next.js 16 + React 19 + Tailwind v4 (App Router, src-dir,
  alias `@/*`). Cài deps runtime: `@google/generative-ai`, `drizzle-orm`,
  `postgres`, `zod`. Dev deps: `drizzle-kit`, `tsx`, `dotenv`. Cấu hình shadcn/ui
  thủ công (`components.json`, `src/lib/utils.ts`, design tokens trong
  `globals.css`) + thêm 5 component ui. Tạo cấu trúc thư mục `src/lib/*` + `scripts/`.
  Sửa `.gitignore` cho phép commit `.env.example`. Tạo `.env.local` rỗng.
  `npm run build` + TypeScript pass. **Chưa cần biến .env nào.**
- **Phase 1:** Viết Drizzle schema (`users`, `teams`, `knowledge_item`,
  `item_people`, `item_links`) theo §4 — `knowledge_item` có `attributes` jsonb,
  `embedding` vector(768), HNSW cosine index; `item_people.user_id` nullable +
  `raw_name` + `resolved`; `users` KHÔNG xóa (active flag) + `aliases` jsonb.
  Connection `db/index.ts` (postgres-js, `prepare:false` cho Supabase pooler).
  `drizzle.config.ts` load `.env.local`. Scripts `db-setup` (bật pgvector) +
  `db-check` (CRUD test). npm scripts `db:setup|push|check|studio`.
  `drizzle-kit generate` OK (5 tables, vector+hnsw+jsonb đúng), build pass.
  User đã tạo Supabase + điền `DATABASE_URL`. **VERIFIED: db:check in "DB OK".**
  Fix: lỗi ES module hoisting (import chạy trước dotenv.config) → tách
  `scripts/_env.ts` import đầu tiên để nạp `.env.local` trước mọi import.
- **Phase 2:** Gemini client + Extraction Engine. **Đổi SDK từ
  `@google/generative-ai` (deprecated, không hỗ trợ outputDimensionality) sang
  `@google/genai` v2** để giữ embedding 768 chiều. `embed()` dùng
  gemini-embedding-001 + outputDimensionality=768. `extract()` dùng
  gemini-2.5-flash structured output, nhúng roster để resolve người, attributes
  qua attributes_json (string) rồi parse. Zod validate. `persist()` tạo embedding +
  ghi knowledge_item & item_people, **guard UUID** (user_id không hợp lệ → chưa
  resolve, graceful degradation). User đã điền `GEMINI_API_KEY`.
  **VERIFIED: extract:check bóc 5 item đúng loại, resolve Bob về UUID, embedding
  OK, ghi DB OK → "EXTRACT OK".**
- **Phase 3:** Capture UI. `db/queries.ts` (getRoster, listUsers). API routes
  `POST /api/capture` (rawText+authorId → roster → extract → persist, xử 429) và
  `GET /api/users`. Trang `/capture`: textarea + dropdown author + nút Extract +
  preview item (type badge, attributes, người liên quan resolved/chưa, nguồn gốc).
  `scripts/seed-users.ts` (4 user + 2 team, David = đã rời) + npm `seed:users`.
  **VERIFIED qua HTTP: /api/capture bóc decision+blocker, resolve "chị Alice" về
  đúng user (alias hoạt động). Đã dọn item test, giữ 4 user cho user tự test UI.**
- **Phase 4:** RAG hỏi-đáp + citation. `retrieve.ts`: embed câu hỏi → vector
  search top-6 trên knowledge_item (pgvector `<=>` cosine, raw SQL), join author
  (name+active). `answer.ts`: nhét chunk vào prompt gemini-2.5-flash, BUỘC citation
  [Nguồn N], nêu rõ người đã rời, không bịa → "Không tìm thấy...". API
  `POST /api/ask`. Trang `/ask`: ô hỏi + gợi ý + câu trả lời + danh sách nguồn
  (type, trích gốc, author + "đã rời tổ chức"). **VERIFIED qua HTTP: câu có data
  → trả lời + citation; câu không data → "không tìm thấy" (found=false, 0 nguồn).**
  Lưu ý: trên data test lộn xộn model đôi khi gán nhầm "đã rời" — data demo
  sạch (Phase 6) sẽ chuẩn hơn.
- **Phase 5:** Dashboard + Decision log. Thêm queries `getItemsByType`,
  `getOpenBlockers` (attributes->>'resolved' != true), `countByType`. Component
  `KnowledgeCard` dùng chung (type badge, attributes, author+"đã rời", nguồn gốc).
  `lib/types.ts` (typeColor, fmtDate). `Nav` thêm vào layout. Trang `/dashboard`
  (stats + blocker đang mở + quyết định gần đây) và `/decisions` (list decision).
  Server components, force-dynamic. **VERIFIED qua HTTP: /dashboard + /decisions
  render 200, hiện đúng decision (PostgreSQL) + blocker (cổng thanh toán).**
  Lưu ý vận hành: kill dev server phải tìm đúng PID giữ port (netstat) rồi
  taskkill //PID — KHÔNG taskkill //IM node.exe (giết hết node của user).
- **Cải tiến nghiệp vụ (context-aware capture)** — theo yêu cầu user, nâng
  /capture từ "extract mù + lưu thẳng" thành **2 bước có đối chiếu kho tri thức**:
  (1) prompt extraction chặt hơn nhiều (tiêu chí "đáng lưu", định nghĩa từng type,
  chống bịa). (2) `reconcile.ts`: embed candidate → vector search item cũ → LLM
  phân loại new/duplicate/supersedes/relates_to + rationale. (3) `pipeline.ts`:
  `analyze` (extract+reconcile, không ghi) và `commit` (ghi + tạo item_links +
  đánh dấu superseded item cũ, KHÔNG xóa). API tách thành /api/capture/analyze +
  /api/capture/commit (xóa route cũ). UI 2 bước: Phân tích → preview kèm cảnh báo
  trùng/mâu thuẫn + item cũ liên quan → chọn → Xác nhận lưu. **Nguyên tắc: DB là
  nguồn sự thật ĐÃ GHI NHẬN, không chặn mâu thuẫn — mâu thuẫn được tạo+gắn cờ+
  liên kết để giữ lịch sử.** VERIFIED: reconcile-check — vendor A→B ra verdict
  'supersedes', tạo link supersedes, item cũ superseded=true. tsc pass.

---

_Trạng thái: ⏳ chưa làm · 🔨 đang làm · ✅ xong · 🛑 đang chờ user verify · ⚠️ có vấn đề_
