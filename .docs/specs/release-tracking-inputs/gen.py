"""Join PLAN.md's Backlog items with triage.txt into data.json for the triage page.

Usage: python3 -I gen.py <PLAN.md> <triage.txt> <initiatives.txt> <out data.json>
Fails if an open item has no triage line, or a triage line names no open item.
"""
import json, re, sys, subprocess, os

here = os.path.dirname(os.path.abspath(__file__))
items_path = os.path.join(os.environ.get("TMPDIR", "/tmp"), "backlog-items.json")
subprocess.run([sys.executable, "-I", os.path.join(here, "parse_backlog.py"), sys.argv[1], items_path],
               check=True, stdout=subprocess.DEVNULL)
items = [i for i in json.load(open(items_path))
         if not i["closed"] and not i["group"].startswith("Open local")]

CATS = {
    "UPL": "Scripts: save, validation and upload",
    "SER": "Serial link and controller commands",
    "RC": "Remote control and Stop All",
    "LOG": "Logging and diagnostics",
    "SCR": "Scripter and timeline",
    "REP": "Script repair and channel lifecycle",
    "PL": "Playlists and the queue",
    "MOD": "Modules page and config sync",
    "FW": "Firmware flashing",
    "DB": "Database, migrations and read-only mode",
    "ERR": "Error handling and messages",
    "SEC": "Security and auth",
    "DEP": "Deployment and container",
    "ESP": "AstrOs.ESP (firmware repo)",
    "A11Y": "Accessibility (the a11y pass)",
    "UI": "Layout, copy and i18n",
    "DEV": "Tests, CI, tooling and docs",
    "HEALTH": "Code health: types and refactors",
}
PRIS = ["P1", "P2", "P3", "Close"]

tri = {}
for n, line in enumerate(open(sys.argv[2]), 1):
    line = line.rstrip("\n")
    if not line or line.startswith("#"):
        continue
    iid, cat, pri, note = (line.split("|", 3) + [""])[:4]
    assert iid not in tri, f"line {n}: {iid} twice"
    assert cat in CATS, f"line {n}: unknown category {cat}"
    assert pri in PRIS, f"line {n}: unknown priority {pri}"
    tri[iid] = (cat, pri, note)

ids = {i["id"] for i in items}
missing, extra = sorted(ids - tri.keys()), sorted(tri.keys() - ids)
assert not missing and not extra, f"missing {missing}, extra {extra}"

INITS, init_of = {}, {}
for line in open(sys.argv[3]):
    if not line.strip() or line.startswith("#"):
        continue
    key, name, existing, ids_ = line.rstrip("\n").split("|")
    INITS[key] = {"name": name, "existing": existing}
    for iid in ids_.split():
        assert iid in tri, f"initiative {key}: {iid} is not an open item"
        assert iid not in init_of, f"{iid} is in {init_of.get(iid)} and {key}"
        init_of[iid] = key

out = []
for it in items:
    cat, pri, note = tri[it["id"]]
    out.append({
        "id": it["id"], "line": it["line"],
        "group": re.sub(r"^From (the )?", "", it["group"]),
        "title": it["title"],
        "full": "\n".join([it["text"]] + it["subs"]),
        "cat": cat, "pri": pri, "note": note, "init": init_of.get(it["id"], ""),
    })
json.dump({"cats": CATS, "pris": PRIS, "inits": INITS, "items": out}, open(sys.argv[4], "w"), ensure_ascii=False)
counts = {p: sum(o["pri"] == p for o in out) for p in PRIS}
print(len(out), "items", counts, {k: sum(o["init"] == k for o in out) for k in INITS})
