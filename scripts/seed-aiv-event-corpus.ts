/**
 * Ingest bộ tài liệu sự kiện AIV qua đúng pipeline capture của OrgMemory.
 *
 * Kiểm tra không cần DB/Gemini:
 *   npm run seed:aiv-events -- --dry-run
 *
 * Seed theo lô để bảo vệ quota:
 *   npm run seed:aiv-events -- --only factual --limit 2
 *   npm run seed:aiv-events -- --only synthetic --delay-ms 12000
 */
import "./_env";
import fs from "node:fs/promises";
import path from "node:path";

type TruthStatus = "factual" | "hybrid" | "synthetic";

type DemoUser = {
  name: string;
  email: string;
  role: string;
  team: string;
  aliases: string[];
  active: boolean;
};

type CorpusDocument = {
  id: string;
  title: string;
  path: string;
  format: "markdown";
  truth_status: TruthStatus;
  effective_date: string;
  event_id: string | null;
  author_email: string | null;
  team: string | null;
  expected_types: string[];
  source_urls: string[];
};

type Manifest = {
  schema_version: number;
  corpus_id: string;
  factual_cutoff: string;
  ingestion: { default_delay_ms: number };
  demo_users: DemoUser[];
  documents: CorpusDocument[];
};

type CliOptions = {
  dryRun: boolean;
  force: boolean;
  limit: number | null;
  delayMs: number | null;
  only: string[];
};

const CORPUS_RELATIVE = "data/rag/aiv-event-operations";
const CORPUS_ROOT = path.resolve(process.cwd(), CORPUS_RELATIVE);
const MANIFEST_PATH = path.join(CORPUS_ROOT, "manifest.json");
const VALID_TRUTH = new Set<TruthStatus>(["factual", "hybrid", "synthetic"]);

function parseArgs(argv: string[]): CliOptions {
  const out: CliOptions = {
    dryRun: false,
    force: false,
    limit: null,
    delayMs: null,
    only: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") out.dryRun = true;
    else if (arg === "--force") out.force = true;
    else if (arg === "--limit") out.limit = Number(argv[++i]);
    else if (arg === "--delay-ms") out.delayMs = Number(argv[++i]);
    else if (arg === "--only") {
      out.only = (argv[++i] ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    } else {
      throw new Error(`Tham số không hỗ trợ: ${arg}`);
    }
  }

  if (out.limit !== null && (!Number.isInteger(out.limit) || out.limit < 1)) {
    throw new Error("--limit phải là số nguyên dương.");
  }
  if (out.delayMs !== null && (!Number.isFinite(out.delayMs) || out.delayMs < 0)) {
    throw new Error("--delay-ms phải là số không âm.");
  }
  return out;
}

async function loadManifest(): Promise<Manifest> {
  const raw = await fs.readFile(MANIFEST_PATH, "utf8");
  return JSON.parse(raw) as Manifest;
}

function selectDocuments(
  documents: CorpusDocument[],
  opts: CliOptions,
): CorpusDocument[] {
  let selected = documents;
  if (opts.only.length > 0) {
    const wanted = new Set(opts.only);
    selected = selected.filter(
      (doc) => wanted.has(doc.truth_status) || wanted.has(doc.id),
    );
  }
  if (opts.limit !== null) selected = selected.slice(0, opts.limit);
  return selected;
}

async function validateCorpus(
  manifest: Manifest,
  documents: CorpusDocument[],
): Promise<Map<string, string>> {
  if (manifest.schema_version !== 1) {
    throw new Error(`schema_version không hỗ trợ: ${manifest.schema_version}`);
  }

  const seen = new Set<string>();
  const contents = new Map<string, string>();
  for (const doc of documents) {
    if (seen.has(doc.id)) throw new Error(`Trùng document id: ${doc.id}`);
    seen.add(doc.id);
    if (!VALID_TRUTH.has(doc.truth_status)) {
      throw new Error(`truth_status không hợp lệ ở ${doc.id}`);
    }
    if (doc.format !== "markdown" || !doc.path.endsWith(".md")) {
      throw new Error(`Chỉ ingest Markdown: ${doc.id}`);
    }
    if (doc.truth_status === "factual" && doc.source_urls.length === 0) {
      throw new Error(`Tài liệu factual thiếu source_urls: ${doc.id}`);
    }
    for (const url of doc.source_urls) {
      if (!/^https:\/\//.test(url)) {
        throw new Error(`Source URL không hợp lệ ở ${doc.id}: ${url}`);
      }
    }

    const absolute = path.resolve(CORPUS_ROOT, doc.path);
    if (!absolute.startsWith(CORPUS_ROOT + path.sep)) {
      throw new Error(`Đường dẫn vượt corpus root: ${doc.path}`);
    }
    const content = await fs.readFile(absolute, "utf8");
    if (content.trim().length < 200) {
      throw new Error(`Tài liệu quá ngắn: ${doc.path}`);
    }
    contents.set(doc.id, content);
  }
  return contents;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = await loadManifest();
  const selected = selectDocuments(manifest.documents, opts);
  if (selected.length === 0) {
    throw new Error("Không có tài liệu nào khớp bộ lọc --only/--limit.");
  }

  const contents = await validateCorpus(manifest, selected);
  const totalChars = [...contents.values()].reduce((sum, s) => sum + s.length, 0);
  console.log(
    `Corpus ${manifest.corpus_id}: ${selected.length} tài liệu, ${totalChars.toLocaleString("vi-VN")} ký tự.`,
  );
  for (const doc of selected) {
    console.log(
      ` - [${doc.truth_status}] ${doc.id} (${contents.get(doc.id)?.length ?? 0} ký tự)`,
    );
  }

  if (opts.dryRun) {
    console.log("DRY RUN OK - chưa gọi DB, Gemini hoặc ghi knowledge_item.");
    return;
  }

  const [{ db }, schema, drizzle, pipeline] = await Promise.all([
    import("@/lib/db"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/extraction/pipeline"),
  ]);
  const { teams, users, knowledgeItem } = schema;
  const { eq, sql } = drizzle;

  const teamIds = new Map<string, string>();
  const neededTeams = new Set(
    manifest.demo_users.map((u) => u.team).concat(
      selected.flatMap((doc) => (doc.team ? [doc.team] : [])),
    ),
  );

  for (const teamName of neededTeams) {
    const existing = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.name, teamName))
      .limit(1);
    if (existing[0]) {
      teamIds.set(teamName, existing[0].id);
    } else {
      const [created] = await db
        .insert(teams)
        .values({ name: teamName })
        .returning({ id: teams.id });
      teamIds.set(teamName, created.id);
    }
  }

  const userIds = new Map<string, string>();
  const neededAuthors = new Set(
    selected.flatMap((doc) => (doc.author_email ? [doc.author_email] : [])),
  );
  for (const user of manifest.demo_users.filter((u) => neededAuthors.has(u.email))) {
    const teamId = teamIds.get(user.team) ?? null;
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, user.email))
      .limit(1);
    if (existing[0]) {
      await db
        .update(users)
        .set({
          name: user.name,
          role: user.role,
          teamId,
          aliases: user.aliases,
          active: user.active,
        })
        .where(eq(users.id, existing[0].id));
      userIds.set(user.email, existing[0].id);
    } else {
      const [created] = await db
        .insert(users)
        .values({
          name: user.name,
          email: user.email,
          role: user.role,
          teamId,
          aliases: user.aliases,
          active: user.active,
        })
        .returning({ id: users.id });
      userIds.set(user.email, created.id);
    }
  }

  const delayMs = opts.delayMs ?? manifest.ingestion.default_delay_ms;
  let committed = 0;
  let duplicates = 0;
  let skipped = 0;

  for (let index = 0; index < selected.length; index++) {
    const doc = selected[index];
    const sourceLink = path.posix.join(CORPUS_RELATIVE, doc.path);

    if (!opts.force) {
      const existing = await db
        .select({ id: knowledgeItem.id })
        .from(knowledgeItem)
        .where(sql`${knowledgeItem.attributes}->>'source_doc_id' = ${doc.id}`)
        .limit(1);
      if (existing.length > 0) {
        console.log(`SKIP ${doc.id}: đã có dữ liệu trong DB.`);
        skipped++;
        continue;
      }
    }

    console.log(`ANALYZE ${index + 1}/${selected.length}: ${doc.title}`);
    const rawText = contents.get(doc.id) ?? "";
    const reconciled = await pipeline.analyze(rawText, null);
    const reviewed = reconciled
      .filter((entry) => entry.verdict !== "duplicate")
      .map((entry) => ({
        item: {
          ...entry.item,
          attributes: {
            ...entry.item.attributes,
            corpus_id: manifest.corpus_id,
            source_doc_id: doc.id,
            source_file: sourceLink,
            truth_status: doc.truth_status,
            effective_date: doc.effective_date,
            event_id: doc.event_id,
            external_sources: doc.source_urls,
          },
        },
        embedding: entry.embedding,
        verdict: entry.verdict,
        targetId: entry.targetId,
      }));

    duplicates += reconciled.length - reviewed.length;
    if (reviewed.length === 0) {
      console.log(`  Không có candidate mới (${reconciled.length} duplicate).`);
    } else {
      const saved = await pipeline.commit(reviewed, {
        authoredBy: doc.author_email ? (userIds.get(doc.author_email) ?? null) : null,
        teamId: doc.team ? (teamIds.get(doc.team) ?? null) : null,
        visibility: "org",
        sourceLink,
      });
      committed += saved.length;
      console.log(
        `  COMMIT ${saved.length} item: ${saved.map((s) => `${s.type}:${s.verdict}`).join(", ")}`,
      );
    }

    if (delayMs > 0 && index < selected.length - 1) {
      console.log(`  Chờ ${delayMs}ms để bảo vệ quota...`);
      await sleep(delayMs);
    }
  }

  console.log(
    `SEED DONE - committed=${committed}, duplicates=${duplicates}, skipped_docs=${skipped}`,
  );
}

main().catch((error) => {
  console.error("SEED AIV EVENT CORPUS FAILED:", error);
  process.exitCode = 1;
});
