"""Parse PLAN.md's Backlog section into items.json and a compact review view."""
import json, re, sys

src = open(sys.argv[1]).read().split("\n")
start = next(i for i, l in enumerate(src) if l.startswith("## Backlog"))
end = next(i for i, l in enumerate(src) if i > start and l.startswith("## "))
lines = src[start + 1:end]

items, group, cur = [], None, None
for n, l in enumerate(lines, start=start + 2):
    if l.startswith("From ") or l.startswith("Open local branches"):
        group = l.rstrip(":")
        cur = None
        continue
    if l.startswith("- "):
        cur = {"line": n, "group": group, "text": l[2:], "subs": []}
        items.append(cur)
    elif cur is not None and l.strip():
        cur["subs"].append(l.strip())

for i, it in enumerate(items, 1):
    it["id"] = f"B{i:03d}"
    t = it["text"]
    it["closed"] = t.startswith("~~")
    m = re.match(r"(?:~~)?\*\*(.+?)\*\*", t)
    if m:
        it["title"] = m.group(1)
    else:
        it["title"] = re.split(r"(?<=[.:;])\s", t, 1)[0][:160]
    full = " ".join([t] + it["subs"])
    it["jeff"] = re.findall(r"Jeff[^)]{0,10}?\d{4}-\d{2}-\d{2}[^)]*\)?", full)[:3]
    it["chars"] = len(full)

json.dump(items, open(sys.argv[2], "w"), indent=1)
print(len(items), "items;", sum(i["closed"] for i in items), "closed")
