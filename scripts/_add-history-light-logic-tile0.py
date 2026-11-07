# -*- coding: utf-8 -*-
"""Add History of Photography as Light & Logic tile 00 (counts in Applied Learning total 49→50)."""
from pathlib import Path
import json
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")

PATH = "/blog-on-photography/the-history-of-photography"
TITLE = "The History of Photography"
APPLIED_ID = "light-logic-history-of-photography"
DESC = (
    "The history of photography, from early camera obscura to AI-powered digital imaging. "
    "Explore key milestones from the origin of photography to modern photography."
)


def bump_totals(t: str) -> str:
    t = t.replace('data-total="49"', 'data-total="50"')
    t = t.replace("0/49 opened", "0/50 opened")
    t = t.replace('data-fp-section-total="49"', 'data-fp-section-total="50"')
    t = t.replace("appliedLearning: 49,", "appliedLearning: 50,")
    t = t.replace('getAttribute("data-total") || "49"', 'getAttribute("data-total") || "50"')
    t = t.replace("totalSlots = 49;", "totalSlots = 50;")
    t = t.replace("const APPLIED_LEARNING_TOTAL = 49;", "const APPLIED_LEARNING_TOTAL = 50;")
    t = t.replace("var APPLIED_LEARNING_TOTAL = 49;", "var APPLIED_LEARNING_TOTAL = 50;")
    t = t.replace("49 scenario guides", "50 scenario guides")
    return t


def patch_catalog(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if PATH in t:
        print("catalog already", rel)
        return
    old = '''    "label": "Light & Logic articles",
    "items": [
      {
        "path": "/blog-on-photography/photography-teaching-has-it-backwards",
        "title": "Teaching, backwards"
      },'''
    new = f'''    "label": "Light & Logic articles",
    "items": [
      {{
        "path": "{PATH}",
        "title": "{TITLE}"
      }},
      {{
        "path": "/blog-on-photography/photography-teaching-has-it-backwards",
        "title": "Teaching, backwards"
      }},'''
    if old not in t:
        raise SystemExit(f"catalog pattern missing {rel}")
    t = t.replace(old, new, 1)
    t = t.replace("Applied Learning (49)", "Applied Learning (50)")
    p.write_text(t, encoding="utf-8")
    print("catalog", rel)


def patch_dashboard(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if APPLIED_ID in t:
        print("dashboard cube already", rel)
    else:
        marker = (
            '                  <div class="ar-applied-learning-category-label">Light &amp; Logic articles</div>\n'
            '                  <div class="ar-applied-learning-category-cubes">\n'
            '                    <a href="https://www.alanranger.com/blog-on-photography/photography-teaching-has-it-backwards"'
        )
        cube = (
            '                  <div class="ar-applied-learning-category-label">Light &amp; Logic articles</div>\n'
            '                  <div class="ar-applied-learning-category-cubes">\n'
            f'                    <a href="https://www.alanranger.com{PATH}" '
            f'class="ar-module-cube ar-applied-learning-cube status-not-opened" '
            f'data-applied-id="{APPLIED_ID}" title="{TITLE}" aria-label="{TITLE}">00</a>\n'
            '                    <a href="https://www.alanranger.com/blog-on-photography/photography-teaching-has-it-backwards"'
        )
        if marker not in t:
            raise SystemExit(f"dashboard marker missing {rel}")
        t = t.replace(marker, cube, 1)
        print("dashboard cube added", rel)

    if "v1.3.51:" not in t:
        t = t.replace(
            "Academy Dashboard UI (v1.3.50)",
            "Academy Dashboard UI (v1.3.51)",
            1,
        )
        t = t.replace(
            "v1.3.50: Applied Learning +8 — Light & Logic",
            "v1.3.51: Applied Learning +1 — Light & Logic tile 00 History of Photography; total 49→50.\n"
            "v1.3.50: Applied Learning +8 — Light & Logic",
            1,
        )
    t = bump_totals(t)
    p.write_text(t, encoding="utf-8")
    print("dashboard totals", rel)


def foundation_btn() -> str:
    tip_head = f"{TITLE} · A00"
    return (
        f'<a href="https://www.alanranger.com{PATH}" class="ar-fp-mod-btn" data-fp-paid="1" '
        f'data-applied-id="{APPLIED_ID}" data-fp-path="{PATH}" '
        f'data-fp-tip-head="{tip_head}" data-fp-tip-desc="{DESC}" '
        f'title="{tip_head}\n{DESC}">'
        f'<span class="ar-fp-mod-btn__cnt">0</span>'
        f'<span class="ar-fp-mod-btn__body"><span class="ar-fp-mod-btn__ttl">{TITLE}</span></span>'
        f'<span class="ar-fp-mod-btn__tile">A00</span></a>'
    )


def patch_fp_map(t: str) -> str:
    m = re.search(
        r'\{"id":"applied-learning","title":"([^"]*)","icon":"([^"]*)","total":(\d+),"paths":\[(.*?)\]\}',
        t,
    )
    if not m:
        raise SystemExit("FP_MAP applied-learning missing")
    title, icon, total, paths_raw = m.group(1), m.group(2), int(m.group(3)), m.group(4)
    if PATH in paths_raw:
        new_obj = (
            f'{{"id":"applied-learning","title":"{title}","icon":"{icon}",'
            f'"total":50,"paths":[{paths_raw}]}}'
        )
        return t.replace(m.group(0), new_obj, 1)
    # Insert history path first among light-logic paths (after nik, before teaching)
    teach = json.dumps("/blog-on-photography/photography-teaching-has-it-backwards")
    hist = json.dumps(PATH)
    if teach in paths_raw:
        paths_raw = paths_raw.replace(teach, hist + "," + teach, 1)
    else:
        paths_raw = paths_raw + "," + hist if paths_raw.strip() else hist
    new_obj = (
        f'{{"id":"applied-learning","title":"{title}","icon":"{icon}",'
        f'"total":50,"paths":[{paths_raw}]}}'
    )
    return t.replace(m.group(0), new_obj, 1)


def patch_foundation(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if APPLIED_ID in t:
        print("foundation btn already", rel)
    else:
        needle = (
            'Light &amp; Logic articles</div><div class="ar-fp-mod-grid">'
            '<a href="https://www.alanranger.com/blog-on-photography/photography-teaching-has-it-backwards"'
        )
        repl = (
            'Light &amp; Logic articles</div><div class="ar-fp-mod-grid">'
            + foundation_btn()
            + '<a href="https://www.alanranger.com/blog-on-photography/photography-teaching-has-it-backwards"'
        )
        if needle not in t:
            raise SystemExit(f"foundation needle missing {rel}")
        t = t.replace(needle, repl, 1)
        print("foundation btn added", rel)

    t = patch_fp_map(t)
    t = bump_totals(t)
    if "FP 1.0.59:" not in t:
        t = t.replace(
            "<!-- FP 1.0.58 — Foundation course map (/academy/online-photography-course)\n"
            "     FP 1.0.58:",
            "<!-- FP 1.0.59 — Foundation course map (/academy/online-photography-course)\n"
            "     FP 1.0.59: Applied Learning Light & Logic tile 0 — History of Photography (A00); total 49→50.\n"
            "     FP 1.0.58:",
            1,
        )
    p.write_text(t, encoding="utf-8")
    print("foundation totals", rel)


def patch_simple_total(rel: str, kind: str) -> None:
    p = base / rel
    if not p.exists():
        print("skip missing", rel)
        return
    t = p.read_text(encoding="utf-8")
    t2 = bump_totals(t)
    if t2 == t:
        print(f"{kind} already/no change", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print(f"{kind} 49->50", rel)


def main():
    for rel in [
        "lib/academy-applied-rps-catalog.js",
        "alanranger-modules/lib/academy-applied-rps-catalog.js",
    ]:
        patch_catalog(rel)

    for rel in [
        "lib/academy-longevity-stats.js",
        "alanranger-modules/lib/academy-longevity-stats.js",
    ]:
        patch_simple_total(rel, "longevity")

    for rel in [
        "lib/academy-badge-gates.js",
        "alanranger-modules/lib/academy-badge-gates.js",
    ]:
        patch_simple_total(rel, "badge")

    for rel in [
        "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
        "alanranger-modules/Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
    ]:
        patch_dashboard(rel)

    for rel in [
        "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
        "alanranger-modules/Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
    ]:
        patch_foundation(rel)

    for rel in [
        "Squarespace Snippets/academy-do-next-strip-squarespace-snippet-v1.html",
        "alanranger-modules/Squarespace Snippets/academy-do-next-strip-squarespace-snippet-v1.html",
    ]:
        patch_simple_total(rel, "do-next")

    print("DONE")


if __name__ == "__main__":
    main()
