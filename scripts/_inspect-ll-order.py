# -*- coding: utf-8 -*-
from pathlib import Path

f = Path(
    r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment"
    r"\Squarespace Snippets\academy-foundation-page-squarespace-snippet-v1.html"
).read_text(encoding="utf-8")
fi = f.find("Light &amp; Logic articles")
chunk = f[fi : fi + 1500]
Path(r"C:\TEMP\ll-chunk.txt").write_text(chunk, encoding="utf-8")
print("hist", chunk.find("the-history-of-photography"))
print("teach", chunk.find("photography-teaching-has-it-backwards"))
print("has A00", "A00" in chunk)
print("has history id", "light-logic-history-of-photography" in chunk)
print(chunk[:400])
