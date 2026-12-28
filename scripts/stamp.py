"""Stamp style and script links with a hash of the file, so a page always loads its matching version.

Run before committing a change to assets/*.css or assets/*.js:  python3 scripts/stamp.py
"""
import hashlib
import pathlib
import re

root = pathlib.Path(__file__).resolve().parent.parent
for page in (root / "index.html", root / "studio" / "index.html"):
    def stamp(m):
        file = (page.parent / m.group(2)).resolve()
        return f'{m.group(1)}"{m.group(2)}?v={hashlib.sha256(file.read_bytes()).hexdigest()[:8]}"'
    text = page.read_text()
    page.write_text(re.sub(r'((?:href|src)=)"([^":?]+\.(?:css|js))(?:\?v=\w+)?"', stamp, text))
