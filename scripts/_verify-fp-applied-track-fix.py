# -*- coding: utf-8 -*-
from pathlib import Path

t = Path(
    r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment"
    r"\Squarespace Snippets\academy-foundation-page-squarespace-snippet-v1.html"
).read_text(encoding="utf-8")

checks = [
    "buildAppliedLearningOpenedPathSet",
    "wireAppliedLearningOpenTracking();",
    'data-applied-id="light-logic-teaching-backwards"',
    "FP 1.0.58",
    "[data-fp-paid='1']",
    "section: \"appliedLearning\"",
]
for c in checks:
    print(("OK" if c in t else "MISSING"), c)
print("SITE defined", "var SITE" in t)
i = t.find("function applyOpenedPills")
print(t[i : i + 350])
