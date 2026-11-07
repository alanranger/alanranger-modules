# -*- coding: utf-8 -*-
from pathlib import Path
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
d = (base / "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html").read_text(encoding="utf-8")
f = (base / "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html").read_text(encoding="utf-8")

assert 'data-applied-id="light-logic-history-of-photography"' in d
assert 'data-total="50"' in d
assert ">00</a>" in d
i = d.find("Light &amp; Logic articles")
chunk = d[i : i + 600]
assert "the-history-of-photography" in chunk
assert chunk.find("the-history-of-photography") < chunk.find("photography-teaching-has-it-backwards")

assert 'data-applied-id="light-logic-history-of-photography"' in f
assert 'data-fp-section-total="50"' in f
assert "A00" in f
fi = f.find("Light &amp; Logic articles")
fchunk = f[fi : fi + 800]
assert "the-history-of-photography" in fchunk
assert fchunk.find("the-history-of-photography") < fchunk.find("photography-teaching-has-it-backwards")

m = re.search(r'\{"id":"applied-learning".*?"total":(\d+),"paths":\[(.*?)\]\}', f)
assert m and m.group(1) == "50"
assert "/blog-on-photography/the-history-of-photography" in m.group(2)
assert (base / "lib/academy-longevity-stats.js").read_text(encoding="utf-8").find("APPLIED_LEARNING_TOTAL = 50") > 0
print("OK — History is Light & Logic tile 00; total 50")
print("DASH:", chunk[:350])
