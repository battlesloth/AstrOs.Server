"""Write .docs/BACKLOG.md from both repos' PLAN.md Backlogs and triage.txt (T-053).

Usage: python3 -I make_backlog.py <PLAN.md> <ESP PLAN.md> <triage.txt> <out BACKLOG.md>

It reads the Backlogs as they stood before T-053 moved them, so once the
PLAN.md files point at BACKLOG.md, pass copies from before the move
(git show <rev>:PLAN.md). Server items keep the 2026-12-20 triage's ids;
AstrOs.ESP's take B346 onwards. Asserts that every triaged id is an item in
the output or a Close line, and that the output holds (open items - Close
lines) items.
"""
import ast, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ESP_START = 346
ESP_ARGS = ["--start", str(ESP_START), "--group", "AstrOs.ESP backlog"]
PRIS = ["P1", "P2", "P3", "Close"]
ITEM_RE = re.compile(r"^- \*\*B[0-9]{3}\*\*", re.M)


def gen_cats():
    """The area names and their order, from gen.py (the triage page's generator)."""
    tree = ast.parse(open(os.path.join(HERE, "gen.py")).read())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "CATS" for t in node.targets):
            return ast.literal_eval(node.value)
    raise SystemExit("gen.py has no CATS")


CATS = gen_cats()

# The free-standing "Cross-repo" paragraph after AstrOs.ESP's last item is about
# the master's 1 s serial read, so it moves to that item as a sub-bullet.
CROSS_REPO = "Cross-repo: measured 2026-09-07"
ONE_SECOND = "**The master holds every server command for 1 s.**"

# The hand pass: facts that only a merged duplicate held, added to its survivor
# after its "Also logged as" line. Each line is relative to the item's
# sub-bullets.
HAND = {
    "B008": [
        "- B273 names the cell and the fix: `AstrosPlaylistRow`'s actions cell is "
        '`<td class="flex flex-row justify-end">`; move the flex onto a `<div>` inside the `<td>`.',
    ],
    "B010": [
        "- B321 is the \"Upload mode can't detect a downgrade\" item: comparing against `uploadedFile.version` "
        'would reverse the store\'s deliberate "no-op in upload mode", so that part is Jeff\'s call.',
    ],
    "B014": [
        "- `GET /api/settings?key=apikey` answers 500 when the setting was never saved; a missing setting "
        "should be a handled state (B158).",
        "- `GET /api/scripts` with no `?id=` answers 500: a missing id should be a 400 and an unknown one a 404. "
        "Check the other single-resource GETs (B281; seen again as 1.3.0-RC.2 regression issue 46).",
        "- The repositories too: `get*ByAddress`/`get*ByController` use `executeTakeFirstOrThrow`, so the "
        "`=== null` guards in `handlePollResponse`/`handleConfigSync` are dead, and every poll from a controller "
        "with no location logs two errors, about every 4 s. Use the nullable `find*` variants T-001 added, "
        "as `handlePollNak` does (B155, B164).",
    ],
    "B019": [
        "- Copy in `AstrosScriptRow.vue` is a plain `<button>`, not an `AstrosWriteButton`, so it also stays "
        "enabled during a flash (the API answers 423); make it a write button like New (B264).",
        "- Copy has no in-flight guard, so a double click makes two copies (B264).",
    ],
    "B028": [
        "- A point box pressed and let go just above its top (the row's top 5 px) or below its bottom, with no "
        "sideways move past the drag threshold, also taps the row and opens Add. B089's fix: the row's tap skips "
        "presses that began on a box, as `ownsPress` does for the control.",
        "- A tap released past 600 s opens Add at up to about 622 s (at the farthest zoom); every dialog refuses "
        "a time over 600 on Save. B126's fix: return early in `PixiChannelEventRow`'s tap when `localPos.x` is "
        "outside 0 to the timeline's width.",
    ],
    "B032": [
        "- B221: `DB_NEWER_THAN_SERVER` is the only mode in which `check-session` answers 503, so while the "
        "database is incompatible every fresh navigation lands on `/auth`. A possible fix: skip the redirect on "
        "a 503 that carries `reasonCode`.",
    ],
    "B042": [
        "- B212: the read-only gate misses it too. `BLOCKED_GET_PATHS` blocks `/scripts/run` and "
        "`/playlists/run` but not `GET /remotecontrol`, which calls the same `runScript`/`runPlaylist`, so in "
        "read-only mode the remote can still dispatch.",
    ],
    "B047": [
        "- B279: a 500 shows the headers, no rows and no message; read-only scenario 1 does exactly this.",
    ],
    "B058": [
        "- Earlier counts: about 85 (B109, 2026-12-05) and 89 (B189, 2026-09-28; B234, 2026-10-27, checked "
        "with pino 8.21).",
        "- B234 counted 7 sites with a template message plus `err`: `playlist_repository.ts` ×6 and "
        "`api_server.ts`.",
        "- Sites the duplicates name: `animation_queue.ts:158` (a failed panic broadcast), "
        "`settings_repository.ts:15,33` and `ScriptRepository.loadScript` (B109, B280).",
    ],
    "B073": [
        '- Release-time messages repeat the default name too: "…, channel 1 (Channel 1)" (B147).',
    ],
    "B095": [
        "- B122's fix: pass the function itself to both `addEventListener` and `removeEventListener`.",
        "- The scripter's `wheel` listener has a sibling problem: `onUnmounted` removes it through "
        "`pixiContainer.value`, which Vue has already set to null, so the removal never runs. Harmless, since "
        "the element goes with its listeners, but the code claims it (B122).",
        "- `onUnmounted` never clears `channelEventBoxes` either (B129).",
        "- B129's other silent failures near the timeline:",
        "  - `PixiChannelEvent.loadAsset` has no rejection handler, and throws in its callback when Pixi "
        "resolves an alias as `null` (`new Sprite(null)`). One bad bundle asset rejects `loadAssets` and leaves "
        'the "Loading..." modal up.',
        "  - `ScripterView.doAddEvent` ignores `result.success`, so a refused event still gets a box "
        "(typed `NONE`).",
        "  - `useEventBoxes` returns silently when a channel or event isn't found.",
        '  - `AstrosPixiView.doAddEvent` reports a missing app as "row container not found".',
    ],
    "B107": [
        "- B012: in `STARTUP_OPEN_FAILED` read-only mode, `loadLocations()` throws on the empty fallback "
        "database, so Panic Stop reaches no controller and answers 500 (1.3.0-RC.1 regression issue 18). "
        "Pre-existing since `4eea155f` (2026-04-25).",
        "- B012's fix, if ever wanted: fall back to the master's sentinel address plus every MAC that sent a "
        "POLL_ACK this session. Jeff, 2026-12-14, on that mode alone: likely never (\"No one should be running "
        'scripts when they update the server").',
    ],
    "B150": [
        "- B156 names the component, `AstrosToastContainer`, and the Sync warnings among the toasts it "
        "doesn't announce.",
    ],
    "B154": [
        "- B192: after the worker dies, every queued dispatch (`dispatchScriptFromQueue`) posts to the dead "
        'worker while the log still says "dispatching script", and its catch logs `${error}` only, with no '
        "stack, script or locations.",
    ],
    "B162": [
        "- B172: `AstrosScriptTestModal.runClicked` closes the modal whatever `runScript` returns, so a failed "
        "run shows nothing; since T-040 only a firmware refusal warns. Check `result.success` and toast on "
        "failure.",
    ],
    "B220": [
        "- B227: the serial worker can't start under `npm run start:tsx` either. The worker thread doesn't "
        "inherit tsx's loader, so `src/background_tasks/serial_worker.js` fails with `Cannot find module "
        "'…/src/logger.js'`. Dev only; bench serial work needs `npm run build && npm run start`.",
    ],
    "B224": [
        "- B294: the leak matters only to tests that boot twice, and a read that throws after T-016's "
        "post-restore reopen lands in this catch too.",
    ],
    "B267": [
        "- B268: other tests in the file fail now and then too (cause unknown; the file was unchanged from "
        "`develop`). Every symptom is a leftover or late fake timer under full-suite load:",
        '  - 2026-11-22: "bus.send throws on resend path (per-chunk timeout): rejects with bus_send_failed '
        'without uncaughtException" failed once, in 13 ms (the log was not kept). It then passed 5/5 alone and '
        "in the next full run.",
        '  - 2026-11-23: "successful BEGIN_ACK clears the begin-timeout timer (no leak)" failed once: '
        "`vi.getTimerCount()` was 2, not 1, right after BEGIN was sent, so the un-awaited driver rejected and "
        "the test hung to its 5 s limit. The next four full runs passed.",
        '  - 2026-11-27: "successful END_ACK clears the end-timeout timer (no leak)" failed once, in 34 ms, in '
        "a full run on `develop` just after #141 and #142 merged: `vi.getTimerCount()` was 1, not 0. It passed "
        "3/3 alone and in the next full run. That day the `end_timeout` and `begin_timeout` tests also hit the "
        "5 s limit in full runs (5029 ms, 5013 ms).",
    ],
}


def raw_subs(src, line):
    """The lines under the item that starts on `line` (1-based), as written, dedented to its level."""
    head = src[line - 1]
    indent = len(head) - len(head.lstrip())
    out = []
    for l in src[line:]:
        if l.strip() and len(l) - len(l.lstrip()) <= indent:
            break
        out.append(l[indent:] if l.strip() else "")
    while out and not out[-1]:
        out.pop()
    return out


def parse(plan, extra):
    text = open(plan).read()
    if re.search(r"^## Backlog.*\n+Moved to ", text, re.M):
        raise SystemExit(f"{plan}: its Backlog has moved; pass the PLAN.md from before T-053 "
                         "(git show <rev>:PLAN.md)")
    fd, path = tempfile.mkstemp(suffix=".json")
    os.close(fd)
    try:
        subprocess.run([sys.executable, "-I", os.path.join(HERE, "parse_backlog.py"), plan, path, *extra],
                       check=True, stdout=subprocess.DEVNULL)
        items = json.load(open(path))
    finally:
        os.remove(path)
    src = text.split("\n")
    for it in items:
        it["raw"] = raw_subs(src, it["line"])
    return items


def num(iid):
    return int(iid[1:])


def main(plan, esp_plan, triage, out_path):
    all_server = parse(plan, [])
    all_esp = parse(esp_plan, ESP_ARGS)
    server = [i for i in all_server if not i["closed"] and not i["group"].startswith("Open local")]
    esp = [i for i in all_esp if not i["closed"]]
    top = max(num(i["id"]) for i in all_server)
    assert ESP_START == top + 1, f"server ids end at B{top:03d}; ESP ids must start right after"
    assert all(i["id"] is None for i in all_esp if i["closed"]), "a struck-through ESP item got an id"

    # Attach the "Cross-repo" paragraph to the 1 s item by hand (see CROSS_REPO).
    holders = [i for i in esp if any(s.startswith(CROSS_REPO) for s in i["subs"])]
    assert len(holders) == 1, f"expected one item holding the Cross-repo paragraph, got {len(holders)}"
    para = next(s for s in holders[0]["subs"] if s.startswith(CROSS_REPO))
    holders[0]["subs"].remove(para)
    targets = [i for i in esp if i["text"] == ONE_SECOND]
    assert len(targets) == 1, "expected one 'master holds every server command for 1 s' item"
    targets[0]["moved"] = ["  - " + para]

    open_items = server + esp
    for it in open_items:
        assert [l.strip() for l in it["raw"] if l.strip()] == it["subs"], f"{it['id']}: raw lines differ"
        assert not it["raw"] or it["raw"][0].startswith("  - "), f"{it['id']}: starts with a paragraph"

    tri = {}
    for n, line in enumerate(open(triage), 1):
        line = line.rstrip("\n")
        if not line or line.startswith("#"):
            continue
        iid, cat, pri, note = (line.split("|", 3) + [""])[:4]
        assert iid not in tri, f"triage line {n}: {iid} twice"
        assert cat in CATS, f"triage line {n}: unknown area {cat}"
        assert pri in PRIS, f"triage line {n}: unknown priority {pri}"
        tri[iid] = (cat, pri, note)

    ids = [i["id"] for i in open_items]
    assert len(set(ids)) == len(ids), "an id appears twice"
    missing, extra = sorted(set(ids) - tri.keys()), sorted(tri.keys() - set(ids))
    assert not missing and not extra, f"open items without a triage line {missing}; triage lines naming no open item {extra}"

    also, closed = {}, []
    for iid, (_, pri, note) in tri.items():
        if pri != "Close":
            continue
        m = re.match(r"(?:Merged into|Duplicate of) (B\d{3})\b", note)
        if m:
            assert tri[m.group(1)][1] != "Close", f"{iid} merges into {m.group(1)}, which is closed"
            also.setdefault(m.group(1), []).append(iid)
        else:
            closed.append(iid)
    assert set(HAND) <= set(also), f"hand-pass facts for ids with no merged duplicate: {sorted(set(HAND) - set(also))}"

    items = [i for i in open_items if tri[i["id"]][1] != "Close"]
    next_id = max(top, max(num(i["id"]) for i in all_esp if i["id"])) + 1
    lines = [
        "# Backlog",
        "",
        "Open findings from AstrOs.Server and AstrOs.ESP that no release has taken yet, by area; within an area "
        "P1 (next) comes first, then P2 (soon) and P3 (someday). 1.4's work lives in `.docs/releases/1.4/`.",
        f"A new finding goes in its area with the next B-id, and ids are never reused. Next id: B{next_id:03d}",
    ]
    for key, name in CATS.items():
        section = sorted((i for i in items if tri[i["id"]][0] == key),
                         key=lambda i: (PRIS.index(tri[i["id"]][1]), num(i["id"])))
        if not section:
            continue
        lines += ["", f"## {name}", ""]
        for it in section:
            lines.append(f"- **{it['id']}** · {tri[it['id']][1]} · {it['text']}")
            lines.append("  - From " + re.sub(r"^From (the )?", "", it["group"]))
            lines += it["raw"] + it.get("moved", [])
            if it["id"] in also:
                lines.append("  - Also logged as " + ", ".join(sorted(also[it["id"]], key=num)))
            lines += ["  " + l for l in HAND.get(it["id"], [])]
    text = "\n".join(lines) + "\n"

    # Coverage: every triaged id is an item in the output or a Close line.
    written = set(re.findall(r"^- \*\*(B[0-9]{3})\*\*", text, re.M))
    uncovered = sorted(i for i in tri if i not in written and tri[i][1] != "Close")
    assert not uncovered, f"triaged but neither written nor closed: {uncovered}"
    assert not any(tri[i][1] == "Close" for i in written), "a closed id was written as an item"
    # Counts: items in the output = open items - Close lines.
    n_close = sum(p == "Close" for _, p, _ in tri.values())
    assert len(items) == len(open_items) - n_close
    assert len(ITEM_RE.findall(text)) == len(items) == len(written)

    open(out_path, "w").write(text)
    n_server = sum(1 for i in items if num(i["id"]) < ESP_START)
    n_merged = sum(len(v) for v in also.values())
    print(f"{len(items)} items written: {n_server} server, {len(items) - n_server} AstrOs.ESP "
          f"(open: {len(server)} server, {len(esp)} AstrOs.ESP; Close lines: {n_close})")
    print(f"{n_merged} merged into {len(also)} survivors; {len(closed)} closed without merging:")
    for iid in closed:
        print(f"  {iid}: {tri[iid][2]}")
    print(f"next id: B{next_id:03d}")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
