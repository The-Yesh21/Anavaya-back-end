r"""
Compile SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.md into publication-ready
PDF (ReportLab) and DOCX (python-docx) deliverables.

Outputs:
  - F:\major_project\SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.pdf
  - F:\major_project\SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.docx
  - <artifact_dir>\SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.pdf
  - <artifact_dir>\SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.docx

Usage (from repo root F:\\major_project):
  python case_priority_system/scripts/compile_journal_revision_package.py
"""

from __future__ import annotations

import html
import os
import re
import shutil

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

SRC_MD = "SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.md"
OUT_PDF = "SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.pdf"
OUT_DOCX = "SCOPUS_WOS_JOURNAL_REVISION_PACKAGE.docx"
ARTIFACT_DIR = r"C:\Users\Yeshwanth\.gemini\antigravity-cli\brain\fee4464e-747c-4266-a02c-0c9ce5a061a9"

NAVY = colors.HexColor("#0F172A")
SLATE = colors.HexColor("#1E293B")
MUTED = colors.HexColor("#475569")
LIGHT_SLATE = colors.HexColor("#64748B")
GOLD_ACCENT = colors.HexColor("#B45309")
BORDER = colors.HexColor("#CBD5E1")
LIGHT_BG = colors.HexColor("#F8FAFC")
CALLOUT_AMBER = colors.HexColor("#FFFBEB")
CALLOUT_BLUE = colors.HexColor("#EFF6FF")
BLUE_ACCENT = colors.HexColor("#1D4ED8")
CODE_BG = colors.HexColor("#0F172A")
CODE_FG = colors.HexColor("#F8FAFC")
WHITE = colors.HexColor("#FFFFFF")


def clean_math_and_symbols(text: str, for_reportlab: bool = False) -> str:
    """Normalizes LaTeX math tokens & markdown symbols cleanly for PDF/DOCX text."""
    out = text
    out = re.sub(r"\\text\{([^}]*)\}", r"\1", out)
    out = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", out)
    replacements = [
        (r"\\rightarrow", "→"),
        (r"\\times", "×"),
        (r"\\chi\^2", "χ²"),
        (r"\\kappa", "κ"),
        (r"\\ge", "≥"),
        (r"\\le", "≤"),
        (r"\\pm", "±"),
        (r"\\cdot", "·"),
        (r"10\^\{-36\}", "@SUP_10_-36@" if for_reportlab else "10^-36"),
        (r"10\^\{-6\}", "@SUP_10_-6@" if for_reportlab else "10^-6"),
    ]
    for pat, rep in replacements:
        out = re.sub(pat, rep, out)
    out = re.sub(r"\$([^$]+)\$", r"\1", out)
    return out


def md_inline_to_reportlab(text: str) -> str:
    """Protects inline code spans before bold/italic conversion so `*` inside backticks is safe."""
    s = clean_math_and_symbols(text, for_reportlab=True)
    code_spans: list[str] = []

    def _stash_code(m: re.Match) -> str:
        idx = len(code_spans)
        code_spans.append(m.group(1))
        return f"@@CODE{idx}@@"

    s = re.sub(r"`([^`]+)`", _stash_code, s)
    s = html.escape(s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"(?<!\w)\*(.+?)\*(?!\w)", r"<i>\1</i>", s)
    s = s.replace("@SUP_10_-36@", "10<super>-36</super>").replace("@SUP_10_-6@", "10<super>-6</super>")
    for idx, raw_code in enumerate(code_spans):
        s = s.replace(
            f"@@CODE{idx}@@",
            f'<font name="Courier" size="8.0">{html.escape(raw_code)}</font>',
        )
    return s


def strip_md_markers(text: str) -> str:
    s = clean_math_and_symbols(text, for_reportlab=False)
    s = s.replace("`", "")
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"(?<!\w)\*(.+?)\*(?!\w)", r"\1", s)
    return s


def parse_markdown_blocks(md_text: str) -> list[dict]:
    """Parses the Markdown revision document into structured layout blocks."""
    lines = md_text.splitlines()
    blocks: list[dict] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        if stripped == "---":
            blocks.append({"type": "hr"})
            i += 1
            continue

        # Fenced code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            i += 1
            code_lines = []
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            blocks.append({"type": "code", "lang": lang, "text": "\n".join(code_lines)})
            continue

        # Blockquote / Alert
        if stripped.startswith(">"):
            q_lines = []
            while i < n and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            raw_q = "\n".join(q_lines)
            alert_kind = "NOTE"
            m = re.match(r"^\[!(IMPORTANT|NOTE|TIP|WARNING)\]\s*(.*)$", raw_q, flags=re.DOTALL)
            if m:
                alert_kind = m.group(1)
                raw_q = m.group(2).strip()
            blocks.append({"type": "callout", "kind": alert_kind, "text": re.sub(r"\s+", " ", raw_q)})
            continue

        # Pipe Table
        if stripped.startswith("|") and i + 1 < n and re.match(r"^\|[\s:\-\|]+\|$", lines[i + 1].strip()):
            t_lines = []
            while i < n and lines[i].strip().startswith("|"):
                t_lines.append(lines[i].strip())
                i += 1
            rows = []
            for r_idx, row_str in enumerate(t_lines):
                if r_idx == 1:
                    continue  # separator line
                cells = [c.strip() for c in row_str.strip("|").split("|")]
                rows.append(cells)
            if rows:
                blocks.append({"type": "table", "rows": rows})
            continue

        # Headings
        hm = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if hm:
            blocks.append({"type": "heading", "level": len(hm.group(1)), "text": hm.group(2).strip()})
            i += 1
            continue

        # List items (* or 1.)
        bm = re.match(r"^(?:[-*]|\d+\.)\s+(.*)$", stripped)
        if bm:
            is_sub = line.startswith("  ") or line.startswith("\t")
            prefix = "• "
            num_m = re.match(r"^(\d+\.)\s+(.*)$", stripped)
            if num_m:
                prefix = f"{num_m.group(1)} "
                item_text = num_m.group(2)
            else:
                item_text = bm.group(1)
            blocks.append({"type": "bullet", "prefix": prefix, "sub": is_sub, "text": item_text})
            i += 1
            continue

        # Regular paragraph
        p_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt == "---"
                or nxt.startswith("#")
                or nxt.startswith(">")
                or nxt.startswith("```")
                or nxt.startswith("|")
                or re.match(r"^(?:[-*]|\d+\.)\s+", nxt)
            ):
                break
            p_lines.append(nxt)
            i += 1
        blocks.append({"type": "paragraph", "text": " ".join(p_lines)})

    return blocks


class RevisionCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_states = []

    def showPage(self):
        self._saved_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved_states)
        for st in self._saved_states:
            self.__dict__.update(st)
            self._draw_chrome(total)
            canvas.Canvas.showPage(self)
        canvas.Canvas.save(self)

    def _draw_chrome(self, total: int):
        self.saveState()
        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(LIGHT_SLATE)
        self.drawString(42, 756, "ANAVAYA — Scopus / Web of Science Journal Revision & Reproducibility Package")
        self.drawRightString(570, 756, "Empirical Revision Dossier (v2.0)")
        self.setStrokeColor(BORDER)
        self.setLineWidth(0.5)
        self.line(42, 749, 570, 749)

        self.line(42, 42, 570, 42)
        self.setFont("Helvetica", 7.5)
        self.drawString(42, 31, "Deterministic Policy Triage & Courtroom Verification | Repository Root: F:\\major_project")
        self.drawRightString(570, 31, f"Page {self._pageNumber} of {total}")
        self.restoreState()


def compile_pdf(blocks: list[dict], out_path: str) -> None:
    doc = SimpleDocTemplate(
        out_path,
        pagesize=letter,
        leftMargin=42,
        rightMargin=42,
        topMargin=54,
        bottomMargin=52,
    )
    base = getSampleStyleSheet()
    title_st = ParagraphStyle("RevTitle", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=17, leading=21, textColor=NAVY, spaceAfter=8)
    h2_st = ParagraphStyle("RevH2", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=SLATE, spaceBefore=10, spaceAfter=5, keepWithNext=True)
    h3_st = ParagraphStyle("RevH3", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=10.5, leading=14, textColor=GOLD_ACCENT, spaceBefore=8, spaceAfter=3, keepWithNext=True)
    h4_st = ParagraphStyle("RevH4", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=9.5, leading=13, textColor=MUTED, spaceBefore=6, spaceAfter=2, keepWithNext=True)
    body_st = ParagraphStyle("RevBody", parent=base["Normal"], fontName="Helvetica", fontSize=8.8, leading=12.2, textColor=NAVY, spaceAfter=5)
    bullet_st = ParagraphStyle("RevBullet", parent=body_st, leftIndent=14, firstLineIndent=-8, spaceAfter=2.5)
    sub_bullet_st = ParagraphStyle("RevSubBullet", parent=body_st, leftIndent=26, firstLineIndent=-8, spaceAfter=2)
    cell_hdr_st = ParagraphStyle("RevTHdr", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=7.4, leading=9.5, textColor=WHITE)
    cell_st = ParagraphStyle("RevTCell", parent=base["Normal"], fontName="Helvetica", fontSize=7.2, leading=9.4, textColor=NAVY)
    callout_st = ParagraphStyle("RevCallout", parent=base["Normal"], fontName="Helvetica", fontSize=8.3, leading=11.5, textColor=NAVY)
    code_st = ParagraphStyle("RevCode", parent=base["Normal"], fontName="Courier", fontSize=7.2, leading=10.0, textColor=CODE_FG)

    story = []
    avail_w = 528.0

    for blk in blocks:
        btype = blk["type"]
        if btype == "hr":
            story.append(Spacer(1, 3))
            story.append(HRFlowable(width="100%", thickness=0.6, color=BORDER, spaceAfter=6))
        elif btype == "heading":
            lvl = blk["level"]
            txt = md_inline_to_reportlab(blk["text"])
            st = {1: title_st, 2: h2_st, 3: h3_st, 4: h4_st}.get(lvl, h4_st)
            story.append(Paragraph(txt, st))
        elif btype == "paragraph":
            story.append(Paragraph(md_inline_to_reportlab(blk["text"]), body_st))
        elif btype == "bullet":
            st = sub_bullet_st if blk["sub"] else bullet_st
            story.append(Paragraph(f"<b>{html.escape(blk['prefix'])}</b>{md_inline_to_reportlab(blk['text'])}", st))
        elif btype == "callout":
            kind = blk["kind"]
            accent = GOLD_ACCENT if kind == "IMPORTANT" else BLUE_ACCENT
            bg = CALLOUT_AMBER if kind == "IMPORTANT" else CALLOUT_BLUE
            p = Paragraph(md_inline_to_reportlab(blk["text"]), callout_st)
            tbl = Table([[p]], colWidths=[avail_w])
            tbl.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), bg),
                ("BOX", (0, 0), (-1, -1), 0.5, accent),
                ("LINEBEFORE", (0, 0), (0, -1), 3.0, accent),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]))
            story.append(tbl)
            story.append(Spacer(1, 6))
        elif btype == "code":
            safe_c = html.escape(blk["text"]).replace("\n", "<br/>").replace(" ", "&nbsp;")
            tbl = Table([[Paragraph(safe_c, code_st)]], colWidths=[avail_w])
            tbl.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), CODE_BG),
                ("BOX", (0, 0), (-1, -1), 0.7, SLATE),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
            ]))
            story.append(tbl)
            story.append(Spacer(1, 6))
        elif btype == "table":
            rows = blk["rows"]
            ncols = max(len(r) for r in rows)
            norm_rows = []
            for r_idx, r in enumerate(rows):
                padded = r + [""] * (ncols - len(r))
                st = cell_hdr_st if r_idx == 0 else cell_st
                norm_rows.append([Paragraph(md_inline_to_reportlab(c), st) for c in padded])

            # Weight columns cleanly so narrow numeric columns never wrap digits
            col_scores = []
            for c_idx in range(ncols):
                hdr_w = len(strip_md_markers(rows[0][c_idx])) if c_idx < len(rows[0]) else 8
                lengths = [len(strip_md_markers(rows[r_idx][c_idx])) for r_idx in range(len(rows)) if c_idx < len(rows[r_idx])]
                avg_len = sum(lengths) / max(1, len(lengths))
                col_scores.append(max(24, hdr_w + 6, min(72, int(avg_len + 0.30 * max(lengths or [12])))))
            total_score = sum(col_scores) or ncols
            col_widths = [avail_w * (s / total_score) for s in col_scores]

            tbl = Table(norm_rows, colWidths=col_widths, repeatRows=1)
            tbl.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), SLATE),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [WHITE, LIGHT_BG]),
                ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]))
            story.append(tbl)
            story.append(Spacer(1, 7))

    doc.build(story, canvasmaker=RevisionCanvas)


def _set_cell_bg(cell, hex_color: str) -> None:
    shading = OxmlElement("w:shd")
    shading.set(qn("w:val"), "clear")
    shading.set(qn("w:color"), "auto")
    shading.set(qn("w:fill"), hex_color)
    cell._tc.get_or_add_tcPr().append(shading)


def _set_cell_margins(cell, top=60, bottom=60, left=80, right=80) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in [("top", top), ("bottom", bottom), ("left", left), ("right", right)]:
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def _add_formatted_runs(p, raw_md: str, base_size: float = 9.5, base_color=RGBColor(15, 23, 42)) -> None:
    """Protects inline code spans before bold/italic splitting so `*` inside backticks works in DOCX."""
    text = clean_math_and_symbols(raw_md, for_reportlab=False)
    code_spans: list[str] = []

    def _stash(m: re.Match) -> str:
        idx = len(code_spans)
        code_spans.append(m.group(1))
        return f"@@CODE{idx}@@"

    stashed = re.sub(r"`([^`]+)`", _stash, text)
    for bold_seg in re.split(r"(\*\*.*?\*\*)", stashed):
        if not bold_seg:
            continue
        is_bold = bold_seg.startswith("**") and bold_seg.endswith("**")
        inner_b = bold_seg[2:-2] if is_bold else bold_seg
        for it_seg in re.split(r"((?<!\w)\*.*?\*(?!\w))", inner_b):
            if not it_seg:
                continue
            is_ital = it_seg.startswith("*") and it_seg.endswith("*") and len(it_seg) >= 2
            inner_i = it_seg[1:-1] if is_ital else it_seg
            for seg in re.split(r"(@@CODE\d+@@)", inner_i):
                if not seg:
                    continue
                if seg.startswith("@@CODE") and seg.endswith("@@"):
                    c_idx = int(seg[6:-2])
                    r = p.add_run(code_spans[c_idx])
                    r.font.name = "Consolas"
                    r.font.size = Pt(max(7.5, base_size - 0.8))
                else:
                    r = p.add_run(seg)
                    r.font.size = Pt(base_size)
                r.bold = is_bold
                r.italic = is_ital
                r.font.color.rgb = base_color


def compile_docx(blocks: list[dict], out_path: str) -> None:
    doc = Document()
    for sec in doc.sections:
        sec.top_margin = Inches(0.65)
        sec.bottom_margin = Inches(0.65)
        sec.left_margin = Inches(0.65)
        sec.right_margin = Inches(0.65)
        hdr = sec.header.paragraphs[0]
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hr = hdr.add_run("ANAVAYA — Scopus / WoS Journal Revision & Reproducibility Package")
        hr.font.size = Pt(8)
        hr.font.color.rgb = RGBColor(100, 116, 139)

    for blk in blocks:
        btype = blk["type"]
        if btype == "hr":
            continue
        elif btype == "heading":
            lvl = blk["level"]
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(10 if lvl <= 2 else 6)
            p.paragraph_format.space_after = Pt(4)
            run = p.add_run(strip_md_markers(blk["text"]))
            run.bold = True
            if lvl == 1:
                run.font.size = Pt(18)
                run.font.color.rgb = RGBColor(15, 23, 42)
            elif lvl == 2:
                run.font.size = Pt(13)
                run.font.color.rgb = RGBColor(30, 41, 59)
            elif lvl == 3:
                run.font.size = Pt(11)
                run.font.color.rgb = RGBColor(180, 83, 9)
            else:
                run.font.size = Pt(10)
                run.font.color.rgb = RGBColor(71, 85, 105)
        elif btype == "paragraph":
            p = doc.add_paragraph()
            p.paragraph_format.space_after = Pt(5)
            _add_formatted_runs(p, blk["text"], base_size=9.5)
        elif btype == "bullet":
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.38 if blk["sub"] else 0.22)
            p.paragraph_format.space_after = Pt(2.5)
            r_pre = p.add_run(blk["prefix"])
            r_pre.bold = True
            r_pre.font.size = Pt(9.2)
            _add_formatted_runs(p, blk["text"], base_size=9.2)
        elif btype == "callout":
            tbl = doc.add_table(rows=1, cols=1)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            c = tbl.cell(0, 0)
            _set_cell_bg(c, "FFFBEB" if blk["kind"] == "IMPORTANT" else "EFF6FF")
            _set_cell_margins(c, top=80, bottom=80, left=140, right=100)
            p = c.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            _add_formatted_runs(p, blk["text"], base_size=9.0)
            doc.add_paragraph().paragraph_format.space_after = Pt(3)
        elif btype == "code":
            tbl = doc.add_table(rows=1, cols=1)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            c = tbl.cell(0, 0)
            _set_cell_bg(c, "0F172A")
            _set_cell_margins(c, top=80, bottom=80, left=120, right=120)
            p = c.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(blk["text"])
            r.font.name = "Consolas"
            r.font.size = Pt(8.0)
            r.font.color.rgb = RGBColor(248, 250, 252)
            doc.add_paragraph().paragraph_format.space_after = Pt(3)
        elif btype == "table":
            rows = blk["rows"]
            ncols = max(len(r) for r in rows)
            tbl = doc.add_table(rows=len(rows), cols=ncols)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            for r_idx, r in enumerate(rows):
                for c_idx in range(ncols):
                    cell = tbl.cell(r_idx, c_idx)
                    val = r[c_idx] if c_idx < len(r) else ""
                    p = cell.paragraphs[0]
                    p.paragraph_format.space_after = Pt(0)
                    if r_idx == 0:
                        _set_cell_bg(cell, "1E293B")
                        _add_formatted_runs(p, val, base_size=8.0, base_color=RGBColor(255, 255, 255))
                        for run in p.runs:
                            run.bold = True
                    else:
                        _set_cell_bg(cell, "FFFFFF" if r_idx % 2 == 1 else "F8FAFC")
                        _add_formatted_runs(p, val, base_size=7.8)
                    _set_cell_margins(cell, top=55, bottom=55, left=75, right=75)
            doc.add_paragraph().paragraph_format.space_after = Pt(4)

    doc.save(out_path)


def main():
    with open(SRC_MD, encoding="utf-8") as f:
        md_text = f.read()
    blocks = parse_markdown_blocks(md_text)

    compile_pdf(blocks, OUT_PDF)
    compile_docx(blocks, OUT_DOCX)
    print(f"Compiled PDF -> {OUT_PDF} ({os.path.getsize(OUT_PDF):,} bytes)")
    print(f"Compiled DOCX -> {OUT_DOCX} ({os.path.getsize(OUT_DOCX):,} bytes)")

    if os.path.isdir(ARTIFACT_DIR):
        shutil.copy2(OUT_PDF, os.path.join(ARTIFACT_DIR, OUT_PDF))
        shutil.copy2(OUT_DOCX, os.path.join(ARTIFACT_DIR, OUT_DOCX))
        print(f"Copied PDF & DOCX exports into artifact directory: {ARTIFACT_DIR}")


if __name__ == "__main__":
    main()
