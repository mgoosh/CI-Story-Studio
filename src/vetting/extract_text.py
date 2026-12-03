"""Visible text of delivery files the build did not make, for Gate B/C vetting.

Usage: python extract_text.py <file> [<file> ...]
Prints JSON: {"<file>": {"texts": [{"where": "...", "text": "..."}], "error": "..." (optional)}}

Covers pptx (shapes, groups, tables, notes, alt text), docx (body, tables, headers, footers), xlsx (cell values), pdf,
html, eml and plain text. Encrypted (sensitivity-labelled) Office files and unknown types come back with an error, so
the caller can say they were not checked.
"""
import email
import html.parser
import json
import re
import sys
from email import policy
from pathlib import Path

OLE = b'\xd0\xcf\x11\xe0'


def clean(s):
    return re.sub(r'[ \t\u00a0]+', ' ', s or '').strip()


def pptx_texts(path):
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE
    out = []
    prs = Presentation(path)

    def walk(shapes, where):
        for sh in shapes:
            name = f'{where}/{sh.name}'
            descr = sh._element.xpath('./*[1]/p:cNvPr/@descr') if hasattr(sh, '_element') else []
            for d in descr:
                if clean(d):
                    out.append({'where': f'{name} (alt text)', 'text': clean(d)})
            if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
                walk(sh.shapes, name)
                continue
            if sh.has_text_frame:
                for i, p in enumerate(sh.text_frame.paragraphs):
                    t = clean(''.join(r.text for r in p.runs) or p.text)
                    if t:
                        out.append({'where': f'{name} p{i + 1}', 'text': t})
            if getattr(sh, 'has_table', False) and sh.has_table:
                for r, row in enumerate(sh.table.rows):
                    for c, cell in enumerate(row.cells):
                        t = clean(cell.text)
                        if t:
                            out.append({'where': f'{name} r{r + 1}c{c + 1}', 'text': t})

    for n, slide in enumerate(prs.slides, 1):
        walk(slide.shapes, f'slide {n}')
        if slide.has_notes_slide:
            t = clean(slide.notes_slide.notes_text_frame.text if slide.notes_slide.notes_text_frame else '')
            if t:
                out.append({'where': f'slide {n} notes', 'text': t})
    return out


def docx_texts(path):
    import docx
    d = docx.Document(path)
    out = [{'where': f'paragraph {i + 1}', 'text': clean(p.text)} for i, p in enumerate(d.paragraphs) if clean(p.text)]
    for t, table in enumerate(d.tables, 1):
        for r, row in enumerate(table.rows, 1):
            for c, cell in enumerate(row.cells, 1):
                if clean(cell.text):
                    out.append({'where': f'table {t} r{r}c{c}', 'text': clean(cell.text)})
    for s, sec in enumerate(d.sections, 1):
        for part, label in ((sec.header, 'header'), (sec.footer, 'footer')):
            for p in part.paragraphs:
                if clean(p.text):
                    out.append({'where': f'section {s} {label}', 'text': clean(p.text)})
    return out


def xlsx_texts(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = []
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                if cell.value is not None and clean(str(cell.value)):
                    out.append({'where': f'{ws.title}!{cell.coordinate}', 'text': clean(str(cell.value))})
    return out


def pdf_texts(path):
    import fitz
    out = []
    with fitz.open(path) as doc:
        for n, page in enumerate(doc, 1):
            for b, block in enumerate(page.get_text('blocks'), 1):
                t = clean(block[4].replace('\n', ' '))
                if t:
                    out.append({'where': f'page {n} block {b}', 'text': t})
    return out


class _Text(html.parser.HTMLParser):
    SKIP = {'script', 'style', 'head', 'title'}

    def __init__(self):
        super().__init__()
        self.parts, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        for k, v in attrs:
            if k == 'alt' and v and clean(v):
                self.parts.append(('alt text', clean(v)))

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip and clean(data):
            self.parts.append(('text', clean(data)))


def html_texts(markup, prefix='html'):
    p = _Text()
    p.feed(markup)
    return [{'where': f'{prefix} {kind} {i + 1}', 'text': t} for i, (kind, t) in enumerate(p.parts)]


def eml_texts(path):
    msg = email.message_from_bytes(Path(path).read_bytes(), policy=policy.default)
    out = [{'where': 'subject', 'text': clean(msg['subject'] or '')}] if clean(msg['subject'] or '') else []
    for part in msg.walk():
        ctype = part.get_content_type()
        if part.get_filename():
            out.append({'where': 'attachment name', 'text': clean(part.get_filename())})
            continue
        if ctype == 'text/html':
            out += html_texts(part.get_content(), 'body')
        elif ctype == 'text/plain' and not any(p.get_content_type() == 'text/html' for p in msg.walk()):
            out += [{'where': f'body line {i + 1}', 'text': clean(l)} for i, l in enumerate(part.get_content().splitlines()) if clean(l)]
    return out


def plain_texts(path):
    lines = Path(path).read_text(encoding='utf-8', errors='replace').splitlines()
    return [{'where': f'line {i + 1}', 'text': clean(l)} for i, l in enumerate(lines) if clean(l) and not re.fullmatch(r'[\d:.,\-> ]+|WEBVTT', clean(l))]


READERS = {'.pptx': pptx_texts, '.docx': docx_texts, '.xlsx': xlsx_texts, '.pdf': pdf_texts, '.eml': eml_texts,
           '.html': lambda p: html_texts(Path(p).read_text(encoding='utf-8', errors='replace')), '.htm': lambda p: html_texts(Path(p).read_text(encoding='utf-8', errors='replace')),
           '.txt': plain_texts, '.md': plain_texts, '.csv': plain_texts, '.srt': plain_texts, '.vtt': plain_texts}


def extract(path):
    ext = Path(path).suffix.lower()
    if ext not in READERS:
        return {'texts': [], 'error': f'{ext or "no extension"} files are not text-checked'}
    if ext in ('.pptx', '.docx', '.xlsx') and Path(path).read_bytes()[:4] == OLE:
        return {'texts': [], 'error': 'encrypted by a sensitivity label, so its text could not be read'}
    try:
        return {'texts': READERS[ext](path)}
    except Exception as e:  # unreadable file: report, do not crash the vetting run
        return {'texts': [], 'error': f'could not read: {type(e).__name__}: {str(e)[:160]}'}


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    print(json.dumps({f: extract(f) for f in sys.argv[1:]}, ensure_ascii=False))
