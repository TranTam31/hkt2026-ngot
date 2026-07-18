/**
 * Verify 4 đoạn paste demo cho kết quả đúng (analyze-only, KHÔNG ghi DB cho #1/#2).
 * #3/#4 cần kiểm resolve → dùng resolveName trực tiếp.
 *   npx tsx scripts/demo-paste-check.ts
 */
import "./_env";
import { analyze } from "@/lib/extraction/pipeline";
import { getRoster } from "@/lib/db/queries";
import { resolveName } from "@/lib/extraction/resolve";

const D1 = `Hạnh: chào cả nhà buổi sáng ☀️
Sơn: morning 😄 cuối tuần ai đi cà phê không
Giang: hehe để cuối tuần tính
Hạnh: à mà nhắc mới nhớ — chốt luôn nhé: giờ mở cửa sự kiện là 8h sáng, cửa đóng đăng ký lúc 8h30 để kịp khai mạc 9h.
Sơn: ok 👍
Giang: 👌 ngon`;

const D2 = `Hạnh: mọi người ơi có thay đổi lớn — hội trường ĐH Bách Khoa báo bận đúng ngày mình tổ chức 😩
Hạnh: mình đã liên hệ và CHỐT chuyển địa điểm sang hội trường ĐH Khoa học Tự nhiên, sức chứa tương đương và còn trống ngày đó.
Sơn: ok vậy update lại thông tin cho sinh viên nhé
Giang: để mình sửa lại poster`;

async function main() {
  console.log("=== #1 Lọc nhiễu ===");
  const r1 = await analyze(D1, null);
  console.log(`  → ${r1.length} item:`, r1.map((r) => `${r.item.type}:${r.item.title}`).join(" | "));

  console.log("\n=== #2 Supersedes (đổi địa điểm) ===");
  const r2 = await analyze(D2, null);
  for (const r of r2)
    console.log(`  → ${r.item.type}:${r.item.title} | verdict=${r.verdict}`);

  console.log("\n=== #3/#4 Resolve (rule-based, không API) ===");
  const roster = await getRoster();
  for (const raw of ["Minh", "anh Dũng"]) {
    const rr = resolveName(raw, roster);
    console.log(
      `  "${raw}" → resolved=${rr.resolved} ambiguous=${rr.ambiguous} candidates=${rr.candidateIds.length}`,
    );
  }

  console.log("\nDEMO-PASTE CHECK DONE");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
