# -*- coding: utf-8 -*-
"""Move Light & Logic out of Editing & Workflow grid into its own sibling section."""
from pathlib import Path
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
rels = [
    "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
    "alanranger-modules/Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
]

# Match nested Light & Logic block currently sitting inside Editing mod-grid
# Pattern: after Nik </a>, Light sec, then </div></div> closing Editing grid+sec
section_re = re.compile(
    r'(</a>)'  # end of Nik A41
    r'(<div class="ar-fp-sec"><div class="ar-fp-sec-head"><span>◧</span> Light &amp; Logic articles</div>'
    r'<div class="ar-fp-mod-grid">.*?</div></div>)'  # light sec (non-greedy to first close of its grid+sec)
    r'(</div></div>)',  # Editing grid + sec close that should come BEFORE light
    re.DOTALL,
)


def fix(text: str) -> str:
    m = section_re.search(text)
    if not m:
        # Already fixed?
        if 'Light &amp; Logic articles</div><div class="ar-fp-mod-grid">' in text:
            # Check nesting: Nik </a> immediately followed by Light sec = still nested
            if re.search(
                r'creative-potential-with-nik-collection-7.*?</a><div class="ar-fp-sec"><div class="ar-fp-sec-head"><span>◧</span> Light &amp; Logic',
                text,
                re.DOTALL,
            ):
                raise SystemExit("nested pattern not matched by regex — inspect manually")
            print("already sibling (no Nik→Light adjacency)")
            return text
        raise SystemExit("Light & Logic section not found")

    nik_close, light_sec, editing_close = m.group(1), m.group(2), m.group(3)
    # Correct order: close Nik, close Editing grid+sec, then Light as sibling
    replacement = nik_close + editing_close + light_sec
    return text[: m.start()] + replacement + text[m.end() :]


for rel in rels:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    t2 = fix(t)
    if t2 == t:
        print("no change", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print("fixed nesting", rel)

    # verify: Editing closes before Light
    t = p.read_text(encoding="utf-8")
    nik = t.find("creative-potential-with-nik-collection-7")
    light = t.find("Light &amp; Logic articles")
    between = t[nik:light]
    # After Nik </a> should see </div></div> before Light
    a_end = between.rfind("</a>")
    after_a = between[a_end + 4 : a_end + 4 + 40]
    ok = after_a.startswith("</div></div><div class=\"ar-fp-sec\"") or after_a.startswith(
        '</div></div><div class="ar-fp-sec"'
    )
    print("  after Nik </a>:", repr(after_a[:50]), "OK" if ok else "BAD")
