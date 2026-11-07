# -*- coding: utf-8 -*-
"""Add Light & Logic articles section to Applied Learning (41 -> 49)."""
from pathlib import Path
import json
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")

LINKED = [
    {
        "path": "/blog-on-photography/photography-teaching-has-it-backwards",
        "title": "Teaching, backwards",
        "id": "light-logic-teaching-backwards",
        "desc": "Why photography teaching has it backwards — and what changes when you reverse the order.",
    },
    {
        "path": "/blog-on-photography/youtube-photography-cant-replace-teaching",
        "title": "YouTube can't see",
        "id": "light-logic-youtube-cant-see",
        "desc": "Why YouTube photography can't replace teaching — what the camera never sees.",
    },
    {
        "path": "/blog-on-photography/simplifying-your-photography-composition",
        "title": "Emptiness",
        "id": "light-logic-emptiness",
        "desc": "INSIDE the frame — Emptiness. Trust the space. Simplifying your photography composition.",
    },
    {
        "path": "/blog-on-photography/the-art-of-slow-photography",
        "title": "Stillness",
        "id": "light-logic-stillness",
        "desc": "BEFORE the frame — Stillness. Trust what arrives. The art of slow photography.",
    },
    {
        "path": "/blog-on-photography/what-a-good-photograph-looks-like",
        "title": "Standards",
        "id": "light-logic-standards",
        "desc": "AFTER the frame — Standards. Trust your own judgement. What a good photograph looks like.",
    },
    {
        "path": "/blog-on-photography/photography-gear-isnt-the-problem",
        "title": "Gear",
        "id": "light-logic-gear",
        "desc": "Your gear isn't the problem — the problem is you. Trust what's already in you.",
    },
]

SOON = [
    {
        "title": "Places",
        "id": "light-logic-places",
        "hover": "Places — You go to the wrong places (coming soon)",
        "desc": "You go to the wrong places. Trust · The Return. Coming soon.",
    },
    {
        "title": "Community",
        "id": "light-logic-community",
        "hover": "Community — The camera club problem (coming soon)",
        "desc": "The camera club problem. Trust · Honesty. Coming soon.",
    },
]

NEW_PATHS = [x["path"] for x in LINKED]


def patch_totals(text: str) -> str:
    text = text.replace('data-total="41"', 'data-total="49"')
    text = text.replace("0/41 opened", "0/49 opened")
    text = text.replace('data-fp-section-total="41"', 'data-fp-section-total="49"')
    text = text.replace("appliedLearning: 41,", "appliedLearning: 49,")
    text = text.replace('getAttribute("data-total") || "41"', 'getAttribute("data-total") || "49"')
    text = text.replace("totalSlots = 41;", "totalSlots = 49;")
    text = text.replace("const APPLIED_LEARNING_TOTAL = 41;", "const APPLIED_LEARNING_TOTAL = 49;")
    text = text.replace("var APPLIED_LEARNING_TOTAL = 41;", "var APPLIED_LEARNING_TOTAL = 49;")
    # feature table copy
    text = text.replace(
        "40 scenario guides &mdash; portraits, landscape, products, close-up, interiors, wildlife, sport, and editing workflow",
        "49 scenario guides &mdash; portraits, landscape, products, close-up, interiors, wildlife, sport, editing, and Light &amp; Logic",
    )
    text = text.replace(
        "41 scenario guides &mdash; portraits, landscape, products, close-up, interiors, wildlife, sport, and editing workflow",
        "49 scenario guides &mdash; portraits, landscape, products, close-up, interiors, wildlife, sport, editing, and Light &amp; Logic",
    )
    return text


def catalog_section_js() -> str:
    items = []
    for x in LINKED:
        items.append(
            {
                "path": x["path"],
                "title": x["title"],
            }
        )
    for x in SOON:
        items.append(
            {
                "path": None,
                "title": x["title"],
                "live": False,
            }
        )
    # Match existing catalog style (path/title only for live items)
    live_items = []
    for x in LINKED:
        live_items.append(
            '      {\n'
            f'        "path": "{x["path"]}",\n'
            f'        "title": "{x["title"]}"\n'
            "      }"
        )
    # For coming soon, catalog historically used path:null for RPS.
    # Applied catalog currently only has live items. Include soon with null path.
    for x in SOON:
        live_items.append(
            "      {\n"
            '        "path": null,\n'
            f'        "title": "{x["title"]}",\n'
            '        "live": false\n'
            "      }"
        )
    body = ",\n".join(live_items)
    return (
        "  {\n"
        '    "label": "Light & Logic articles",\n'
        '    "items": [\n'
        f"{body}\n"
        "    ]\n"
        "  }\n"
        "]"
    )


def patch_catalog(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if "Light & Logic articles" in t:
        print("catalog already", rel)
        return
    old = '''      {
        "path": "/blog-on-photography/creative-potential-with-nik-collection-7",
        "title": "Unleash Your Creative Potential with Nik Collection 7"
      }
    ]
  }
],'''
    new = (
        '''      {
        "path": "/blog-on-photography/creative-potential-with-nik-collection-7",
        "title": "Unleash Your Creative Potential with Nik Collection 7"
      }
    ]
  },
'''
        + catalog_section_js().replace("\n]", "", 1)  # section only
        + "\n],"
    )
    # cleaner: build section block without trailing ]
    section = (
        "  {\n"
        '    "label": "Light & Logic articles",\n'
        '    "items": [\n'
    )
    parts = []
    for x in LINKED:
        parts.append(
            "      {\n"
            f'        "path": "{x["path"]}",\n'
            f'        "title": "{x["title"]}"\n'
            "      }"
        )
    for x in SOON:
        parts.append(
            "      {\n"
            '        "path": null,\n'
            f'        "title": "{x["title"]}",\n'
            '        "live": false\n'
            "      }"
        )
    section += ",\n".join(parts) + "\n    ]\n  }\n],"
    new = (
        '''      {
        "path": "/blog-on-photography/creative-potential-with-nik-collection-7",
        "title": "Unleash Your Creative Potential with Nik Collection 7"
      }
    ]
  },
'''
        + section
    )
    if old not in t:
        raise SystemExit(f"catalog pattern missing in {rel}")
    p.write_text(t.replace(old, new, 1), encoding="utf-8")
    print("catalog patched", rel)


def dashboard_section_html() -> str:
    lines = [
        "",
        '                <div class="ar-applied-learning-category-row">',
        '                  <div class="ar-applied-learning-category-label">Light &amp; Logic articles</div>',
        '                  <div class="ar-applied-learning-category-cubes">',
    ]
    for i, x in enumerate(LINKED, 1):
        num = f"{i:02d}"
        title = x["title"].replace("&", "&amp;")
        lines.append(
            f'                    <a href="https://www.alanranger.com{x["path"]}" '
            f'class="ar-module-cube ar-applied-learning-cube status-not-opened" '
            f'data-applied-id="{x["id"]}" title="{title}" aria-label="{title}">{num}</a>'
        )
    for i, x in enumerate(SOON, 7):
        num = f"{i:02d}"
        hover = x["hover"].replace("&", "&amp;")
        lines.append(
            f'                    <button type="button" '
            f'class="ar-module-cube ar-applied-learning-cube status-coming-soon" '
            f'disabled aria-disabled="true" data-applied-placeholder="true" '
            f'data-applied-id="{x["id"]}" title="{hover}" aria-label="{hover}">{num}</button>'
        )
    lines += [
        "                  </div>",
        "                </div>",
    ]
    return "\n".join(lines) + "\n"


def patch_dashboard(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if "light-logic-teaching-backwards" in t:
        print("dashboard cubes already", rel)
    else:
        marker = (
            'data-applied-id="creative-potential-with-nik-collection-7" '
            'title="Unleash Your Creative Potential with Nik Collection 7" '
            'aria-label="Unleash Your Creative Potential with Nik Collection 7">04</a>\n'
            "                  </div>\n"
            "                </div>\n"
            "              </div>\n"
            '            </div>\n'
            "\n"
            '            <div class="ar-tile ar-span-4 ar-rps-tile"'
        )
        insert_at = (
            'data-applied-id="creative-potential-with-nik-collection-7" '
            'title="Unleash Your Creative Potential with Nik Collection 7" '
            'aria-label="Unleash Your Creative Potential with Nik Collection 7">04</a>\n'
            "                  </div>\n"
            "                </div>\n"
            + dashboard_section_html()
            + "              </div>\n"
            '            </div>\n'
            "\n"
            '            <div class="ar-tile ar-span-4 ar-rps-tile"'
        )
        if marker not in t:
            raise SystemExit(f"dashboard marker missing in {rel}")
        t = t.replace(marker, insert_at, 1)
        print("dashboard cubes added", rel)

    # version comment bump at top
    if "v1.3.50:" not in t:
        t = t.replace(
            "v1.3.49: Applied Learning +1 — solar eclipse",
            "v1.3.50: Applied Learning +8 — Light & Logic articles (6 linked, 2 yellow to-follow); total 41→49; badge/longevity totals synced.\n"
            "v1.3.49: Applied Learning +1 — solar eclipse",
            1,
        )

    t = patch_totals(t)
    p.write_text(t, encoding="utf-8")
    print("dashboard totals/version", rel)


def foundation_section_html() -> str:
    """HTML block inserted after Editing & Workflow closing divs, before applied body end."""
    # Build sec after Nik A41
    parts = [
        '<div class="ar-fp-sec"><div class="ar-fp-sec-head"><span>◧</span> Light &amp; Logic articles</div>'
        '<div class="ar-fp-mod-grid">'
    ]
    for i, x in enumerate(LINKED, 1):
        tile = f"A{41 + i}"
        title = x["title"]
        tip_head = f"{title} · {tile}"
        tip_desc = x["desc"]
        parts.append(
            f'<a href="https://www.alanranger.com{x["path"]}" class="ar-fp-mod-btn" data-fp-paid="1" '
            f'data-fp-path="{x["path"]}" data-fp-tip-head="{tip_head}" data-fp-tip-desc="{tip_desc}" '
            f'title="{tip_head}\n{tip_desc}">'
            f'<span class="ar-fp-mod-btn__cnt">{i}</span>'
            f'<span class="ar-fp-mod-btn__body"><span class="ar-fp-mod-btn__ttl">{title}</span></span>'
            f'<span class="ar-fp-mod-btn__tile">{tile}</span></a>'
        )
    for i, x in enumerate(SOON, 7):
        tile = f"A{41 + i}"
        tip_head = f"{x['hover']} · {tile}"
        tip_desc = x["desc"]
        parts.append(
            f'<span class="ar-fp-mod-btn ar-fp-mod-btn--soon" data-fp-tip-head="{tip_head}" '
            f'title="{tip_head}">'
            f'<span class="ar-fp-mod-btn__cnt">{i}</span>'
            f'<span class="ar-fp-mod-btn__body"><span class="ar-fp-mod-btn__ttl">{x["title"]}</span></span>'
            f'<span class="ar-fp-mod-btn__tile">{tile}</span></span>'
        )
    parts.append("</div></div>")
    return "".join(parts)


def patch_fp_map_specs(t: str) -> str:
    """Bump applied-learning total and append new paths in FP_MAP_SECTION_SPECS."""
    # Find applied-learning object via regex
    m = re.search(
        r'\{"id":"applied-learning","title":"[^"]*","icon":"[^"]*","total":(\d+),"paths":\[(.*?)\]\}',
        t,
    )
    if not m:
        raise SystemExit("FP_MAP applied-learning not found")
    total = int(m.group(1))
    paths_raw = m.group(2)
    if any(p in paths_raw for p in NEW_PATHS):
        print("FP_MAP paths already present")
        # still ensure total 49
        old_obj = m.group(0)
        new_obj = re.sub(r'"total":\d+', '"total":49', old_obj, count=1)
        return t.replace(old_obj, new_obj, 1)

    # append paths (only live ones)
    extra = ",".join(json.dumps(p) for p in NEW_PATHS)
    new_paths = paths_raw + "," + extra if paths_raw.strip() else extra
    new_obj = (
        f'{{"id":"applied-learning","title":"Applied Learning Library","icon":"◧",'
        f'"total":49,"paths":[{new_paths}]}}'
    )
    # preserve original title/icon from match
    # rebuild from match groups more carefully
    full = m.group(0)
    # extract title and icon from full
    tm = re.search(r'"title":"([^"]*)"', full)
    im = re.search(r'"icon":"([^"]*)"', full)
    title = tm.group(1) if tm else "Applied Learning Library"
    icon = im.group(1) if im else "◧"
    new_obj = (
        f'{{"id":"applied-learning","title":"{title}","icon":"{icon}",'
        f'"total":49,"paths":[{new_paths}]}}'
    )
    return t.replace(full, new_obj, 1)


def patch_foundation(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if "light-logic-teaching-backwards" in t or "Light &amp; Logic articles" in t:
        print("foundation section already", rel)
    else:
        # Insert before closing of applied-learning body: after A41 nik, before </div></div></div></div>
        needle = (
            'creative-potential-with-nik-collection-7" class="ar-fp-mod-btn" data-fp-paid="1" '
            'data-fp-path="/blog-on-photography/creative-potential-with-nik-collection-7"'
        )
        idx = t.find(needle)
        if idx < 0:
            raise SystemExit(f"nik button not found in {rel}")
        # find end of that anchor: </a></div></div></div></div>
        end_marker = "</a></div></div></div></div>"
        end_idx = t.find(end_marker, idx)
        if end_idx < 0:
            raise SystemExit(f"end marker after nik not found in {rel}")
        # end_idx points at </a> of nik — insert after that </a>, before </div></div>...
        insert_pos = end_idx + len("</a>")
        section = foundation_section_html()
        t = t[:insert_pos] + section + t[insert_pos:]
        print("foundation HTML section added", rel)

    t = patch_fp_map_specs(t)
    t = patch_totals(t)

    # version note if present
    if t.startswith("<!--") and "Light & Logic" not in t[:800]:
        # prepend note into first comment if versioned
        pass

    p.write_text(t, encoding="utf-8")
    print("foundation totals/specs", rel)


def patch_meta(rel: str) -> None:
    p = base / rel
    if not p.exists():
        print("skip missing", rel)
        return
    t = p.read_text(encoding="utf-8")
    if LINKED[0]["path"] in t:
        print("meta already", rel)
        return
    inserts = []
    for x in LINKED:
        inserts.append(f'  "{x["path"]}": "{x["desc"]}",\n')
    block = "".join(inserts)
    anchor = '  "/blog-on-photography/creative-potential-with-nik-collection-7":'
    pos = t.find(anchor)
    if pos < 0:
        raise SystemExit(f"meta anchor missing in {rel}")
    # insert after the nik line
    nl = t.find("\n", pos)
    t = t[: nl + 1] + block + t[nl + 1 :]
    p.write_text(t, encoding="utf-8")
    print("meta added", rel)


def patch_longevity(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    t2 = t.replace("const APPLIED_LEARNING_TOTAL = 41;", "const APPLIED_LEARNING_TOTAL = 49;")
    if t2 == t:
        print("longevity already/no change", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print("longevity 41->49", rel)


def patch_badge_gates(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    t2 = t.replace("appliedLearning: 41,", "appliedLearning: 49,")
    if t2 == t:
        print("badge gates already/no change", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print("badge gates 41->49", rel)


def patch_do_next(rel: str) -> None:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    t2 = patch_totals(t)
    if t2 == t:
        print("do-next already/no change", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print("do-next totals", rel)


def main():
    for rel in [
        "lib/academy-applied-rps-catalog.js",
        "alanranger-modules/lib/academy-applied-rps-catalog.js",
    ]:
        patch_catalog(rel)

    for rel in [
        "lib/academy-module-meta-descriptions.js",
        "alanranger-modules/lib/academy-module-meta-descriptions.js",
    ]:
        patch_meta(rel)

    for rel in [
        "lib/academy-longevity-stats.js",
        "alanranger-modules/lib/academy-longevity-stats.js",
    ]:
        patch_longevity(rel)

    for rel in [
        "lib/academy-badge-gates.js",
        "alanranger-modules/lib/academy-badge-gates.js",
    ]:
        patch_badge_gates(rel)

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
        patch_do_next(rel)

    print("DONE")


if __name__ == "__main__":
    main()
