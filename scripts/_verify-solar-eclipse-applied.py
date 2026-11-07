from pathlib import Path
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
files = [
    "lib/academy-applied-rps-catalog.js",
    "lib/academy-module-meta-descriptions.js",
    "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
    "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
    "alanranger-modules/lib/academy-applied-rps-catalog.js",
    "alanranger-modules/lib/academy-module-meta-descriptions.js",
    "alanranger-modules/Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
    "alanranger-modules/Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
]
for rel in files:
    t = (base / rel).read_text(encoding="utf-8")
    print(rel)
    print("  solar path", "how-to-photograph-a-solar-eclipse-uk" in t)
    if "dashboard" in rel:
        print("  cube id", "landscape-photograph-solar-eclipse" in t)
        print("  data-total=41", 'data-total="41"' in t)
        print("  appliedLearning: 41", "appliedLearning: 41," in t)
        print("  0/41 opened", "0/41 opened" in t)
        print("  fallback 41", '|| "41"' in t or "totalSlots = 41" in t)
    if "foundation" in rel:
        m = re.search(r"Night, Astro.{0,4000}?Close-Up", t, re.S)
        chunk = m.group(0) if m else ""
        print("  night has solar", "solar-eclipse" in chunk)
        tiles = re.findall(r"ar-fp-mod-btn__tile\">(A\d+)</span>", chunk)
        print("  night tiles", tiles)
        # find solar tile tag globally
        sm = re.search(
            r"how-to-photograph-a-solar-eclipse-uk.{0,400}?ar-fp-mod-btn__tile\">(A\d+)</span>",
            t,
            re.S,
        )
        print("  solar tile", sm.group(1) if sm else None)
    if "catalog" in rel:
        part = t.split("RPS_ITEMS")[0]
        paths = re.findall(r'"path":\s*"(/blog-on-photography/[^"]+)"', part)
        print("  applied count", len(paths))
