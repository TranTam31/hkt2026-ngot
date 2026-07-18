export const NOT_FOUND = "Không tìm thấy thông tin trong bộ nhớ tổ chức.";

export type StructuredAnswer = {
  answer: string;
  sufficient_evidence: boolean;
  cited_source_numbers: number[];
  citations: Array<{ source_number: number; quote: string }>;
};

export type ValidatedAnswer =
  | { found: false; answer: typeof NOT_FOUND; citedNumbers: [] }
  | { found: true; answer: string; citedNumbers: number[] };

const CITATION_RE = /\[Nguồn\s+(\d+)\]/gi;

export type CitationSource = { sourceText: string };

function normalizedEvidenceText(value: string): string {
  return value.normalize("NFC").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
}

function quoteIsGrounded(quote: string, sourceText: string): boolean {
  const normalizedQuote = normalizedEvidenceText(quote);
  if (normalizedQuote.length < 8 || normalizedQuote.split(/\s+/).length < 2) {
    return false;
  }
  return normalizedEvidenceText(sourceText).includes(normalizedQuote);
}

/**
 * Fail closed: citation trong text phải khớp chính xác danh sách citation có cấu
 * trúc và mọi số nguồn phải tồn tại trong context đã đưa cho model.
 */
export function validateStructuredAnswer(
  candidate: StructuredAnswer,
  sources: CitationSource[],
): ValidatedAnswer {
  const sourceCount = sources.length;
  if (!candidate.sufficient_evidence || sourceCount <= 0) {
    return { found: false, answer: NOT_FOUND, citedNumbers: [] };
  }

  const answer = candidate.answer.trim();
  if (!answer || answer.includes(NOT_FOUND)) {
    return { found: false, answer: NOT_FOUND, citedNumbers: [] };
  }

  const declared = [...new Set(candidate.cited_source_numbers)];
  if (
    declared.length === 0 ||
    declared.some(
      (sourceNumber) =>
        !Number.isInteger(sourceNumber) ||
        sourceNumber < 1 ||
        sourceNumber > sourceCount,
    )
  ) {
    return { found: false, answer: NOT_FOUND, citedNumbers: [] };
  }

  const labels = [...answer.matchAll(CITATION_RE)].map((match) =>
    Number(match[1]),
  );
  const citedInText = [...new Set(labels)];
  if (
    citedInText.length !== declared.length ||
    citedInText.some((sourceNumber) => !declared.includes(sourceNumber)) ||
    declared.some((sourceNumber) => !citedInText.includes(sourceNumber))
  ) {
    return { found: false, answer: NOT_FOUND, citedNumbers: [] };
  }

  const citationNumbers = candidate.citations.map((citation) => citation.source_number);
  const uniqueCitationNumbers = [...new Set(citationNumbers)];
  if (
    candidate.citations.length !== uniqueCitationNumbers.length ||
    uniqueCitationNumbers.length !== declared.length ||
    uniqueCitationNumbers.some((number) => !declared.includes(number)) ||
    declared.some((number) => !uniqueCitationNumbers.includes(number)) ||
    candidate.citations.some(
      (citation) =>
        !Number.isInteger(citation.source_number) ||
        citation.source_number < 1 ||
        citation.source_number > sourceCount ||
        !quoteIsGrounded(
          citation.quote,
          sources[citation.source_number - 1]?.sourceText ?? "",
        ),
    )
  ) {
    return { found: false, answer: NOT_FOUND, citedNumbers: [] };
  }

  return { found: true, answer, citedNumbers: declared };
}

type TruthSource = {
  attributes: Record<string, unknown>;
};

/** Bảo đảm ranh giới factual/hybrid/synthetic không chỉ phụ thuộc vào LLM. */
export function applyTruthStatusDisclosure(
  answer: string,
  sources: TruthSource[],
): string {
  const statuses = new Set(
    sources
      .map((source) => source.attributes.truth_status)
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.toLocaleLowerCase("vi")),
  );
  const notices: string[] = [];

  if (statuses.has("synthetic") && !/kịch bản demo/i.test(answer)) {
    notices.push("Lưu ý: Câu trả lời có sử dụng dữ liệu synthetic trong kịch bản demo.");
  }
  if (
    statuses.has("hybrid") &&
    !/(tài liệu tham chiếu|đề xuất tham chiếu|nguồn hybrid)/i.test(answer)
  ) {
    notices.push(
      "Lưu ý: Một phần thông tin đến từ tài liệu tham chiếu/đề xuất (hybrid), không phải sự thật đã được xác nhận độc lập.",
    );
  }
  if (
    statuses.has("unverified_source") &&
    !/(trích trực tiếp từ tài liệu nguồn|nguồn thô chưa được chuẩn hoá)/i.test(answer)
  ) {
    notices.push(
      "Lưu ý: Một phần câu trả lời được trích trực tiếp từ tài liệu nguồn, chưa được chuẩn hoá thành tri thức có cấu trúc.",
    );
  }

  return notices.length > 0 ? `${notices.join("\n")}\n\n${answer}` : answer;
}
