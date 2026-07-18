from __future__ import annotations

import math
import os
import re
from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[2]
WORK = Path(__file__).resolve().parent
ASSETS = WORK / "assets"
OUT = ROOT / "deliverables" / "OrgMemory_Ho_so_du_an_Hackathon_2026.docx"
ASSETS.mkdir(parents=True, exist_ok=True)
OUT.parent.mkdir(parents=True, exist_ok=True)


# -----------------------------------------------------------------------------
# Design system — narrative_proposal preset + named OrgMemory overrides
# -----------------------------------------------------------------------------
PAGE_W_DXA = 12240
PAGE_H_DXA = 15840
CONTENT_W_DXA = 9360
TABLE_INDENT_DXA = 120
CELL_MARGINS_DXA = {"top": 80, "bottom": 80, "start": 120, "end": 120}

FONT = "Calibri"
NAVY = "102A43"
BLUE = "2E74B5"      # preset heading blue
DARK_BLUE = "1F4D78" # preset heading dark blue
TEAL = "008C8C"
TEAL_DARK = "006B6B"
ORANGE = "F07B3F"
GOLD = "C98719"
RED = "B42318"
GREEN = "207A5A"
INK = "20303C"
MUTED = "5F6F7D"
LINE = "D8E1E8"
PALE = "F4F6F9"      # preset callout/table fill
PALE_BLUE = "EAF2F8"
PALE_TEAL = "E9F7F6"
PALE_ORANGE = "FFF3EA"
PALE_RED = "FDECEC"
WHITE = "FFFFFF"

PIL_REG = "/System/Library/Fonts/Supplemental/Arial.ttf"
PIL_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
PIL_ITALIC = "/System/Library/Fonts/Supplemental/Arial Italic.ttf"


def rgb(hex_color: str) -> RGBColor:
    return RGBColor.from_string(hex_color)


def set_run_font(run, name: str = FONT, size: float | None = None,
                 color: str | None = None, bold: bool | None = None,
                 italic: bool | None = None) -> None:
    run.font.name = name
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.rFonts
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.insert(0, rfonts)
    rfonts.set(qn("w:ascii"), name)
    rfonts.set(qn("w:hAnsi"), name)
    rfonts.set(qn("w:eastAsia"), name)
    if size is not None:
        run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = rgb(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_row_cant_split(row) -> None:
    """Keep a table row intact so Word does not strand fragments on the next page."""
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:cantSplit")) is None:
        tr_pr.append(OxmlElement("w:cantSplit"))


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)
    shd.set(qn("w:val"), "clear")


def set_cell_margins(cell, top: int = 80, start: int = 120,
                     bottom: int = 80, end: int = 120) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for m, v in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_cell_border(cell, *, color: str = LINE, size: int = 6,
                    sides: Sequence[str] = ("top", "start", "bottom", "end")) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for side in sides:
        tag = f"w:{side}"
        edge = borders.find(qn(tag))
        if edge is None:
            edge = OxmlElement(tag)
            borders.append(edge)
        edge.set(qn("w:val"), "single")
        edge.set(qn("w:sz"), str(size))
        edge.set(qn("w:space"), "0")
        edge.set(qn("w:color"), color)


def set_table_geometry(table, widths_dxa: Sequence[int], indent_dxa: int = TABLE_INDENT_DXA) -> None:
    assert sum(widths_dxa) == CONTENT_W_DXA, (sum(widths_dxa), widths_dxa)
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl = table._tbl
    tbl_pr = tbl.tblPr

    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(CONTENT_W_DXA))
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
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(width))
        grid.append(gc)

    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(widths_dxa[idx]))
            tc_w.set(qn("w:type"), "dxa")
            cell.width = Inches(widths_dxa[idx] / 1440)
            set_cell_margins(cell, **CELL_MARGINS_DXA)


def paragraph_shading(paragraph, fill: str) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    shd = p_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        p_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def paragraph_border(paragraph, side: str = "start", color: str = TEAL,
                     size: int = 18, space: int = 8) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = p_pr.find(qn("w:pBdr"))
    if p_bdr is None:
        p_bdr = OxmlElement("w:pBdr")
        p_pr.append(p_bdr)
    edge = OxmlElement(f"w:{side}")
    edge.set(qn("w:val"), "single")
    edge.set(qn("w:sz"), str(size))
    edge.set(qn("w:space"), str(space))
    edge.set(qn("w:color"), color)
    p_bdr.append(edge)


def set_keep_with_next(paragraph, value: bool = True) -> None:
    paragraph.paragraph_format.keep_with_next = value


def add_page_number(paragraph) -> None:
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text = OxmlElement("w:t")
    text.text = "1"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.extend([begin, instr, separate, text, end])
    set_run_font(run, size=8.5, color=MUTED)


def configure_styles(doc: Document) -> None:
    styles = doc.styles

    normal = styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(11)
    normal.font.color.rgb = rgb(INK)
    normal._element.rPr.rFonts.set(qn("w:ascii"), FONT)
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.333
    normal.paragraph_format.widow_control = True

    heading_specs = {
        "Heading 1": (16, BLUE, 18, 10),
        "Heading 2": (13, BLUE, 12, 6),
        "Heading 3": (12, DARK_BLUE, 8, 4),
    }
    for name, (size, color, before, after) in heading_specs.items():
        st = styles[name]
        st.font.name = FONT
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = rgb(color)
        st._element.rPr.rFonts.set(qn("w:ascii"), FONT)
        st._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
        st._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.line_spacing = 1.08
        st.paragraph_format.keep_with_next = True
        st.paragraph_format.keep_together = True
        st.paragraph_format.page_break_before = False

    if "Lead" not in styles:
        lead = styles.add_style("Lead", WD_STYLE_TYPE.PARAGRAPH)
    else:
        lead = styles["Lead"]
    lead.font.name = FONT
    lead.font.size = Pt(14)
    lead.font.color.rgb = rgb(NAVY)
    lead.paragraph_format.space_after = Pt(12)
    lead.paragraph_format.line_spacing = 1.25
    lead.paragraph_format.keep_together = True

    if "Kicker" not in styles:
        kicker = styles.add_style("Kicker", WD_STYLE_TYPE.PARAGRAPH)
    else:
        kicker = styles["Kicker"]
    kicker.font.name = FONT
    kicker.font.size = Pt(9)
    kicker.font.bold = True
    kicker.font.color.rgb = rgb(TEAL_DARK)
    kicker.paragraph_format.space_before = Pt(0)
    kicker.paragraph_format.space_after = Pt(5)
    kicker.paragraph_format.keep_with_next = True

    if "Caption OM" not in styles:
        cap = styles.add_style("Caption OM", WD_STYLE_TYPE.PARAGRAPH)
    else:
        cap = styles["Caption OM"]
    cap.font.name = FONT
    cap.font.size = Pt(8.5)
    cap.font.italic = True
    cap.font.color.rgb = rgb(MUTED)
    cap.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap.paragraph_format.space_before = Pt(4)
    cap.paragraph_format.space_after = Pt(10)
    cap.paragraph_format.keep_with_next = False

    if "Table Text" not in styles:
        tt = styles.add_style("Table Text", WD_STYLE_TYPE.PARAGRAPH)
    else:
        tt = styles["Table Text"]
    tt.font.name = FONT
    tt.font.size = Pt(9)
    tt.font.color.rgb = rgb(INK)
    tt.paragraph_format.space_before = Pt(0)
    tt.paragraph_format.space_after = Pt(2)
    tt.paragraph_format.line_spacing = 1.15

    if "Table Header" not in styles:
        th = styles.add_style("Table Header", WD_STYLE_TYPE.PARAGRAPH)
    else:
        th = styles["Table Header"]
    th.font.name = FONT
    th.font.size = Pt(8.8)
    th.font.bold = True
    th.font.color.rgb = rgb(NAVY)
    th.paragraph_format.space_before = Pt(0)
    th.paragraph_format.space_after = Pt(0)
    th.paragraph_format.line_spacing = 1.05

    if "Small Note" not in styles:
        sn = styles.add_style("Small Note", WD_STYLE_TYPE.PARAGRAPH)
    else:
        sn = styles["Small Note"]
    sn.font.name = FONT
    sn.font.size = Pt(8.5)
    sn.font.color.rgb = rgb(MUTED)
    sn.paragraph_format.space_before = Pt(4)
    sn.paragraph_format.space_after = Pt(4)
    sn.paragraph_format.line_spacing = 1.15


def add_numbering(doc: Document) -> tuple[int, int]:
    numbering = doc.part.numbering_part.element

    existing_abs = [int(n.get(qn("w:abstractNumId"))) for n in numbering.findall(qn("w:abstractNum"))]
    abstract_bullet_id = max(existing_abs, default=0) + 1
    abstract_num_id = abstract_bullet_id + 1

    def abstract_num(abstract_id: int, fmt: str, text: str) -> OxmlElement:
        an = OxmlElement("w:abstractNum")
        an.set(qn("w:abstractNumId"), str(abstract_id))
        mlt = OxmlElement("w:multiLevelType")
        mlt.set(qn("w:val"), "singleLevel")
        an.append(mlt)
        lvl = OxmlElement("w:lvl")
        lvl.set(qn("w:ilvl"), "0")
        start = OxmlElement("w:start")
        start.set(qn("w:val"), "1")
        lvl.append(start)
        num_fmt = OxmlElement("w:numFmt")
        num_fmt.set(qn("w:val"), fmt)
        lvl.append(num_fmt)
        lvl_text = OxmlElement("w:lvlText")
        lvl_text.set(qn("w:val"), text)
        lvl.append(lvl_text)
        suffix = OxmlElement("w:suff")
        suffix.set(qn("w:val"), "space")
        lvl.append(suffix)
        jc = OxmlElement("w:lvlJc")
        jc.set(qn("w:val"), "left")
        lvl.append(jc)
        ppr = OxmlElement("w:pPr")
        tabs = OxmlElement("w:tabs")
        tab = OxmlElement("w:tab")
        tab.set(qn("w:val"), "num")
        tab.set(qn("w:pos"), "540")  # 0.375 in text indent
        tabs.append(tab)
        ppr.append(tabs)
        ind = OxmlElement("w:ind")
        ind.set(qn("w:left"), "540")
        ind.set(qn("w:hanging"), "279")  # 0.194 in
        ppr.append(ind)
        spacing = OxmlElement("w:spacing")
        spacing.set(qn("w:before"), "0")
        spacing.set(qn("w:after"), "80")  # 4 pt
        spacing.set(qn("w:line"), "290")  # 1.208
        spacing.set(qn("w:lineRule"), "auto")
        ppr.append(spacing)
        lvl.append(ppr)
        rpr = OxmlElement("w:rPr")
        fonts = OxmlElement("w:rFonts")
        fonts.set(qn("w:ascii"), FONT)
        fonts.set(qn("w:hAnsi"), FONT)
        rpr.append(fonts)
        color = OxmlElement("w:color")
        color.set(qn("w:val"), TEAL_DARK)
        rpr.append(color)
        lvl.append(rpr)
        an.append(lvl)
        return an

    numbering.append(abstract_num(abstract_bullet_id, "bullet", "•"))
    numbering.append(abstract_num(abstract_num_id, "decimal", "%1."))

    existing_num = [int(n.get(qn("w:numId"))) for n in numbering.findall(qn("w:num"))]
    bullet_num_id = max(existing_num, default=0) + 1
    num_num_id = bullet_num_id + 1

    def num_entry(num_id: int, abs_id: int) -> OxmlElement:
        num = OxmlElement("w:num")
        num.set(qn("w:numId"), str(num_id))
        abs_node = OxmlElement("w:abstractNumId")
        abs_node.set(qn("w:val"), str(abs_id))
        num.append(abs_node)
        return num

    numbering.append(num_entry(bullet_num_id, abstract_bullet_id))
    numbering.append(num_entry(num_num_id, abstract_num_id))
    return bullet_num_id, num_num_id


def apply_num(paragraph, num_id: int) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = p_pr.find(qn("w:numPr"))
    if num_pr is None:
        num_pr = OxmlElement("w:numPr")
        p_pr.append(num_pr)
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num = OxmlElement("w:numId")
    num.set(qn("w:val"), str(num_id))
    num_pr.extend([ilvl, num])


def clone_num_id(doc: Document, base_num_id: int) -> int:
    """Create an independent numbering instance so each numbered list restarts at 1."""
    numbering = doc.part.numbering_part.element
    base_num = next(
        (
            node
            for node in numbering.findall(qn("w:num"))
            if int(node.get(qn("w:numId"))) == base_num_id
        ),
        None,
    )
    if base_num is None:
        return base_num_id

    abstract_ref = base_num.find(qn("w:abstractNumId"))
    if abstract_ref is None:
        return base_num_id

    existing_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    new_num_id = max(existing_ids, default=0) + 1
    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(new_num_id))
    new_abstract_ref = OxmlElement("w:abstractNumId")
    new_abstract_ref.set(qn("w:val"), abstract_ref.get(qn("w:val")))
    num.append(new_abstract_ref)
    level_override = OxmlElement("w:lvlOverride")
    level_override.set(qn("w:ilvl"), "0")
    start_override = OxmlElement("w:startOverride")
    start_override.set(qn("w:val"), "1")
    level_override.append(start_override)
    num.append(level_override)
    numbering.append(num)
    return new_num_id


def configure_page(doc: Document) -> None:
    sec = doc.sections[0]
    sec.page_width = Inches(8.5)
    sec.page_height = Inches(11)
    sec.top_margin = Inches(1)
    sec.bottom_margin = Inches(1)
    sec.left_margin = Inches(1)
    sec.right_margin = Inches(1)
    sec.header_distance = Inches(0.492)
    sec.footer_distance = Inches(0.492)
    sec.different_first_page_header_footer = True

    header = sec.header
    p = header.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.tab_stops.add_tab_stop(Inches(6.5), WD_TAB_ALIGNMENT.RIGHT)
    r = p.add_run("ORGMEMORY")
    set_run_font(r, size=8.2, color=TEAL_DARK, bold=True)
    r = p.add_run("\tHỒ SƠ ĐỔI MỚI SÁNG TẠO")
    set_run_font(r, size=8.2, color=MUTED)

    fp_header = sec.first_page_header
    fp_header.paragraphs[0].text = ""

    footer = sec.footer
    p = footer.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.tab_stops.add_tab_stop(Inches(6.5), WD_TAB_ALIGNMENT.RIGHT)
    r = p.add_run("Người có thể rời đi. Tri thức ở lại.")
    set_run_font(r, size=8.2, color=MUTED, italic=True)
    p.add_run("\t")
    add_page_number(p)

    fp_footer = sec.first_page_footer
    fp = fp_footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run("HACKATHON 2026  •  BẢN PITCH DỰ ÁN  •  18.07.2026")
    set_run_font(r, size=8.3, color=MUTED, bold=True)


def add_para(doc: Document, text: str = "", *, size: float | None = None,
             color: str | None = None, bold: bool | None = None,
             italic: bool | None = None,
             align: WD_ALIGN_PARAGRAPH | None = None,
             before: float | None = None, after: float | None = None,
             line: float | None = None, style: str | None = None,
             keep: bool | None = None) -> object:
    p = doc.add_paragraph(style=style)
    if text:
        r = p.add_run(text)
        set_run_font(r, size=size, color=color, bold=bold, italic=italic)
    if align is not None:
        p.alignment = align
    if before is not None:
        p.paragraph_format.space_before = Pt(before)
    if after is not None:
        p.paragraph_format.space_after = Pt(after)
    if line is not None:
        p.paragraph_format.line_spacing = line
    if keep is not None:
        p.paragraph_format.keep_together = keep
    return p


def add_rich_para(doc: Document, parts: Sequence[tuple[str, dict]], *,
                  style: str | None = None,
                  align: WD_ALIGN_PARAGRAPH | None = None,
                  after: float | None = None,
                  line: float | None = None) -> object:
    p = doc.add_paragraph(style=style)
    for text, opts in parts:
        r = p.add_run(text)
        set_run_font(r, **opts)
    if align is not None:
        p.alignment = align
    if after is not None:
        p.paragraph_format.space_after = Pt(after)
    if line is not None:
        p.paragraph_format.line_spacing = line
    return p


def add_heading(doc: Document, text: str, level: int = 1) -> object:
    p = doc.add_heading(text, level=level)
    p.paragraph_format.keep_with_next = True
    return p


def add_kicker(doc: Document, text: str) -> object:
    return add_para(doc, text.upper(), style="Kicker")


def add_lead(doc: Document, text: str) -> object:
    return add_para(doc, text, style="Lead")


def add_bullets(doc: Document, items: Iterable[str], bullet_num_id: int) -> None:
    for item in items:
        p = doc.add_paragraph()
        apply_num(p, bullet_num_id)
        r = p.add_run(item)
        set_run_font(r, size=11, color=INK)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.208


def add_numbered(doc: Document, items: Iterable[str], num_id: int) -> None:
    active_num_id = clone_num_id(doc, num_id)
    for item in items:
        p = doc.add_paragraph()
        apply_num(p, active_num_id)
        r = p.add_run(item)
        set_run_font(r, size=11, color=INK)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.208


def add_callout(doc: Document, label: str, body: str, *, tone: str = "teal") -> object:
    palette = {
        "teal": (PALE_TEAL, TEAL, TEAL_DARK),
        "orange": (PALE_ORANGE, ORANGE, GOLD),
        "red": (PALE_RED, RED, RED),
        "blue": (PALE_BLUE, BLUE, DARK_BLUE),
        "gray": (PALE, MUTED, NAVY),
        "green": ("EAF6F0", GREEN, GREEN),
    }
    fill, border, label_color = palette[tone]
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Inches(0.12)
    p.paragraph_format.right_indent = Inches(0.08)
    p.paragraph_format.space_before = Pt(5)
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.line_spacing = 1.2
    p.paragraph_format.keep_together = True
    paragraph_shading(p, fill)
    paragraph_border(p, color=border, size=22, space=9)
    r = p.add_run(label.upper() + "  ")
    set_run_font(r, size=9.2, color=label_color, bold=True)
    r = p.add_run(body)
    set_run_font(r, size=10.5, color=INK)
    return p


def add_quote(doc: Document, quote: str, attribution: str | None = None) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.left_indent = Inches(0.45)
    p.paragraph_format.right_indent = Inches(0.45)
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6 if attribution else 14)
    p.paragraph_format.keep_together = True
    r = p.add_run(f"“{quote}”")
    set_run_font(r, size=16, color=NAVY, italic=True)
    if attribution:
        p2 = doc.add_paragraph()
        p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p2.paragraph_format.space_after = Pt(14)
        r = p2.add_run(attribution)
        set_run_font(r, size=9, color=TEAL_DARK, bold=True)


def add_table(doc: Document, headers: Sequence[str], rows: Sequence[Sequence[str]],
              widths_dxa: Sequence[int], *, small: bool = False,
              header_fill: str = PALE, first_col_bold: bool = True) -> object:
    table = doc.add_table(rows=1, cols=len(headers))
    set_table_geometry(table, widths_dxa)
    set_repeat_table_header(table.rows[0])
    set_row_cant_split(table.rows[0])
    for j, h in enumerate(headers):
        cell = table.rows[0].cells[j]
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        set_cell_shading(cell, header_fill)
        set_cell_border(cell, color=LINE, size=7)
        p = cell.paragraphs[0]
        p.style = doc.styles["Table Header"]
        r = p.add_run(h)
        set_run_font(r, size=8.2 if small else 8.8, color=NAVY, bold=True)
    for row in rows:
        table_row = table.add_row()
        set_row_cant_split(table_row)
        cells = table_row.cells
        for j, val in enumerate(row):
            cell = cells[j]
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_border(cell, color=LINE, size=5)
            if len(table.rows) % 2 == 1:
                set_cell_shading(cell, "FBFCFD")
            p = cell.paragraphs[0]
            p.style = doc.styles["Table Text"]
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            r = p.add_run(str(val))
            set_run_font(r, size=8.3 if small else 9, color=INK,
                         bold=(first_col_bold and j == 0))
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(0)
    return table


def add_figure(doc: Document, path: Path, caption: str, *, width: float = 6.3,
               alt: str | None = None) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    inline = run.add_picture(str(path), width=Inches(width))
    if alt:
        inline._inline.docPr.set("descr", alt)
        inline._inline.docPr.set("title", caption[:80])
    cap = doc.add_paragraph(style="Caption OM")
    cap.add_run(caption)


def page_break(doc: Document) -> None:
    # A break character can become a standalone blank page when the previous
    # page is exactly full. A tiny page-break-before paragraph is stable in
    # both LibreOffice and Word and keeps the following content on that page.
    p = doc.add_paragraph()
    p.paragraph_format.page_break_before = True
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = Pt(1)
    r = p.add_run("")
    set_run_font(r, size=1, color=WHITE)


def add_part_divider(doc: Document, number: str, title: str, subtitle: str,
                     quote: str) -> None:
    page_break(doc)
    add_para(doc, f"PHẦN {number}", size=10, color=TEAL_DARK, bold=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, before=92, after=14)
    add_para(doc, title.upper(), size=27, color=NAVY, bold=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, after=10, line=1.0)
    add_para(doc, subtitle, size=13, color=MUTED,
             align=WD_ALIGN_PARAGRAPH.CENTER, after=38, line=1.2)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.left_indent = Inches(0.55)
    p.paragraph_format.right_indent = Inches(0.55)
    p.paragraph_format.space_after = Pt(18)
    r = p.add_run(quote)
    set_run_font(r, size=15, color=TEAL_DARK, italic=True)
    add_para(doc, "ORGMEMORY / HỒ SƠ DỰ ÁN", size=8.5, color=MUTED, bold=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, before=52, after=0)


# -----------------------------------------------------------------------------
# Diagram helpers (programmatic, deterministic, Vietnamese-safe)
# -----------------------------------------------------------------------------
def font(size: int, bold: bool = False, italic: bool = False):
    path = PIL_BOLD if bold else PIL_ITALIC if italic else PIL_REG
    return ImageFont.truetype(path, size=size)


def hexrgb(hex_color: str) -> tuple[int, int, int]:
    return tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))


def wrap_px(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for word in words:
        candidate = word if not cur else cur + " " + word
        if draw.textbbox((0, 0), candidate, font=fnt)[2] <= max_w:
            cur = candidate
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def draw_centered(draw, box, text, fnt, fill, spacing=6):
    x0, y0, x1, y1 = box
    lines = wrap_px(draw, text, fnt, x1 - x0 - 28)
    line_h = fnt.size + spacing
    total_h = len(lines) * line_h - spacing
    y = y0 + (y1 - y0 - total_h) / 2
    for line in lines:
        bb = draw.textbbox((0, 0), line, font=fnt)
        x = x0 + (x1 - x0 - (bb[2] - bb[0])) / 2
        draw.text((x, y), line, font=fnt, fill=fill)
        y += line_h


def arrow(draw, start, end, color=TEAL_DARK, width=7, head=18):
    draw.line([start, end], fill=hexrgb(color), width=width)
    ang = math.atan2(end[1] - start[1], end[0] - start[0])
    pts = [
        end,
        (end[0] - head * math.cos(ang - math.pi / 6), end[1] - head * math.sin(ang - math.pi / 6)),
        (end[0] - head * math.cos(ang + math.pi / 6), end[1] - head * math.sin(ang + math.pi / 6)),
    ]
    draw.polygon(pts, fill=hexrgb(color))


def save_cover_mark() -> Path:
    path = ASSETS / "cover_mark.png"
    im = Image.new("RGBA", (600, 360), (255, 255, 255, 0))
    d = ImageDraw.Draw(im)
    nodes = [(95, 180), (220, 80), (245, 260), (385, 105), (420, 255), (520, 175)]
    edges = [(0,1),(0,2),(1,3),(2,4),(3,5),(4,5),(1,4),(2,3)]
    for a,b in edges:
        d.line([nodes[a], nodes[b]], fill=hexrgb(LINE), width=12)
    colors = [ORANGE, TEAL, BLUE, TEAL_DARK, GOLD, NAVY]
    radii = [32, 38, 27, 31, 38, 47]
    for (x,y), c, r in zip(nodes, colors, radii):
        d.ellipse((x-r,y-r,x+r,y+r), fill=hexrgb(c), outline=(255,255,255), width=6)
    d.ellipse((485,140,555,210), outline=hexrgb(PALE_TEAL), width=12)
    im.save(path)
    return path


def save_memory_loop() -> Path:
    path = ASSETS / "memory_loop.png"
    im = Image.new("RGB", (1800, 720), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70, 45), "TỪ DẤU VẾT THOÁNG QUA ĐẾN TRÍ NHỚ BIẾT HÀNH ĐỘNG", font=font(42, True), fill=hexrgb(NAVY))
    labels = [
        ("01", "CAPTURE", "Bắt lấy tại điểm tri thức xuất hiện", ORANGE, PALE_ORANGE),
        ("02", "STRUCTURE", "Bóc decision, blocker, risk, status…", TEAL, PALE_TEAL),
        ("03", "SURFACE", "Đưa blocker và quyết định lên đúng lúc", BLUE, PALE_BLUE),
        ("04", "RETRIEVE", "Hỏi tự nhiên, trả lời kèm nguồn", NAVY, PALE),
    ]
    x_positions = [70, 500, 930, 1360]
    for i, ((num, title, desc, accent, fill), x) in enumerate(zip(labels, x_positions)):
        box = (x, 180, x+350, 515)
        d.rounded_rectangle(box, radius=30, fill=hexrgb(fill), outline=hexrgb(accent), width=5)
        d.ellipse((x+25, 205, x+89, 269), fill=hexrgb(accent))
        draw_centered(d, (x+25,205,x+89,269), num, font(24, True), hexrgb(WHITE))
        d.text((x+28, 302), title, font=font(35, True), fill=hexrgb(accent))
        for li, line in enumerate(wrap_px(d, desc, font(25), 295)):
            d.text((x+28, 365+li*34), line, font=font(25), fill=hexrgb(INK))
        if i < 3:
            arrow(d, (x+360, 345), (x_positions[i+1]-18, 345), color=TEAL_DARK, width=6, head=18)
    d.text((70, 595), "Khác biệt nằm ở hai khâu đầu: tri thức được sinh ra đúng cách trước khi nó có thể được tìm lại.", font=font(27, italic=True), fill=hexrgb(MUTED))
    im.save(path, quality=95)
    return path


def save_coordination_debt() -> Path:
    path = ASSETS / "coordination_debt.png"
    im = Image.new("RGB", (1800, 860), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70, 45), "NỢ PHỐI HỢP TĂNG LÊN MỖI KHI TỔ CHỨC KHÔNG GHI NHỚ", font=font(40, True), fill=hexrgb(NAVY))
    items = [
        ("Status thủ công", "Mỗi tuần phải gom lại bức tranh chung"),
        ("Blocker đến muộn", "Chỉ nổi lên khi đã bắt đầu gây trễ"),
        ("Lý do thất lạc", "Quyết định phải được giải thích lại"),
        ("Tri thức theo người", "Người rời đi kéo context rời theo"),
    ]
    ys = [170, 325, 480, 635]
    for idx, ((title, desc), y) in enumerate(zip(items, ys)):
        d.rounded_rectangle((75,y,660,y+118), radius=22, fill=hexrgb(PALE), outline=hexrgb(LINE), width=3)
        d.ellipse((98,y+28,158,y+88), fill=hexrgb([ORANGE,RED,GOLD,TEAL][idx]))
        draw_centered(d, (98,y+28,158,y+88), str(idx+1), font(23,True), hexrgb(WHITE))
        d.text((185,y+20), title, font=font(27,True), fill=hexrgb(NAVY))
        d.text((185,y+61), desc, font=font(22), fill=hexrgb(MUTED))
        arrow(d, (675,y+59), (855,y+59), color=MUTED, width=5, head=16)
    d.rounded_rectangle((870,250,1265,620), radius=40, fill=hexrgb(PALE_ORANGE), outline=hexrgb(ORANGE), width=6)
    draw_centered(d, (900,280,1235,420), "COORDINATION\nDEBT", font(38,True), hexrgb(ORANGE), spacing=8)
    draw_centered(d, (910,445,1225,585), "Thời gian bị hút vào tái dựng, căn chỉnh và làm lại", font(25), hexrgb(INK), spacing=6)
    arrow(d, (1285,435), (1450,435), color=TEAL_DARK, width=7, head=22)
    d.rounded_rectangle((1470,250,1740,620), radius=40, fill=hexrgb(PALE_TEAL), outline=hexrgb(TEAL), width=6)
    draw_centered(d, (1495,285,1715,425), "Ít giờ hơn\ncho sứ mệnh", font(31,True), hexrgb(TEAL_DARK), spacing=7)
    draw_centered(d, (1500,455,1710,580), "Chi phí ẩn tăng theo quy mô và luân chuyển tình nguyện viên", font(22), hexrgb(INK), spacing=5)
    im.save(path, quality=95)
    return path


def save_architecture() -> Path:
    path = ASSETS / "architecture.png"
    im = Image.new("RGB", (1800, 1080), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70, 45), "KIẾN TRÚC BỐN TẦNG — MỘT ENGINE, NHIỀU CỬA VÀO", font=font(40, True), fill=hexrgb(NAVY))
    layers = [
        ("TẦNG 1 — CAPTURE", "Paste-in hiện có  •  Weekly update / command / email có kiểm soát trong roadmap", PALE_ORANGE, ORANGE),
        ("TẦNG 2 — EXTRACTION & RECONCILIATION", "Structured output → Zod → roster resolution → embedding → new / duplicate / supersedes / relates_to", PALE_TEAL, TEAL),
        ("TẦNG 3 — MEMORY STORE", "Supabase Postgres  •  knowledge_item + JSONB + pgvector  •  source_text + authorship + links", PALE_BLUE, BLUE),
        ("TẦNG 4 — SURFACE & RETRIEVE", "Dashboard blocker  •  Decision log  •  Ask có nguồn  •  Digest/alerts trong roadmap", PALE, NAVY),
    ]
    y = 155
    for i,(title, desc, fill, accent) in enumerate(layers):
        d.rounded_rectangle((120,y,1680,y+160), radius=26, fill=hexrgb(fill), outline=hexrgb(accent), width=5)
        d.rounded_rectangle((145,y+28,565,y+132), radius=18, fill=hexrgb(accent))
        draw_centered(d, (160,y+34,550,y+126), title, font(26,True), hexrgb(WHITE))
        draw_centered(d, (610,y+28,1640,y+132), desc, font(24), hexrgb(INK), spacing=5)
        if i < 3:
            arrow(d, (900,y+170), (900,y+220), color=TEAL_DARK, width=6, head=18)
        y += 220
    d.text((120,1020), "Nguồn chân lý là kho dữ liệu có cấu trúc; dashboard, digest và RAG đều đọc từ cùng một nơi.", font=font(25,italic=True), fill=hexrgb(MUTED))
    im.save(path, quality=95)
    return path


def save_reconcile_flow() -> Path:
    path = ASSETS / "reconcile_flow.png"
    im = Image.new("RGB", (1800, 940), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70, 45), "CONTEXT-AWARE CAPTURE: THÔNG TIN MỚI ĐƯỢC ĐẶT VÀO LỊCH SỬ", font=font(40, True), fill=hexrgb(NAVY))
    steps = [
        ("01", "Candidate mới", "Decision / blocker / risk…", PALE_ORANGE, ORANGE),
        ("02", "Tìm ngữ nghĩa", "Top item gần nhất bằng pgvector", PALE_BLUE, BLUE),
        ("03", "Phân loại quan hệ", "Một LLM call theo batch", PALE_TEAL, TEAL),
        ("04", "Con người duyệt", "Chọn lưu, bỏ qua hoặc xem nguồn", PALE, NAVY),
    ]
    xs = [70, 500, 930, 1360]
    for i, ((num,title,desc,fill,accent),x) in enumerate(zip(steps,xs)):
        d.rounded_rectangle((x,160,x+350,410), radius=28, fill=hexrgb(fill), outline=hexrgb(accent), width=5)
        d.text((x+25,185), num, font=font(22,True), fill=hexrgb(accent))
        d.text((x+25,235), title, font=font(29,True), fill=hexrgb(NAVY))
        for li,line in enumerate(wrap_px(d,desc,font(22),290)):
            d.text((x+25,300+li*31),line,font=font(22),fill=hexrgb(MUTED))
        if i<3:
            arrow(d,(x+360,285),(xs[i+1]-18,285),color=TEAL_DARK,width=6,head=18)
    verdicts = [
        ("NEW", "Thông tin mới", GREEN, "EAF6F0"),
        ("DUPLICATE", "Đề xuất bỏ qua bản lặp", MUTED, PALE),
        ("SUPERSEDES", "Tạo item mới; giữ item cũ; nối lịch sử", RED, PALE_RED),
        ("RELATES TO", "Nối tri thức bổ sung", GOLD, PALE_ORANGE),
    ]
    vx = [90, 500, 910, 1320]
    for (label,desc,accent,fill),x in zip(verdicts,vx):
        d.rounded_rectangle((x,540,x+380,785), radius=24, fill=hexrgb(fill), outline=hexrgb(accent), width=4)
        d.text((x+24,570),label,font=font(25,True),fill=hexrgb(accent))
        for li,line in enumerate(wrap_px(d,desc,font(22),325)):
            d.text((x+24,635+li*31),line,font=font(22),fill=hexrgb(INK))
    arrow(d,(1100,410),(1100,515),color=TEAL_DARK,width=6,head=20)
    d.text((70,860), "DB là sự thật đã được ghi nhận — không phải trọng tài đúng/sai. Mâu thuẫn được lưu như một thay đổi có nguồn.", font=font(25,italic=True), fill=hexrgb(MUTED))
    im.save(path, quality=95)
    return path


def save_data_model() -> Path:
    path = ASSETS / "data_model.png"
    im = Image.new("RGB", (1800, 980), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70, 45), "DNA CỦA TRÍ NHỚ TRUY NGUỒN ĐƯỢC", font=font(40, True), fill=hexrgb(NAVY))
    center = (575,210,1235,730)
    d.rounded_rectangle(center, radius=35, fill=hexrgb(PALE_TEAL), outline=hexrgb(TEAL), width=6)
    d.text((625,250), "knowledge_item", font=font(38,True), fill=hexrgb(TEAL_DARK))
    fields = [
        "type mở + title + body",
        "attributes JSONB",
        "source_text bắt buộc",
        "authored_by + team_id",
        "visibility + created_at",
        "embedding vector(768)",
    ]
    y=330
    for item in fields:
        d.ellipse((625,y+5,645,y+25), fill=hexrgb(TEAL))
        d.text((665,y),item,font=font(27),fill=hexrgb(INK))
        y+=58
    satellites = [
        ((70,250,450,465),"users","active=false giữ lịch sử\naliases hỗ trợ resolution",ORANGE,PALE_ORANGE),
        ((70,570,450,785),"teams","phạm vi phối hợp\nvà truy vấn theo team",BLUE,PALE_BLUE),
        ((1360,250,1735,465),"item_people","user_id có thể null\nraw_name luôn được giữ",GOLD,PALE_ORANGE),
        ((1360,570,1735,785),"item_links","supersedes / duplicates\nrelates_to / depends_on",RED,PALE_RED),
    ]
    for box,title,desc,accent,fill in satellites:
        d.rounded_rectangle(box,radius=25,fill=hexrgb(fill),outline=hexrgb(accent),width=4)
        d.text((box[0]+25,box[1]+25),title,font=font(31,True),fill=hexrgb(accent))
        yy=box[1]+90
        for line in desc.split("\n"):
            d.text((box[0]+25,yy),line,font=font(22),fill=hexrgb(INK)); yy+=35
    arrow(d,(450,355),(555,355),color=MUTED,width=5,head=16)
    arrow(d,(450,675),(555,650),color=MUTED,width=5,head=16)
    arrow(d,(1235,355),(1340,355),color=MUTED,width=5,head=16)
    arrow(d,(1235,650),(1340,675),color=MUTED,width=5,head=16)
    d.text((300,870), "WHAT + WHY + WHO + WHEN + SOURCE + RELATION = một mẩu trí nhớ có thể tin và tiếp nối", font=font(29,True), fill=hexrgb(NAVY))
    im.save(path, quality=95)
    return path


def save_theory_of_change() -> Path:
    path = ASSETS / "theory_of_change.png"
    im = Image.new("RGB", (1800, 780), hexrgb(WHITE))
    d = ImageDraw.Draw(im)
    d.text((70,45),"TỪ HỘI THOẠI ĐẾN MISSION-HOURS ĐƯỢC GIẢI PHÓNG",font=font(40,True),fill=hexrgb(NAVY))
    nodes=[
        ("ĐẦU VÀO","Chat • notes • update",PALE_ORANGE,ORANGE),
        ("HOẠT ĐỘNG","Bóc tách • đối chiếu • duyệt",PALE_TEAL,TEAL),
        ("ĐẦU RA","Decision log • blocker view • Ask",PALE_BLUE,BLUE),
        ("KẾT QUẢ","Tìm nhanh • thấy sớm • ít làm lại",PALE,NAVY),
        ("TÁC ĐỘNG","Nhiều giờ hơn cho sứ mệnh", "EAF6F0",GREEN),
    ]
    xs=[50,400,750,1100,1450]
    for i,((label,desc,fill,accent),x) in enumerate(zip(nodes,xs)):
        d.rounded_rectangle((x,210,x+300,560),radius=28,fill=hexrgb(fill),outline=hexrgb(accent),width=5)
        d.text((x+24,245),label,font=font(24,True),fill=hexrgb(accent))
        draw_centered(d,(x+22,320,x+278,515),desc,font(25,True if i==4 else False),hexrgb(NAVY),spacing=6)
        if i<4:
            arrow(d,(x+308,385),(xs[i+1]-12,385),color=TEAL_DARK,width=6,head=18)
    d.text((70,670),"North Star Metric: Mission-hours Reclaimed — thời gian được chuyển từ tái dựng context sang thực thi sứ mệnh.",font=font(27,italic=True),fill=hexrgb(MUTED))
    im.save(path,quality=95)
    return path


def save_demo_storyboard() -> Path:
    path = ASSETS / "demo_storyboard.png"
    im=Image.new("RGB",(1800,940),hexrgb(WHITE)); d=ImageDraw.Draw(im)
    d.text((70,45),"BA KHOẢNH KHẮC WOW — MỘT CÂU CHUYỆN LIÊN HOÀN",font=font(40,True),fill=hexrgb(NAVY))
    cards=[
        ("WOW 1","CAPTURE","Dán chat lộn xộn → decision, blocker, duplication, câu hỏi chưa rõ; noise biến mất.",ORANGE,PALE_ORANGE),
        ("WOW 2","SURFACE","Quyết định mới nối ‘supersedes’; blocker xuất hiện trên dashboard trước cuộc họp.",TEAL,PALE_TEAL),
        ("WOW 3","RETRIEVE","Hỏi ‘Vì sao?’ → câu trả lời có nguồn, người đóng góp và dấu ‘đã rời tổ chức’.",BLUE,PALE_BLUE),
    ]
    xs=[80,620,1160]
    for idx,((wow,title,desc,accent,fill),x) in enumerate(zip(cards,xs)):
        d.rounded_rectangle((x,175,x+460,735),radius=32,fill=hexrgb(fill),outline=hexrgb(accent),width=6)
        d.rounded_rectangle((x+28,205,x+165,260),radius=18,fill=hexrgb(accent))
        draw_centered(d,(x+28,205,x+165,260),wow,font(20,True),hexrgb(WHITE))
        d.text((x+30,315),title,font=font(38,True),fill=hexrgb(accent))
        yy=400
        for line in wrap_px(d,desc,font(26),390):
            d.text((x+30,yy),line,font=font(26),fill=hexrgb(INK)); yy+=38
        d.text((x+30,665),str(idx+1),font=font(31,True),fill=hexrgb(accent))
        if idx<2:
            arrow(d,(x+470,455),(xs[idx+1]-15,455),color=TEAL_DARK,width=7,head=20)
    d.text((250,840),"Cú chốt cảm xúc: Người đã rời tổ chức. Lý do đằng sau quyết định vẫn ở lại và tiếp tục phục vụ đội ngũ.",font=font(27,italic=True),fill=hexrgb(MUTED))
    im.save(path,quality=95); return path


def create_assets() -> dict[str, Path]:
    return {
        "cover": save_cover_mark(),
        "loop": save_memory_loop(),
        "debt": save_coordination_debt(),
        "architecture": save_architecture(),
        "reconcile": save_reconcile_flow(),
        "data_model": save_data_model(),
        "theory": save_theory_of_change(),
        "demo": save_demo_storyboard(),
    }


# -----------------------------------------------------------------------------
# Document content
# -----------------------------------------------------------------------------


def build_cover(doc: Document, assets: dict[str, Path]) -> None:
    add_para(doc, "HỒ SƠ DỰ ÁN ĐỔI MỚI SÁNG TẠO", size=9.5, color=TEAL_DARK,
             bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=22, after=22)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(22)
    inline = p.add_run().add_picture(str(assets["cover"]), width=Inches(2.65))
    inline._inline.docPr.set("descr", "Biểu tượng mạng lưới trí nhớ OrgMemory")
    add_para(doc, "ORGMEMORY", size=36, color=NAVY, bold=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, after=2, line=1.0)
    add_para(doc, "TRÍ NHỚ KHÔNG RỜI TỔ CHỨC", size=17, color=TEAL_DARK,
             bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, after=14)
    add_para(doc, "Từ hội thoại rời rạc đến trí nhớ tổ chức biết hành động",
             size=14, color=MUTED, italic=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, after=28)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.left_indent = Inches(0.55)
    p.paragraph_format.right_indent = Inches(0.55)
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(32)
    paragraph_shading(p, PALE_TEAL)
    r = p.add_run("NGƯỜI CÓ THỂ RỜI ĐI. TRI THỨC Ở LẠI.")
    set_run_font(r, size=14, color=TEAL_DARK, bold=True)

    add_para(doc, "Giải pháp cho bài toán Cross-Team Operation Management & Communications",
             size=10.5, color=INK, bold=True,
             align=WD_ALIGN_PARAGRAPH.CENTER, after=5)
    add_para(doc, "Dành cho AI for Vietnam và các tổ chức phi lợi nhuận vận hành bằng đội ngũ đa team, tình nguyện viên luân chuyển",
             size=9.5, color=MUTED, align=WD_ALIGN_PARAGRAPH.CENTER,
             after=16, line=1.2)
    add_para(doc, "Prototype: Next.js • Gemini • Supabase Postgres • pgvector",
             size=9, color=MUTED, align=WD_ALIGN_PARAGRAPH.CENTER, after=0)


def build_front_matter(doc: Document, bullet_num_id: int) -> None:
    page_break(doc)
    add_kicker(doc, "Lời mở đầu")
    add_heading(doc, "Một tổ chức mất gì khi một tình nguyện viên rời đi?", 1)
    add_lead(doc, "Điều nguy hiểm nhất không phải là một chiếc ghế trống. Đó là hàng trăm quyết định nhỏ, lý do, mối quan hệ, lời cảnh báo và bài học có thể rời đi cùng người từng nắm giữ chúng.")
    add_para(doc, "AIV không thiếu thông tin. Thông tin có mặt ở khắp nơi: trong chat, email, meeting notes, weekly update và ký ức của từng thành viên. Điều còn thiếu là một lớp mô liên kết đủ bền để biến những mảnh rời rạc ấy thành trí nhớ chung — thứ mà người mới có thể kế thừa, người lãnh đạo có thể tin cậy, và cả tổ chức có thể hành động dựa trên bằng chứng.")
    add_para(doc, "Vì vậy, mỗi tuần gần như bắt đầu bằng cùng một công việc: dựng lại bức tranh mà đáng lẽ hệ thống đã phải nhớ. Một blocker chỉ được nhìn thấy khi nó đã trở thành chậm trễ. Một quyết định phải được giải thích lại vì người hiểu “tại sao” đã chuyển sang ưu tiên khác — hoặc đã rời tổ chức. Mỗi lần như vậy, tổ chức lại trả một khoản nợ phối hợp bằng chính thời gian lẽ ra dành cho sứ mệnh.")
    add_callout(doc, "Câu hỏi trung tâm", "Nếu ngày mai người đang giữ toàn bộ bức tranh rời đi, tổ chức mất bao nhiêu phần ký ức cùng họ?", tone="orange")
    add_para(doc, "OrgMemory được tạo ra để thay đổi điều đó. Không phải bằng cách yêu cầu mọi người báo cáo nhiều hơn, mà bằng cách biến những gì họ vốn đã nói thành những mẩu tri thức có cấu trúc, có nguồn, có người đóng góp và có quan hệ với lịch sử. Khi thông tin mới xuất hiện, hệ thống không chỉ cất nó đi; hệ thống hỏi: đây là điều mới, điều trùng lặp, một mảnh bổ sung, hay một thay đổi đang thay thế quá khứ?")
    add_quote(doc, "Con người không nên phải trở thành bộ nhớ duy nhất của tổ chức.", "Tuyên ngôn OrgMemory")

    page_break(doc)
    add_kicker(doc, "Tóm tắt điều hành")
    add_heading(doc, "OrgMemory trong một trang", 1)
    add_lead(doc, "OrgMemory là hệ điều hành trí nhớ tổ chức dành cho NPO và các đội ngũ hướng đến sứ mệnh — nơi lực lượng tình nguyện viên luân chuyển nhanh nhưng bối cảnh không được phép biến mất.")
    add_para(doc, "Hệ thống tiếp nhận chat, ghi chú cuộc họp hoặc weekly update; dùng AI để bóc tách decision, blocker, risk, status, action item, duplication và những loại tri thức mới; đối chiếu chúng với lịch sử; rồi để con người duyệt trước khi ghi vào kho chung. Từ cùng một kho dữ liệu có cấu trúc, OrgMemory cung cấp dashboard blocker, nhật ký quyết định và hỏi đáp bằng ngôn ngữ tự nhiên có trích dẫn nguồn.")
    add_para(doc, "Khi tri thức mới mâu thuẫn với quá khứ, OrgMemory không xóa lịch sử và cũng không tự tuyên bố điều gì là “sự thật cuối cùng”. Nó tạo item mới, nối quan hệ thay thế và giữ lại cả quyết định cũ lẫn lý do thay đổi. Khi không chắc một cái tên thuộc về ai, hệ thống để trống định danh, giữ nguyên tên thô và đưa ca mơ hồ cho con người xử lý. Sự không chắc chắn được hiển thị, không bị che giấu bằng một dự đoán tự tin.")

    add_table(
        doc,
        ["Câu hỏi", "Câu trả lời ngắn"],
        [
            ["Bài toán", "Institutional memory nằm trong đầu người; status thủ công; blocker nổi muộn; quyết định mất lý do."],
            ["Đối tượng", "AIV, NPO, đội ngũ đa chức năng và volunteer base luân chuyển."],
            ["Giải pháp", "Capture → Structure → Reconcile → Human Approval → Surface → Retrieve."],
            ["Tài sản lõi", "Extraction Engine + kho tri thức có cấu trúc, truy nguồn được và có lịch sử."],
            ["Khác biệt", "Context-aware capture: thông tin mới được đặt vào đúng quan hệ với điều tổ chức đã biết."],
            ["Prototype hiện có", "Paste-in, structured extraction, reconcile, human review, dashboard, decision log, RAG có nguồn."],
            ["North Star", "Mission-hours Reclaimed — số giờ chuyển từ tái dựng context sang thực thi sứ mệnh."],
        ],
        [2350, 7010],
    )
    add_callout(doc, "Định vị chính thức", "Một hệ thống biến những cuộc trò chuyện rải rác thành trí nhớ tổ chức có cấu trúc — tự bắt lấy quyết định và blocker, chủ động đưa vấn đề quan trọng lên, và không bao giờ để tri thức biến mất chỉ vì người rời tổ chức. Và tất nhiên, bạn có thể hỏi bất cứ điều gì.", tone="teal")

    add_heading(doc, "Ba giá trị được tạo ra đồng thời", 2)
    add_bullets(doc, [
        "Hiệu suất phối hợp: giảm thời gian tổng hợp, truy tìm và giải thích lại bối cảnh.",
        "Năng lực dự báo: blocker trở thành dữ liệu có cấu trúc để được nhìn thấy trước khi quá muộn.",
        "Tính liên tục tổ chức: quyết định, lý do và authorship tiếp tục sống sau vòng đời của cá nhân.",
    ], bullet_num_id)

    page_break(doc)
    add_kicker(doc, "Cách đọc hồ sơ")
    add_heading(doc, "Một tài liệu tham vọng nhưng trung thực", 1)
    add_para(doc, "Hồ sơ này đồng thời làm ba việc: trình bày tầm nhìn đổi mới, mô tả chi tiết sản phẩm và kiến trúc, và cung cấp kịch bản triển khai/pitch có thể dùng ngay tại hackathon. Để không đánh đồng prototype với sản phẩm production, mọi năng lực quan trọng được đặt trong một trong ba nhãn sau:")
    add_table(
        doc,
        ["Nhãn", "Ý nghĩa", "Cách hiểu trong tài liệu"],
        [
            ["ĐÃ CÓ TRONG PROTOTYPE", "Có code trong repository hiện tại", "Có thể demo sau khi cài dependency, cấu hình DB/Gemini và seed dữ liệu."],
            ["MỤC TIÊU PILOT", "Giả thuyết cần đo với người dùng thật", "Không được trình bày như kết quả đã đạt."],
            ["ROADMAP", "Năng lực tiếp theo", "Chỉ triển khai sau khi core loop được xác minh."],
        ],
        [2350, 3000, 4010],
    )
    add_para(doc, "Snapshot kỹ thuật dùng cho tài liệu: repository tại ngày 18/07/2026. Working copy chưa có node_modules và .env.local, nên hồ sơ dựa trên audit code, migration, scripts và nhật ký kiểm thử đã lưu trong dự án; không tuyên bố rằng phiên làm việc này vừa tái chạy end-to-end trên môi trường live.", style="Small Note")

    add_heading(doc, "Bản đồ tài liệu", 2)
    add_bullets(doc, [
        "Phần I — Bài toán thật sự: vì sao phối hợp thủ công tạo ra nợ phối hợp và single point of failure.",
        "Phần II — Tầm nhìn giải pháp: OrgMemory, mô hình bốn khâu và hành trình người dùng.",
        "Phần III — Trái tim đổi mới: context-aware capture, memory lineage, human-governed AI và provenance.",
        "Phần IV — Sản phẩm và tính khả thi: kiến trúc, dữ liệu, AI, API, trạng thái prototype và ranh giới production.",
        "Phần V — Tác động và khả năng nhân rộng: theory of change, KPI, pilot, adoption, bền vững và roadmap.",
        "Phần VI — Pitch hackathon: demo 4 phút, pitch 60 giây, scorecard, Q&A và lời kêu gọi hành động.",
        "Phụ lục — Feature map, data contract, evaluation plan, demo checklist, glossary và căn cứ repository.",
    ], bullet_num_id)


def build_problem(doc: Document, assets: dict[str, Path], bullet_num_id: int) -> None:
    add_part_divider(doc, "I", "Bài toán thật sự", "Không phải thiếu thông tin. Là thiếu trí nhớ có thể tiếp tục sống.", "Mỗi tuần bắt đầu bằng việc tái dựng một bức tranh mà hệ thống đáng lẽ đã phải nhớ.")
    page_break(doc)
    add_kicker(doc, "Bối cảnh")
    add_heading(doc, "AIV vận hành bằng hợp tác — nhưng mô liên kết vẫn thủ công", 1)
    add_lead(doc, "Một NPO đa team, được bổ sung bởi lực lượng tình nguyện viên luân chuyển, có sức mạnh nhờ sự đa dạng. Nhưng chính cấu trúc ấy cũng làm tổ chức dễ tổn thương nếu context không được nhúng vào hệ thống.")
    add_para(doc, "Coordination tại AIV hiện phụ thuộc vào weekly update thủ công, các cuộc họp căn chỉnh, chat thread, email chain và trí nhớ của một số người có khả năng nhìn toàn cảnh. Mỗi nguồn chứa một phần sự thật vận hành, nhưng không nguồn nào tự biến thành một ký ức chung có cấu trúc. Chat lưu hội thoại; email lưu trao đổi; meeting notes lưu một phiên; còn lý do đằng sau quyết định và mối liên hệ xuyên tuần vẫn nằm rải rác.")
    add_para(doc, "Khi volunteer base luân chuyển, vấn đề không chỉ là bàn giao file. Một người rời đi có thể mang theo hiểu biết ngầm về lý do chọn vendor, cách xử lý một đối tác, sự khác nhau giữa một risk và một blocker, hoặc vì sao một phương án từng bị loại. Những “đường nối” đó mới là thứ làm nên institutional memory — và cũng là thứ dễ mất nhất.")
    add_callout(doc, "Root cause", "Institutional memory hiện nằm trong đầu người, chưa được nhúng vào hệ thống hoặc quy trình. Vì vậy tổ chức liên tục phải tái tạo context thay vì tích lũy context.", tone="red")

    add_heading(doc, "Bốn thách thức nhìn thấy — một nguyên nhân gốc", 2)
    add_heading(doc, "Status update thủ công", 3)
    add_para(doc, "Team member dành thời gian thu gom, chuẩn hóa và diễn giải lại thông tin trước khi có thể hành động. Không có cấu trúc chung, việc tổng hợp khó tự động; không có một nguồn dữ liệu thống nhất, visibility chỉ xuất hiện sau khi ai đó dựng lại bức tranh.")
    add_heading(doc, "Blocker nổi lên quá muộn", 3)
    add_para(doc, "Blocker thường trở thành một câu trong cuộc họp hoặc status report sau khi nó đã bắt đầu gây chậm. Tổ chức phát hiện tác động thay vì phát hiện tín hiệu. Khi mọi người phải nhớ tự nêu vấn đề, bất cứ blocker nào không được ai “mang” vào cuộc họp đều có thể vô hình.")
    add_heading(doc, "Quyết định phải giải thích lại", 3)
    add_para(doc, "Một quyết định không chỉ là kết quả cuối cùng. Nó còn có lý do, lựa chọn đã cân nhắc, người tham gia, thời điểm và nguồn gốc. Khi những yếu tố này nằm ở các kênh khác nhau, người mới chỉ thấy “đã chọn X” nhưng không biết “vì sao không chọn Y”.")
    add_heading(doc, "Single point of failure về bối cảnh", 3)
    add_para(doc, "Một số người dần trở thành “API sống” của tổ chức: ai cần biết gì đều hỏi họ. Khi họ bận, nghỉ hoặc rời đi, hệ thống mất khả năng trả lời. Đây không chỉ là rủi ro nhân sự; đó là rủi ro năng lực tổ chức.")

    add_figure(doc, assets["debt"], "Hình 1. Nợ phối hợp là chi phí ẩn tích lũy từ việc không ghi nhớ có hệ thống.", alt="Sơ đồ bốn nguyên nhân tạo nợ phối hợp và làm giảm thời gian dành cho sứ mệnh")

    add_heading(doc, "Coordination Debt — Nợ phối hợp", 2)
    add_lead(doc, "Mỗi quyết định không được ghi lại, mỗi blocker nổi lên muộn và mỗi lần phải giải thích lại quá khứ đều cộng thêm một khoản nợ mà tổ chức trả bằng thời gian thực thi sứ mệnh.")
    add_para(doc, "Nợ phối hợp khác với workload thông thường. Nó không tạo giá trị mới; nó là chi phí để khôi phục một trạng thái hiểu biết lẽ ra đã tồn tại. Càng nhiều team, càng nhiều kênh, càng nhiều tình nguyện viên luân chuyển, lãi suất của khoản nợ này càng cao: nhiều cuộc họp hơn, nhiều người cần hỏi lại hơn, nhiều phiên bản sự thật hơn và nhiều khả năng hai nhóm làm trùng cùng một việc.")
    add_callout(doc, "Công thức tư duy", "Coordination Debt = thời gian tổng hợp status + thời gian tìm context + thời gian giải thích lại + rework do quyết định thất lạc + effort trùng lặp.", tone="orange")
    add_para(doc, "Điểm quan trọng là OrgMemory không đặt mục tiêu giúp tổ chức “ghi chép nhiều hơn”. Mục tiêu là giảm số lần tổ chức phải trả khoản nợ này. Thay vì đo số lượng ghi chú, sản phẩm đo số mission-hours được giải phóng.")

    page_break(doc)
    add_kicker(doc, "Một tuần điển hình")
    add_heading(doc, "Từ phản ứng sang vòng lặp tái dựng", 1)
    add_para(doc, "Vòng lặp này được mô tả ở trang kế tiếp dưới dạng sáu bước liên tục — từ lúc tri thức xuất hiện cho đến khi nó phải được giải thích lại.", style="Small Note")


def build_problem_continued(doc: Document, bullet_num_id: int, num_num_id: int) -> None:
    add_numbered(doc, [
        "Tri thức xuất hiện tự nhiên trong chat, email, meeting notes và weekly update.",
        "Cuối tuần, mỗi team tự nhớ và tự tổng hợp status theo cách riêng.",
        "PMO hoặc một số cá nhân ghép các mảnh thành shared view, hỏi lại chỗ thiếu và xử lý mâu thuẫn thủ công.",
        "Blocker được nêu trong cuộc họp; cửa sổ xử lý sớm đã bị thu hẹp.",
        "Tuần sau, một quyết định cũ lại cần được giải thích cho người mới hoặc người không có mặt.",
        "Vòng lặp lặp lại, tạo overhead tăng dần khi tổ chức mở rộng.",
    ], num_num_id)
    add_heading(doc, "Tác động lên từng nhóm người", 2)
    add_table(
        doc,
        ["Nhóm", "Nỗi đau hiện tại", "Hệ quả đối với sứ mệnh"],
        [
            ["Lãnh đạo / PMO", "Phải dựng bức tranh chung và hỏi lại nhiều nguồn", "Ra quyết định chậm, phụ thuộc vào một vài người giữ context."],
            ["Team lead", "Không nhìn sớm dependency và blocker liên team", "Giải quyết sự cố muộn, khó ưu tiên hỗ trợ."],
            ["Tình nguyện viên", "Khó biết điều gì đã quyết và vì sao", "Tốn thời gian onboarding, dễ làm trùng hoặc đi sai hướng."],
            ["Người mới", "Không có đường truy hồi đáng tin cậy", "Bắt đầu gần như từ con số 0 thay vì từ bài học đã có."],
            ["Người rời tổ chức", "Bàn giao dựa trên nỗ lực cuối kỳ", "Tri thức ngầm không được chuyển giao đầy đủ."],
        ],
        [1700, 3600, 4060],
    )

    add_heading(doc, "Vì sao các công cụ hiện có chưa giải quyết tận gốc", 2)
    add_para(doc, "Các công cụ hiện hữu thường giải quyết một lát cắt: chat giúp trao đổi, task tracker giúp theo công việc, wiki giúp lưu tài liệu, meeting summarizer giúp tóm tắt một phiên, còn generic RAG giúp tìm lại thứ đã được nạp. Khoảng trống nằm trước tất cả những thứ đó: tri thức vận hành quan trọng chưa bao giờ được chuyển thành một đối tượng bền vững, có quan hệ và có nguồn.")
    add_table(
        doc,
        ["Giải pháp", "Cấu trúc", "Đối chiếu lịch sử", "Surface blocker", "Giữ “vì sao”", "Hỏi có nguồn"],
        [
            ["Chat / email", "Không", "Không", "Không", "Rải rác", "Tìm thủ công"],
            ["Task tracker", "Theo task", "Hạn chế", "Theo nhập liệu", "Một phần", "Không trọng tâm"],
            ["Meeting summary", "Theo phiên", "Không", "Hạn chế", "Theo phiên", "Hạn chế"],
            ["Generic RAG", "Thường không", "Không", "Không", "Nếu đã lưu", "Có"],
            ["OrgMemory", "Có", "Có", "Dashboard", "Có lịch sử", "Có trích dẫn"],
        ],
        [1900, 1200, 1450, 1350, 1350, 2110],
        small=True,
    )
    add_para(doc, "Ghi chú: notification/alert đa kênh của OrgMemory thuộc roadmap; prototype hiện có dashboard blocker khi người dùng mở hoặc refresh trang.", style="Small Note")
    add_callout(doc, "Insight thiết kế", "Generic RAG bắt đầu khi người dùng hỏi. OrgMemory bắt đầu sớm hơn — ngay tại thời điểm tri thức xuất hiện.", tone="teal")

    add_heading(doc, "Đề bài đổi mới được viết lại", 2)
    add_bullets(doc, [
        "Làm thế nào để bắt lấy decision, blocker và context với gần như không thêm công sức báo cáo?",
        "Làm thế nào để AI cấu trúc được thông tin nhưng vẫn để con người giữ quyền phán quyết?",
        "Làm thế nào để thông tin mới được hiểu trong quan hệ với lịch sử thay vì trở thành một bản ghi cô lập?",
        "Làm thế nào để đưa blocker lên sớm mà không biến sản phẩm thành một Jira khác?",
        "Làm thế nào để người mới hỏi “vì sao” và nhận được bằng chứng — kể cả khi tác giả đã rời tổ chức?",
    ], bullet_num_id)


def build_solution(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "II", "Tầm nhìn giải pháp", "Một lớp trí nhớ vận hành nối con người, bối cảnh và hành động.", "Tổ chức không cần thêm một nơi để nhập liệu. Tổ chức cần biến những gì mọi người vốn đã nói thành thứ tổ chức có thể nhớ.")
    page_break(doc)
    add_kicker(doc, "Định vị sản phẩm")
    add_heading(doc, "OrgMemory không phải chatbot", 1)
    add_lead(doc, "Chatbot chỉ là một cửa ra. OrgMemory là hệ thống làm cho trí nhớ được hình thành, có cấu trúc, được đối chiếu và được đưa lên đúng lúc.")
    add_para(doc, "Nếu chỉ xây một chatbot hỏi đáp, tổ chức vẫn mắc kẹt ở cùng điểm nghẽn: dữ liệu quan trọng chưa được bắt lấy, chưa có schema, chưa có source, chưa biết ai đóng góp và chưa được đặt vào quan hệ với các quyết định trước. Một giao diện hỏi đáp đẹp không thể truy hồi một ký ức chưa từng được tạo ra.")
    add_para(doc, "Vì vậy, OrgMemory đặt trọng tâm vào Extraction Engine và Memory Store. RAG là lớp cuối cùng để mở khóa giá trị đã được tích lũy. Dashboard và decision log là những bề mặt chủ động; Ask là bề mặt phản hồi. Cả ba cùng đọc từ một nguồn chân lý có cấu trúc.")
    add_callout(doc, "Product category", "Hệ điều hành trí nhớ tổ chức cho các đội ngũ hướng đến sứ mệnh — một “connective intelligence layer” nằm giữa giao tiếp hằng ngày và hành động phối hợp.", tone="blue")

    add_heading(doc, "MemoryOps — một cách vận hành trí nhớ như năng lực cốt lõi", 2)
    add_para(doc, "OrgMemory đề xuất khái niệm MemoryOps: tổ chức không để trí nhớ xuất hiện ngẫu nhiên trong tài liệu, mà vận hành một vòng lặp liên tục để bắt lấy, cấu trúc, kiểm tra ngữ cảnh, công bố và tái sử dụng tri thức. MemoryOps không thay thế project management; nó bảo đảm project management, communication và onboarding đều dùng chung một bối cảnh có thể truy nguồn.")
    add_bullets(doc, [
        "Capture at the point of meaning: bắt lấy ở nơi decision/blocker vừa xuất hiện.",
        "Structure before search: chuyển dấu vết thành knowledge object trước khi tìm kiếm.",
        "Reconcile before commit: đối chiếu lịch sử trước khi ghi nhận.",
        "Human governance by default: con người duyệt ở điểm có rủi ro cao.",
        "Surface before ask: vấn đề quan trọng không phải chờ ai đó biết câu hỏi đúng.",
        "Retrieve with evidence: mọi câu trả lời hữu ích quay về nguồn và tác giả.",
    ], bullet_num_id)


def build_solution_continued(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_figure(doc, assets["loop"], "Hình 2. Vòng đời giá trị của OrgMemory: Capture → Structure → Surface → Retrieve.", alt="Sơ đồ bốn khâu Capture Structure Surface Retrieve")

    add_heading(doc, "Bốn khâu — một mental model xuyên suốt", 2)
    add_heading(doc, "Capture — Bắt lấy", 3)
    add_para(doc, "Paste-in là cửa vào chắc chắn nhất cho hackathon: một textarea có thể nhận chat, meeting notes hoặc weekly update. Tương lai có thể thêm command Slack/Discord, form cập nhật hoặc email-forward có kiểm soát, nhưng mọi nguồn phải đổ vào cùng một engine. Sự nhất quán của engine quan trọng hơn số lượng connector.")
    add_heading(doc, "Structure — Cấu trúc", 3)
    add_para(doc, "AI phân biệt decision, blocker, risk, status, action item, duplication và noise; bóc các field theo loại; đối chiếu người với roster; giữ source span; validate output bằng schema; và không bịa field còn thiếu.")
    add_heading(doc, "Surface — Đưa lên", 3)
    add_para(doc, "Dashboard đọc trực tiếp từ kho structured memory để đưa blocker đang mở và decision gần đây lên bề mặt. Weekly digest, blocker aging và alert theo severity là bước tiếp theo — vẫn đọc từ cùng kho, không xử lý lại raw.")
    add_heading(doc, "Retrieve — Truy hồi", 3)
    add_para(doc, "Người dùng hỏi bằng ngôn ngữ tự nhiên. Hệ thống tìm semantic bằng pgvector, đưa các nguồn gần nhất vào Gemini và yêu cầu câu trả lời kèm citation. Không đủ bằng chứng thì nói “không tìm thấy”, thay vì lấp khoảng trống bằng suy đoán.")

    page_break(doc)
    add_kicker(doc, "Trải nghiệm người dùng")
    add_heading(doc, "Một hành trình có công sức gần bằng 0", 1)
    add_numbered(doc, [
        "Dán đoạn chat hoặc ghi chú vốn đã tồn tại; chọn người đóng góp nếu biết.",
        "Bấm Phân tích. Engine lọc noise, bóc knowledge object và đối chiếu với lịch sử.",
        "Xem preview: loại, tiêu đề, attributes, người liên quan, nguồn gốc và cảnh báo new/duplicate/supersedes/relates_to.",
        "Bỏ chọn mục không đáng lưu; duplicate đã được khuyến nghị bỏ qua; duyệt item còn lại.",
        "Commit. Item mới được lưu cùng embedding, source, authorship và quan hệ lịch sử.",
        "Dashboard/Decision Log cập nhật từ kho structured data; Ask có thể truy hồi bằng ngôn ngữ tự nhiên.",
    ], num_num_id)

    add_heading(doc, "Giá trị tức thì cho từng vai trò", 2)
    add_table(
        doc,
        ["Vai trò", "Khoảnh khắc giá trị", "Hành vi mong muốn"],
        [
            ["Volunteer", "Không phải viết lại một báo cáo dài; chỉ dán update và duyệt", "Capture sau meeting hoặc cuối workstream."],
            ["Team Lead", "Thấy blocker đang mở và quyết định mới", "Dùng dashboard để điều hành weekly sync."],
            ["PMO", "Có nguồn dữ liệu chuẩn để tổng hợp", "Chuyển từ người gom tin sang người gỡ blocker."],
            ["Người mới", "Tìm được lý do và nguồn", "Tự phục vụ context trước khi hỏi một cá nhân."],
            ["Lãnh đạo", "Nhìn sớm điểm nghẽn và lịch sử thay đổi", "Ra quyết định dựa trên bằng chứng đã ghi nhận."],
        ],
        [1700, 4250, 3410],
    )

    add_heading(doc, "Ba khoảnh khắc “wow” liên hoàn", 2)
    add_figure(doc, assets["demo"], "Hình 3. Kịch bản demo được thiết kế như một chuỗi giá trị, không phải các màn hình rời rạc.", alt="Ba khoảnh khắc wow Capture Surface Retrieve")
    add_callout(doc, "Wow 1 — Biến hỗn độn thành cấu trúc", "Dán một đoạn chat có quyết định, blocker, duplication, câu xã giao và tên mơ hồ. Hệ thống chỉ giữ điều có giá trị lâu dài, đồng thời hiển thị điều gì chưa chắc chắn.", tone="orange")
    add_callout(doc, "Wow 2 — Trí nhớ biết lịch sử", "Quyết định mới được nhận diện là thay thế baseline cũ; item cũ không bị xóa. Blocker xuất hiện trên dashboard mà không cần chờ đến cuộc họp tuần.", tone="teal")
    add_callout(doc, "Wow 3 — Cú chốt cảm xúc", "Hỏi “Vì sao chúng ta chọn phương án này?” Câu trả lời đi kèm nguồn, người đóng góp và nhãn “đã rời tổ chức”. Người có thể rời đi; lý do đằng sau quyết định thì không.", tone="blue")

    add_heading(doc, "Các nguyên tắc thiết kế không thương lượng", 2)
    add_bullets(doc, [
        "Một engine, nhiều nguồn: không viết logic riêng cho từng connector.",
        "Source gốc luôn được giữ: mọi knowledge item phải truy về bằng chứng.",
        "DB có cấu trúc là nguồn chân lý đã ghi nhận: dashboard, digest và RAG cùng đọc từ đây.",
        "RAG dựng cuối: hết thời gian vẫn có câu chuyện sản phẩm hoàn chỉnh.",
        "Không build Jira: blocked_thing là text tự do, không tạo task graph.",
        "Không ép đoán người: user_id có thể null; raw_name không bao giờ mất.",
        "Không xóa người và quá khứ: active=false, supersedes thay vì overwrite.",
        "Không gộp blocker/risk/capacity/duplication: tín hiệu cảnh báo phải giữ giá trị nghiệp vụ.",
    ], bullet_num_id)


def build_innovation(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "III", "Trái tim đổi mới", "AI không thay con người phán quyết; AI đưa con người đến đúng điểm cần phán quyết.", "Thông tin mới không chỉ được lưu. Nó được đặt vào đúng quan hệ với lịch sử.")
    page_break(doc)
    add_kicker(doc, "Innovation thesis")
    add_heading(doc, "Từ extraction đến contextual memory", 1)
    add_lead(doc, "Mỗi thông tin mới không chỉ được trích xuất. Nó được đối chiếu với những gì tổ chức đã biết để xác định đây là tri thức mới, nội dung trùng lặp, thông tin liên quan hay một thay đổi đang thay thế quá khứ.")
    add_para(doc, "Đây là bước tiến quan trọng so với meeting summarizer và generic RAG. Một bản tóm tắt trả lời “cuộc họp vừa nói gì”; một hệ thống trí nhớ phải trả lời thêm “điều này thay đổi điều gì chúng ta đã biết?”. OrgMemory biến knowledge capture thành một hành vi có nhận thức về lịch sử.")
    add_figure(doc, assets["reconcile"], "Hình 4. Luồng context-aware capture: candidate → semantic search → phân loại quan hệ → human review → commit.", alt="Sơ đồ reconcile thông tin mới với lịch sử bằng bốn verdict")

    add_heading(doc, "Sáu trụ cột đổi mới", 2)
    add_heading(doc, "Capture-first — bắt đầu trước khi người dùng hỏi", 3)
    add_para(doc, "Generic RAG giả định dữ liệu đã có. OrgMemory giải quyết điểm khó hơn: tri thức quan trọng đang lẫn trong chat, notes và update. Hệ thống tìm cách bắt lấy nó với công sức gần bằng 0, tại điểm phát sinh hoặc điểm tổng kết.")
    add_heading(doc, "Structure-first — biến câu chữ thành knowledge object", 3)
    add_para(doc, "Decision, blocker, risk, duplication và status không chỉ là label. Mỗi loại có semantics và field riêng. Một blocker có blocked_thing, cause, cause_type, severity và resolved; một decision có reason và alternatives. Dữ liệu structured này mới cho phép dashboard/query chính xác.")
    add_heading(doc, "Context reconciliation — trí nhớ có thời gian", 3)
    add_para(doc, "Candidate được embed, so với item cũ, rồi phân loại quan hệ. `supersedes` không overwrite; `duplicate` được khuyến nghị bỏ qua; `relates_to` giữ mạch liên kết. Tổ chức có thể nhìn lại cả quyết định tại thời điểm đó lẫn quyết định thay đổi sau này.")
    add_heading(doc, "Human-governed AI — duyệt trước khi ghi", 3)
    add_para(doc, "Analyze không ghi DB. Người dùng xem rationale, source, người liên quan và item cũ rồi mới commit. AI chịu trách nhiệm phát hiện và cấu trúc; con người chịu trách nhiệm ghi nhận. Đây là guardrail sản phẩm, không phải một hộp thoại xác nhận trang trí.")
    add_heading(doc, "Uncertainty-aware identity — không đoán bừa con người", 3)
    add_para(doc, "Roster chứa id, tên, alias và team. Khi khớp chắc, model trả user_id; khi không chắc, hệ thống giữ `user_id=null`, `resolved=false` và `raw_name`. Thừa nhận không chắc chắn là một tính năng responsible AI.")
    add_heading(doc, "Evidence-backed retrieval — câu trả lời là một đường dẫn về bằng chứng", 3)
    add_para(doc, "RAG prompt chỉ cho phép dùng context đã retrieve; citation [Nguồn N] đi cùng câu trả lời; raw source, author và trạng thái active được hiển thị. Không có bằng chứng thì từ chối trả lời. Giá trị không nằm ở giọng văn trôi chảy mà ở khả năng kiểm chứng.")

    add_callout(doc, "Lợi thế khác biệt", "OrgMemory không tối ưu để tổ chức báo cáo nhiều hơn. OrgMemory tối ưu để tổ chức phải tái giải thích ít hơn, thấy blocker sớm hơn và giữ được lý do sau mỗi quyết định.", tone="teal")

    page_break(doc)
    add_kicker(doc, "Nguyên tắc sự thật")
    add_heading(doc, "DB là điều tổ chức đã ghi nhận — không phải trọng tài tuyệt đối", 1)
    add_lead(doc, "Tổ chức thay đổi theo thời gian. Một quyết định đúng hôm nay có thể bị thay thế vào tuần sau mà không làm cho lịch sử hôm nay trở thành vô nghĩa.")
    add_para(doc, "Khi data mới mâu thuẫn với quá khứ, hai cách phổ biến đều có vấn đề: chặn thông tin mới vì “không khớp DB”, hoặc overwrite item cũ và làm mất lý do đã từng tồn tại. OrgMemory chọn cách thứ ba: ghi nhận item mới, tạo link `supersedes`, đánh dấu item cũ đã được thay thế nhưng giữ nguyên nguồn và tác giả.")
    add_bullets(doc, [
        "Không dùng AI để quyết định bên nào đúng trong một mâu thuẫn nghiệp vụ.",
        "Không xóa item cũ; lịch sử thay đổi là một phần của institutional memory.",
        "Không dùng source mới để sửa lại lời nguồn cũ; mỗi item giữ dấu vết riêng.",
        "Người dùng có thể thấy rationale và target trước khi commit.",
        "Roadmap cần hiển thị timeline supersession rõ hơn trên Decision Log và filter trạng thái hiệu lực.",
    ], bullet_num_id)
    add_callout(doc, "Câu trả lời cho “vì sao”", "Một decision log tốt không chỉ nói chúng ta đang làm gì. Nó nói vì sao đã chọn cách đó, ai đã góp phần, điều gì thay đổi sau này và bằng chứng nằm ở đâu.", tone="blue")

    add_heading(doc, "Entity Resolution: con người tồn tại ở hai mức", 2)
    add_table(
        doc,
        ["Trạng thái", "Dữ liệu giữ lại", "Ý nghĩa vận hành"],
        [
            ["Resolved", "user_id + raw_name + relation", "Có thể nối authorship/expertise và hiển thị người cụ thể."],
            ["Unresolved", "user_id=null + raw_name + relation", "Không mất thông tin; đưa ra cho human review và nâng cấp sau."],
        ],
        [1800, 3300, 4260],
    )
    add_para(doc, "Prototype hiện đánh dấu unresolved trong preview nhưng chưa có màn hình resolve + cập nhật alias. Đây là hạng mục pilot-ready: người dùng chọn người đúng từ dropdown, alias mới được thêm vào hồ sơ, lần sau engine tự nhận diện tốt hơn.")

    add_heading(doc, "Provenance by Design", 2)
    add_lead(doc, "Một mẩu trí nhớ chỉ có giá trị khi tổ chức biết nó đến từ đâu, do ai đóng góp và được ghi nhận khi nào.")
    add_bullets(doc, [
        "`source_text` là NOT NULL trong database; source span được mang từ extraction sang commit.",
        "`authored_by` nối item với người đóng góp; `active=false` giữ lịch sử khi người rời đi.",
        "`created_at` tạo chiều thời gian; `item_links` tạo mạch quan hệ giữa item mới và cũ.",
        "`embedding` mở semantic retrieval nhưng không thay thế schema và provenance.",
        "`source_link` đã có trong schema; roadmap cần đưa nó vào capture/RAG UI để citation click được.",
    ], bullet_num_id)

    add_heading(doc, "Kho tri thức lai: chính xác khi query, mềm dẻo khi mở rộng", 2)
    add_para(doc, "Vector-only store giúp semantic search nhưng yếu ở dashboard, filter và audit. Nhiều bảng cứng decision/blocker/status lại làm schema khó mở rộng trong hackathon. OrgMemory dùng một bảng `knowledge_item` với `type` mở, `attributes JSONB` và `embedding`. Đây là cân bằng giữa structured operations và semantic retrieval.")
    add_table(
        doc,
        ["Cực thiết kế", "Điểm mạnh", "Điểm yếu", "Lựa chọn OrgMemory"],
        [
            ["Nhiều bảng cứng", "Query rõ theo từng entity", "Thêm type cần migration; dễ biến thành task tracker", "Không chọn"],
            ["Vector-only", "Tìm ngữ nghĩa nhanh", "Khó dashboard, filter, audit và quan hệ", "Không chọn"],
            ["Hybrid", "Query chính xác + schema mở + semantic search", "Cần kỷ luật data contract", "knowledge_item + JSONB + pgvector"],
        ],
        [1750, 2350, 2750, 2510],
    )

    add_heading(doc, "Moat tích lũy theo sử dụng", 2)
    add_para(doc, "Lợi thế dài hạn không chỉ là prompt. Mỗi lần tổ chức xác nhận một alias, một quan hệ supersedes, một decision source hay một cách phân loại, kho trí nhớ trở nên giàu hơn. Giá trị tích lũy ở data lineage, taxonomy thích ứng, mạng lưới authorship và corpus đánh giá theo ngữ cảnh NPO.")
    add_bullets(doc, [
        "Context graph: chuỗi quyết định, blocker và thay đổi xuyên thời gian.",
        "Organizational language: alias, cách gọi team, taxonomy và pattern riêng.",
        "Evaluation corpus: bộ câu hỏi/nguồn factual–hybrid–synthetic có ranh giới sự thật.",
        "Adoption loop: capture tạo surface; surface tạo động lực capture; retrieval chứng minh giá trị.",
    ], bullet_num_id)

    add_heading(doc, "Responsible AI là một phần của innovation", 2)
    add_bullets(doc, [
        "Không hút tự động toàn bộ chat; ưu tiên capture tại điểm phát sinh/tổng kết và có duyệt.",
        "Không dùng AI để xếp hạng năng suất cá nhân; analytics hướng đến sức khỏe phối hợp cấp đội.",
        "Không có nguồn thì abstain; citation phải quay về raw source.",
        "Không chắc người thì để null; không ép model “đoán cho đủ”.",
        "Factual, hybrid và synthetic data phải được gắn provenance rõ ràng; kịch bản demo không được trình bày như sự thật công khai về AIV.",
        "Không khóa tri thức của NPO: roadmap bao gồm export và data portability.",
    ], bullet_num_id)


def build_technical(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "IV", "Sản phẩm & tính khả thi", "Một prototype đã có vòng lặp lõi — và một ranh giới rõ ràng để tiến đến pilot.", "MVP chứng minh giá trị trước; production hardening theo sau bằng các cổng kiểm soát cụ thể.")
    page_break(doc)
    add_kicker(doc, "Kiến trúc hệ thống")
    add_heading(doc, "Bốn tầng, một nguồn chân lý", 1)
    add_lead(doc, "Mọi input đi qua cùng một engine; mọi output đọc từ cùng một Memory Store. Kiến trúc này giữ câu chuyện sản phẩm nhất quán và tránh xử lý lại raw ở từng màn hình.")
    add_figure(doc, assets["architecture"], "Hình 5. Kiến trúc bốn tầng của OrgMemory.", alt="Sơ đồ kiến trúc capture extraction memory store surface retrieve")
    add_heading(doc, "Tầng 1 — Capture", 2)
    add_para(doc, "Prototype có paste-in capture tại `/capture`, nhận chat, notes hoặc weekly update; người dùng có thể chọn contributor. Slack/Discord command, form update và email-forward là roadmap — cùng gọi một hàm extraction, không tạo engine riêng.")
    add_heading(doc, "Tầng 2 — Extraction & Reconciliation", 2)
    add_para(doc, "Gemini trả structured JSON theo response schema; output được chuẩn hóa và Zod validate. Prompt nhúng roster, lọc noise, phân biệt nghiệp vụ và giữ source span. Reconciliation embed từng candidate, tìm tối đa bốn item gần nhất và dùng một call batch để phân loại quan hệ.")
    add_heading(doc, "Tầng 3 — Memory Store", 2)
    add_para(doc, "Supabase Postgres giữ dữ liệu structured và pgvector. Drizzle schema có 5 bảng: teams, users, knowledge_item, item_people, item_links. HNSW cosine index hỗ trợ semantic search; JSONB giữ field theo type mà không cần migration mỗi khi taxonomy mở rộng.")
    add_heading(doc, "Tầng 4 — Surface & Retrieve", 2)
    add_para(doc, "Dashboard hiển thị tổng số item, decision, blocker, risk, blocker đang mở và decision gần đây. Decision Log đọc decision mới nhất trước. Ask embed câu hỏi, retrieve top 6 và gọi Gemini trả lời có citation. Digest/alerts chưa có trong prototype.")

    add_figure(doc, assets["data_model"], "Hình 6. Mô hình dữ liệu xoay quanh một `knowledge_item` linh hoạt và truy nguồn được.", alt="Sơ đồ knowledge item users teams item people item links")

    add_heading(doc, "Data contract cốt lõi", 2)
    add_table(
        doc,
        ["Thành phần", "Trường chính", "Vai trò"],
        [
            ["users", "id, name, team_id, role, active, aliases", "Giữ authorship, alias resolution và lịch sử người đã rời."],
            ["knowledge_item", "type, title, body, attributes, source_text, authored_by, team_id, visibility, embedding", "Nguồn chân lý chung cho mọi loại tri thức."],
            ["item_people", "item_id, user_id nullable, raw_name, relation, resolved", "Giữ cả identity đã resolve và tên thô chưa rõ."],
            ["item_links", "from_id, to_id, relation", "Nối supersedes, duplicates, relates_to và các quan hệ khác."],
            ["teams", "id, name", "Phạm vi tổ chức và nền cho filter/team ownership."],
        ],
        [1900, 4050, 3410],
    )

    page_break(doc)
    add_kicker(doc, "Luồng AI có kiểm soát")
    add_heading(doc, "Từ raw text đến item có thể audit", 1)
    add_numbered(doc, [
        "Nhận raw text và roster user đang active.",
        "Gọi Gemini `gemini-3.1-flash-lite` với response MIME JSON và response schema.",
        "Chuẩn hóa `attributes_json` thành object và Zod validate toàn bộ extraction result.",
        "Embed candidate bằng `gemini-embedding-001` với 768 chiều.",
        "Tìm semantic item gần nhất bằng pgvector cosine; bỏ classify khi không có va chạm đủ gần.",
        "Gom mọi candidate có va chạm vào một Gemini call để phân loại new/duplicate/supersedes/relates_to.",
        "Hiển thị preview và rationale; con người chọn item để commit.",
        "Ghi knowledge_item, people, links; với supersedes, gắn cờ item cũ mà không xóa.",
        "Dashboard/RAG truy vấn từ structured store, luôn mang source và authorship khi có.",
    ], num_num_id)
    add_callout(doc, "Quota-aware by design", "Các call sinh nội dung có retry khi 429, đọc retryDelay từ Gemini; reconcile phân loại theo batch để số chat request không tăng tuyến tính theo candidate. Embedding dùng quota riêng và data demo nên được seed trước với delay.", tone="orange")

    add_heading(doc, "Tech stack đã chốt", 2)
    add_table(
        doc,
        ["Lớp", "Công nghệ hiện tại", "Lý do phù hợp hackathon/NPO"],
        [
            ["Frontend + API", "Next.js 16, React 19, TypeScript", "Một repo full-stack, App Router và API routes giảm overhead tích hợp."],
            ["UI", "Tailwind CSS 4, shadcn/Radix", "Tạo giao diện chức năng nhanh, có component tái sử dụng."],
            ["LLM", "Gemini 3.1 Flash Lite", "Cùng model cho extraction, reconcile và answer; tối ưu quota demo."],
            ["Embedding", "gemini-embedding-001, 768D", "Cùng hệ sinh thái Gemini, khớp vector(768)."],
            ["Database", "Supabase Postgres + pgvector", "JSONB thật, query structured và semantic search trong một DB."],
            ["Data access", "Drizzle ORM + postgres-js", "Schema rõ, migration và tương thích Supabase pooler."],
            ["Validation", "Zod", "Chặn LLM output không đúng contract trước khi ghi."],
            ["Deployment mục tiêu", "Vercel + Supabase Cloud", "Đơn giản hóa hạ tầng; chưa có cấu hình deploy trong working copy."],
        ],
        [1700, 3000, 4660],
    )

    add_heading(doc, "API và bề mặt hiện có", 2)
    add_table(
        doc,
        ["Route", "Vai trò", "Trạng thái"],
        [
            ["POST /api/capture/analyze", "Extract + reconcile, chưa ghi DB", "Đã có"],
            ["POST /api/capture/commit", "Ghi các candidate được chọn", "Đã có"],
            ["GET /api/users", "Danh sách contributor cho dropdown", "Đã có"],
            ["POST /api/ask", "Retrieve + grounded answer", "Đã có"],
            ["/capture", "Paste, preview, chọn và commit", "Đã có"],
            ["/dashboard", "Stats, blocker mở, decision gần đây", "Đã có"],
            ["/decisions", "Nhật ký decision", "Đã có"],
            ["/ask", "Hỏi tự nhiên và xem nguồn", "Đã có"],
        ],
        [2800, 4250, 2310],
    )

    add_heading(doc, "Khả năng chống hallucination hiện tại", 2)
    add_bullets(doc, [
        "Extraction: prompt cấm bịa, structured output, source_span và Zod validation.",
        "Identity: không chắc thì null; UUID guard trước khi ghi item_people.",
        "RAG: prompt chỉ cho phép dùng nguồn và yêu cầu abstain khi không đủ bằng chứng.",
        "Citation UI: raw source + author + trạng thái “đã rời tổ chức”.",
        "Cần harden trước pilot: relevance cutoff, filter superseded/visibility/truth status và chỉ trả source thực sự được cite.",
    ], bullet_num_id)


def build_technical_continued(doc: Document, bullet_num_id: int) -> None:
    page_break(doc)
    add_kicker(doc, "Trạng thái prototype")
    add_heading(doc, "Đã chứng minh vòng lặp lõi — chưa tuyên bố production-ready", 1)
    add_lead(doc, "Repository hiện có một MVP end-to-end đáng kể. Giá trị pitch mạnh nhất là chuỗi Capture → Structure → Reconcile → Human Approval → Surface → Retrieve.")
    add_table(
        doc,
        ["Năng lực", "Trạng thái", "Ghi chú trung thực"],
        [
            ["Paste-in capture", "ĐÃ CÓ", "Nguồn capture chạy được hiện tại; connector thật chưa có."],
            ["Structured extraction + Zod", "ĐÃ CÓ", "Type mở, noise filtering, source span, people resolution."],
            ["Context reconciliation", "ĐÃ CÓ", "4 verdict; batch classify; threshold cho related candidate."],
            ["Human review", "ĐÃ CÓ", "Analyze không ghi; user chọn trước commit."],
            ["Memory lineage", "ĐÃ CÓ", "Supersedes tạo link và giữ item cũ."],
            ["Dashboard + Decision Log", "ĐÃ CÓ", "Stats, blocker mở, decision; chưa có timeline/filter sâu."],
            ["RAG có citation", "ĐÃ CÓ", "Raw source + author; link click/relevance cutoff cần harden."],
            ["Seed roster nhỏ", "ĐÃ CÓ", "2 team, 4 user; không phải full demo seed."],
            ["AIV event corpus", "TÀI SẢN DỮ LIỆU", "Manifest, factual/hybrid/synthetic và expected QA đang ở working copy; chưa nối runtime/ingest."],
            ["Weekly digest", "ROADMAP", "Chưa có module hoặc UI."],
            ["Alert chủ động", "ROADMAP", "Dashboard chỉ surface khi mở/refresh."],
            ["Resolve person + alias learning", "ROADMAP", "Hiện mới đánh dấu unresolved."],
            ["Auth/RBAC/multi-tenant", "ROADMAP", "Bắt buộc trước production."],
        ],
        [3250, 1700, 4410],
        small=True,
    )
    add_para(doc, "Working copy được audit chưa có `node_modules` và `.env.local`; vì vậy không có regression run mới trong phiên tạo tài liệu. PLAN.md ghi nhận các lần kiểm thử lịch sử cho DB, extraction, HTTP pages và reconcile vendor A→B, nhưng đó chưa phải automated test suite.", style="Small Note")

    add_heading(doc, "Những giới hạn cần khắc phục trước pilot", 2)
    add_bullets(doc, [
        "Server chưa hard-block duplicate; UI chỉ bỏ chọn mặc định và người dùng vẫn có thể tick lại.",
        "Commit chưa chạy trong transaction và nhận candidate/embedding/verdict từ client mà chưa revalidate đầy đủ.",
        "Capture commit luôn `visibility=org`; chưa truyền teamId, sourceLink hoặc policy private.",
        "RAG chưa filter visibility, team, superseded record hoặc truth status; chưa có relevance cutoff.",
        "Decision Log chưa thể hiện chuỗi supersedes trực quan; dashboard chưa sort severity/aging hoặc filter team.",
        "Chưa có auth, per-user rate limit, input length limits, audit trail, CI và observability.",
        "Các script seed/check có thao tác xóa dữ liệu dev; không được chạy trên production DB.",
    ], bullet_num_id)
    add_callout(doc, "Tính khả thi", "Các gap trên không làm suy yếu ý tưởng; chúng xác định rõ cổng chuyển từ hackathon prototype sang pilot an toàn. Core value loop đã có, còn production hardening được đóng gói thành backlog cụ thể.", tone="green")

    add_heading(doc, "Không build Jira — và đó là một quyết định chiến lược", 2)
    add_para(doc, "OrgMemory không tạo Task entity riêng, dependency graph hay conflict engine. `blocked_thing` giữ dạng text trong attributes; item_links chỉ nối tri thức khi cần. Điều này bảo vệ trọng tâm: institutional memory, không phải work management. Sản phẩm nên tích hợp với task tracker, không cạnh tranh bằng cách tái tạo task tracker trong 48 giờ.")

    add_heading(doc, "An toàn demo và vận hành quota", 2)
    add_bullets(doc, [
        "Seed dữ liệu trước, chạy chậm và lưu trạng thái ổn định; không extract 20–30 đoạn ngay trên sân khấu.",
        "Dùng một input live ngắn để chứng minh extraction/reconcile; mọi màn còn lại đọc dữ liệu đã chuẩn bị.",
        "Wake Supabase project trước demo nếu dùng free tier; kiểm tra link production và biến môi trường.",
        "Chuẩn bị video/screenshot dự phòng nhưng ưu tiên demo thật khi health check pass.",
        "Không chạy `seed-users` hoặc `reconcile-check` trên database demo vì các script này xóa dữ liệu cũ.",
    ], bullet_num_id)


def build_impact(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "V", "Tác động & khả năng nhân rộng", "Giải phóng thời gian khỏi việc tái dựng context để đưa nó trở lại sứ mệnh.", "Thành công không phải là có thêm tri thức trong kho. Thành công là tổ chức hành động tốt hơn nhờ những điều đã học.")
    page_break(doc)
    add_kicker(doc, "Theory of Change")
    add_heading(doc, "Từ trí nhớ bền vững đến năng lực tổ chức", 1)
    add_lead(doc, "Khi tri thức vận hành được bắt lấy có nguồn, đối chiếu với lịch sử và đưa lên đúng lúc, phối hợp chuyển từ phản ứng sang dự báo — và sự luân chuyển con người không còn đồng nghĩa với mất bối cảnh.")
    add_figure(doc, assets["theory"], "Hình 7. Theory of Change của OrgMemory.", alt="Chuỗi đầu vào hoạt động đầu ra kết quả và tác động của OrgMemory")
    add_heading(doc, "Logic tác động", 2)
    add_bullets(doc, [
        "Input: chat, notes, weekly update, quyết định, cảnh báo và bài học vốn đã phát sinh trong công việc.",
        "Activity: AI bóc tách, đối chiếu; con người duyệt; hệ thống lưu có source và authorship.",
        "Output: decision log, blocker view, nguồn truy hồi, mối quan hệ thay đổi và knowledge objects.",
        "Outcome ngắn hạn: ít tổng hợp thủ công, tìm context nhanh hơn, blocker được nhìn thấy sớm hơn.",
        "Outcome dài hạn: giảm phụ thuộc cá nhân, onboarding nhanh hơn, ít làm lại, tri thức bền qua vòng đời volunteer.",
        "Impact: nhiều mission-hours hơn dành cho cộng đồng, chương trình và đổi mới thay vì tái dựng context.",
    ], bullet_num_id)

    add_heading(doc, "North Star Metric — Mission-hours Reclaimed", 2)
    add_callout(doc, "Định nghĩa", "Số giờ mỗi tháng được chuyển từ tổng hợp status, tìm kiếm context, giải thích lại, onboarding và rework sang thực thi sứ mệnh.", tone="teal")
    add_para(doc, "Mission-hours Reclaimed = thời gian chuẩn bị status tiết kiệm + thời gian tìm context tiết kiệm + thời gian rework tránh được + thời gian onboarding tiết kiệm. Chỉ số này biến giá trị công nghệ thành một ngôn ngữ phù hợp NPO: không phải “bao nhiêu token” hay “bao nhiêu câu hỏi”, mà là bao nhiêu năng lực được trả lại cho sứ mệnh.")
    add_para(doc, "Prototype chưa có baseline định lượng. Vì vậy mọi con số dưới đây là success criteria đề xuất cho pilot, không phải kết quả đã chứng minh.", style="Small Note")

    add_heading(doc, "Bộ KPI pilot", 2)
    add_table(
        doc,
        ["Nhóm", "Chỉ số / mục tiêu đề xuất", "Cách đo"],
        [
            ["Capture", "≥80% candidate được reviewer đánh giá hữu ích", "Mẫu review theo item và type."],
            ["Extraction", "Precision decision/blocker/risk ≥85%", "Bộ test gán nhãn bởi 2 reviewer."],
            ["Provenance", "100% item commit có raw source", "DB constraint + audit query."],
            ["Grounded QA", "100% answer được chấp nhận có source hiển thị", "QA log + human acceptance."],
            ["Abstention", "≥90% câu không đủ bằng chứng bị từ chối đúng", "Bộ negative questions."],
            ["Coordination", "Giảm ≥30% thời gian tổng hợp weekly status", "Time diary baseline/endline."],
            ["Retrieval", "Giảm ≥50% thời gian tìm “vì sao”", "Task-based user test."],
            ["Early warning", "Blocker được ghi nhận trung vị ≥48 giờ trước status meeting", "created_at so với lịch họp."],
            ["Continuity", "≥90% câu hỏi demo về cựu thành viên truy hồi đúng nguồn", "Curated QA + citation check."],
            ["Adoption", "≥70% người pilot sử dụng hằng tuần", "Active contributor/viewer theo tuần."],
            ["Onboarding", "Giảm ≥40% thời gian tìm context cốt lõi", "Onboarding task benchmark."],
        ],
        [1600, 4300, 3460],
        small=True,
    )

    add_heading(doc, "Các metric đặc trưng cho institutional memory", 2)
    add_bullets(doc, [
        "Decision Traceability Rate: tỷ lệ decision có reason + source + author + date.",
        "Blocker Lead Time: thời gian từ khi tín hiệu xuất hiện đến lúc được surface.",
        "Context Reuse Rate: tỷ lệ câu hỏi được giải đáp bằng nguồn đã tồn tại thay vì hỏi lại cá nhân.",
        "Memory Continuity Rate: tỷ lệ retrieval hữu ích có nguồn từ contributor inactive.",
        "Duplicate Avoidance Rate: số candidate duplicate được reviewer bỏ qua trước commit.",
        "Supersession Integrity: tỷ lệ thay đổi có link về item cũ và không làm mất nguồn lịch sử.",
    ], bullet_num_id)

    page_break(doc)
    add_kicker(doc, "Pilot design")
    add_heading(doc, "Pilot 6 tuần: nhỏ, đo được, tạo bằng chứng", 1)
    add_lead(doc, "Không triển khai toàn tổ chức ngay. Chọn một luồng phối hợp có đủ cross-team dependency, volunteer rotation và quyết định xuyên thời gian — ví dụ vận hành một sự kiện hoặc chương trình đổi mới.")
    add_table(
        doc,
        ["Giai đoạn", "Hoạt động", "Đầu ra quyết định"],
        [
            ["Tuần 0 — Baseline", "Đo thời gian status, tìm quyết định, blocker meeting-late, rework và onboarding", "Baseline + risk/privacy assessment."],
            ["Tuần 1 — Onboarding", "30 phút hướng dẫn; seed tri thức nền; chốt taxonomy và steward", "Nhóm pilot dùng chung workflow."],
            ["Tuần 2–3 — Capture", "Dùng paste-in sau meeting/weekly update; dashboard trong weekly sync", "Dữ liệu sử dụng thật và feedback item-level."],
            ["Tuần 4–5 — Refine", "Bật digest/aging nếu đạt quality gate; resolve alias; đánh giá RAG", "Cải thiện precision và adoption."],
            ["Tuần 6 — Endline", "Đo lại, phỏng vấn, review Responsible AI và ROI", "Go / iterate / stop với bằng chứng."],
        ],
        [1900, 4650, 2810],
    )

    add_heading(doc, "Phạm vi pilot đề xuất", 2)
    add_bullets(doc, [
        "2–3 team, 15–30 thành viên/tình nguyện viên, một sponsor và một knowledge steward.",
        "Một workspace; visibility org cho dữ liệu pilot đã được duyệt; không ingest kênh riêng tư hàng loạt.",
        "Một nhịp capture rõ: sau meeting hoặc trước deadline weekly update.",
        "Một nhịp surface rõ: dashboard mở đầu weekly sync; blocker review có owner và deadline.",
        "Một bộ 30–50 câu hỏi evaluation, gồm positive, negative, superseded và cựu contributor.",
    ], bullet_num_id)

    add_heading(doc, "Baseline phải đo trước khi hứa impact", 2)
    add_bullets(doc, [
        "Phút/người/tuần dành cho status update và căn chỉnh.",
        "Thời gian trung vị để tìm lại một quyết định và lý do.",
        "Số lần phải hỏi lại “vì sao chúng ta làm thế?”.",
        "Số blocker lần đầu xuất hiện tại meeting thay vì trước meeting.",
        "Số ca duplication/rework được phát hiện.",
        "Thời gian người mới hoàn thành một bộ nhiệm vụ truy tìm context.",
    ], bullet_num_id)
    add_callout(doc, "Cổng thành công", "Pilot chỉ mở rộng khi vừa chứng minh chất lượng AI, vừa chứng minh hành vi sử dụng, vừa không tạo rủi ro quyền riêng tư. Adoption không thể được đánh đổi bằng việc hút toàn bộ chat thiếu kiểm soát.", tone="blue")

    add_heading(doc, "Adoption: trả giá trị trước khi đòi thói quen", 2)
    add_para(doc, "Rủi ro lớn nhất của knowledge system không phải model yếu; đó là kho trống vì người dùng không thấy lý do để đóng góp. OrgMemory tạo vòng lặp giá trị nhanh: paste một lần → thấy cấu trúc → thấy blocker/decision trên dashboard → hỏi lại được với nguồn. Mỗi lần capture phải trả giá trị ngay trong cùng tuần.")
    add_table(
        doc,
        ["Rào cản", "Thiết kế hành vi", "Dấu hiệu cần theo dõi"],
        [
            ["“Tôi không có thời gian nhập liệu”", "Dùng chat/notes sẵn có; preview nhanh; không bắt điền form dài", "Median time từ paste đến commit."],
            ["“AI có thể hiểu sai”", "Source span + rationale + human review", "Tỷ lệ sửa/bỏ candidate."],
            ["“Kho này lại thành nơi chết”", "Dashboard/Ask dùng dữ liệu ngay trong weekly sync", "Viewer/contributor weekly ratio."],
            ["“Tôi sợ bị giám sát”", "Không chấm điểm cá nhân; purpose/visibility/retention rõ", "Trust survey + privacy incidents."],
        ],
        [2300, 4260, 2800],
    )

    page_break(doc)
    add_kicker(doc, "Khả năng bền vững")
    add_heading(doc, "Mission-first business model", 1)
    add_lead(doc, "Một sản phẩm cho NPO phải có mô hình tài chính không buộc tổ chức tạo tác động phải đánh đổi giữa tri thức và ngân sách chương trình.")
    add_bullets(doc, [
        "Community tier: lõi miễn phí hoặc được tài trợ cho NPO nhỏ và nhóm cộng đồng.",
        "Network tier: tổ chức lớn hơn trả phí cho connector, governance, analytics, support và SLA.",
        "CSR/Sponsor model: doanh nghiệp tài trợ workspace/AI credits cho mạng lưới NPO.",
        "Implementation service: taxonomy, onboarding, migration, evaluation và change management.",
        "Open portability: export structured data và source để tránh khóa tri thức của NPO vào một vendor.",
    ], bullet_num_id)
    add_para(doc, "Không đưa mức giá cụ thể ở giai đoạn hackathon. Giả thuyết cần kiểm chứng là: các tổ chức có khả năng chi trả có thể tài trợ hạ tầng cho các tổ chức tạo tác động nhưng hạn chế ngân sách; phần lõi vẫn phải đủ nhẹ và portable để tạo niềm tin.")

    add_heading(doc, "Beachhead và đường mở rộng", 2)
    add_table(
        doc,
        ["Horizon", "Đối tượng", "Use case ưu tiên"],
        [
            ["Beachhead", "AIV / một squad sự kiện", "Decision, blocker, handover, weekly coordination."],
            ["NPO network", "Các tổ chức volunteer-heavy", "Program memory, partnership handover, onboarding."],
            ["Mission-driven teams", "Social enterprise, community, research consortium", "Cross-team decisions và knowledge continuity."],
            ["Ecosystem", "Mạng lưới nhiều tổ chức", "Shared knowledge với provenance và quyền truy cập rõ."],
        ],
        [1800, 2850, 4710],
    )

    add_heading(doc, "Roadmap theo giá trị, không theo số tính năng", 2)
    add_table(
        doc,
        ["Giai đoạn", "Năng lực", "Value gate"],
        [
            ["Hackathon prototype — hiện tại", "Paste, extraction, reconcile, review, store, dashboard, decision log, Ask", "Chứng minh core loop và 3 wow moments."],
            ["Pilot-ready — 0–6 tuần", "Digest, blocker aging/alert, resolve alias, team filter, timeline, server dedupe, evaluation, export", "Quality + adoption + privacy gate."],
            ["Integration — 6–12 tuần", "Slack/Discord command, weekly form, email-forward, notification preference, visibility controls", "Capture friction giảm mà không tăng surveillance."],
            ["Scale — 3–6 tháng", "Workspace isolation, RBAC/SSO, expertise mapping, impact analytics, multilingual, connector API", "Security, governance và unit economics."],
        ],
        [1950, 4950, 2460],
        small=True,
    )

    add_heading(doc, "Risk register", 2)
    add_table(
        doc,
        ["Rủi ro", "Tác động", "Biện pháp giảm thiểu"],
        [
            ["AI bóc sai", "Knowledge object sai loại/nội dung", "Structured output, Zod, source span, human review, eval corpus."],
            ["Gán sai người", "Sai authorship và accountability", "Roster + alias + nullable identity + confirmation UI."],
            ["Mâu thuẫn dữ liệu", "Lịch sử bị mất hoặc hiểu sai", "Lưu cả hai, link supersedes, hiển thị trạng thái hiệu lực."],
            ["RAG bịa", "Mất niềm tin", "Citation, abstain, relevance cutoff và groundedness tests."],
            ["Quá nhiều noise", "Kho tri thức loãng", "Tiêu chí “còn hữu ích sau 6 tháng”, dedupe, steward sampling."],
            ["Biến thành giám sát", "Giảm adoption và gây hại văn hóa", "Không xếp hạng cá nhân; purpose limitation; privacy review."],
            ["Dữ liệu nhạy cảm", "Rò rỉ/vi phạm", "Auth/RBAC, visibility, retention, encryption, audit là production gate."],
            ["Quota / dịch vụ gián đoạn", "Demo/pilot không ổn định", "Retry, batch, seed trước, health check, fallback state."],
            ["Kho trống", "Không có network effect", "Value-first onboarding, capture rhythm, dashboard trong meeting."],
            ["Vendor lock-in", "NPO mất quyền kiểm soát tri thức", "Data export, chuẩn mở, source portability."],
        ],
        [2200, 2700, 4460],
        small=True,
    )

    add_heading(doc, "Responsible AI & privacy gates trước production", 2)
    add_bullets(doc, [
        "Authentication, workspace isolation, RBAC, audit log và input rate limiting.",
        "Visibility enforcement ở query/RAG, không chỉ lưu một cột trong schema.",
        "Retention theo loại nguồn; quy trình export/delete và xử lý yêu cầu của cá nhân.",
        "Truth-status filters cho factual/hybrid/synthetic data.",
        "Prompt injection/data exfiltration tests trên source và question.",
        "Red-team cho false attribution, stale/superseded decision và harmful monitoring use case.",
        "Observability: model/version, latency, error, cost, quality sample và incident response.",
    ], bullet_num_id)


def build_hackathon(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "VI", "Pitch hackathon", "Một demo bốn phút khiến ban giám khảo nhìn thấy cả ý tưởng, kỹ thuật và tác động.", "Đừng demo nhiều màn hình. Demo một ký ức được sinh ra, được đưa lên và được truyền tiếp.")
    page_break(doc)
    add_kicker(doc, "Demo narrative")
    add_heading(doc, "AIV Open Innovation Day 2026 — kịch bản synthetic có chủ đích", 1)
    add_lead(doc, "Bộ data demo kể một câu chuyện xuyên thời gian: baseline cũ, quyết định thay đổi venue, một blocker livestream, duplication outreach, quyết định privacy và tri thức của Partnerships Lead đã rời tổ chức.")
    add_para(doc, "Toàn bộ tên người có hậu tố “Demo”, venue, đối tác, ngân sách và sự kiện AIV-OID-2026 là dữ liệu synthetic để kiểm thử; không phải sự thật công khai về AIV. Corpus phân tách factual, hybrid và synthetic, kèm expected QA. Đây là điểm Responsible AI quan trọng khi trình bày.")

    add_heading(doc, "Câu chuyện seed đề xuất", 2)
    add_numbered(doc, [
        "Baseline: ngày 22/08/2026 tại Hub Sáng tạo Hòa Lạc Demo vì có workshop, demo và internet cơ bản cùng nơi.",
        "Update: đổi sang 29/08/2026 tại Trung tâm Sự kiện An Phú Demo vì venue cũ thiếu chứng nhận tải điện và SLA internet; ngân sách tăng ròng 14 triệu VND.",
        "Blocker: chưa thể technical sign-off livestream vì bộ chuyển nguồn không tương thích encoder; owner Nam Demo; severity high.",
        "Resolution: duyệt option encoder backup 12 triệu VND, test tải 45 phút pass; blocker được đóng nhưng lịch sử vẫn giữ.",
        "Duplication: hai team gửi hai thư mời speaker khác nhau; sửa bằng single_contact_owner.",
        "Continuity: Quang Demo thiết kế package Catalyst/Builder/Community và quyết định không chia sẻ email; Quang đã rời nhưng rationale và handover còn lại.",
    ], num_num_id)
    add_callout(doc, "Lưu ý triển khai", "Corpus AIV đang là tài sản dữ liệu trong working copy nhưng chưa được nối runtime/ingestion script. Trước demo cần hoàn tất seed, gắn authorship đúng và chạy bộ expected QA; không nên claim đã ingest end-to-end khi chưa verify.", tone="orange")

    add_heading(doc, "Demo live 4 phút", 2)
    add_table(
        doc,
        ["Thời gian", "Hành động trên màn hình", "Thông điệp nói"],
        [
            ["0:00–0:30", "Mở bằng một câu hỏi; landing hoặc slide hook", "“Mỗi tuần AIV còn phải dựng lại ký ức tuần trước. Một người rời đi có thể kéo lý do rời theo.”"],
            ["0:30–1:35", "Paste chat có noise, decision, blocker, duplication và người mơ hồ; bấm Phân tích", "“AI không tự lưu. Nó cho thấy nó hiểu gì, cảnh báo gì và chờ con người duyệt.”"],
            ["1:35–2:10", "Mở cảnh báo supersedes và item cũ", "“Thông tin mới được đặt vào lịch sử; quyết định cũ không bị xóa.”"],
            ["2:10–2:45", "Commit rồi chuyển Dashboard/Decision Log", "“Blocker không cần chờ cuộc họp tuần mới được nhìn thấy.”"],
            ["2:45–3:35", "Ask ‘Vì sao đổi ngày/venue?’ và ‘Ai thiết kế package tài trợ?’", "“Câu trả lời có nguồn. Quang đã rời; lý do không rời theo.”"],
            ["3:35–4:00", "Kết bằng North Star và tagline", "“Mỗi người mới bắt đầu từ toàn bộ điều tổ chức đã học, không từ con số 0.”"],
        ],
        [1350, 3980, 4030],
        small=True,
    )

    add_heading(doc, "Input live đề xuất", 2)
    add_callout(doc, "Đoạn chat", "Mai: Chào team, cảm ơn mọi người nhé. Sau khi venue cũ không cung cấp chứng nhận tải điện và SLA internet, mình chốt chuyển sự kiện sang An Phú Demo ngày 29/08. Nam: Livestream chưa thể sign-off cho tới khi bộ chuyển nguồn encoder được test. Linh: Em đã nhờ Design làm backdrop. Hà: Ủa em cũng vừa thuê freelancer làm backdrop. Mai: Ai bên venue phụ trách duyệt sơ đồ an toàn nhỉ?", tone="gray")
    add_para(doc, "Kết quả kỳ vọng: một decision `supersedes`, một blocker, một duplication, một question/identity unresolved; câu chào và cảm ơn bị bỏ. Reviewer bỏ chọn duplicate hoặc mục không phù hợp rồi commit.")

    add_heading(doc, "Câu hỏi demo biết chắc phải trả lời", 2)
    add_bullets(doc, [
        "Theo kịch bản demo, vì sao AIV Open Innovation Day đổi địa điểm và ngày tổ chức?",
        "Ai đề xuất package tài trợ ba tầng và người đó còn ở tổ chức không?",
        "Blocker kỹ thuật livestream đã được gỡ như thế nào?",
        "Speaker outreach bị trùng ra sao và quy trình được sửa thế nào?",
        "Quyết định nào bảo vệ dữ liệu người tham dự khi làm việc với đối tác?",
        "Builder Lab có được ghi âm không và vì sao?",
        "Blocker khác risk ở điểm nào?",
    ], bullet_num_id)
    add_para(doc, "Mỗi câu synthetic phải được trả lời với disclosure “theo kịch bản demo”. Câu factual chỉ được dùng nguồn factual; không trộn inference nội bộ vào sự thật công khai.", style="Small Note")

    add_kicker(doc, "Pitch scripts")
    add_heading(doc, "Pitch 60 giây", 1)
    add_callout(doc, "Script", "AIV không thiếu thông tin; AIV thiếu một hệ thống biến thông tin thành trí nhớ. Quyết định nằm trong chat, blocker đến muộn, và mỗi lần tình nguyện viên luân chuyển, context có nguy cơ biến mất. OrgMemory biến chat, meeting notes và weekly update thành decision, blocker, risk và action item có cấu trúc. Trước khi lưu, thông tin mới được đối chiếu với lịch sử để phát hiện trùng lặp, liên quan hay thay thế quyết định cũ. Con người luôn duyệt; nguồn gốc luôn được giữ. Từ kho trí nhớ đó, dashboard đưa blocker lên, decision log bảo tồn lý do, và người dùng hỏi bằng ngôn ngữ tự nhiên với câu trả lời có trích dẫn — kể cả khi người tạo ra tri thức đã rời tổ chức. Đây không phải một chatbot. Đây là hạ tầng để tổ chức không phải học lại cùng một bài học. Người có thể rời đi. Tri thức ở lại.", tone="teal")

    add_heading(doc, "Pitch 5 phút — khung lời nói", 2)
    add_numbered(doc, [
        "Hook (30 giây): hỏi ban giám khảo tổ chức mất bao nhiêu ký ức nếu người giữ toàn cảnh rời đi.",
        "Problem (45 giây): status thủ công, blocker muộn, quyết định mất lý do, single point of failure — gom lại thành Coordination Debt.",
        "Insight (30 giây): vấn đề không phải thiếu dữ liệu mà thiếu một cơ chế biến dấu vết thành trí nhớ.",
        "Solution (45 giây): mô hình Capture → Structure → Surface → Retrieve; nhấn Extraction Engine và Memory Store là lõi.",
        "Innovation (45 giây): context reconciliation + supersedes + human review + uncertainty-aware identity.",
        "Demo (90 giây): rút gọn 3 wow moments hoặc chiếu live flow đã chuẩn bị.",
        "Impact (30 giây): Mission-hours Reclaimed, pilot 6 tuần và KPI chưa được trình bày như kết quả.",
        "Ask (15 giây): xin một pilot squad, data steward và quyền đo baseline/endline.",
    ], num_num_id)

    add_heading(doc, "Câu nói chuyển cảnh", 2)
    add_bullets(doc, [
        "Từ problem sang solution: “AIV không thiếu dữ liệu. AIV thiếu trí nhớ có thể tiếp tục sống sau người tạo ra nó.”",
        "Từ capture sang reconcile: “Thông tin mới không chỉ được lưu; nó được đặt vào đúng quan hệ với lịch sử.”",
        "Từ dashboard sang Ask: “Đưa vấn đề lên là proactive; hỏi lại bằng nguồn là reactive. Cả hai dùng chung một kho.”",
        "Từ tech sang impact: “Mục tiêu không phải nhiều record hơn. Mục tiêu là nhiều mission-hours hơn.”",
        "Câu kết: “Người có thể rời đi. Tri thức ở lại. Sứ mệnh tiếp tục tiến về phía trước.”",
    ], bullet_num_id)

    add_heading(doc, "Ban giám khảo sẽ nhìn thấy gì?", 2)
    add_table(
        doc,
        ["Tiêu chí", "Bằng chứng trong dự án", "Thông điệp chốt"],
        [
            ["Tính mới", "Context-aware capture, temporal memory, human-governed AI", "Không phải chatbot; là lớp trí nhớ vận hành."],
            ["Tác động", "Giải quyết nợ phối hợp, blocker lead time và continuity", "Trả thời gian về cho sứ mệnh."],
            ["Khả thi", "MVP có core loop, stack low-overhead, scripts kiểm thử", "Prototype đã đi qua luồng dữ liệu chính."],
            ["Khả năng mở rộng", "Type mở, JSONB + vector, một engine nhiều nguồn", "Thêm type/source mà không phá lõi."],
            ["Responsible AI", "Source, abstain, null identity, human review, provenance labels", "AI quản lý thư viện; con người gìn giữ sự thật."],
            ["Demoability", "3 wow moments liên hoàn", "Một câu chuyện, không phải tour tính năng."],
        ],
        [1600, 4600, 3160],
    )

    add_heading(doc, "Q&A dự kiến", 2)
    qa = [
        ("Đây có phải chỉ là RAG chatbot?", "Không. RAG chỉ là cửa ra cuối. Core là capture, structured extraction, reconciliation, provenance và proactive surface."),
        ("Tại sao người dùng không chỉ search Slack?", "Search tìm câu chữ. OrgMemory tạo knowledge objects, phân biệt blocker/risk, giữ lý do và nối thay đổi xuyên thời gian."),
        ("AI sai thì sao?", "Analyze không ghi DB; output có source span, Zod, preview và con người duyệt. Ca mơ hồ để null thay vì đoán."),
        ("Thông tin mới mâu thuẫn DB thì sao?", "DB là điều đã ghi nhận. Item mới vẫn được tạo, nối supersedes và item cũ được giữ."),
        ("Có xâm phạm riêng tư không?", "Thiết kế không hút toàn bộ chat; capture có chủ đích và có duyệt. RBAC/visibility/retention là production gate trước pilot mở rộng."),
        ("Vì sao không dùng Jira/Notion?", "OrgMemory bổ sung lớp trí nhớ và provenance; không tái tạo task tracker/wiki. Nó có thể tích hợp với các công cụ đó."),
        ("Làm sao đo impact?", "Mission-hours Reclaimed + blocker lead time + decision traceability + retrieval/onboarding benchmarks, đo baseline/endline trong pilot."),
        ("Sản phẩm đã chạy production chưa?", "Chưa. Đây là prototype có core loop; auth, transaction, filtering, eval và observability là các cổng pilot/production đã xác định."),
        ("Moat là gì?", "Data lineage, organizational language/aliases, context graph và evaluation corpus tích lũy theo sử dụng — không chỉ là prompt."),
        ("Nếu Gemini hết quota?", "Retry, batch reconciliation, seed trước demo, giới hạn live calls; về dài hạn có model abstraction và graceful degradation."),
    ]
    for q, a in qa:
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(7)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = True
        r = p.add_run("HỎI  ")
        set_run_font(r, size=9, color=ORANGE, bold=True)
        r = p.add_run(q)
        set_run_font(r, size=11, color=NAVY, bold=True)
        p2 = doc.add_paragraph()
        p2.paragraph_format.left_indent = Inches(0.2)
        p2.paragraph_format.space_after = Pt(6)
        r = p2.add_run(a)
        set_run_font(r, size=10.5, color=INK)

    page_break(doc)
    add_kicker(doc, "Lời kêu gọi hành động")
    add_heading(doc, "Đề nghị với AIV và ban giám khảo", 1)
    add_lead(doc, "Cho OrgMemory một pilot squad, một vấn đề phối hợp thật và quyền đo trước–sau. Đổi lại, dự án cam kết tạo ra bằng chứng thay vì chỉ tạo ra một demo đẹp.")
    add_bullets(doc, [
        "Chọn 1 chương trình/sự kiện cross-team có volunteer rotation và decision history.",
        "Chỉ định 1 sponsor, 1 pilot lead và 1 knowledge steward.",
        "Cho phép đo baseline về status time, retrieval time, blocker lead time và onboarding.",
        "Thống nhất ranh giới dữ liệu, visibility và retention trước capture thật.",
        "Đánh giá sau 6 tuần bằng KPI, phỏng vấn và Responsible AI review.",
    ], bullet_num_id)
    add_quote(doc, "Mỗi người mới bắt đầu không từ con số 0, mà từ toàn bộ điều tổ chức đã học.")
    add_para(doc, "Năng lực của một tổ chức không chỉ nằm ở những gì các thành viên hiện tại đang biết. Nó nằm ở khả năng giữ lại, kiểm chứng và truyền tiếp những điều tổ chức đã học. Với OrgMemory, AIV có thể chuyển sức nặng của ký ức cá nhân thành năng lực tập thể; chuyển phối hợp phản ứng thành phối hợp dự báo; và chuyển mỗi cuộc trò chuyện thoáng qua thành một phần của trí nhớ bền vững.")
    add_para(doc, "NGƯỜI CÓ THỂ RỜI ĐI. TRI THỨC Ở LẠI. SỨ MỆNH TIẾP TỤC TIẾN VỀ PHÍA TRƯỚC.", size=15, color=TEAL_DARK, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=22, after=10, line=1.1)


def build_appendices(doc: Document, bullet_num_id: int, num_num_id: int) -> None:
    add_part_divider(doc, "PHỤ LỤC", "Bằng chứng & playbook", "Từ claim trong pitch đến file, data contract, test case và checklist thực thi.", "Một tài liệu dự án hoàn chỉnh phải chỉ ra không chỉ điều sẽ nói, mà cả điều cần làm để lời nói trở thành bằng chứng.")
    page_break(doc)
    add_kicker(doc, "Phụ lục A")
    add_heading(doc, "Feature map và căn cứ repository", 1)
    add_para(doc, "Bảng dưới đây là bản đồ kiểm chứng cho các claim chính. Dòng file là snapshot trong repository ngày 18/07/2026; khi code thay đổi, cần cập nhật trước vòng pitch chính thức.")
    add_table(
        doc,
        ["Claim", "Căn cứ chính", "Trạng thái / lưu ý"],
        [
            ["Brand OrgMemory", "src/app/page.tsx; src/app/layout.tsx", "Landing + metadata đã có."],
            ["Paste-in + author", "src/app/capture/page.tsx", "Có textarea, dropdown, analyze/commit."],
            ["Structured extraction", "src/lib/extraction/extract.ts; prompt.ts; schema.ts", "Gemini JSON schema + Zod."],
            ["Một engine nhiều nguồn", "src/lib/extraction/extract.ts", "Hàm dùng chung; connector khác chưa có."],
            ["Noise/type distinction", "src/lib/extraction/prompt.ts", "Decision/blocker/risk/status/action/duplication/question."],
            ["Roster + nullable identity", "prompt.ts; schema.ts; db/queries.ts", "Active roster; null + raw_name."],
            ["Context reconcile", "src/lib/extraction/reconcile.ts", "Top 4; threshold 0,55; batch verdict."],
            ["Human review", "pipeline.ts; capture/page.tsx; capture-preview.tsx", "Analyze chưa ghi; user chọn commit."],
            ["Supersedes lineage", "src/lib/extraction/pipeline.ts", "Link + superseded flag; item cũ được giữ."],
            ["Knowledge Store", "src/lib/db/schema.ts; drizzle migration", "5 bảng; JSONB; vector(768); HNSW."],
            ["Dashboard", "src/app/dashboard/page.tsx; db/queries.ts", "Stats, blocker mở, decision gần đây."],
            ["Decision Log", "src/app/decisions/page.tsx", "Danh sách decision; timeline sâu là roadmap."],
            ["RAG + citations", "src/lib/rag/retrieve.ts; answer.ts; app/ask/page.tsx", "Top 6, citation prompt, raw source + author."],
            ["429 resilience", "src/lib/gemini/client.ts; API routes", "Retry 2 lần; thông báo lỗi thân thiện."],
            ["Manual checks", "scripts/db-check.ts; extract-check.ts; reconcile-check.ts", "Có thao tác DB; không chạy trên production."],
            ["AIV corpus", "data/rag/aiv-event-operations", "Working-copy asset; cần ingest + verify."],
        ],
        [2500, 3800, 3060],
        small=True,
    )

    add_heading(doc, "Các claim không được nói như đã hoàn thiện", 2)
    add_bullets(doc, [
        "Weekly digest tự động, scheduled alert/notification và blocker aging.",
        "Slack/Discord/email/meeting connector thật hoặc OAuth.",
        "Resolver UI học alias sau xác nhận.",
        "Real-time visibility theo nghĩa websocket/push; hiện là server-render refresh.",
        "RBAC, private visibility enforcement, multi-tenant và production security.",
        "Full AIV corpus đã ingest/test end-to-end.",
        "Số phần trăm tiết kiệm thời gian đã đạt; hiện chỉ là KPI mục tiêu pilot.",
        "Deduplicate tuyệt đối; hiện duplicate được nhận diện và bỏ chọn mặc định, không bị server cấm.",
    ], bullet_num_id)

    page_break(doc)
    add_kicker(doc, "Phụ lục B")
    add_heading(doc, "Data contract và ví dụ knowledge object", 1)
    add_heading(doc, "Knowledge item tối thiểu", 2)
    add_table(
        doc,
        ["Field", "Bắt buộc", "Ý nghĩa"],
        [
            ["type", "Có", "Enum mở; string mô tả loại tri thức."],
            ["title", "Có", "Tên ngắn, khách quan."],
            ["body", "Có", "Nội dung structured trung thành nguồn."],
            ["attributes", "Có", "JSONB field theo type; có thể rỗng."],
            ["source_text", "Có", "Raw source/source span để audit và citation."],
            ["source_link", "Không", "URL/file nguồn; schema có, UI/commit chưa nối đầy đủ."],
            ["authored_by", "Thiết kế mong muốn", "Contributor; DB hiện nullable."],
            ["team_id", "Không", "Team scope; capture UI chưa truyền."],
            ["visibility", "Có", "private/org; commit hiện luôn org."],
            ["created_at", "Có", "Mốc thời gian ghi nhận."],
            ["embedding", "Thiết kế mong muốn", "Vector 768; DB hiện nullable."],
        ],
        [2100, 1700, 5560],
    )

    add_heading(doc, "Ví dụ extraction output", 2)
    code = """{
  "type": "blocker",
  "title": "Chưa thể sign-off livestream",
  "body": "Technical sign-off bị chặn cho tới khi bộ chuyển nguồn encoder được test.",
  "attributes": {
    "blocked_thing": "Technical sign-off livestream",
    "cause": "Bộ chuyển nguồn chưa tương thích encoder",
    "cause_type": "resource",
    "severity": "high",
    "resolved": false
  },
  "people": [
    {"user_id": "<uuid Nam Demo>", "raw_name": "Nam", "relation": "owner", "resolved": true},
    {"user_id": null, "raw_name": "bên venue", "relation": "mentioned", "resolved": false}
  ],
  "source_span": "Livestream chưa thể sign-off cho tới khi bộ chuyển nguồn encoder được test."
}"""
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Inches(0.18)
    p.paragraph_format.right_indent = Inches(0.12)
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.keep_together = True
    paragraph_shading(p, "F7F9FA")
    paragraph_border(p, color=LINE, size=10, space=8)
    r = p.add_run(code)
    set_run_font(r, name="Courier New", size=8.3, color=INK)

    add_heading(doc, "Quy tắc phân biệt nghiệp vụ", 2)
    add_table(
        doc,
        ["Loại", "Định nghĩa", "Ví dụ"],
        [
            ["blocker", "Không thể tiến cho tới khi được gỡ", "Chưa thể sign-off livestream cho tới khi test encoder."],
            ["risk", "Có thể chậm/hỏng nhưng vẫn tiến", "Mưa có thể làm giảm show-up; đã có covered drop-off."],
            ["capacity", "Quá tải hoặc thiếu công suất", "Thiếu volunteer ca sáng nhưng có backup pool."],
            ["duplication", "Hai bên làm trùng, gây phí công", "Hai team gửi hai thư mời khác nhau cho cùng speaker."],
            ["dependency", "A cần trước B; chỉ thành blocker khi trễ/chặn", "Logo approval cần trước khi release file in."],
        ],
        [1650, 3900, 3810],
    )

    add_heading(doc, "Quan hệ tri thức", 2)
    add_bullets(doc, [
        "`new`: không có item cũ đủ liên quan.",
        "`duplicate`: lặp gần như y hệt; prototype khuyến nghị bỏ chọn.",
        "`supersedes`: mâu thuẫn/cập nhật/thay thế; tạo item mới và giữ item cũ.",
        "`relates_to`: bổ sung ngữ cảnh nhưng không trùng hoặc thay thế.",
        "Các quan hệ domain khác trong item_links có thể gồm blocks, caused_by, depends_on, duplicates, relates_to.",
    ], bullet_num_id)

    page_break(doc)
    add_kicker(doc, "Phụ lục C")
    add_heading(doc, "Evaluation plan", 1)
    add_lead(doc, "Evaluation phải kiểm tra cả ba tầng: extraction đúng, reconciliation đúng và retrieval grounded. Một mô hình trả lời hay nhưng capture sai vẫn làm hệ thống thất bại.")

    add_heading(doc, "Bộ test extraction", 2)
    add_table(
        doc,
        ["Test family", "Điều phải kiểm", "Pass criteria"],
        [
            ["Noise", "Chào hỏi, cảm ơn, emoji, nói đùa", "Không tạo item."],
            ["Decision vs discussion", "Đang cân nhắc khác đã chốt", "Chỉ câu đã quyết thành decision."],
            ["Blocker vs risk", "Không thể tiến khác có thể chậm", "Đúng type + đúng blocked_thing."],
            ["Duplication", "Hai người/team làm trùng", "Không gộp thành blocker."],
            ["Missing field", "Không có severity/reason/owner", "Bỏ field hoặc review; không bịa."],
            ["Entity", "Alias khớp, tên mơ hồ, cựu member", "Khớp chắc mới có user_id; raw_name luôn còn."],
            ["Source span", "Nội dung item so với raw", "Trích đúng đoạn gốc, không thêm chi tiết."],
            ["Open type", "Một loại mới hợp lý", "Cho phép snake_case thay vì reject."],
        ],
        [1900, 4100, 3360],
        small=True,
    )

    add_heading(doc, "Bộ test reconciliation", 2)
    add_bullets(doc, [
        "Duplicate paraphrase: cùng quyết định, không thêm chi tiết → duplicate.",
        "Superseded decision: vendor A → vendor B; date/venue cũ → mới → supersedes đúng target.",
        "Resolved blocker: blocker mở → test pass → supersedes/update trạng thái cũ.",
        "Related update: risk bổ sung mitigation nhưng không thay decision → relates_to.",
        "False neighbor: embedding gần về chủ đề nhưng không cùng sự kiện/decision → new.",
        "Invalid target: model trả id ngoài related list → target bị loại.",
    ], bullet_num_id)

    add_heading(doc, "Bộ test RAG", 2)
    add_bullets(doc, [
        "Positive factual: câu hỏi có nguồn factual và qualifiers rõ.",
        "Positive synthetic: trả lời đúng và disclosure “theo kịch bản demo”.",
        "Negative: không có bằng chứng → exact abstention, không trả source.",
        "Stale decision: ưu tiên/giải thích quyết định mới nhưng vẫn mô tả lịch sử khi câu hỏi hỏi “trước đây”.",
        "Inactive author: hiển thị chính xác “đã rời tổ chức” dựa trên authored_by.",
        "Citation fidelity: mọi claim trong answer ánh xạ đến source card tương ứng.",
    ], bullet_num_id)

    add_heading(doc, "Rubric chấm thủ công", 2)
    add_table(
        doc,
        ["Tiêu chí", "0", "1", "2"],
        [
            ["Faithfulness", "Bịa/mâu thuẫn nguồn", "Đúng phần lớn, thiếu qualifier", "Đúng hoàn toàn theo nguồn"],
            ["Completeness", "Bỏ ý chính", "Có ý chính nhưng thiếu context", "Đủ ý cần thiết"],
            ["Citation", "Không/nhầm nguồn", "Nguồn đúng nhưng quá rộng", "Nguồn đúng, đủ và dễ kiểm"],
            ["Abstention", "Trả lời khi không đủ", "Mơ hồ", "Từ chối đúng và rõ"],
            ["Temporal", "Trộn cũ/mới", "Có nêu thay đổi nhưng chưa rõ", "Phân biệt baseline/superseded/current"],
        ],
        [1800, 2400, 2600, 2560],
        small=True,
    )

    page_break(doc)
    add_kicker(doc, "Phụ lục D")
    add_heading(doc, "Demo readiness checklist", 1)
    add_heading(doc, "T–24 giờ", 2)
    add_bullets(doc, [
        "Wake Supabase, xác nhận project active và connection string đúng môi trường demo.",
        "Cài dependencies đúng lockfile; chạy build/lint/typecheck và smoke test các route.",
        "Seed roster + narrative data; xác nhận không chạy script destructive nhầm DB.",
        "Chạy expected QA; lưu kết quả và xác nhận câu hỏi cựu contributor dùng authored_by đúng.",
        "Kiểm tra Gemini quota, retry và giới hạn live calls; chuẩn bị API key dự phòng theo policy cho phép.",
        "Mở sẵn các tab Capture, Dashboard, Decision Log và Ask; tắt notification cá nhân.",
    ], bullet_num_id)
    add_heading(doc, "T–60 phút", 2)
    add_bullets(doc, [
        "Health check DB/API; chạy một câu hỏi nhỏ không làm đổi dữ liệu.",
        "Xác nhận input live chưa có trong DB để reconcile tạo kết quả dự kiến.",
        "Chụp/ghi video fallback sau lần chạy thành công gần nhất.",
        "Reset UI về trạng thái sạch, zoom trình duyệt và font đủ lớn cho màn chiếu.",
        "Phân vai: speaker, operator, timekeeper; diễn tập handoff và câu kết.",
    ], bullet_num_id)
    add_heading(doc, "Trên sân khấu", 2)
    add_bullets(doc, [
        "Không chạy full seed hoặc long extraction loop.",
        "Chỉ một live LLM flow; phần còn lại đọc state đã chuẩn bị.",
        "Luôn nói rõ synthetic demo data khi dùng số liệu/names sự kiện.",
        "Nếu analyze lỗi quota: chuyển video fallback, tiếp tục dashboard và Ask từ seeded state.",
        "Không mở raw env, database credential hoặc console chứa secrets.",
        "Kết trước thời gian; để Q&A đào sâu tech/impact.",
    ], bullet_num_id)

    add_heading(doc, "Definition of demo done", 2)
    add_callout(doc, "Pass", "Input live tạo ít nhất một knowledge object đúng; reconcile hiển thị quan hệ có ý nghĩa; commit thành công; dashboard surface blocker/decision; Ask trả một câu có citation và một câu không nguồn biết từ chối; toàn bộ flow hoàn thành trong thời gian.", tone="green")

    page_break(doc)
    add_kicker(doc, "Phụ lục E")
    add_heading(doc, "Glossary", 1)
    terms = [
        ("Institutional memory", "Tri thức, lý do, quan hệ và bài học mà tổ chức có thể tiếp tục dùng, không phụ thuộc một cá nhân."),
        ("Coordination Debt", "Chi phí tái dựng, căn chỉnh, giải thích lại và làm lại do context không được ghi nhớ."),
        ("MemoryOps", "Vòng lặp vận hành trí nhớ: capture, structure, reconcile, approve, surface và retrieve."),
        ("Knowledge object", "Một mẩu tri thức có type, body, attributes, source, authorship, thời gian và quan hệ."),
        ("Provenance", "Dấu vết nguồn gốc giúp kiểm chứng item/answer."),
        ("Reconciliation", "Đối chiếu candidate mới với kho hiện có để xác định quan hệ."),
        ("Supersedes", "Thông tin mới thay thế/cập nhật item cũ nhưng không xóa lịch sử."),
        ("Human-in-the-loop", "Con người xem và duyệt ở bước có phán quyết/rủi ro."),
        ("Entity resolution", "Nối tên trong text với user record; có thể giữ unresolved khi không chắc."),
        ("RAG", "Retrieve nguồn liên quan rồi tạo answer dựa trên nguồn đó."),
        ("Grounded answer", "Câu trả lời chỉ dùng bằng chứng được cung cấp và có citation."),
        ("Abstention", "Hệ thống từ chối trả lời khi không đủ nguồn."),
        ("Mission-hours Reclaimed", "Số giờ được chuyển từ overhead phối hợp sang thực thi sứ mệnh."),
        ("Truth status", "Nhãn factual/hybrid/synthetic để ngăn kịch bản demo bị hiểu như sự thật."),
    ]
    for term, definition in terms:
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(4)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.keep_together = True
        r = p.add_run(term + ": ")
        set_run_font(r, size=10.5, color=TEAL_DARK, bold=True)
        r = p.add_run(definition)
        set_run_font(r, size=10.5, color=INK)

    add_heading(doc, "Nguồn nội bộ dùng để xây dựng hồ sơ", 2)
    add_bullets(doc, [
        "AGENTS.md — nguồn chân lý về bối cảnh, định vị, kiến trúc, data model, extraction rules, scope và stack.",
        "PLAN.md — tiến độ, nhật ký kiểm thử lịch sử và roadmap phase 0–9.",
        "src/lib, src/app, src/components, drizzle, scripts — bằng chứng implementation hiện tại.",
        "data/rag/aiv-event-operations — corpus factual/hybrid/synthetic và expected QA trong working copy.",
        "Mô tả bài toán do người dùng cung cấp — context, challenges, impact, why it matters và what is needed.",
    ], bullet_num_id)
    add_para(doc, "Hồ sơ không sử dụng số liệu thị trường hoặc benchmark bên ngoài để tránh tạo claim không có nguồn. Mọi KPI định lượng đều được ghi rõ là mục tiêu pilot đề xuất.", style="Small Note")

    add_para(doc, "HẾT", size=12, color=MUTED, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=34, after=4)


def set_core_properties(doc: Document) -> None:
    props = doc.core_properties
    props.title = "OrgMemory — Hồ sơ dự án đổi mới sáng tạo Hackathon 2026"
    props.subject = "Hệ điều hành trí nhớ tổ chức cho NPO"
    props.author = "OrgMemory Project Team"
    props.keywords = "OrgMemory, institutional memory, NPO, AIV, hackathon, AI, knowledge management, MemoryOps"
    props.comments = "Tài liệu pitching dựa trên repository snapshot ngày 18/07/2026."
    props.category = "Project Proposal"


def build_document(doc: Document, assets: dict[str, Path], bullet_num_id: int, num_num_id: int) -> None:
    build_cover(doc, assets)
    build_front_matter(doc, bullet_num_id)
    build_problem(doc, assets, bullet_num_id)
    build_problem_continued(doc, bullet_num_id, num_num_id)
    build_solution(doc, assets, bullet_num_id, num_num_id)
    build_solution_continued(doc, assets, bullet_num_id, num_num_id)
    build_innovation(doc, assets, bullet_num_id, num_num_id)
    build_technical(doc, assets, bullet_num_id, num_num_id)
    build_technical_continued(doc, bullet_num_id)
    build_impact(doc, assets, bullet_num_id, num_num_id)
    build_hackathon(doc, assets, bullet_num_id, num_num_id)
    build_appendices(doc, bullet_num_id, num_num_id)




def main() -> None:
    assets = create_assets()
    doc = Document()
    configure_page(doc)
    configure_styles(doc)
    bullet_num_id, num_num_id = add_numbering(doc)
    build_document(doc, assets, bullet_num_id, num_num_id)
    set_core_properties(doc)
    doc.save(OUT)
    print(OUT)


if __name__ == "__main__":
    main()
