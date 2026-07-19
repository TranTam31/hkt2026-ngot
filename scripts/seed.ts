/**
 * Seed data kịch bản demo — dự án "Đêm Nhạc Gây Quỹ AIV 2026" (charity gala).
 *
 * Bối cảnh THU HẸP vào 2 vai trò trung tâm để demo sâu: PM (Hạnh Mai — điều
 * phối chung) và 3 tình nguyện viên (TNV) mỗi người phụ trách 1 mảng:
 *   - Khôi Nguyễn   → Sân khấu - Âm thanh - Ánh sáng
 *   - Trang Lê      → Hậu cần & Tình nguyện viên hiện trường
 *   - Bình An Võ    → Truyền thông & Gây quỹ (RỜI tổ chức giữa dự án)
 *
 * Timeline 4 chương (ngày tính từ "hôm nay" lúc seed chạy):
 *   Chương 1 (day -75..-70): khởi động, phân công, M1 chốt xong.
 *   Chương 2 (day -55..-35): triển khai — chọn địa điểm/sân khấu/nghệ sĩ, M2 xong.
 *   Chương 3 (day -28..-15): Bình An rời tổ chức → lỗ hổng trí nhớ; blocker/risk nổi lên.
 *   Chương 4 (day -10..-1): hiện tại — M3 đang chạy (bán vé), chuẩn bị nước rút.
 *
 * 4 milestone được SEED TRỰC TIẾP (không qua LLM) để đảm bảo câu hỏi
 * "deadline/milestone/tiến độ dự án" luôn có đáp án CHÍNH XÁC tuyệt đối.
 *
 * QUAN TRỌNG: câu chuyện "đổi người phụ trách sân khấu" (Khôi → Trang) KHÔNG
 * seed sẵn — đây là phần dành cho DEMO TRỰC TIẾP tại /capture (xem
 * scripts/demo-questions.md, mục "Wow moment 3"), để chứng minh nạp dữ liệu
 * mới thay đổi ngay câu trả lời của chatbot.
 *
 *   npm run seed
 */
import "./_env";
import { db } from "@/lib/db";
import {
  users,
  teams,
  knowledgeItem,
  itemPeople,
  itemLinks,
  conversations,
  messages,
} from "@/lib/db/schema";
import { extract } from "@/lib/extraction/extract";
import { persistItems } from "@/lib/extraction/persist";
import { embed } from "@/lib/gemini/embed";
import type { RosterEntry } from "@/lib/extraction/prompt";

const SLEEP_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// "Hôm nay" của demo = lúc script chạy. n dương = quá khứ, n âm = tương lai.
const now = new Date();
function daysFromNow(n: number): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - n);
  return d;
}

type Beat = {
  day: number; // số ngày trước "hôm nay" (âm = tương lai)
  author: string; // tên user (khớp roster) — người ghi
  platform: string;
  context: string;
  text: string;
};

async function main() {
  await reset();
  const roster = await seedRoster();
  const rosterEntries = await buildRosterEntries();

  console.log("→ Seed milestone (trực tiếp, không qua LLM)...");
  await seedMilestones(roster);

  const beats = buildStory();
  console.log(`→ Bắt đầu seed ${beats.length} beats hội thoại (có sleep tránh 429)...`);
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const author = roster.get(b.author) ?? null;
    process.stdout.write(`  [${i + 1}/${beats.length}] day-${b.day} ${b.author}: `);
    const items = await extract(b.text, rosterEntries);
    const saved = await persistItems(items, {
      authoredBy: author,
      createdAt: daysFromNow(b.day),
      sourceLink: `${b.platform} — ${b.context}`,
      roster: rosterEntries,
    });
    console.log(saved.map((s) => `${s.type}:${s.title}`).join(" | ") || "(trống)");
    await sleep(SLEEP_MS);
  }

  console.log("SEED OK");
  process.exit(0);
}

// ── Dọn sạch ──
async function reset() {
  await db.delete(messages);
  await db.delete(conversations);
  await db.delete(itemLinks);
  await db.delete(itemPeople);
  await db.delete(knowledgeItem);
  await db.delete(users);
  await db.delete(teams);
  console.log("Đã dọn data cũ.");
}

// ── Roster: 1 PM + 3 TNV, mỗi người phụ trách 1 mảng rõ ràng ──
async function seedRoster(): Promise<Map<string, string>> {
  const [coord, production, logistics, comms] = await db
    .insert(teams)
    .values([
      { name: "Điều phối" },
      { name: "Sân khấu - Kỹ thuật" },
      { name: "Hậu cần" },
      { name: "Truyền thông - Gây quỹ" },
    ])
    .returning();

  const rows = await db
    .insert(users)
    .values([
      // Credential demo: username không dấu, password "123456" (plaintext, chỉ cho demo).
      {
        name: "Hạnh Mai",
        role: "Quản lý dự án (PM)",
        aliases: ["Hạnh", "chị Hạnh", "PM Hạnh", "Hanh"],
        teamId: coord.id,
        username: "hanh",
        password: "123456",
      },
      {
        name: "Khôi Nguyễn",
        role: "Tình nguyện viên — Sân khấu, Âm thanh, Ánh sáng",
        aliases: ["Khôi", "bạn Khôi", "Khoi"],
        teamId: production.id,
        username: "khoi",
        password: "123456",
      },
      {
        name: "Trang Lê",
        role: "Tình nguyện viên — Hậu cần & TNV hiện trường",
        aliases: ["Trang", "bạn Trang"],
        teamId: logistics.id,
        username: "trang",
        password: "123456",
      },
      // Rời tổ chức giữa dự án — giữ active=false, KHÔNG xóa (institutional memory).
      {
        name: "Bình An Võ",
        role: "Tình nguyện viên — Truyền thông & Gây quỹ",
        aliases: ["Bình An", "An", "bạn Bình An"],
        teamId: comms.id,
        active: false,
        username: "binhan",
        password: "123456",
      },
    ])
    .returning({ id: users.id, name: users.name });

  const map = new Map<string, string>();
  for (const u of rows) map.set(u.name, u.id);
  console.log(`Roster: ${rows.map((r) => r.name).join(", ")}`);
  return map;
}

// Roster đầy đủ (GỒM Bình An dù inactive) để extract() resolve đúng tên.
async function buildRosterEntries(): Promise<RosterEntry[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      aliases: users.aliases,
      teamId: users.teamId,
    })
    .from(users);
  const teamRows = await db.select().from(teams);
  const teamName = new Map(teamRows.map((t) => [t.id, t.name]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    aliases: r.aliases ?? [],
    team: r.teamId ? teamName.get(r.teamId) ?? null : null,
  }));
}

function fmtVN(d: Date): string {
  return d.toLocaleDateString("vi-VN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

// ── Milestone: SEED TRỰC TIếP (không qua LLM) để đảm bảo số liệu
// deadline/tiến độ luôn CHÍNH XÁC tuyệt đối cho câu hỏi PM (“dự án deadline
// ngày bao nhiêu, có mấy milestone, hiện tại milestone nào”) — không phụ
// thuộc độ “biết bóc tách” của LLM.
async function seedMilestones(roster: Map<string, string>) {
  const hanh = roster.get("Hạnh Mai") ?? null;
  const khoi = roster.get("Khôi Nguyễn") ?? null;
  const trang = roster.get("Trang Lê") ?? null;
  const binhAn = roster.get("Bình An Võ") ?? null;

  const M1_TARGET = daysFromNow(72);
  const M1_DONE = daysFromNow(70);
  const M2_TARGET = daysFromNow(40);
  const M2_DONE = daysFromNow(38);
  const M3_TARGET = daysFromNow(-8); // 8 ngày NỮA (tương lai)
  const M4_TARGET = daysFromNow(-45); // 45 ngày NỮA — deadline cuối cùng dự án

  const defs: Array<{
    order: number;
    title: string;
    body: string;
    status: "done" | "in_progress" | "upcoming";
    targetDate: Date;
    completedDate: Date | null;
    isDeadline?: boolean;
    createdAt: Date;
    people: Array<{ userId: string | null; rawName: string; relation: string }>;
  }> = [
    {
      order: 1,
      title: "M1 — Chốt kịch bản chương trình & ngân sách tổng",
      body: `Toàn bộ ý tưởng chương trình đêm nhạc gây quỹ, thứ tự tiết mục, và ngân
sách tổng ước tính 150 triệu đồng đã được chốt. Hoàn thành ngày ${fmtVN(M1_DONE)}.`,
      status: "done",
      targetDate: M1_TARGET,
      completedDate: M1_DONE,
      createdAt: daysFromNow(75),
      people: hanh ? [{ userId: hanh, rawName: "Hạnh Mai", relation: "owner" }] : [],
    },
    {
      order: 2,
      title: "M2 — Chốt địa điểm, sân khấu và nghệ sĩ biểu diễn",
      body: `Đã chốt tổ chức tại Nhà hát Hòa Bình (700 chỗ), dựng sân khấu chuyên
nghiệp, mời được 4 nghệ sĩ khách mời biểu diễn miễn phí catse để ủng hộ
chương trình. Hoàn thành ngày ${fmtVN(M2_DONE)}.`,
      status: "done",
      targetDate: M2_TARGET,
      completedDate: M2_DONE,
      createdAt: daysFromNow(75),
      people: [
        ...(khoi ? [{ userId: khoi, rawName: "Khôi Nguyễn", relation: "owner" }] : []),
        ...(binhAn ? [{ userId: binhAn, rawName: "Bình An", relation: "mentioned" }] : []),
      ],
    },
    {
      order: 3,
      title: "M3 — Mở bán vé & vận động tài trợ",
      body: `Đang mở bán vé qua các kênh online, mục tiêu bán 500 vé và vận động
thêm đủ ngân sách từ nhà tài trợ. Đây là milestone ĐANG CHẠY hiện tại, dự
kiến hoàn thành trước ${fmtVN(M3_TARGET)}. Sau khi Bình An rời tổ chức, Hạnh
(PM) tạm trực tiếp quản lý phần này.`,
      status: "in_progress",
      targetDate: M3_TARGET,
      completedDate: null,
      createdAt: daysFromNow(75),
      people: [
        ...(hanh ? [{ userId: hanh, rawName: "Hạnh Mai", relation: "owner" }] : []),
        ...(binhAn ? [{ userId: binhAn, rawName: "Bình An", relation: "mentioned" }] : []),
      ],
    },
    {
      order: 4,
      title: "M4 — Đêm diễn chính thức — Đêm Nhạc Gây Quỹ AIV 2026",
      body: `Đêm diễn chính thức tại Nhà hát Hòa Bình vào ngày ${fmtVN(M4_TARGET)} —
ĐÂY LÀ DEADLINE CUỐI CÙNG của toàn bộ dự án. Mọi công tác chuẩn bị (sân
khấu, hậu cần, trợ cấp) phải hoàn tất trước ngày này.`,
      status: "upcoming",
      targetDate: M4_TARGET,
      completedDate: null,
      isDeadline: true,
      createdAt: daysFromNow(75),
      people: [
        ...(hanh ? [{ userId: hanh, rawName: "Hạnh Mai", relation: "owner" }] : []),
        ...(khoi ? [{ userId: khoi, rawName: "Khôi Nguyễn", relation: "mentioned" }] : []),
        ...(trang ? [{ userId: trang, rawName: "Trang Lê", relation: "mentioned" }] : []),
      ],
    },
  ];

  for (const m of defs) {
    const embedding = await embed([m.title, m.body].join("\n"));
    const [row] = await db
      .insert(knowledgeItem)
      .values({
        type: "milestone",
        title: m.title,
        body: m.body,
        attributes: {
          milestone_order: m.order,
          status: m.status,
          target_date: m.targetDate.toISOString(),
          completed_date: m.completedDate ? m.completedDate.toISOString() : null,
          is_deadline: Boolean(m.isDeadline),
        },
        sourceText: m.body,
        sourceLink: "Tài liệu dự án — Đề cương chương trình (mốc thời gian)",
        authoredBy: hanh,
        visibility: "org",
        embedding,
        createdAt: m.createdAt,
      })
      .returning({ id: knowledgeItem.id });

    if (m.people.length > 0) {
      await db.insert(itemPeople).values(
        m.people.map((p) => ({
          itemId: row.id,
          userId: p.userId,
          rawName: p.rawName,
          relation: p.relation,
        })),
      );
    }
    console.log(`  Milestone: ${m.title} [${m.status}]`);
  }
}

// ──── Chương 1 — KHỞI ĐỘNG (day ~75–70) —────
function chapter1(): Beat[] {
  return [
    {
      day: 75,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Hạnh: Chào cả nhà ☀️
Hạnh: nơi đâu ai uống cà phê chưa 😄
Khôi: rồi ạ chị
Hạnh: ok vào việc nhé. Mình chốt tổ chức Đêm Nhạc Gây Quỹ AIV 2026 — đêm nhạc
gây quỹ học bổng cho sinh viên khó khăn, ngân sách tổng dự kiến 150 triệu đồng.
Trang: hay quá chị
Bình An: em thích vụ này 👍`,
    },
    {
      day: 74,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Hạnh: phân công nhé cả nhà: Khôi phụ trách toàn bộ sân khấu, âm thanh, ánh sáng.
Trang lo hậu cần và điều phối tình nguyện viên hiện trường. Bình An phụ trách
truyền thông và vận động tài trợ. Mình điều phối chung.
Khôi: dạ em nhận sân khấu ạ
Trang: ok chị
Bình An: em nhận truyền thông nhé`,
    },
    {
      day: 73,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Hạnh: quy ước làm việc chung nhé để khỏi rối: mọi TNV mới muốn nhận task hoặc
cần hỏi về mảng nào thì liên hệ TRỰC TIếP người phụ trách mảng đó (Khôi =
sân khấu, Trang = hậu cần, Bình An = truyền thông), không cần qua mình.
Báo cáo tiến độ hàng tuần thì nhắn trực tiếp trong kênh #aiv-gala-2026 để
mọi người cùng nắm, mình sẽ tổng hợp lại cuối tuần.
Khôi: rõ ạ
Trang: dạ
Bình An: ok chị`,
    },
    {
      day: 71,
      author: "Khôi Nguyễn",
      platform: "Zalo",
      context: "nhóm AIV Gala Core",
      text: `Khôi: trưa nay ăn bún chả không mọi người
Trang: đi đi đói quá rồi
Hạnh: đi 😆`,
    },
    {
      day: 70,
      author: "Hạnh Mai",
      platform: "Email",
      context: "[AIV] Xác nhận ngân sách Gala 2026",
      text: `Hạnh: Gửi cả nhà bản tổng hợp.
Đã chốt kịch bản chương trình và ngân sách tổng 150 triệu đồng cho đêm nhạc.
Sẽ chia tiếp ngân sách cho từng mảng trong tuần tới.
Cảm ơn mọi người,
Hạnh`,
    },
  ];
}

// ──── Chương 2 — TRIỂN KHAI (day ~55–35) —────
function chapter2(): Beat[] {
  return [
    {
      day: 55,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: cập nhật vụ địa điểm nhé cả nhà — em đã khảo sát 3 nơi tuần rồi, mệt
phối 😅. Chốt thuê Nhà hát Hòa Bình, sức chứa 700 chỗ, có sẵn sân khấu chuyên
nghiệp nên mình không phải dựng thêm.
Hạnh: tuyệt vời em 👏
Trang: vậy chỗ đậu xe cho khách thì sao anh?
Khôi: có bãi đậu riêng luôn, yên tâm`,
    },
    {
      day: 52,
      author: "Bình An Võ",
      platform: "Email",
      context: "[AIV] Danh sách nghệ sĩ khách mời",
      text: `Bình An: Tin vui cả nhà!
Đã mời được 4 nghệ sĩ khách mời đồng ý biểu diễn MIỄN PHÍ catse để ủng hộ
chương trình gây quỹ. Đây là yếu tố giúp tiết kiệm rất nhiều ngân sách cho dự án.
Hạnh: quá giỏi luôn 🎉`,
    },
    {
      day: 48,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: có vấn đề cần báo gấp ⚠️
Khôi: dàn âm thanh của nhà hát không đủ công suất cho 4 tiết mục live band, đang
không thể chốt được phương án dàn dựng âm thanh vì chờ bên nhà hát xác
nhận có cho thuê thêm thiết bị ngoài không, chưa có câu trả lời.
Hạnh: ủa căng nhỉ
Bình An: để em hỏi thử bên tài trợ thiết bị xem`,
    },
    {
      day: 44,
      author: "Bình An Võ",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Bình An: vụ dàn âm thanh của Khôi — em đang liên hệ xin tài trợ thiết bị từ một
công ty âm thanh sự kiện, chưa có xác nhận nhé, em sẽ update.
Khôi: cám ơn Anh nhiều`,
    },
    {
      day: 40,
      author: "Trang Lê",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Trang: em chốt được đội tình nguyện viên hiện trường rồi ạ — 20 bạn TNV đăng
ký, chia ca đón khách, soát vé, hỗ trợ hậu đài. Đã có danh sách phân ca cụ thể.
Hạnh: tốt lắm em`,
    },
    {
      day: 38,
      author: "Bình An Võ",
      platform: "Email",
      context: "[AIV] Fundraising update",
      text: `Bình An: Cập nhật gây quỹ: đã chốt thêm 1 nhà tài trợ kim cương đóng góp 60 triệu
đồng cho chương trình. Cộng với phần bán vé dự kiến, ngân sách đang trên đà
đủ 150 triệu.
Hạnh: quá đỉnh 🙌`,
    },
  ];
}

// ──── Chương 3 — BÌNH AN RỜI TỔ CHỨC (day ~28–15) ────
function chapter3(): Beat[] {
  return [
    {
      day: 28,
      author: "Bình An Võ",
      platform: "Slack",
      context: "#aiv-general",
      text: `Bình An: cả nhà ơi em có thông báo buồn 🥲
Bình An: em phải chuyển công tác đột xuất nên sẽ rời AIV từ tuần sau, không
tiếp tục theo dự án gala được nữa. Xin lỗi cả nhà vì báo gấp.
Hạnh: ồ không, tiếc quá 😢 cám ơn em vì những gì đã làm nhé
Trang: chia tay buồn thật, giữ liên lạc anh`,
    },
    {
      day: 25,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Hạnh: cả nhà ơi sau khi Bình An rời mình đang bị hổng thông tin 😓
Hạnh: không rõ vụ tài trợ thiết bị âm thanh Bình An liên hệ tới đâu rồi, và cũng
chưa rõ còn thiếu bao nhiêu tiền tài trợ nữa. Ai nắm không?
Khôi: em cũng không rõ vụ tài trợ âm thanh ạ, chỉ biết Bình An đang liên hệ
Trang: để em lục lại tin nhắn cũ xem sao`,
    },
    {
      day: 22,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: blocker âm thanh vẫn chưa giải quyết được nhé mọi người — Bình An liên
hệ tài trợ thiết bị nhưng chưa có kết quả thì đã rời rồi, giờ không ai biết tiếp
tục liên hệ với ai. Cần gấp người tiếp quản kẻo trễ.
Hạnh: để mình lo
cc @Trang`,
    },
    {
      day: 20,
      author: "Hạnh Mai",
      platform: "Meeting note",
      context: "Họp khẩn 20/x",
      text: `Note (Hạnh):
- Hạnh tạm thời trực tiếp quản lý phần gây quỹ và bán vé thay Bình An từ hôm
nay, cho tới khi tìm được người thay thế chính thức.
- Khôi: em tự liên hệ trực tiếp công ty âm thanh khác, không chờ tài trợ nữa
để tránh trễ tiến độ.
- Trang: giữ nguyên phần hậu cần, không đổi gì.`,
    },
    {
      day: 17,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: đã gỡ được blocker âm thanh rồi nhé 🎉
Khôi: chốt thuê thêm dàn loa công suất lớn từ công ty âm thanh Sao Việt, đủ
đáp ứng 4 tiết mục live band. Chi phí nằm trong ngân sách dự phòng.
Hạnh: quá đỉnh 🙌
Trang: nhẹ cả người`,
    },
    {
      day: 15,
      author: "Trang Lê",
      platform: "Zalo",
      context: "nhóm AIV Gala Core",
      text: `Trang: em lo một rủi ro này — theo kinh nghiệm các đêm nhạc gây quỹ trước,
thường chỉ khoảng 70% người mua vé đến thực tế, có thể làm trống ghế nếu
không có danh sách dự phòng mời thêm. Đây mới là rủi ro, chưa phải quyết
định, mình nêu để cả nhà cân nhắc.
Hạnh: ừ đúng, để tính sau`,
    },
  ];
}

// ──── Chương 4 — HIỆN TẠI, NƯỚC RÚT (day ~10–1) ────
function chapter4(): Beat[] {
  return [
    {
      day: 10,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Hạnh: cập nhật bán vé nhé cả nhà — hiện đã bán được 320/500 vé, tiến độ đang
ổn, dự kiến đủ 500 vé trước hạn.
Khôi: hay quá
Trang: tốt rồi ạ`,
    },
    {
      day: 9,
      author: "Trang Lê",
      platform: "Zalo",
      context: "nhóm AIV Gala Core",
      text: `Trang: giao Lan (TNV mới) phụ trách bàn đón tiếp khách VIP hôm diễn nhé, Lan
nhớ liên hệ em trước 1 tuần để nhận checklist.
Hạnh: ok em`,
    },
    {
      day: 7,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: em chốt xong rà soát kỹ thuật sân khấu đợt 1 rồi — loa, ánh sáng, micro đều
đạt. Còn 1 buổi chạy thử cuối cùng trước đêm diễn nữa là xong.
Hạnh: tốt lắm`,
    },
    {
      day: 5,
      author: "Hạnh Mai",
      platform: "Email",
      context: "[AIV] Checklist trước đêm diễn",
      text: `Hạnh: Tổng kết trước sự kiện cả nhà xem qua nhé:
- Địa điểm OK (Nhà hát Hòa Bình)
- Sân khấu/âm thanh/ánh sáng: Khôi đã hoàn tất rà soát đợt 1
- Đội TNV hiện trường: Trang đã chia ca xong
- Vé + tài trợ: đang trên đà đủ 150 triệu
Còn lại: chạy thử sân khấu lần cuối và in vé cứng. Cảm ơn cả team ❤️`,
    },
    {
      day: 3,
      author: "Khôi Nguyễn",
      platform: "Slack",
      context: "#aiv-gala-2026",
      text: `Khôi: còn 1 việc đang kẹt chưa ai lo ⚠️ — phia ghế ngồi khu VIP hàng đầu chưa
có ai kiểm tra lại số lượng thực tế so với danh sách khách VIP, nếu không
khớp thì ngày diễn sẽ loạn chỗ ngồi. Em bận phần âm thanh rồi không ôm
thêm được.
Trang: để em nhận kiểm tra danh sách VIP nhé`,
    },
  ];
}

function buildStory(): Beat[] {
  return [...chapter1(), ...chapter2(), ...chapter3(), ...chapter4()];
}

main().catch((e) => {
  console.error("❌ seed lỗi:", e);
  process.exit(1);
});
