"""Convert untrusted ebook markup to a small vocabulary of text blocks."""
import io
import posixpath
import re
import threading
from urllib.parse import unquote
from zipfile import ZipFile

import pypdfium2 as pdfium
from defusedxml import ElementTree as xml

# PDFium is not thread safe, even for separate documents.
_pdf_lock = threading.Lock()
MAX_TEXT = 12_000_000
MAX_MARKUP = 64 * 1024 * 1024


def pdf_page(source, number=None):
    with _pdf_lock:
        doc = pdfium.PdfDocument(source)
        try:
            if not 1 <= len(doc) <= 20000:
                raise ValueError
            if number is None:
                return len(doc)
            page = doc[number - 1]
            width, height = page.get_size()
            if not (0 < width < 50000 and 0 < height < 50000):
                raise ValueError
            scale = min(1800 / width, 2600 / height, 4)
            bitmap = page.render(scale=scale)
            result = io.BytesIO()
            bitmap.to_pil().save(result, format="JPEG", quality=87)
            return result.getvalue()
        finally:
            doc.close()


def tag(node):
    return node.tag.rsplit("}", 1)[-1].lower()


def blocks(node, heading=False):
    name = tag(node)
    if name in {"script", "style", "head", "binary", "svg", "annotation", "nav", "noscript"}:
        return
    heading = heading or name in {"title", "subtitle", "h1", "h2", "h3", "h4", "h5", "h6"}
    if name in {"p", "v", "li", "blockquote", "td", "th", "text-author", "pre"} or (
        heading and name != "title"
    ):
        yield ("h" if heading else "p", "".join(node.itertext()))
        return
    if node.text and node.text.strip():
        yield ("h" if heading else "p", node.text)
    for child in node:
        yield from blocks(child, heading)
        if child.tail and child.tail.strip():
            yield ("p", child.tail)


def epub(source):
    with ZipFile(source) as z:
        members = z.infolist()
        if len(members) > 6000 or sum(i.file_size for i in members) > 400 * 1024**2:
            raise ValueError
        remaining = MAX_MARKUP

        def read(path):
            nonlocal remaining
            remaining -= z.getinfo(path).file_size
            if remaining < 0:
                raise ValueError
            return xml.fromstring(z.read(path).replace(b"&nbsp;", b" "))

        container = read("META-INF/container.xml")
        package = next(e.attrib["full-path"] for e in container.iter() if tag(e) == "rootfile")
        opf = read(package)
        files = {e.attrib["id"]: e.attrib["href"] for e in opf.iter() if tag(e) == "item"}
        for ref in opf.iter():
            if tag(ref) == "itemref":
                href = unquote(files[ref.attrib["idref"]].split("#")[0])
                path = posixpath.normpath(posixpath.join(posixpath.dirname(package), href))
                yield from blocks(read(path))


def read_book(source, ext):
    if ext == "pdf":
        return pdf_page(source), None
    if ext == "txt":
        raw = source.read()
        if b"\0" in raw:
            raise ValueError
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeError:
            text = raw.decode("cp1251")
        rows = (("p", line) for line in text.splitlines())
    elif ext == "epub":
        rows = epub(source)
    else:
        root = xml.parse(source).getroot()
        rows = (row for body in root if tag(body) == "body" for row in blocks(body))
    result = []
    size = 0
    for kind, line in rows:
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            size += len(line)
            if size > MAX_TEXT or len(result) > 100000:
                raise ValueError
            result.append([kind, line])
    if not result:
        raise ValueError
    return 0, result
