"""Dump exact geometry, fills, fonts and media from CI reference decks (brand extraction helper)."""
import json, os, shutil, sys, tempfile, zipfile
from pptx import Presentation
from pptx.util import Emu
from lxml import etree

NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main",
      "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def inch(v):
    return round(Emu(v).inches, 3) if v is not None else None


def fill_desc(el):
    if el is None:
        return None
    sp = el.find("p:spPr", NS)
    if sp is None:
        return None
    out = {}
    solid = sp.find("a:solidFill", NS)
    if solid is not None:
        out["solid"] = color_desc(solid)
    grad = sp.find("a:gradFill", NS)
    if grad is not None:
        stops = []
        for gs in grad.findall("a:gsLst/a:gs", NS):
            stops.append({"pos": int(gs.get("pos")) / 1000, **color_desc(gs)})
        lin = grad.find("a:lin", NS)
        out["gradient"] = {"stops": stops, "angle": int(lin.get("ang")) / 60000 if lin is not None else None}
    if sp.find("a:noFill", NS) is not None:
        out["noFill"] = True
    ln = sp.find("a:ln", NS)
    if ln is not None:
        lf = ln.find("a:solidFill", NS)
        if lf is not None:
            out["line"] = {**color_desc(lf), "w_pt": int(ln.get("w", 0)) / 12700}
        lg = ln.find("a:gradFill", NS)
        if lg is not None:
            out["line_gradient"] = [color_desc(gs) for gs in lg.findall("a:gsLst/a:gs", NS)]
    geom = sp.find("a:prstGeom", NS)
    if geom is not None:
        out["geom"] = geom.get("prst")
        av = geom.find("a:avLst/a:gd", NS)
        if av is not None:
            out["adj"] = av.get("fmla")
    eff = sp.find("a:effectLst", NS)
    if eff is not None and len(eff):
        out["effects"] = [etree.QName(e).localname for e in eff]
    return out or None


def color_desc(parent):
    for tag in ("srgbClr", "schemeClr"):
        c = parent.find(f"a:{tag}", NS)
        if c is not None:
            d = {tag: c.get("val")}
            for mod in c:
                d[etree.QName(mod).localname] = mod.get("val")
            return d
    return {}


def runs_desc(shape):
    paras = []
    for p in shape.text_frame.paragraphs:
        runs = []
        for r in p.runs:
            f = r.font
            col = None
            try:
                if f.color and f.color.type is not None:
                    col = str(f.color.rgb) if f.color.type == 1 else f"theme:{f.color.theme_color}"
            except Exception:
                col = "?"
            rpr = r._r.find("a:rPr", NS)
            grad = None
            if rpr is not None and rpr.find("a:gradFill", NS) is not None:
                grad = [color_desc(gs) | {"pos": int(gs.get("pos")) / 1000} for gs in rpr.findall("a:gradFill/a:gsLst/a:gs", NS)]
            runs.append({"t": r.text[:90], "font": f.name, "pt": f.size.pt if f.size else None, "b": f.bold, "i": f.italic,
                         "color": col, **({"grad": grad} if grad else {})})
        if runs:
            ppr = p._p.find("a:pPr", NS)
            bullet = None
            if ppr is not None:
                bu = ppr.find("a:buChar", NS)
                if bu is not None:
                    bullet = bu.get("char")
                elif ppr.find("a:buAutoNum", NS) is not None:
                    bullet = "autonum"
            spc = None
            if ppr is not None and ppr.find("a:lnSpc/a:spcPct", NS) is not None:
                spc = int(ppr.find("a:lnSpc/a:spcPct", NS).get("val")) / 1000
            paras.append({"align": str(p.alignment) if p.alignment is not None else None, "bullet": bullet, "lnSpc%": spc, "runs": runs})
    return paras


def walk(shapes, depth=0):
    out = []
    for s in shapes:
        d = {"name": s.name, "type": str(s.shape_type), "x": inch(s.left), "y": inch(s.top), "w": inch(s.width), "h": inch(s.height)}
        if s.rotation:
            d["rot"] = s.rotation
        f = fill_desc(s._element)
        if f:
            d["fill"] = f
        if s.shape_type == 13:
            d["image"] = s.image.filename if hasattr(s, "image") else None
            try:
                d["image_part"] = s._element.find(".//a:blip", NS).get("{%s}embed" % NS["r"])
                d["image_ext"] = s.image.ext
                d["px"] = s.image.size
            except Exception:
                pass
            crop = {k: round(getattr(s, k), 3) for k in ("crop_left", "crop_right", "crop_top", "crop_bottom") if getattr(s, k, 0)}
            if crop:
                d["crop"] = crop
        if s.has_text_frame and s.text_frame.text.strip():
            tf = s.text_frame
            bp = tf._txBody.find("a:bodyPr", NS)
            d["inset"] = {k: inch(int(bp.get(k))) for k in ("lIns", "tIns", "rIns", "bIns") if bp is not None and bp.get(k)}
            d["anchor"] = bp.get("anchor") if bp is not None else None
            d["paras"] = runs_desc(s)
        if s.shape_type == 6:
            d["children"] = walk(s.shapes, depth + 1)
        out.append(d)
    return out


def main(src, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    tmp = tempfile.mkdtemp()
    local = os.path.join(tmp, os.path.basename(src))
    shutil.copy2(src, local)
    prs = Presentation(local)
    result = {"slide_w_in": inch(prs.slide_width), "slide_h_in": inch(prs.slide_height), "slides": []}
    for i, slide in enumerate(prs.slides, 1):
        bg = slide._element.find(".//p:bg", NS)
        result["slides"].append({"n": i, "layout": slide.slide_layout.name, "bg": etree.tostring(bg).decode()[:400] if bg is not None else None,
                                 "shapes": walk(slide.shapes)})
    with zipfile.ZipFile(local) as z:
        media = [n for n in z.namelist() if n.startswith("ppt/media/")]
        mdir = os.path.join(out_dir, "media")
        os.makedirs(mdir, exist_ok=True)
        for n in media:
            with open(os.path.join(mdir, os.path.basename(n)), "wb") as fh:
                fh.write(z.read(n))
        rels = {}
        for i in range(1, len(prs.slides) + 1):
            rn = f"ppt/slides/_rels/slide{i}.xml.rels"
            if rn in z.namelist():
                root = etree.fromstring(z.read(rn))
                rels[i] = {r.get("Id"): r.get("Target") for r in root}
        result["slide_rels"] = rels
    with open(os.path.join(out_dir, "geometry.json"), "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=1, ensure_ascii=False)
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"{os.path.basename(src)}: {len(result['slides'])} slides, {len(media)} media -> {out_dir}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
