# -*- coding: utf-8 -*-
from pathlib import Path
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
label = "Light &amp; Logic articles"

d = (base / "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html").read_text(encoding="utf-8")
assert label in d
assert "light-logic-teaching-backwards" in d
assert "light-logic-places" in d
assert "light-logic-community" in d
assert 'data-total="49"' in d
assert d.count('data-applied-id="light-logic') == 8
i = d.find(label)
print("DASHBOARD SECTION:\n", d[i : i + 2200])

f = (base / "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html").read_text(encoding="utf-8")
assert label in f
assert 'data-fp-section-total="49"' in f
assert "photography-teaching-has-it-backwards" in f
assert "Places" in f and "Community" in f
m = re.search(r'\{"id":"applied-learning".*?"total":(\d+),"paths":\[(.*?)\]\}', f)
assert m, "FP_MAP missing"
paths = re.findall(r'"(/blog[^"]*)"', m.group(2))
print("FP total", m.group(1), "path count", len(paths))
assert m.group(1) == "49"
assert len(paths) == 47  # 41 prior + 6 new live (2 soon not in paths)

# foundation section snippet
fi = f.find(label)
print("FOUNDATION SECTION:\n", f[fi : fi + 1800])

assert "APPLIED_LEARNING_TOTAL = 49" in (base / "lib/academy-longevity-stats.js").read_text(encoding="utf-8")
assert "appliedLearning: 49," in (base / "lib/academy-badge-gates.js").read_text(encoding="utf-8")
assert "Light & Logic articles" in (base / "lib/academy-applied-rps-catalog.js").read_text(encoding="utf-8")

# leftover 41s
leftovers = []
for rel in [
    "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
    "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
    "Squarespace Snippets/academy-do-next-strip-squarespace-snippet-v1.html",
    "lib/academy-longevity-stats.js",
    "lib/academy-badge-gates.js",
]:
    t = (base / rel).read_text(encoding="utf-8")
    if re.search(r"appliedLearning:\s*41|APPLIED_LEARNING_TOTAL\s*=\s*41|data-total=\"41\"|data-fp-section-total=\"41\"", t):
        leftovers.append(rel)
print("leftover 41 refs:", leftovers or "none")
print("ALL ASSERTS OK")
