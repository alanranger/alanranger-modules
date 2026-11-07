# -*- coding: utf-8 -*-
"""Fix browse-modules Applied Learning tile colour + click tracking."""
from pathlib import Path

base = Path(r"G:\Dropbox\alan ranger photography\Website Code\Academy\alanranger-academy-assesment")
rels = [
    "Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
    "alanranger-modules/Squarespace Snippets/academy-foundation-page-squarespace-snippet-v1.html",
]

# data-applied-id map for Light & Logic (match dashboard)
APPLIED_IDS = {
    "/blog-on-photography/photography-teaching-has-it-backwards": "light-logic-teaching-backwards",
    "/blog-on-photography/youtube-photography-cant-replace-teaching": "light-logic-youtube-cant-see",
    "/blog-on-photography/simplifying-your-photography-composition": "light-logic-emptiness",
    "/blog-on-photography/the-art-of-slow-photography": "light-logic-stillness",
    "/blog-on-photography/what-a-good-photograph-looks-like": "light-logic-standards",
    "/blog-on-photography/photography-gear-isnt-the-problem": "light-logic-gear",
}

OLD_APPLY = """function applyOpenedPills(openedSet){
    document.querySelectorAll("#ar-foundation-hub [data-fp-tracked='1'],#ar-foundation-hub [data-fp-resource='1']").forEach(function(el){
      var p = el.getAttribute("data-fp-path");
      if (p && openedSet.has(normalizePath(p))) el.classList.add("is-opened");
    });
  }"""

NEW_APPLY = """function applyOpenedPills(openedSet){
    document.querySelectorAll("#ar-foundation-hub [data-fp-tracked='1'],#ar-foundation-hub [data-fp-resource='1'],#ar-foundation-hub [data-fp-paid='1']").forEach(function(el){
      var p = el.getAttribute("data-fp-path");
      if (p && openedSet.has(normalizePath(p))) el.classList.add("is-opened");
    });
  }
  function buildAppliedLearningOpenedPathSet(normalized){
    var set = new Set();
    var opened = (normalized && normalized.arAcademy && normalized.arAcademy.appliedLearning && normalized.arAcademy.appliedLearning.opened) || {};
    Object.keys(opened).forEach(function(k){
      var nk = normalizePath(k);
      if (nk && nk.indexOf("/blog-on-photography/") === 0) set.add(nk);
      var rec = opened[k];
      var url = rec && (rec.url || rec.href || "");
      if (!url) return;
      try {
        var path = url.indexOf("http") === 0 ? new URL(url).pathname : url;
        var np = normalizePath(path);
        if (np) set.add(np);
      } catch (err) { /* ignore bad url */ }
    });
    return set;
  }
  function mergeOpenedSets(a, b){
    var out = new Set(a || []);
    if (b && b.forEach) b.forEach(function(p){ out.add(p); });
    return out;
  }"""

OLD_PAINT = """    var openedSet = buildOpenedSet(normalized);
    var openedCount = countFoundationOpens(openedSet);
    var lockPaid = shouldLockPaidResources(member, engagement);
    var trial = isTrialMember(member, engagement);
    applyOpenedPills(openedSet);"""

NEW_PAINT = """    var openedSet = mergeOpenedSets(buildOpenedSet(normalized), buildAppliedLearningOpenedPathSet(normalized));
    var openedCount = countFoundationOpens(openedSet);
    var lockPaid = shouldLockPaidResources(member, engagement);
    var trial = isTrialMember(member, engagement);
    applyOpenedPills(openedSet);"""

# Insert click wiring after wirePaidLockClicks function
OLD_WIRE_PAID = """function wirePaidLockClicks(){
    document.querySelectorAll("#ar-foundation-hub [data-fp-paid='1']").forEach(function(linkEl){
      if (linkEl.getAttribute("data-fp-paid-lock-wired") === "true") return;
      linkEl.addEventListener("click", function(event){
        if (linkEl.getAttribute("aria-disabled") !== "true" && linkEl.getAttribute("href")) return;
        if (event) { event.preventDefault(); event.stopPropagation(); }
        showPaidOnlyAccessMessage();
      });
      linkEl.setAttribute("data-fp-paid-lock-wired", "true");
    });
  }"""

NEW_WIRE_PAID = """function wirePaidLockClicks(){
    document.querySelectorAll("#ar-foundation-hub [data-fp-paid='1']").forEach(function(linkEl){
      if (linkEl.getAttribute("data-fp-paid-lock-wired") === "true") return;
      linkEl.addEventListener("click", function(event){
        if (linkEl.getAttribute("aria-disabled") !== "true" && linkEl.getAttribute("href")) return;
        if (event) { event.preventDefault(); event.stopPropagation(); }
        showPaidOnlyAccessMessage();
      });
      linkEl.setAttribute("data-fp-paid-lock-wired", "true");
    });
  }
  function fpMemberIdFromRuntime(){
    try {
      var member = fpRuntime && fpRuntime.member;
      if (!member) return "";
      return String(member.id || (member.data && member.data.id) || "");
    } catch (err) {
      return "";
    }
  }
  function wireAppliedLearningOpenTracking(){
    var TRACK_URL = API_BASE + "/api/academy/track-tile-open";
    document.querySelectorAll("#ar-fp-zone-applied [data-fp-paid='1'][data-fp-path]").forEach(function(linkEl){
      if (linkEl.getAttribute("data-fp-applied-track-wired") === "true") return;
      linkEl.addEventListener("click", function(){
        if (linkEl.getAttribute("aria-disabled") === "true" || !linkEl.getAttribute("href")) return;
        var path = normalizePath(linkEl.getAttribute("data-fp-path") || "");
        if (!path) return;
        var appliedId = linkEl.getAttribute("data-applied-id") || path;
        linkEl.classList.add("is-opened");
        var memberId = fpMemberIdFromRuntime();
        if (!memberId || typeof fetch !== "function") return;
        fetch(TRACK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          keepalive: true,
          mode: "cors",
          body: JSON.stringify({
            member_id: memberId,
            section: "appliedLearning",
            key: appliedId,
            title: linkEl.getAttribute("data-fp-tip-head") || linkEl.getAttribute("title") || "",
            url: linkEl.getAttribute("href") || (SITE + path),
            category: "applied-learning"
          })
        }).catch(function(){ /* best-effort */ });
      });
      linkEl.setAttribute("data-fp-applied-track-wired", "true");
    });
  }"""

# Ensure wireAppliedLearningOpenTracking is called near wirePaidLockClicks call site
CALL_OLD = "wirePaidLockClicks();"
CALL_NEW = "wirePaidLockClicks();\n    wireAppliedLearningOpenTracking();"


def add_applied_ids(html: str) -> str:
    for path, aid in APPLIED_IDS.items():
        # insert data-applied-id after data-fp-paid="1" on matching path button
        needle = f'data-fp-paid="1" data-fp-path="{path}"'
        repl = f'data-fp-paid="1" data-applied-id="{aid}" data-fp-path="{path}"'
        if f'data-applied-id="{aid}"' in html:
            continue
        if needle not in html:
            raise SystemExit(f"missing button for {path}")
        html = html.replace(needle, repl, 1)
    return html


def bump_version(html: str) -> str:
    if "FP 1.0.58:" in html:
        return html
    return html.replace(
        "<!-- FP 1.0.57 — Foundation course map (/academy/online-photography-course)\n"
        "     FP 1.0.57:",
        "<!-- FP 1.0.58 — Foundation course map (/academy/online-photography-course)\n"
        "     FP 1.0.58: Applied Learning tiles paint is-opened + click track-tile-open (fixes A42+ colour/tracking on browse modules).\n"
        "     FP 1.0.57:",
        1,
    )


for rel in rels:
    p = base / rel
    t = p.read_text(encoding="utf-8")
    if "buildAppliedLearningOpenedPathSet" in t and 'data-fp-paid=\'1\']").forEach' in t.replace(" ", ""):
        # still may need applyOpenedPills update
        pass

    if OLD_APPLY not in t:
        if 'data-fp-paid=\'1\']' in t or '[data-fp-paid="1"]' in t and "buildAppliedLearningOpenedPathSet" in t:
            print("applyOpenedPills already patched?", rel)
        else:
            raise SystemExit(f"OLD_APPLY not found in {rel}")
    else:
        t = t.replace(OLD_APPLY, NEW_APPLY, 1)
        print("patched applyOpenedPills", rel)

    if OLD_PAINT not in t:
        if "buildAppliedLearningOpenedPathSet(normalized)" in t:
            print("paint already patched", rel)
        else:
            raise SystemExit(f"OLD_PAINT not found in {rel}")
    else:
        t = t.replace(OLD_PAINT, NEW_PAINT, 1)
        print("patched paintFoundationState", rel)

    if "wireAppliedLearningOpenTracking" not in t:
        if OLD_WIRE_PAID not in t:
            raise SystemExit(f"OLD_WIRE_PAID not found in {rel}")
        t = t.replace(OLD_WIRE_PAID, NEW_WIRE_PAID, 1)
        print("added wireAppliedLearningOpenTracking", rel)
    else:
        print("wire already present", rel)

    # call site — only add if missing
    if "wireAppliedLearningOpenTracking();" not in t:
        # find wirePaidLockClicks(); call (not the function def)
        idx = t.find("function wirePaidLockClicks")
        # search calls after END of function - look for standalone call
        call_idx = t.find("\n    wirePaidLockClicks();\n", idx + 10)
        if call_idx < 0:
            call_idx = t.find("wirePaidLockClicks();", idx + 200)
            if call_idx < 0:
                raise SystemExit(f"call site not found in {rel}")
            # replace first call after function body
            # find all - use last occurrence in boot path
        # Prefer boot path: after lockPaidResourceTiles wiring area
        # Replace only the invocation that sits with other wire* calls
        marker = "    wirePaidLockClicks();\n"
        if marker in t:
            t = t.replace(marker, "    wirePaidLockClicks();\n    wireAppliedLearningOpenTracking();\n", 1)
            print("wired call site", rel)
        else:
            raise SystemExit(f"call marker missing in {rel}")
    else:
        print("call site ok", rel)

    # SITE constant used in wire — ensure exists
    if "var SITE =" not in t and "SITE +" in t:
        # add near API_BASE
        t = t.replace(
            'var API_BASE = "https://alanranger-modules.vercel.app";',
            'var API_BASE = "https://alanranger-modules.vercel.app";\n  var SITE = "https://www.alanranger.com";',
            1,
        )
        print("added SITE", rel)

    t = add_applied_ids(t)
    t = bump_version(t)
    p.write_text(t, encoding="utf-8")
    print("saved", rel)
