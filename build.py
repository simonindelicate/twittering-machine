"""Build index.html: the page shell, the script and the painting layers inlined into one file.

    python build.py

No dependencies beyond the Python standard library.
"""
import base64, json
from pathlib import Path
ROOT = Path(__file__).resolve().parent
b64 = lambda p: base64.b64encode((ROOT / p).read_bytes()).decode()
data = (f"const PLATE_SRC='data:image/webp;base64,{b64('assets/plate.webp')}';\n"
        f"const ATLAS_SRC='data:image/webp;base64,{b64('assets/atlas.webp')}';\n"
        f"const META={(ROOT / 'assets/atlas.json').read_text()};")
page = (ROOT / 'src/shell.html').read_text().replace('/*DATA*/', data).replace('/*MAIN*/', (ROOT / 'src/main.js').read_text())
(ROOT / 'index.html').write_text(page)
print(f'wrote index.html ({len(page) // 1024} KB)')
