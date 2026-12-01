"""Classify document-library metadata in an Office file (custom properties and customXml parts).

SharePoint and OneDrive add a ContentTypeId property and customXml parts (the library's content-type schema, form
templates and column values) when a file lands in a library, even after the build scrubbed its metadata. That is
harmless when every column is empty and every URL is an XML namespace. Filled columns or other URLs could carry names
or internal links, so they are reported.

Usage: python library_meta.py <file.pptx|docx|xlsx>
Prints JSON: {"benign": bool, "reasons": [str], "props": [str]}
"""
import json
import re
import sys
import zipfile

SCHEMA_HOSTS = {'schemas.microsoft.com', 'schemas.openxmlformats.org', 'purl.org', 'dublincore.org', 'www.w3.org'}
LIBRARY_PROPS = re.compile(r'^(ContentTypeId|MediaServiceImageTags|MSIP_Label_[0-9a-f-]+_\w+)$', re.I)
ITEM = re.compile(r'^customXml/item\d+\.xml$')


def classify(path):
    reasons, props = [], []
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if 'docProps/custom.xml' in names:
            props = re.findall(r'<property\b[^>]*\bname="([^"]+)"', z.read('docProps/custom.xml').decode('utf8', 'replace'))
            reasons += [f'custom property {p}' for p in props if not LIBRARY_PROPS.match(p)]
        for n in filter(ITEM.match, names):
            text = z.read(n).decode('utf8', 'replace')
            for host in sorted({h.lower() for h in re.findall(r'https?://([^/"\s<>]+)', text)} - SCHEMA_HOSTS):
                reasons.append(f'{n}: link to {host}')
            if '<documentManagement>' in text:
                body = text.split('<documentManagement>', 1)[1]
                for tag, value in re.findall(r'<([\w:]+)\b[^>]*>([^<]+)</\1>', body):
                    if value.strip():
                        reasons.append(f'{n}: column {tag.split(":")[-1]} has a value')
    return {'benign': not reasons, 'reasons': reasons, 'props': props}


if __name__ == '__main__':
    print(json.dumps(classify(sys.argv[1])))
