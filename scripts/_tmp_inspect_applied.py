"""Inspect applied learning totals and tracking hooks."""
from pathlib import Path
import re

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
cat = (base / "lib/academy-applied-rps-catalog.js").read_text(encoding="utf-8")
paths = re.findall(r'"path":\s*"(/blog-on-photography/[^"]+)"', cat)
# only APPLIED section - stop at RPS
# simpler: count between APPLIED_LEARNING_SECTIONS and RPS
part = cat.split("RPS_ITEMS")[0]
paths = re.findall(r'"path":\s*"(/blog-on-photography/[^"]+)"', part)
print("applied count", len(paths))
print("last 5:")
for p in paths[-5:]:
    print(" ", p)

dash = (base / "Squarespace Snippets/academy-dashboard-squarespace-snippet-v1.html").read_text(encoding="utf-8")
print("data-total=40 count", dash.count('data-total="40"'))
print("appliedLearning: 40 count", len(re.findall(r"appliedLearning:\s*40\b", dash)))
print("/40 opened", dash.count("/40 opened"))
print("0/40", dash.count("0/40"))

# meta file
meta = (base / "lib/academy-module-meta-descriptions.js").read_text(encoding="utf-8")
print("has northern", "northern-lights" in meta)
print("has solar", "solar-eclipse" in meta)

# tracking whitelist?
for pat in ["ALLOWED_APPLIED", "appliedIds", "APPLIED_IDS", "landscape-northern"]:
    print(pat, pat in dash)

# how appliedId derived
idx = dash.find("data-applied-id")
print("sample applied id derivation around beacon")
m = re.search(r"function markApplied|appliedId\s*=|data-applied-id", dash)
print("found", bool(m))

# alanranger-modules relationship
mod = base / "alanranger-modules"
print("modules is symlink?", mod.is_symlink() if mod.exists() else "missing")
print("modules catalog exists", (mod / "lib/academy-applied-rps-catalog.js").exists())
