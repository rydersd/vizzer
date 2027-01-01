"""Rebuilds cairn-demo.html from the cairn template, with the forest demo's invented stories and no embedded fonts.

    python3 build_cairn_demo.py path/to/template.html
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
stories = re.search(r"^const DATA=(.*);$", (HERE / "forest-demo.html").read_text(), re.M).group(1)
page = Path(sys.argv[1]).read_text()
for name in ('"Eaves",', '"DIN",'):
    page = page.replace(name, "")  # a font with the same name may be installed
page = page.replace("px DIN,", "px ").replace("/*FONTS*/", "").replace("/*DATA*/", stories)
(HERE / "cairn-demo.html").write_text(page)
