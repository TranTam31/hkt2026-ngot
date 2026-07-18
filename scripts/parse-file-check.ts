/**
 * Smoke test cho parseUploadedFile — tạo file text/DOCX/PDF tối giản trong bộ nhớ
 * rồi kiểm tra parser trích đúng text. Chạy: npx tsx scripts/parse-file-check.ts
 */
import JSZip from "jszip";
import { parseUploadedFile } from "../src/lib/ingestion/parse-file";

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
  // PDF tối giản 1 trang có text-layer (Helvetica).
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

function makeFile(bytes: Uint8Array | string, name: string, type = ""): File {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return new File([data as BlobPart], name, { type });
}

async function run() {
  let failures = 0;
  const ok = (label: string, cond: boolean, extra = "") => {
    console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? " — " + extra : ""}`);
    if (!cond) failures++;
  };

  // 1) Text file
  {
    const body =
      "Quyết định: dùng Google Colab cho training.\nBlocker: chưa có API key.";
    const parsed = await parseUploadedFile(makeFile(body, "notes.txt", "text/plain"));
    ok("text/plain trích đúng", parsed.text.includes("Google Colab") && parsed.method === "utf8-text", parsed.method);
  }

  // 2) Markdown
  {
    const parsed = await parseUploadedFile(
      makeFile("# Weekly\n\n- xong module auth\n- còn dở ingest", "weekly.md"),
    );
    ok("markdown trích đúng", parsed.text.includes("module auth"), parsed.method);
  }

  // 3) DOCX (mammoth)
  {
    const docx = await makeDocx([
      "Bao cao tuan: da xong module auth.",
      "Quyet dinh dung Google Colab cho training.",
    ]);
    const parsed = await parseUploadedFile(makeFile(docx, "report.docx"));
    ok("docx trích đúng", parsed.text.includes("module auth") && parsed.method === "mammoth", parsed.method);
  }

  // 4) PDF text-layer (pdf-parse)
  {
    const pdf = makePdf([
      "Meeting notes ngay 18 thang 7.",
      "Chot: dung Google Colab thay vi phong lab GPU.",
      "Blocker: chua co dataset validation.",
    ]);
    const parsed = await parseUploadedFile(makeFile(pdf, "minutes.pdf", "application/pdf"));
    ok("pdf text-layer trích đúng", parsed.text.includes("Google Colab") && parsed.method === "pdf-parse", parsed.method + " :: " + parsed.text.slice(0, 60).replace(/\n/g, "|"));
  }

  // 5) PDF gần như không có text (giả lập scan) → phải báo lỗi.
  {
    const pdf = makePdf(["a"]);
    let threw = false;
    try {
      await parseUploadedFile(makeFile(pdf, "scan.pdf", "application/pdf"));
    } catch (e) {
      threw = /scan|không có text/i.test(e instanceof Error ? e.message : "");
    }
    ok("pdf scan (chưa đủ text) báo lỗi", threw);
  }

  // 6) File rỗng → báo lỗi.
  {
    let threw = false;
    try {
      await parseUploadedFile(makeFile("", "empty.txt", "text/plain"));
    } catch {
      threw = true;
    }
    ok("file rỗng báo lỗi", threw);
  }

  console.log(failures === 0 ? "\nAll passed." : `\n${failures} failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

run().catch((e) => {
  console.error("ERROR:", e);
  process.exit(1);
});
