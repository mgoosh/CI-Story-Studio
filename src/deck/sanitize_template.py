"""Replace a template slide's real content with generic placeholders before it is committed to Git.

Usage: sanitize_template.py <template.pptx> <placeholders.json>
placeholders.json maps shape ids (cNvPr id) to a list of paragraph texts, plus an optional "__pictures__" list of shape
ids whose images are swapped for a neutral grey placeholder. Formatting is kept: each paragraph's first run gets the
new text and its other runs are emptied.
"""
import io
import json
import posixpath
import sys
import zipfile

from lxml import etree
from PIL import Image

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"


def placeholder_image(width, height, fmt):
    w = max(64, min(1600, width))
    h = max(32, int(w * height / max(1, width)))
    im = Image.new("RGB", (w, h), (232, 230, 223))
    buf = io.BytesIO()
    im.save(buf, fmt)
    return buf.getvalue()


def main(path, mapping_file):
    with open(mapping_file, encoding="utf-8") as fh:
        mapping = json.load(fh)
    pictures = set(str(x) for x in mapping.pop("__pictures__", []))
    with zipfile.ZipFile(path) as z:
        items = [(i, z.read(i.filename)) for i in z.infolist()]
    files = {i.filename: d for i, d in items}
    slide_name = next(n for n in files if n.startswith("ppt/slides/slide") and n.endswith(".xml"))
    rels_name = posixpath.join(posixpath.dirname(slide_name), "_rels", posixpath.basename(slide_name) + ".rels")
    root = etree.fromstring(files[slide_name])
    rels = etree.fromstring(files[rels_name])
    rel_target = {r.get("Id"): posixpath.normpath(posixpath.join("ppt/slides", r.get("Target"))) for r in rels.iter(REL)}
    replaced_media = {}
    for cnv in root.iter(f"{{{NS['p']}}}cNvPr"):
        sid = cnv.get("id")
        shape = cnv.getparent().getparent()
        if sid in mapping:
            paras = shape.findall(".//p:txBody/a:p", NS) or shape.findall(".//a:txBody/a:p", NS)
            texts = mapping[sid]
            for i, p in enumerate(paras):
                runs = p.findall("a:r", NS)
                if not runs:
                    continue
                runs[0].find("a:t", NS).text = texts[i] if i < len(texts) else ""
                for r in runs[1:]:
                    r.find("a:t", NS).text = ""
        if sid in pictures:
            cnv.set("descr", "Placeholder image for the challenge visual")
            if cnv.get("title"):
                cnv.set("title", "")
            blip = shape.find(".//a:blip", NS)
            if blip is not None:
                target = rel_target.get(blip.get(f"{{{NS['r']}}}embed"))
                fmt = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG"}.get(posixpath.splitext(target or "")[1].lower())
                if target and target in files and fmt:
                    with Image.open(io.BytesIO(files[target])) as im:
                        size = im.size
                    replaced_media[target] = placeholder_image(*size, fmt)
                elif target:
                    print(f"warning: picture {sid} uses {target}, which is not PNG or JPEG; left unchanged")
    files[slide_name] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    for target, data in replaced_media.items():
        files[target] = data
    tmp = path + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for info, _ in items:
            z.writestr(info, files[info.filename])
    import os
    os.replace(tmp, path)
    print(f"sanitized {len(mapping)} text shape(s), {len(replaced_media)} picture(s)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
