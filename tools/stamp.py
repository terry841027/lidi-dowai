#!/usr/bin/env python3
"""發布前執行：替所有本站檔案的網址蓋上同一個版本號。

GitHub Pages 會讓瀏覽器快取檔案 10 分鐘；沒有版本號，新舊檔案會混用而跑版。
用法：python3 tools/stamp.py
"""
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT = [ROOT / 'index.html', *sorted(ROOT.glob('*.css')), *sorted((ROOT / 'js').glob('*.js'))]
REF = re.compile(r"""((?:href="|src="|url\(|from '\./|`)(?!https?:|\$)[\w./${}-]+\.(?:css|js|svg|png|webp|woff2))(?:\?v=\w+)?(?=["')`])""")

plain = {p: REF.sub(r'\1', p.read_text()) for p in TEXT}
digest = hashlib.sha256()
for p in TEXT:
    digest.update(plain[p].encode())
for p in sorted((ROOT / 'assets').rglob('*')):
    if p.is_file():
        digest.update(p.read_bytes())
version = digest.hexdigest()[:8]
for p in TEXT:
    p.write_text(REF.sub(rf'\1?v={version}', plain[p]))
print(version)
