/** Kiểm tra scoring của blocker radar + catch-up. npx tsx scripts/radar-check.ts */
import "./_env";
import { scoreBlockers } from "@/lib/surface/blocker-radar";
import { getChangesSince } from "@/lib/surface/catch-up";

async function main() {
  console.log("=== BLOCKER RADAR ===");
  const radar = await scoreBlockers();
  for (const b of radar) {
    const tag = b.level === "critical" ? "🔴" : b.level === "warning" ? "🟡" : "⚪";
    console.log(`${tag} [${b.score}] ${b.item.title}`);
    console.log(`     ${b.reasons.join(" · ")}`);
  }

  for (const days of [7, 30, 90]) {
    const c = await getChangesSince(days);
    console.log(`\n=== CATCH-UP (${days} ngày) ===`);
    console.log(`  quyết định mới: ${c.newDecisions.length}`);
    console.log(`  đổi quyết định (supersede): ${c.superseded.length}`);
    console.log(`  blocker mới: ${c.newBlockers.length}`);
    console.log(`  đã gỡ blocker: ${c.resolvedBlockers.length}`);
    console.log(`  khác: ${c.otherCount}`);
    for (const s of c.superseded)
      console.log(`   🔁 ${s.title} → thay "${s.supersededTitle}"`);
  }

  console.log("\nRADAR CHECK DONE");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
