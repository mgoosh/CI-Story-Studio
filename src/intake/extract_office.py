"""Extract text from unencrypted Office files: extract_office.py <out_dir> <file> [<file> ...].

Writes <out_dir>/<name>.txt per file: decks as "## Slide N" blocks (text frames, grouped shapes, tables, speaker notes),
documents as paragraphs prefixed by style name plus tables. Prints one JSON line per file: {"file", "out", "status"}.
Encrypted (MIP-labeled) files report status "encrypted" so the caller can fall back to Office COM.
"""
import json
import os
import shutil
import sys
import tempfile


def shape_texts(shapes):
    out = []
    for s in shapes:
        if s.shape_type == 6:
            out.extend(shape_texts(s.shapes))
        elif getattr(s, "has_table", False) and s.has_table:
            for r in s.table.rows:
                out.append("[row] " + " | ".join(c.text.strip() for c in r.cells))
        elif s.has_text_frame and s.text_frame.text.strip():
            out.append(s.text_frame.text.strip())
    return out


def pptx_text(path):
    from pptx import Presentation
    prs = Presentation(path)
    lines = []
    for i, slide in enumerate(prs.slides, 1):
        lines.append(f"\n## Slide {i}")
        lines.extend(shape_texts(slide.shapes))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append("[notes] " + " ".join(notes.split()))
    return "\n".join(lines)


def docx_text(path):
    import docx
    d = docx.Document(path)
    lines = [f"({p.style.name}) {p.text.strip()}" for p in d.paragraphs if p.text.strip()]
    for t in d.tables:
        lines.append("[table]")
        for r in t.rows:
            lines.append("[row] " + " | ".join(c.text.strip() for c in r.cells))
    return "\n".join(lines)


def main(out_dir, files):
    os.makedirs(out_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="cz-intake-")
    for f in files:
        name = os.path.splitext(os.path.basename(f))[0]
        out = os.path.join(out_dir, name + ".txt")
        local = os.path.join(tmp, os.path.basename(f))
        try:
            shutil.copy2(f, local)
            with open(local, "rb") as fh:
                magic = fh.read(4)
            if magic == b"\xd0\xcf\x11\xe0":
                print(json.dumps({"file": f, "out": None, "status": "encrypted"}))
                continue
            ext = os.path.splitext(f)[1].lower()
            text = pptx_text(local) if ext == ".pptx" else docx_text(local)
            with open(out, "w", encoding="utf-8") as fh:
                fh.write(f"# Source: {f}\n{text}\n")
            print(json.dumps({"file": f, "out": out, "status": "ok", "chars": len(text)}))
        except Exception as e:
            print(json.dumps({"file": f, "out": None, "status": f"error: {type(e).__name__}: {e}"}))
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
