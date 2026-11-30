"""Write speaker notes into a deck: add_notes.py <deck.pptx> <notes.json> (a JSON list, one string per slide, in order).

Decks cloned from some templates carry a notes master without a body placeholder, so python-pptx returns no notes text
frame; a body placeholder with explicit geometry is added to the notes page in that case.
"""
import json
import sys

from lxml import etree
from pptx import Presentation
from pptx.oxml.ns import qn

BODY = (
    '<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
    '<p:nvSpPr><p:cNvPr id="{id}" name="Notes Placeholder {id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>'
    '<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>'
    '<p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm>'
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'
    '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>'
)


def notes_frame(slide):
    ns = slide.notes_slide
    tf = ns.notes_text_frame
    if tf is None:
        tree = ns.shapes._spTree
        ids = [int(e.get("id")) for e in tree.iter(qn("p:cNvPr")) if e.get("id", "").isdigit()]
        tree.append(etree.fromstring(BODY.format(id=max(ids + [1]) + 1)))
        tf = ns.notes_text_frame
    return tf


deck, notes_file = sys.argv[1], sys.argv[2]
with open(notes_file, encoding="utf-8") as fh:
    notes = json.load(fh)
prs = Presentation(deck)
if len(notes) != len(prs.slides):
    sys.exit(f"notes for {len(notes)} slide(s), deck has {len(prs.slides)}")
for slide, text in zip(prs.slides, notes):
    if text:
        notes_frame(slide).text = text
prs.save(deck)
check = Presentation(deck)
written = sum(1 for s, t in zip(check.slides, notes) if t and s.has_notes_slide and s.notes_slide.notes_text_frame is not None and s.notes_slide.notes_text_frame.text == t)
print(f"notes on {written} of {sum(1 for t in notes if t)} slide(s)")
