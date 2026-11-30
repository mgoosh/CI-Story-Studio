"""Print theme colors/fonts and selected shape XML from a deck (brand extraction helper)."""
import shutil, sys, tempfile, os
from pptx import Presentation
from lxml import etree

NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main", "p": "http://schemas.openxmlformats.org/presentationml/2006/main"}
src = sys.argv[1]
names = sys.argv[2].split("|") if len(sys.argv) > 2 else []
tmp = tempfile.mkdtemp()
local = os.path.join(tmp, os.path.basename(src))
shutil.copy2(src, local)
prs = Presentation(local)
for rel in prs.slide_masters[0].part.rels.values():
    if rel.reltype.endswith("/theme"):
        root = etree.fromstring(rel.target_part.blob)
        cs = root.find(".//a:clrScheme", NS)
        print("THEME", cs.get("name"), ", ".join(f"{etree.QName(e).localname}={e[0].get('val') or e[0].get('lastClr')}" for e in cs))
        fs = root.find(".//a:fontScheme", NS)
        print("FONTS major", fs.find("a:majorFont/a:latin", NS).get("typeface"), "minor", fs.find("a:minorFont/a:latin", NS).get("typeface"))
for i, slide in enumerate(prs.slides, 1):
    def visit(shapes):
        for s in shapes:
            if s.name in names:
                xml = etree.tostring(s._element, pretty_print=True).decode()
                print(f"--- slide {i} {s.name} ---")
                print(xml[:3500])
            if s.shape_type == 6:
                visit(s.shapes)
    visit(slide.shapes)
shutil.rmtree(tmp, ignore_errors=True)
