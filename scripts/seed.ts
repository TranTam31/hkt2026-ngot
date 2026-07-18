/**
 * Phase 6 — Seed data kịch bản demo cho NPO "AI for Vietnam" (AIV).
 *
 * Câu chuyện: AIV chuẩn bị "AIV AI Workshop 2026" — chuỗi workshop AI cho
 * sinh viên VN, chuẩn bị trong ~3 tháng. Timeline chia 3 mốc:
 *   - Tháng 1 (khởi động): chốt mục tiêu, phân công, chọn địa điểm/vendor.
 *   - Tháng 2 (triển khai): Minh (TNV) lo địa điểm + vendor; xuất hiện blocker.
 *   - Tháng 3 (nước rút): Minh ĐÃ RỜI tổ chức → lộ ra lỗ hổng trí nhớ;
 *     có quyết định MÂU THUẪN với quyết định cũ (đổi vendor) → supersedes.
 *
 * Mỗi "beat" chạy qua extract() để ra structure thật, rồi persist với
 * created_at đặt theo mốc thời gian. Có sleep giữa các call để tránh 429.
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
} from "@/lib/db/schema";
import { extract } from "@/lib/extraction/extract";
import { persistItems } from "@/lib/extraction/persist";
import type { RosterEntry } from "@/lib/extraction/prompt";
import { hashPassword } from "@/lib/auth/password";

const SLEEP_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Ngày "hôm nay" của demo = now. Các mốc lùi về quá khứ.
const now = new Date();
function daysAgo(n: number): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - n);
  return d;
}

type Beat = {
  day: number; // số ngày trước "hôm nay"
  author: string; // tên user (khớp roster) — người ghi
  platform: string; // nền tảng nguồn: Slack / Zalo / Email / Meeting note / Messenger
  context: string; // tên kênh / luồng / cuộc họp — gẨ55 vào source
  text: string; // đoạn chat/note thô (có nhiễu, nhiều tin nhắn nối nhau)
};

async function main() {
  await reset();
  const roster = await seedRoster();
  // Roster đầy đủ (GỒM cả người đã rời) để extract() resolve đúng tên.
  // Lưu ý: getRoster() production chỉ lấy active=true; ở seed ta cần cả Minh.
  const rosterEntries = await buildRosterEntries();
  const beats = buildStory();

  console.log(`→ Bắt đầu seed ${beats.length} beats (có sleep tránh 429)...`);
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const author = roster.get(b.author) ?? null;
    process.stdout.write(`  [${i + 1}/${beats.length}] day-${b.day} ${b.author}: `);
    const items = await extract(b.text, rosterEntries);
    const saved = await persistItems(items, {
      authoredBy: author,
      createdAt: daysAgo(b.day),
      sourceLink: `${b.platform} — ${b.context}`,
      roster: rosterEntries, // hậu kiểm resolve bằng luật
    });
    console.log(saved.map((s) => `${s.type}:${s.title}`).join(" | ") || "(trống)");
    await sleep(SLEEP_MS);
  }

  console.log("SEED OK");
  process.exit(0);
}

// ── Dọn sạch ──
async function reset() {
  await db.delete(itemLinks);
  await db.delete(itemPeople);
  await db.delete(knowledgeItem);
  await db.delete(users);
  await db.delete(teams);
  console.log("Đã dọn data cũ.");
}

// ── Roster ──
// AIV chạy phần lớn bằng tình nguyện viên luân chuyển cao → bối cảnh
// hoàn hảo cho institutional memory. Minh là TNV sẽ RỜI tổ chức.
async function seedRoster(): Promise<Map<string, string>> {
  const [program, tech, ops] = await db
    .insert(teams)
    .values([
      { name: "Program" },
      { name: "Tech" },
      { name: "Operations" },
    ])
    .returning();

  const demoPasswords = await Promise.all(
    Array.from({ length: 6 }, () => hashPassword("123456")),
  );

  const rows = await db
    .insert(users)
    .values([
      // Credential demo: username = tên không dấu; password mặc định được hash.
      {
        name: "Hạnh Mai",
        role: "Head of Program",
        aliases: ["Hạnh", "chị Hạnh", "Hanh"],
        teamId: program.id,
        username: "hanh",
        password: demoPasswords[0],
      },
      {
        name: "Sơn Vũ",
        role: "Tech Lead",
        aliases: ["Sơn", "anh Sơn", "Son"],
        teamId: tech.id,
        username: "son",
        password: demoPasswords[1],
      },
      {
        name: "Giang Nguyễn",
        role: "People & Finance",
        aliases: ["Giang", "chị Giang"],
        teamId: ops.id,
        username: "giang",
        password: demoPasswords[2],
      },
      // Tình nguyện viên phụ trách địa điểm + vendor — RỜI sau tháng 2.
      // Giữ active=false để demo "đã rời tổ chức" nhưng KHÔNG xóa.
      {
        name: "Minh Phạm",
        role: "Tình nguyện viên (Logistics)",
        aliases: ["Minh", "bạn Minh", "Minh TNV"],
        teamId: ops.id,
        active: false,
        username: "minh",
        password: demoPasswords[3],
      },
      // Minh thứ HAI — cùng biệt danh "Minh" → tạo ca TRÙNG TÊN để demo Phase 8.
      // Active, team Tech. Khi chat viết "Minh" → mơ hồ giữa các người.
      {
        name: "Minh Trần",
        role: "Developer",
        aliases: ["Minh"],
        teamId: tech.id,
        username: "minhtran",
        password: demoPasswords[4],
      },
      // Minh thứ BA (active) — để paste LIVE "Minh" vẫn ra ambiguous dù Minh Phạm
      // đã rời. Hai Minh active (Minh Trần + Minh Lê) → trùng tên khi demo.
      {
        name: "Minh Lê",
        role: "Content",
        aliases: ["Minh"],
        teamId: program.id,
        username: "minhle",
        password: demoPasswords[5],
      },
    ])
    .returning({ id: users.id, name: users.name });

  const map = new Map<string, string>();
  for (const u of rows) map.set(u.name, u.id);
  console.log(`Roster: ${rows.map((r) => r.name).join(", ")}`);
  return map;
}

// Roster cho extract() — lấy TẤT CẢ user (cả inactive) kèm alias + team.
async function buildRosterEntries(): Promise<RosterEntry[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      aliases: users.aliases,
      teamId: users.teamId,
      active: users.active,
    })
    .from(users);
  const teamRows = await db.select().from(teams);
  const teamName = new Map(teamRows.map((t) => [t.id, t.name]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    aliases: r.aliases ?? [],
    team: r.teamId ? teamName.get(r.teamId) ?? null : null,
    active: r.active,
  }));
}

// ── Câu chuyện: "AIV AI Workshop 2026" ──
// day = số ngày trước hôm nay. ~90 = tháng 1, ~55 = tháng 2, ~20 = tháng 3.
// ===== THÁNG 1 — KHỞI ĐỘNG =====
// Tin nhắn rời rạc, đa nền tảng, lẫn nhiễu (chào hỏi, emoji, chuyện phiếm).
function month1(): Beat[] {
  return [
    {
      day: 90,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-general",
      text: `Hạnh: Chào cả nhà buổi sáng ☀️
Hạnh: Cafe chưa mọi người 😄
Sơn: rồi đây k… đang deploy nốt cái demo
Hạnh: ok vào việc nhé. Chốt luôn: mình sẽ tổ chức AIV AI Workshop 2026 cho sinh viên, mục tiêu 200 người tham dự, diễn ra cuối quý. Đây là sự kiện trọng điểm của mảng Training năm nay.
Giang: 👍
Sơn: nghe hay đó`,
    },
    {
      day: 89,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Hạnh: tạo kênh riêng cho workshop cho gọn nhé
Hạnh: Phân công nhé mọi người: Minh Phạm lo địa điểm + vendor hậu cần, Sơn lo nội dung kỹ thuật và diễn giả, Giang lo ngân sách và gây quỹ. Mình điều phối chung.
Minh Phạm: okie chị, em nhận địa điểm nhé
Giang: ok
Sơn: 👌`,
    },
    {
      day: 86,
      author: "Sơn Vũ",
      platform: "Zalo",
      context: "nhóm AIV Core",
      text: `Sơn: trưa nay đi ăn bún chả không mọi người
Minh: đi đi em đói rồi
Hạnh: đi 😆`,
    },
    {
      day: 85,
      author: "Giang Nguyễn",
      platform: "Email",
      context: "[AIV] Budget planning Workshop 2026",
      text: `Giang: Gửi cả nhà bản dự toán sơ bộ.
Ngân sách dự kiến cho workshop là 80 triệu. Hiện đã có 1 nhà tài trợ cam kết 50 triệu. Còn thiếu 30 triệu, mình đang tìm thêm sponsor, sẽ update sau.
Cảm ơn mọi người,
Giang`,
    },
    {
      day: 80,
      author: "Minh Phạm",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Minh Phạm: em đi xem địa điểm cả tuần mệt xỉu 😅
Minh Phạm: nhưng ok rồi — em đã khảo sát 3 chỗ. Chốt chọn hội trường ĐH Bách Khoa vì sức chứa 250 chỗ và miễn phí cho tổ chức phi lợi nhuận.
Hạnh: tuyệt vời em 👏
Sơn: phòng đó có máy chiếu xịn không em?
Minh Phạm: có anh, full thiết bị luôn`,
    },
    {
      day: 78,
      author: "Minh Phạm",
      platform: "Zalo",
      context: "nhóm AIV Core",
      text: `Minh Phạm: vụ ăn uống em chốt vendor catering An Phú nhé cả nhà, báo giá tốt và từng làm cho sự kiện của AIV năm ngoái nên yên tâm.
Giang: giá khoảng bao nhiêu/người vậy em?
Minh Phạm: ~120k/người cho cả tea break + trưa
Giang: ok hợp lý`,
    },
  ];
}

// ===== THÁNG 2 — TRIỂN KHAI =====
function month2(): Beat[] {
  return [
    {
      day: 60,
      author: "Sơn Vũ",
      platform: "Meeting note",
      context: "Weekly sync 12/5",
      text: `Note họp tuần (Sơn ghi):
- Nội dung workshop gồm 3 track: LLM cơ bản, RAG thực hành, và AI ethics.
- Sơn đã mời được 2 diễn giả, còn 1 slot cho track ethics chưa có người.
- Hạnh: mai họp tiếp lúc 3h nhé
- (Giang xin phép vắng, con ốm)`,
    },
    {
      day: 55,
      author: "Sơn Vũ",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Sơn: có vấn đề này cần báo gấp ⚠️
Sơn: track RAG thực hành cần máy có GPU cho ~50 học viên, nhưng phòng lab Bách Khoa không đủ máy. Chưa biết xử lý sao, cái này đang block phần thiết kế chương trình thực hành.
Hạnh: ủa căng nhỉ
Minh: để em nghĩ cách`,
    },
    {
      day: 50,
      author: "Minh Phạm",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Minh Phạm: vụ GPU của anh Sơn — em đang liên hệ xin tài trợ cloud credit từ một đối tác, để học viên dùng Colab thay vì máy lab. Chưa có xác nhận nhé, em sẽ update.
Sơn: cám ơn em nhiều
Minh: 👍`,
    },
    {
      day: 45,
      author: "Giang Nguyễn",
      platform: "Email",
      context: "[AIV] Budget update Workshop 2026",
      text: `Giang: Tin vui cả nhà!
Đã chốt thêm sponsor thứ hai tài trợ đủ 30 triệu còn thiếu. Ngân sách workshop giờ đủ 80 triệu, không còn lỗ hổng tài chính.
Hạnh: hoan hô 🎉
Sơn: 🙌`,
    },
    {
      day: 40,
      author: "Minh Phạm",
      platform: "Slack",
      context: "#aiv-general",
      text: `Minh Phạm: cả nhà ơi em có thông báo buồn 🥲
Minh Phạm: em sắp hết kỳ tình nguyện và sẽ rời AIV cuối tháng này. Mọi liên hệ địa điểm và vendor em đã ghép nối, cần bàn giao lại cho người khác.
Hạnh: buồn quá 😢 cám ơn em nhiều nhé
Giang: em làm tốt lắm, giữ liên lạc nha`,
    },
  ];
}

// ===== THÁNG 3 — NƯỚC RÚT (Minh đã rời) =====
function month3(): Beat[] {
  return [
    {
      day: 25,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Hạnh: cả nhà ơi em Minh Phạm rời rồi mà mình đang bị hổng thông tin 😓
Hạnh: mình không rõ đã chốt vendor catering nào và liên hệ địa điểm tên gì. Ai nắm không?
Sơn: em cũng không rõ vụ catering
Giang: để tìm lại trong chat xem…`,
    },
    {
      day: 22,
      author: "Sơn Vũ",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Sơn: blocker GPU vẫn chưa giải quyết nhé mọi người — Minh Phạm liên hệ cloud credit nhưng chưa ai biết kết quả, giờ Minh Phạm đi rồi. Cần gấp người tiếp quản vụ này kẻo trễ.
Hạnh: để mình lo
cc @Giang`,
    },
    {
      day: 18,
      author: "Hạnh Mai",
      platform: "Meeting note",
      context: "Sync khẩn 20/6",
      text: `Note (Hạnh):
- Quyết định đổi vendor catering: bỏ An Phú (không liên lạc được sau khi Minh rời), chuyển sang vendor Bình Minh Catering — đã gọi xác nhận được và giá tương đương.
- Sơn: báo giá Bình Minh gửi email rồi nhé
- Hạnh: ok mình ký`,
    },
    {
      day: 15,
      author: "Sơn Vũ",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Sơn: đã gỡ được blocker GPU rồi nhé 🎉
Sơn: chốt dùng Google Colab free cho học viên, phát trước notebook mẫu. Không cần phòng lab GPU nữa.
Hạnh: quá đỉnh 🙌
Giang: nhẹ cả người`,
    },
    {
      day: 10,
      author: "Giang Nguyễn",
      platform: "Zalo",
      context: "nhóm AIV Core",
      text: `Giang: mình lo một rủi ro này — 200 sinh viên đăng ký nhưng theo kinh nghiệm thường chỉ ~60% đến thực tế, có nguy cơ lãng phí đồ ăn và chỗ ngồi nếu no-show cao. Đây chưa phải quyết định, chỉ là cảnh báo để team cân nhắc plan dự phòng.
Hạnh: ừ đúng, để tính sau`,
    },
    {
      day: 6,
      author: "Hạnh Mai",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Hạnh: còn một việc đang kẹt chưa ai lo ⚠️ — track AI ethics vẫn chưa chốt được diễn giả, còn 1 slot trống mà sự kiện thì sắp tới. Cái này đang block việc chốt agenda cuối cùng, cần người nhận gấp.
Sơn: em bận track RAG rồi, không ôm thêm nổi
Giang: để mình hỏi thử mối bên ngoài xem`,
    },
    {
      // Ca TRÙNG TÊN: "Minh" → có 2 người (Minh Phạm đã rời + Minh Trần Tech).
      // Extract phải để resolved=false → rơi vào hàng đợi Phase 8.
      day: 8,
      author: "Giang Nguyễn",
      platform: "Slack",
      context: "#aiv-workshop-2026",
      text: `Giang: vụ in tài liệu để Minh lo nhé, Minh nhận phần này đi
Hạnh: ok giao Minh in 200 bộ tài liệu trước ngày sự kiện`,
    },
    {
      // Ca TÊN NGOÀI DANH BẠ: "anh Tuấn" không có trong hệ thống → resolved=false.
      day: 7,
      author: "Hạnh Mai",
      platform: "Zalo",
      context: "nhóm AIV Core",
      text: `Hạnh: phần âm thanh hội trường nhờ anh Tuấn bên AV lo giúp nhé, anh Tuấn sẽ setup loa mic sáng hôm đó
Giang: ok để mình gửi anh Tuấn thông tin lịch`,
    },
    {
      day: 5,
      author: "Hạnh Mai",
      platform: "Email",
      context: "[AIV] Checklist trước sự kiện",
      text: `Hạnh: Tổng kết trước sự kiện cả nhà xem qua nhé:
- Địa điểm OK (hội trường Bách Khoa)
- 3 diễn giả đủ
- Ngân sách đủ 80 triệu
- Catering đã chốt lại (Bình Minh)
Còn lại: gửi email nhắc sinh viên và in tài liệu. Cảm ơn cả team ❤️`,
    },
  ];
}

function buildStory(): Beat[] {
  return [...month1(), ...month2(), ...month3()];
}

main().catch((e) => {
  console.error("❌ seed lỗi:", e);
  process.exit(1);
});
