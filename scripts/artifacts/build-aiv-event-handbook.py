#!/usr/bin/env python3
"""Build a polished DOCX handbook from the AIV event operations RAG corpus."""

from __future__ import annotations

import json
import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


REPO_ROOT = Path(__file__).resolve().parents[2]
CORPUS_ROOT = REPO_ROOT / "data" / "rag" / "aiv-event-operations"
OUTPUT_PATH = CORPUS_ROOT / "artifacts" / "AIV_Event_Operations_Handbook.docx"


INK = RGBColor(11, 37, 69)
BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
MUTED = RGBColor(90, 101, 115)
LIGHT_BLUE = "E8EEF5"
LIGHT_GRAY = "F4F6F9"
WHITE = RGBColor(255, 255, 255)
CONTENT_DXA = 9360


def column_widths_from_weights(weights, total_dxa):
    """Convert relative weights to exact DXA widths without external helpers."""
    if not weights or any(weight <= 0 for weight in weights):
        raise ValueError("Column weights must be positive.")
    weight_sum = sum(weights)
    widths = [round(total_dxa * weight / weight_sum) for weight in weights]
    widths[-1] += total_dxa - sum(widths)
    return widths


def apply_table_geometry(table, widths_dxa, indent_dxa=120):
    """Apply deterministic fixed-width table geometry in portable OOXML."""
    if len(widths_dxa) != len(table.columns):
        raise ValueError("Width count must match table column count.")
    total_dxa = sum(widths_dxa)
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl = table._tbl
    tbl_pr = tbl.tblPr

    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(total_dxa))
    tbl_w.set(qn("w:type"), "dxa")

    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(indent_dxa))
    tbl_ind.set(qn("w:type"), "dxa")

    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tbl_pr.append(layout)
    layout.set(qn("w:type"), "fixed")

    grid = tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        grid_col = OxmlElement("w:gridCol")
        grid_col.set(qn("w:w"), str(width))
        grid.append(grid_col)

    for row in table.rows:
        for index, cell in enumerate(row.cells):
            width = widths_dxa[index]
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(width))
            tc_w.set(qn("w:type"), "dxa")
            cell.width = Inches(width / 1440)


def set_run_font(run, size=11, color=INK, bold=None, italic=None, name="Calibri"):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.font.color.rgb = color
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_cell_fill(cell, color):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), color)


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def prevent_row_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement("w:cantSplit")
    tr_pr.append(cant_split)


def add_page_number(paragraph):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run("Trang ")
    set_run_font(run, size=9, color=MUTED)
    fld_char1 = OxmlElement("w:fldChar")
    fld_char1.set(qn("w:fldCharType"), "begin")
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = " PAGE "
    fld_char2 = OxmlElement("w:fldChar")
    fld_char2.set(qn("w:fldCharType"), "end")
    run._r.extend([fld_char1, instr_text, fld_char2])


def configure_styles(doc):
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    specs = {
        "Title": (28, INK, 0, 8),
        "Subtitle": (14, MUTED, 0, 10),
        "Heading 1": (16, BLUE, 18, 10),
        "Heading 2": (13, BLUE, 14, 7),
        "Heading 3": (12, DARK_BLUE, 10, 5),
    }
    for style_name, (size, color, before, after) in specs.items():
        style = doc.styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
        style.font.size = Pt(size)
        style.font.color.rgb = color
        style.font.bold = style_name != "Subtitle"
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    for style_name in ("List Bullet", "List Number"):
        style = doc.styles[style_name]
        style.font.name = "Calibri"
        style.font.size = Pt(11)
        style.font.color.rgb = INK
        style.paragraph_format.left_indent = Inches(0.375)
        style.paragraph_format.first_line_indent = Inches(-0.188)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.line_spacing = 1.25


def configure_section(section):
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.right_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    section.different_first_page_header_footer = True

    header = section.header
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    run = p.add_run("AI FOR VIETNAM | EVENT OPERATIONS REFERENCE")
    set_run_font(run, size=8.5, color=MUTED, bold=True)

    footer = section.footer
    add_page_number(footer.paragraphs[0])


def add_rich_text(paragraph, text, size=11, color=INK):
    parts = re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            run = paragraph.add_run(part[2:-2])
            set_run_font(run, size=size, color=color, bold=True)
        elif part.startswith("`") and part.endswith("`"):
            run = paragraph.add_run(part[1:-1])
            set_run_font(run, size=max(size - 0.5, 8), color=DARK_BLUE, name="Courier New")
        else:
            run = paragraph.add_run(part)
            set_run_font(run, size=size, color=color)


def add_callout(doc, text):
    table = doc.add_table(rows=1, cols=1)
    cell = table.cell(0, 0)
    set_cell_fill(cell, LIGHT_GRAY)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    add_rich_text(p, text, size=10.5, color=DARK_BLUE)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    apply_table_geometry(table, [CONTENT_DXA], indent_dxa=120)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def add_markdown_table(doc, rows):
    col_count = max(len(row) for row in rows)
    normalized = [row + [""] * (col_count - len(row)) for row in rows]
    table = doc.add_table(rows=len(normalized), cols=col_count)
    table.style = "Table Grid"
    weights = []
    for col in range(col_count):
        max_len = max(len(row[col]) for row in normalized)
        weights.append(max(1.0, min(4.0, max_len / 16)))
    widths = column_widths_from_weights(weights, CONTENT_DXA)

    for row_index, values in enumerate(normalized):
        row = table.rows[row_index]
        prevent_row_split(row)
        if row_index == 0:
            set_repeat_table_header(row)
        for col_index, value in enumerate(values):
            cell = row.cells[col_index]
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if row_index == 0:
                set_cell_fill(cell, LIGHT_BLUE)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.1
            add_rich_text(p, value, size=9.2, color=INK)
            if row_index == 0:
                for run in p.runs:
                    run.bold = True
    apply_table_geometry(table, widths, indent_dxa=120)
    after = doc.add_paragraph()
    after.paragraph_format.space_before = Pt(4)
    after.paragraph_format.space_after = Pt(4)


def parse_table(lines, start):
    rows = []
    index = start
    while index < len(lines) and lines[index].strip().startswith("|"):
        cells = [cell.strip() for cell in lines[index].strip().strip("|").split("|")]
        if not all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells):
            rows.append(cells)
        index += 1
    return rows, index


def is_structure(line):
    stripped = line.strip()
    return (
        not stripped
        or stripped.startswith("#")
        or stripped.startswith("|")
        or stripped.startswith(">")
        or stripped.startswith("- ")
        or bool(re.match(r"^\d+\.\s", stripped))
        or stripped.startswith("```")
    )


def add_markdown(doc, content):
    lines = content.splitlines()
    index = 0
    in_code = False
    code_lines = []
    while index < len(lines):
        stripped = lines[index].strip()
        if stripped.startswith("```"):
            if in_code:
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Inches(0.25)
                p.paragraph_format.space_after = Pt(8)
                add_rich_text(p, "\n".join(code_lines), size=8.5, color=DARK_BLUE)
                code_lines = []
            in_code = not in_code
            index += 1
            continue
        if in_code:
            code_lines.append(lines[index])
            index += 1
            continue
        if not stripped:
            index += 1
            continue
        if stripped.startswith("|"):
            rows, index = parse_table(lines, index)
            if rows:
                add_markdown_table(doc, rows)
            continue
        if stripped.startswith("#"):
            level = len(stripped) - len(stripped.lstrip("#"))
            text = stripped[level:].strip()
            style = "Heading 1" if level == 1 else "Heading 2" if level == 2 else "Heading 3"
            p = doc.add_paragraph(style=style)
            add_rich_text(p, text, size={"Heading 1": 16, "Heading 2": 13, "Heading 3": 12}[style], color=BLUE if style != "Heading 3" else DARK_BLUE)
            index += 1
            continue
        if stripped.startswith(">"):
            parts = [stripped.lstrip("> ")]
            index += 1
            while index < len(lines) and lines[index].strip().startswith(">"):
                parts.append(lines[index].strip().lstrip("> "))
                index += 1
            add_callout(doc, " ".join(parts))
            continue
        list_match = re.match(r"^(-|(\d+)\.)\s+(.*)", stripped)
        if list_match:
            ordered = list_match.group(2) is not None
            parts = [list_match.group(3)]
            index += 1
            while index < len(lines) and lines[index].strip() and not is_structure(lines[index]):
                parts.append(lines[index].strip())
                index += 1
            if ordered:
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Inches(0.25)
                p.paragraph_format.first_line_indent = Inches(-0.18)
                add_rich_text(p, f"{list_match.group(2)}. {' '.join(parts)}")
            else:
                p = doc.add_paragraph(style="List Bullet")
                add_rich_text(p, " ".join(parts))
            continue

        parts = [stripped.rstrip("  ")]
        index += 1
        while index < len(lines) and lines[index].strip() and not is_structure(lines[index]):
            parts.append(lines[index].strip().rstrip("  "))
            index += 1
        p = doc.add_paragraph()
        add_rich_text(p, " ".join(parts))


def add_cover(doc, manifest):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(90)
    p.paragraph_format.space_after = Pt(16)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("CORPUS HANDBOOK")
    set_run_font(run, size=10, color=BLUE, bold=True)

    p = doc.add_paragraph(style="Title")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_rich_text(p, "AI for Vietnam\nEvent Operations", size=28, color=INK)
    for run in p.runs:
        run.bold = True

    p = doc.add_paragraph(style="Subtitle")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_rich_text(
        p,
        "Sổ tay quản trị, SOP và dữ liệu tình huống cho OrgMemory RAG",
        size=14,
        color=MUTED,
    )

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(36)
    add_rich_text(
        p,
        f"Corpus {manifest['corpus_id']} | Khóa dữ liệu công khai {manifest['factual_cutoff']}",
        size=10.5,
        color=MUTED,
    )

    add_callout(
        doc,
        "Ranh giới dữ liệu: FACTUAL có nguồn công khai; HYBRID là quy trình đề xuất; "
        "SYNTHETIC là kịch bản test và không phải sự thật công khai về AI for Vietnam.",
    )

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(28)
    add_rich_text(p, "Bản tham chiếu nội bộ cho phát triển và kiểm thử", size=10, color=MUTED)


def add_contents(doc, manifest):
    doc.add_page_break()
    p = doc.add_paragraph(style="Heading 1")
    add_rich_text(p, "Danh mục tài liệu", size=16, color=BLUE)
    for index, item in enumerate(manifest["documents"], start=1):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.25)
        p.paragraph_format.first_line_indent = Inches(-0.18)
        add_rich_text(
            p,
            f"{index}. [{item['truth_status'].upper()}] {item['title']}",
            size=10.5,
        )


def build():
    manifest = json.loads((CORPUS_ROOT / "manifest.json").read_text(encoding="utf-8"))
    doc = Document()
    configure_styles(doc)
    configure_section(doc.sections[0])
    doc.core_properties.title = "AI for Vietnam Event Operations Handbook"
    doc.core_properties.subject = "OrgMemory RAG reference corpus"
    doc.core_properties.author = "OrgMemory Demo Corpus"
    doc.core_properties.keywords = "AI for Vietnam, event operations, RAG, SOP"

    add_cover(doc, manifest)
    add_contents(doc, manifest)

    for item in manifest["documents"]:
        doc.add_page_break()
        source_path = CORPUS_ROOT / item["path"]
        content = source_path.read_text(encoding="utf-8")
        add_markdown(doc, content)
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(10)
        add_rich_text(
            p,
            f"Nguồn corpus: {item['path']} | Provenance: {item['truth_status']} | "
            f"Ngày hiệu lực: {item['effective_date']}",
            size=8.5,
            color=MUTED,
        )

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    doc.save(OUTPUT_PATH)
    print(OUTPUT_PATH)


if __name__ == "__main__":
    build()
