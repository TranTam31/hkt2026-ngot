import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";
import { Type, type Schema } from "@google/genai";
import { embed } from "@/lib/gemini/embed";
import {
  retrieveByEmbedding,
  retrieveDocumentItemsByEmbedding,
  type RetrievedChunk,
} from "@/lib/rag/retrieve";
import type { RetrievalViewerId } from "@/lib/rag/access";
import type { ExtractedItem } from "./schema";
import {
  RELATED_MAX_DISTANCE,
  RETRIEVAL_CANDIDATES,
  selectRelatedForCandidate,
} from "./reconcile-scope";

// Quan hệ giữa candidate mới và tri thức đã có.
export type Verdict = "new" | "duplicate" | "supersedes" | "relates_to";

export type RelatedRef = {
  id: string;
  type: string;
  title: string;
  sourceText: string;
  authorName: string | null;
  authorActive: boolean | null;
  createdAt: string;
  distance: number;
  attributes: Record<string, unknown>;
};

// Một candidate item đã được đối chiếu với kho tri thức.
export type ReconciledItem = {
  item: ExtractedItem;
  embedding: number[];
  verdict: Verdict;
  // Giải thích ngắn gọn vì sao (hiện lên UI để người dùng hiểu).
  rationale: string;
  // Các item cũ liên quan (candidate cho verdict).
  related: RelatedRef[];
  // id item cũ mà candidate này duplicate/supersedes/relates_to (nếu có).
  targetId: string | null;
};

// Schema cho 1 CALL classify tất cả candidate cùng lúc (batch).
const batchVerdictSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          candidate_index: { type: Type.INTEGER },
          verdict: {
            type: Type.STRING,
            format: "enum",
            enum: ["new", "duplicate", "supersedes", "relates_to"],
          },
          target_id: { type: Type.STRING, nullable: true },
          rationale: { type: Type.STRING },
        },
        required: ["candidate_index", "verdict", "target_id", "rationale"],
      },
    },
  },
  required: ["results"],
};

function refFromChunk(c: RetrievedChunk): RelatedRef {
  return {
    id: c.id,
    type: c.type,
    title: c.title,
    sourceText: c.sourceText,
    authorName: c.authorName,
    authorActive: c.authorActive,
    createdAt: c.createdAt,
    distance: c.distance,
    attributes: c.attributes,
  };
}

/**
 * Đối chiếu các candidate với kho tri thức đã có.
 * B1: embed + vector search cho TỪ NG candidate (nhanh, không tính model quota).
 * B2: 1 CALL DUY NHẤT tới gemini để phân loại quan hệ cho mọi candidate có va chạm.
 * → context đưa vào model luôn nhỏ (chỉ candidate + ≤ 4 item liên quan mỗi cái),
 *   và số API call không phụ thuộc số candidate.
 */
export async function reconcile(
  items: ExtractedItem[],
  viewerId: RetrievalViewerId,
  sourceDocumentId: string | null = null,
  sourceDocumentViewerId: RetrievalViewerId = viewerId,
): Promise<ReconciledItem[]> {
  // B1: embed + search song song cho từng candidate.
  const prepared = await Promise.all(
    items.map(async (it) => {
      // Embedding canonical chỉ dùng phần sẽ được công bố. Không mã hoá raw
      // source_span private vào vector của knowledge_item org.
      const text = [it.title, it.body].filter(Boolean).join("\n");
      const embedding = await embed(text);
      const [chunks, previousDocumentItems] = await Promise.all([
        retrieveByEmbedding(embedding, RETRIEVAL_CANDIDATES, {
          viewerId,
          maxDistance: RELATED_MAX_DISTANCE,
        }),
        sourceDocumentId
          ? retrieveDocumentItemsByEmbedding(
              sourceDocumentId,
              embedding,
              RETRIEVAL_CANDIDATES,
              sourceDocumentViewerId,
            )
          : Promise.resolve([]),
      ]);
      const forcedPrevious = selectRelatedForCandidate(
        it,
        previousDocumentItems,
        4,
        Number.POSITIVE_INFINITY,
      );
      const globallyRelated = selectRelatedForCandidate(it, chunks, 4);
      const related = [...forcedPrevious, ...globallyRelated]
        .filter(
          (chunk, index, all) =>
            all.findIndex((candidate) => candidate.id === chunk.id) === index,
        )
        .slice(0, 4)
        .map(refFromChunk);
      return { it, embedding, related };
    }),
  );

  // Candidate KHÔNG có gì liên quan → chắc chắn mới (không cần classify).
  // Kèm _origIndex để map ngược về vị trí trong `prepared`.
  const needClassify = prepared
    .map((p, i) => ({ ...p, _origIndex: i }))
    .filter((p) => p.related.length > 0);

  // B2: 1 call classify cho tất cả candidate có va chạm.
  const verdicts = await classifyBatch(needClassify);

  return prepared.map((p, idx) => {
    if (p.related.length === 0) {
      return {
        item: p.it,
        embedding: p.embedding,
        verdict: "new" as Verdict,
        rationale:
          "Không tìm thấy tri thức tương tự trong kho — đây là thông tin mới.",
        related: [],
        targetId: null,
      };
    }
    const v = verdicts.get(idx) ?? {
      verdict: "new" as Verdict,
      rationale: "Không phân loại được, coi như mới.",
      targetId: null,
    };
    return {
      item: p.it,
      embedding: p.embedding,
      related: p.related,
      ...v,
    };
  });
}

type Classified = { verdict: Verdict; rationale: string; targetId: string | null };

/**
 * 1 call classify cho nhiều candidate. Trả map: index candidate (trong `prepared`)
 * → verdict. `candidates` đã được lọc sẵn (chỉ gồm cái có related > 0).
 */
async function classifyBatch(
  candidates: Array<{
    it: ExtractedItem;
    related: RelatedRef[];
    _origIndex: number;
  }>,
): Promise<Map<number, Classified>> {
  const map = new Map<number, Classified>();
  if (candidates.length === 0) return map;

  // Đánh index liên tục 0..M-1 cho các candidate gửi đi (batchIndex),
  // và nhớ lại vị trí gốc trong `prepared` để map ngược.
  const blocks = candidates.map((c, batchIndex) => {
    const existing = c.related
      .map(
        (r) =>
          `    - id=${r.id} | loại=${r.type} | "${r.title}" | context=${JSON.stringify(r.attributes)} | gốc: "${r.sourceText}"`,
      )
      .join("\n");
    return `CANDIDATE ${batchIndex}:
  loại: ${c.it.type}
  tiêu đề: ${c.it.title}
  nội dung: ${c.it.body}
  trích gốc: "${c.it.source_span}"
  Tri thức đã có liên quan:
${existing}`;
  });

  const prompt = `Bạn đối chiếu CÁC thông tin MỚI với tri thức ĐÃ CÓ trong kho của tổ
chức, để xác định quan hệ cho TỪNG candidate.

${blocks.join("\n\n")}

Với MỖI candidate (theo candidate_index), phân loại quan hệ so với tri thức đã có:
- "duplicate": lặp lại gần như y hệt một item đã có, KHÔNG bổ sung gì mới.
- "supersedes": mâu thuẫn HOẶC cập nhật/thay thế một quyết định/trạng thái cũ
  (VD: đổi vendor A sang B; blocker cũ nay đã gỡ). Đây là thay đổi thực tế.
- "relates_to": liên quan/bổ sung cho item cũ nhưng KHÔNG trùng, KHÔNG thay thế.
- "new": không thật sự liên quan tới item nào ở trên.

Nếu duplicate/supersedes/relates_to, đặt target_id = id item đã có phù hợp nhất.
Nếu new, target_id = null. rationale: giải thích NGẮN GỌN tiếng Việt (1 câu).
Chỉ dùng duplicate/supersedes khi hai item nói về CÙNG một đối tượng nghiệp vụ
trong cùng project/process/subject. Hai câu giống chữ nhưng khác đối tượng là new.
duplicate bắt buộc cùng type. supersedes ĐƯỢC PHÉP đổi type khi cùng một sự việc
thay đổi trạng thái theo thời gian (VD risk/blocker → status đã gỡ, status → decision);
nếu chỉ có liên hệ nhân quả hoặc bổ sung thì relates_to.
Với outcome, ưu tiên target là decision/action_item/status mà nó nêu kết quả.
Với lesson, ưu tiên target là outcome/decision/sự cố làm căn cứ cho bài học.
Trả đủ kết quả cho mọi candidate_index từ 0 đến ${candidates.length - 1}.`;

  const result = await generateWithRetry({
    model: CHAT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: batchVerdictSchema,
    },
  });

  let parsed: {
    results?: Array<{
      candidate_index: number;
      verdict: Verdict;
      target_id: string | null;
      rationale: string;
    }>;
  };
  try {
    parsed = JSON.parse(result.text ?? "{}");
  } catch {
    return map;
  }

  for (const r of parsed.results ?? []) {
    const c = candidates[r.candidate_index];
    if (!c) continue;
    // Chỉ chấp nhận target_id thật sự nằm trong related của candidate đó.
    const valid =
      r.target_id && c.related.some((x) => x.id === r.target_id)
        ? r.target_id
        : null;
    let verdict = r.verdict ?? "new";
    const target = valid ? c.related.find((item) => item.id === valid) : null;
    if (
      target &&
      verdict === "duplicate" &&
      target.type !== c.it.type
    ) {
      verdict = "relates_to";
    }
    if (!valid && verdict !== "new") verdict = "new";
    map.set(candidates[r.candidate_index]._origIndex, {
      verdict,
      rationale: r.rationale ?? "",
      targetId: verdict === "new" ? null : valid,
    });
  }
  return map;
}
