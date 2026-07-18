import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { parseUploadedFile } from "../../src/lib/ingestion/parse-file";

function makeFile(bytes: Uint8Array | string, name: string, type = ""): File {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return new File([data as BlobPart], name, { type });
}

async function makeDocx(paragraphs: string[]): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.folder("_rels")!.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`)
    .join("");
  zip.folder("word")!.file(
    "document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: "uint8array" });
}

function makePdf(lines: string[]): Uint8Array {
  const content = `BT /F1 12 Tf 72 720 Td 14 TL ${lines
    .map((l, i) => `${i === 0 ? "" : "T* "}(${l.replace(/([()\\])/g, "\\$1")}) Tj`)
    .join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((off) => {
    pdf += `${off.toString().padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

test("text/plain trích đúng và gắn method utf8-text", async () => {
  const parsed = await parseUploadedFile(
    makeFile("Quyết định: dùng Google Colab cho training.", "notes.txt", "text/plain"),
  );
  assert.equal(parsed.method, "utf8-text");
  assert.ok(parsed.text.includes("Google Colab"));
});

test("markdown trích đúng", async () => {
  const parsed = await parseUploadedFile(
    makeFile("# Weekly\n\n- xong module auth\n- còn dở ingest", "weekly.md"),
  );
  assert.ok(parsed.text.includes("module auth"));
});

test("docx trích đúng qua mammoth", async () => {
  const docx = await makeDocx([
    "Bao cao tuan: da xong module auth.",
    "Quyet dinh dung Google Colab cho training.",
  ]);
  const parsed = await parseUploadedFile(makeFile(docx, "report.docx"));
  assert.equal(parsed.method, "mammoth");
  assert.ok(parsed.text.includes("module auth"));
});

test("pdf text-layer trích đúng qua pdf-parse", async () => {
  const pdf = makePdf([
    "Meeting notes ngay 18 thang 7.",
    "Chot: dung Google Colab thay vi phong lab GPU.",
  ]);
  const parsed = await parseUploadedFile(
    makeFile(pdf, "minutes.pdf", "application/pdf"),
  );
  assert.equal(parsed.method, "pdf-parse");
  assert.ok(parsed.text.includes("Google Colab"));
});

test("pdf gần như không có text (giả lập scan) báo lỗi", async () => {
  const pdf = makePdf(["a"]);
  await assert.rejects(
    () => parseUploadedFile(makeFile(pdf, "scan.pdf", "application/pdf")),
    /scan|không có text/i,
  );
});

test("file rỗng báo lỗi", async () => {
  await assert.rejects(() =>
    parseUploadedFile(makeFile("", "empty.txt", "text/plain")),
  );
});
