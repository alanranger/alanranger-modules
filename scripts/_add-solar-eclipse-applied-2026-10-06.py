from pathlib import Path

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")

# --- meta descriptions (parent + modules) ---
meta_insert = (
    '  "/blog-on-photography/how-to-photograph-a-solar-eclipse-uk": '
    '"How to photograph a solar eclipse safely from the UK — solar filters, '
    'camera and phone settings, composition tips, and future UK eclipse dates.",\n'
)
for rel in [
    "lib/academy-module-meta-descriptions.js",
    "alanranger-modules/lib/academy-module-meta-descriptions.js",
]:
    p = base / rel
    if not p.exists():
        print("skip missing", rel)
        continue
    t = p.read_text(encoding="utf-8")
    if "how-to-photograph-a-solar-eclipse-uk" in t:
        print("meta already", rel)
        continue
    lines = t.splitlines(True)
    out = []
    inserted = False
    for line in lines:
        out.append(line)
        if "/blog-on-photography/how-to-photograph-northern-lights" in line and not inserted:
            out.append(meta_insert)
            inserted = True
    if not inserted:
        raise SystemExit(f"northern-lights line not found in {rel}")
    p.write_text("".join(out), encoding="utf-8")
    print("meta added", rel)

# --- catalog modules copy ---
cat_parent = (base / "lib/academy-applied-rps-catalog.js").read_text(encoding="utf-8")
cat_mod = base / "alanranger-modules/lib/academy-applied-rps-catalog.js"
if "how-to-photograph-a-solar-eclipse-uk" not in cat_mod.read_text(encoding="utf-8"):
    # same patch as parent
    old = '''      {
        "path": "/blog-on-photography/how-to-photograph-northern-lights",
        "title": "How to Photograph the Northern Lights (Aurora Borealis)"
      }
    ]
  },
  {
    "label": "Close-Up & Food",'''
    new = '''      {
        "path": "/blog-on-photography/how-to-photograph-northern-lights",
        "title": "How to Photograph the Northern Lights (Aurora Borealis)"
      },
      {
        "path": "/blog-on-photography/how-to-photograph-a-solar-eclipse-uk",
        "title": "How to Photograph a Solar Eclipse (UK): Camera & Phone"
      }
    ]
  },
  {
    "label": "Close-Up & Food",'''
    t = cat_mod.read_text(encoding="utf-8")
    if old not in t:
        raise SystemExit("modules catalog pattern not found")
    cat_mod.write_text(t.replace(old, new, 1), encoding="utf-8")
    print("modules catalog patched")
else:
    print("modules catalog already has solar")

# --- dashboard snippets (parent + modules) ---
cube = (
    '                    <a href="https://www.alanranger.com/blog-on-photography/how-to-photograph-a-solar-eclipse-uk" '
    'class="ar-module-cube ar-applied-learning-cube status-not-opened" '
    'data-applied-id="landscape-photograph-solar-eclipse" '
    'title="How to Photograph a Solar Eclipse (UK): Camera &amp; Phone" '
    'aria-label="How to Photograph a Solar Eclipse (UK): Camera &amp; Phone">05</a>\n'
)
old_night_end = (
    'data-applied-id="landscape-northern-lights" '
    'title="How to Photograph the Northern Lights (Aurora Borealis)" '
    'aria-label="How to Photograph the Northern Lights (Aurora Borealis)">04</a>\n'
    '                  </div>\n'
    '                </div>\n'
    '\n'
    '                <div class="ar-applied-learning-category-row">\n'
    '                  <div class="ar-applied-learning-category-label">Close-Up &amp; Food</div>'
)
new_night_end = (
    'data-applied-id="landscape-northern-lights" '
    'title="How to Photograph the Northern Lights (Aurora Borealis)" '
    'aria-label="How to Photograph the Northern Lights (Aurora Borealis)">04</a>\n'
    + cube
    + '                  </div>\n'
    '                </div>\n'
    '\n'
    '                <div class="ar-applied-learning-category-row">\n'
    '                  <div class="ar-applied-learning-category-label">Close-Up &amp; Food</div>'
)

for rel in [
    "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
    "alanranger-modules/Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html",
]:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if "landscape-photograph-solar-eclipse" in t:
        print("dashboard cube already", rel)
    else:
        if old_night_end not in t:
            raise SystemExit(f"night end pattern not found in {rel}")
        t = t.replace(old_night_end, new_night_end, 1)
        print("dashboard cube added", rel)

    # totals 40 -> 41
    t2 = t
    t2 = t2.replace('data-total="40"', 'data-total="41"', 1)
    t2 = t2.replace("0/40 opened", "0/41 opened", 1)
    # BADGE_SECTION_TOTALS appliedLearning: 40
    t2 = t2.replace("appliedLearning: 40,", "appliedLearning: 41,", 1)
    # fallbacks in appliedLearningCatalogTotal
    t2 = t2.replace('getAttribute("data-total") || "40"', 'getAttribute("data-total") || "41"')
    t2 = t2.replace("totalSlots = 40;", "totalSlots = 41;")
    if t2 == t and "landscape-photograph-solar-eclipse" in t and 'data-total="41"' in t:
        print("totals already 41", rel)
    else:
        p.write_text(t2, encoding="utf-8")
        print("dashboard totals updated", rel)

print("DONE data edits")
