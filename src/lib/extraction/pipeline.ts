import { db } from "@/lib/db";
import { knowledgeItem, itemPeople, itemLinks } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { extract } from "./extract";
import { reconcile, type ReconciledItem, type Verdict } from "./reconcile";
import { getRoster } from "@/lib/db/queries";
import { resolveName } from "./resolve";
import type { ExtractedItem } from "./schema";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── ANALYZE: extract + reconcile (KHÔNG ghi DB). Trả về để preview. ──
export async function analyze(rawText: string): Promise<ReconciledItem[]> {
  const roster = await getRoster();
  const items = await extract(rawText, roster);
  if (items.length === 0) return [];
  return reconcile(items);
}

// Một item người dùng đã duyệt, gửi lên để commit.
export type CommitItem = {
  item: ExtractedItem;
  embedding: number[];
  verdict: Verdict;
  targetId: string | null;
};

export type CommitOptions = {
  authoredBy?: string | null;
  teamId?: string | null;
};

export type CommittedResult = {
  id: string;
  type: string;
  title: string;
  verdict: Verdict;
  linkedTo: string | null;
  supersededId: string | null;
};

const VERDICT_TO_RELATION: Record<Verdict, string | null> = {
  new: null,
  duplicate: "duplicates",
  supersedes: "supersedes",
  relates_to: "relates_to",
};

// ── COMMIT: ghi các item đã duyệt + tạo item_links + đánh dấu superseded. ──
export async function commit(
  items: CommitItem[],
  opts: CommitOptions = {},
): Promise<CommittedResult[]> {
  const out: CommittedResult[] = [];
  // Roster để hậu kiểm entity resolution (trùng tên / tên lạ) bằng luật.
  const roster = await getRoster();

  for (const ci of items) {
    const it = ci.item;
    const sourceText = it.source_span || it.body || it.title;

    const [row] = await db
      .insert(knowledgeItem)
      .values({
        type: it.type,
        title: it.title,
        body: it.body,
        attributes: it.attributes,
        sourceText,
        authoredBy: opts.authoredBy ?? null,
        teamId: opts.teamId ?? null,
        visibility: "org",
        embedding: ci.embedding,
      })
      .returning({ id: knowledgeItem.id });

    // People — hậu kiểm bằng resolveName (không phó mặc LLM đoán).
    if (it.people.length > 0) {
      await db.insert(itemPeople).values(
        it.people.map((p) => {
          const r = resolveName(p.raw_name, roster);
          return {
            itemId: row.id,
            userId: r.userId,
            rawName: p.raw_name,
            relation: p.relation,
            resolved: r.resolved,
            ambiguous: r.ambiguous,
            candidateIds: r.candidateIds,
          };
        }),
      );
    }

    // Link tới item cũ (nếu có quan hệ + target hợp lệ).
    const relation = VERDICT_TO_RELATION[ci.verdict];
    let linkedTo: string | null = null;
    let supersededId: string | null = null;

    if (relation && ci.targetId && UUID_RE.test(ci.targetId)) {
      await db.insert(itemLinks).values({
        fromId: row.id,
        toId: ci.targetId,
        relation,
      });
      linkedTo = ci.targetId;

      // Nếu là supersedes: đánh dấu item cũ đã bị thay thế (giữ nguyên, chỉ gắn cờ).
      if (ci.verdict === "supersedes") {
        await db
          .update(knowledgeItem)
          .set({
            attributes: sql`${knowledgeItem.attributes} || jsonb_build_object('superseded_by', ${row.id}::text, 'superseded', true)`,
          })
          .where(eq(knowledgeItem.id, ci.targetId));
        supersededId = ci.targetId;
      }
    }

    out.push({
      id: row.id,
      type: it.type,
      title: it.title,
      verdict: ci.verdict,
      linkedTo,
      supersededId,
    });
  }

  return out;
}
