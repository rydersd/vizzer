"""Rebuilds garden-demo.html from the garden template, with invented stories and no embedded fonts.

    python3 build_garden_demo.py path/to/template.html

The library, first made for the forest demo, is kept from the present garden-demo.html. The museum is made here, because the
library's epics are too small to show a formation.
"""
import json
import random
import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
# capability: (epic, stories, finished) ...; the capabilities it needs
MUSEUM = {
    "Collection": ([("Object records", 26, 26), ("Photographs", 14, 11), ("Provenance", 9, 6)], []),
    "Conservation": ([("Condition reports", 18, 12), ("Treatments", 7, 2)], ["Collection"]),
    "Exhibitions": ([("Floor plans", 21, 9), ("Labels", 12, 4), ("Lighting", 5, 0)], ["Collection", "Conservation"]),
    "Tickets": ([("Timed entry", 13, 13), ("Members", 6, 6)], []),
    "Loans": ([("Requests", 16, 5), ("Couriers", 6, 0)], ["Collection", "Conservation"]),
    "Visitors": ([("Audio guide", 11, 7), ("Wayfinding", 4, 3)], ["Exhibitions", "Tickets"]),
    "Shop": ([("Stock", 8, 0)], ["Tickets"]),
    "Archive": ([("Letters", 32, 19)], ["Collection"]),
}
VERBS = "Add Show Sort Find Check Print Share Date Move Name Count Mark".split()


def museum():
    chance, caps, made = random.Random(7), [], {}
    for cap, (epics, needs) in MUSEUM.items():
        stories = []
        for epic, count, finished in epics:
            mine = []
            for i in range(count):
                deps = []
                if i and chance.random() < .45:
                    deps.append(chance.choice(mine[: max(1, i // 3)])["id"])
                if needs and chance.random() < .12:
                    deps.append(chance.choice(made[chance.choice(needs)][:20])["id"])
                mine.append({"id": f"{cap}-{epic}-{i}".lower().replace(" ", "-"),
                             "title": f"{VERBS[i % len(VERBS)]} {epic.lower()}" + (f", part {i // len(VERBS) + 1}" if i >= len(VERBS) else ""),
                             "deps": deps, "tree": f"{cap}-{epic}", "epic": f"{cap}-{epic}", "epicTitle": epic, "done": i < finished})
            stories += mine
        made[cap] = stories
        caps.append({"id": cap.lower(), "title": cap, "stories": stories})
    done = {s["id"] for c in caps for s in c["stories"] if s["done"]}
    for story in (s for c in caps for s in c["stories"]):
        waits = any(d not in done for d in story["deps"])
        story["state"] = "done" if story["done"] else "waiting" if waits else "open"
        story["status"] = "shipped" if story["done"] else "ready"
    return {"name": "A made-up museum", "caps": caps}


_, *library = json.loads(re.search(r"^const DATA=(.*);$", (HERE / "garden-demo.html").read_text(), re.M).group(1))
page = Path(sys.argv[1]).read_text()
for name in ('"Eaves",', '"DIN",'):
    page = page.replace(name, "")  # a font with the same name may be installed
page = page.replace("px DIN,", "px ").replace("/*FONTS*/", "").replace("/*DATA*/", json.dumps([museum(), *library]))
(HERE / "garden-demo.html").write_text(page)
