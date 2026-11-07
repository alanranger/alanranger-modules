# -*- coding: utf-8 -*-
from pathlib import Path
import re

p = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment\Squarespace Snippets\academy-foundation-page-squarespace-snippet-v1.html")
t = p.read_text(encoding="utf-8")

# Find functions that paint opened / wire clicks for applied
for name in [
    "is-opened",
    "data-fp-paid",
    "appliedLearning",
    "wireMap",
    "paintMap",
    "markOpened",
    "fp-path",
    "track-tile",
    "sendTile",
    "click",
    "openedPaths",
    "FP_MAP",
]:
    pass

# Extract JS blocks mentioning applied learning paint
idxs = [m.start() for m in re.finditer(r"applied-learning|data-fp-paid|is-opened|track-tile|data-fp-path", t)]
print("match count", len(idxs))

# Find paint / sync functions
for pat in [
    r"function\s+\w*[Pp]aint\w*\([^)]*\)\s*\{",
    r"function\s+\w*[Ss]ync\w*\([^)]*\)\s*\{",
    r"function\s+\w*[Ww]ire\w*\([^)]*\)\s*\{",
    r"function\s+\w*[Oo]pened\w*\([^)]*\)\s*\{",
]:
    for m in re.finditer(pat, t):
        print(m.group(0), "at", m.start())

# Dump region around first is-opened classList
i = t.find("is-opened")
while i > 0 and i < len(t):
    # only in script
    if "classList" in t[max(0, i - 80) : i + 80] or "toggle" in t[max(0, i - 80) : i + 80]:
        start = t.rfind("function ", 0, i)
        print("\n--- around is-opened JS ---")
        print(t[start : start + 800])
        break
    i = t.find("is-opened", i + 1)

# How light logic button attributes look
li = t.find("photography-teaching-has-it-backwards")
print("\n--- A42 attrs ---")
print(t[li - 120 : li + 200])

# Compare with an older applied tile
li2 = t.find("creative-potential-with-nik-collection-7")
print("\n--- A41 attrs ---")
print(t[li2 - 120 : li2 + 200])
