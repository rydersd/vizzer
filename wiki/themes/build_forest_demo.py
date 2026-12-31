"""Rebuilds forest-demo.html from a forest template, with invented stories, Vizzer's built-in themes and no embedded fonts.

    python3 build_forest_demo.py path/to/template.html
"""
import json
import random
import re
import sys
from pathlib import Path

AREAS = {
    "Reading room": ["Open a book", "Turn pages", "Remember the place", "Large type", "Margin notes", "Night light",
                     "Two pages at once", "Bookmarks", "Read aloud"],
    "Catalogue": ["Search by title", "Search by author", "Shelf numbers", "Subjects", "New arrivals", "Similar books",
                  "Cover pictures", "Editions", "Missing records", "Series order", "Languages", "Import a list"],
    "Lending": ["Borrow", "Return", "Renew", "Due dates", "Reminders", "Late fees", "Waiting list"],
    "Members": ["Join", "Library card", "Family accounts", "Lost card", "Privacy"],
    "Repairs": ["Report damage", "Bindery queue", "Replacement pages"],
    "Events": ["Calendar", "Book a seat", "Story hour", "Author visits"],
    "Branches": ["Opening hours", "Send between branches", "Van routes", "Shared shelves", "Holiday closures"],
}
NEEDS = {"Lending": ["Members", "Catalogue"], "Reading room": ["Lending", "Catalogue"], "Events": ["Members"],
         "Branches": ["Lending", "Catalogue"], "Repairs": ["Catalogue", "Lending"]}


def invented():
    pick = random.Random(7)
    stories, caps = {}, []
    for area, titles in AREAS.items():
        key = area.lower().replace(" ", "-")
        made = []
        for n, title in enumerate(titles):
            deps = [made[pick.randrange(n)]["id"]] if n and pick.random() < .55 else []
            story = {"id": f"{key}-{n}", "title": title, "deps": deps, "epic": None, "epicTitle": None,
                     "parent": None, "done": pick.random() < .5, "tree": f"{key}-{n % 2 if len(titles) > 6 else 0}"}
            made.append(story)
            stories[story["id"]] = story
        caps.append({"id": key, "title": area, "stories": made})
    by_title = {c["title"]: c for c in caps}
    for area, needs in NEEDS.items():
        for other in needs:
            for story in pick.sample(by_title[area]["stories"], 2):
                story["deps"].append(pick.choice(by_title[other]["stories"])["id"])
    for story in stories.values():
        waiting = any(not stories[d]["done"] for d in story["deps"])
        story["state"] = "done" if story["done"] else "waiting" if waiting else "open"
        story["status"] = "shipped" if story["done"] else "specced"
    return [{"name": "A made-up library", "caps": caps}]


def built_in():
    """The colour names each built-in theme sets, read from Vizzer's style sheet."""
    source = Path(__file__).parents[2] / "src/vizzer/render/constellation/tokens.css"
    css = re.sub(r"/\*.*?\*/", "", source.read_text(), flags=re.S)

    def names(body, **fonts):
        found = {k: v.strip() for k, v in re.findall(r"--([\w-]+)\s*:\s*([^;}]+)", body)}
        return {k: v for k, v in found.items() if re.fullmatch(r"#[0-9a-fA-F]{6}", v)} | fonts

    sans = {"font-text": 'system-ui,"Helvetica Neue",Arial,sans-serif'}
    mono = {"font-text": 'ui-monospace,"SF Mono",Menlo,monospace'}
    blocks = dict(re.findall(r':root\[data-theme="(\w+)"\]\{([^}]*--bg:[^}]*)\}', css))
    dark = re.search(r":root\{([^}]*--bg:[^}]*)\}", css)[1]
    look = {"group": "Built in", "heavy": 600}
    made = [{"id": "system", "label": "Vizzer", "rough": .5, "leaf": .7, **look,
             "light": names(blocks["light"], **sans), "dark": names(dark, **sans)}]
    for name, rough in (("cyber", 0), ("rez", 0), ("orange", .25), ("slate", .15)):
        made.append({"id": name, "label": name.title(), "rough": rough, "leaf": 1, **look,
                     "dark": names(blocks[name], **(mono if name == "cyber" else sans))})
    return made


page = Path(sys.argv[1]).read_text().replace("/*FONTS*/", "")
page = page.replace("/*THEMES*/", json.dumps(built_in())).replace("/*DATA*/", json.dumps(invented()))
Path(__file__).with_name("forest-demo.html").write_text(page)
