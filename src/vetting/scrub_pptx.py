"""Scrub document metadata from a .pptx before external use: scrub_pptx.py <file.pptx> [--title "..."].

Removes parts that carry names, URLs or tenant identifiers and are invisible on the slides: custom document properties
(including sensitivity-label properties, so re-label the file after delivery), custom XML parts, revision and change
history, and comment authors and comments. Sets author and last-modified-by to "Microsoft". Rewrites in place.
"""
import posixpath
import sys
import zipfile

from lxml import etree

DROP_PREFIXES = ("customXml/", "ppt/changesInfos/", "ppt/comments/")
DROP_FILES = {"docProps/custom.xml", "ppt/revisionInfo.xml", "ppt/commentAuthors.xml", "ppt/authors.xml"}
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types"
CORE = {
    "dc": "http://purl.org/dc/elements/1.1/",
    "cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
}


def dropped(name):
    return name in DROP_FILES or name.startswith(DROP_PREFIXES) or (name.startswith("customXml/") and name.endswith(".rels"))


def rels_owner_dir(rels_name):
    # "ppt/_rels/presentation.xml.rels" -> "ppt"; "_rels/.rels" -> ""
    return posixpath.dirname(posixpath.dirname(rels_name))


def resolve(owner_dir, target):
    if target.startswith("/"):
        return target.lstrip("/")
    return posixpath.normpath(posixpath.join(owner_dir, target))


def scrub(path, title=None):
    with zipfile.ZipFile(path) as z:
        items = [(i, z.read(i.filename)) for i in z.infolist()]
    out = []
    removed = []
    for info, data in items:
        name = info.filename
        if dropped(name):
            removed.append(name)
            continue
        if name.endswith(".rels"):
            root = etree.fromstring(data)
            owner = rels_owner_dir(name)
            for rel in list(root):
                if rel.get("TargetMode") == "External":
                    continue
                if dropped(resolve(owner, rel.get("Target", ""))):
                    root.remove(rel)
            data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        elif name == "[Content_Types].xml":
            root = etree.fromstring(data)
            for o in list(root.findall(f"{{{CT_NS}}}Override")):
                if dropped(o.get("PartName", "").lstrip("/")):
                    root.remove(o)
            data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        elif name == "docProps/core.xml":
            root = etree.fromstring(data)
            for tag in ("dc:creator", "cp:lastModifiedBy"):
                el = root.find(tag.replace("dc:", f"{{{CORE['dc']}}}").replace("cp:", f"{{{CORE['cp']}}}"))
                if el is not None:
                    el.text = "Microsoft"
            for tag in (f"{{{CORE['cp']}}}keywords", f"{{{CORE['dc']}}}description", f"{{{CORE['cp']}}}category", f"{{{CORE['dc']}}}subject"):
                el = root.find(tag)
                if el is not None:
                    root.remove(el)
            if title is not None:
                el = root.find(f"{{{CORE['dc']}}}title")
                if el is not None:
                    el.text = title
            data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        elif name == "docProps/app.xml":
            root = etree.fromstring(data)
            for el in list(root.iter()):
                local = etree.QName(el).localname
                if local in ("Company", "Manager", "HyperlinkBase"):
                    el.text = "Microsoft" if local == "Company" else ""
            # Slide-title lists can carry titles of other decks a template was cloned from; both are optional.
            for el in list(root):
                if etree.QName(el).localname in ("TitlesOfParts", "HeadingPairs"):
                    root.remove(el)
            data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        out.append((info, data))
    tmp = path + ".scrub"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for info, data in out:
            z.writestr(info, data)
    import os
    os.replace(tmp, path)
    return removed


if __name__ == "__main__":
    title = None
    if "--title" in sys.argv:
        title = sys.argv[sys.argv.index("--title") + 1]
    removed = scrub(sys.argv[1], title)
    print(f"scrubbed {len(removed)} part(s)")
