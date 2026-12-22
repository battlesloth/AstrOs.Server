"""Parse PLAN.md's Backlog section into items.json and a compact review view.

Usage: python3 -I parse_backlog.py <PLAN.md> <out items.json> [--start N] [--group TEXT]

By default items are numbered B001 onwards in file order, struck-through ones
included, as the 2026-12-20 triage numbered the server's Backlog.
--start N numbers from BN instead and gives struck-through items no id
(T-053, for AstrOs.ESP's Backlog). --group TEXT is the origin of items that
come before any "From ..." line. A top-level bullet that opens with
"**From " (AstrOs.ESP's "From the T-010 / T-011 reviews" list) is a group
too: its sub-bullets are items, up to the next top-level line.
"""
import argparse, json, re

ap = argparse.ArgumentParser()
ap.add_argument("plan")
ap.add_argument("out")
ap.add_argument("--start", type=int)
ap.add_argument("--group")
args = ap.parse_args()

src = open(args.plan).read().split("\n")
start = next(i for i, l in enumerate(src) if l.startswith("## Backlog"))
end = next(i for i, l in enumerate(src) if i > start and l.startswith("## "))
lines = src[start + 1:end]

items, group, inner, cur = [], args.group, None, None
for n, l in enumerate(lines, start=start + 2):
    if l.startswith("From ") or l.startswith("Open local branches"):
        group, inner, cur = l.rstrip(":"), None, None
        continue
    if l.startswith("- **From "):
        inner, cur = l[2:].replace("**", "").rstrip(":"), None
        continue
    if l.startswith("- ") or (inner and l.startswith("  - ")):
        if l.startswith("- "):
            inner = None
        cur = {"line": n, "group": inner or group, "text": l.lstrip()[2:], "subs": []}
        items.append(cur)
    elif cur is not None and l.strip():
        cur["subs"].append(l.strip())

next_n = args.start or 1
for it in items:
    t = it["text"]
    if args.start is not None and t.startswith("~~"):
        it["id"] = None
    else:
        it["id"] = f"B{next_n:03d}"
        next_n += 1
    it["closed"] = t.startswith("~~")
    m = re.match(r"(?:~~)?\*\*(.+?)\*\*", t)
    if m:
        it["title"] = m.group(1)
    else:
        it["title"] = re.split(r"(?<=[.:;])\s", t, 1)[0][:160]
    full = " ".join([t] + it["subs"])
    it["jeff"] = re.findall(r"Jeff[^)]{0,10}?\d{4}-\d{2}-\d{2}[^)]*\)?", full)[:3]
    it["chars"] = len(full)

json.dump(items, open(args.out, "w"), indent=1)
print(len(items), "items;", sum(i["closed"] for i in items), "closed")
