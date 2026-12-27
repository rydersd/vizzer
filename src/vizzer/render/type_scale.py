"""One text size for every page.

Stylesheets keep plain pixel sizes. As a page or a private theme is written out,
each font size and pixel line height is multiplied by ``--type-scale``, which the
reader's choice sets (1 for the default), so no page or theme can be left behind.
"""
from __future__ import annotations

import re

STORAGE_KEY = "vizzer:type-px"
BASE_PX = 12
SIZES = (12, 14, 16)

_DECLARATION = re.compile(r"(?<![\w-])(font|font-size|line-height|--reading-size|--sidebar-type-size)(\s*:\s*)([^;{}]+)")
_PIXELS = re.compile(r"(?<![\w.#-])(\d*\.?\d+)px\b")
_QUOTED = re.compile(r"(\"[^\"]*\"|'[^']*')")
_STYLE = re.compile(r"(<style\b[^>]*>)(.*?)(</style>)", re.S | re.I)

# Runs before the page is drawn, and again when another tab changes the size.
_SCRIPT = (
    "(()=>{const apply=()=>{let size=0;try{size=Number(localStorage.getItem('" + STORAGE_KEY + "'));}catch(_){}"
    f"document.documentElement.style.setProperty('--type-scale',String(({list(SIZES)}.includes(size)?size:{BASE_PX})/{BASE_PX}));}};"
    "apply();addEventListener('storage',event=>{if(event.key==='" + STORAGE_KEY + "')apply();});})();")


def scale_css(css: str) -> str:
    """Multiply the pixel sizes of text by the chosen scale; leave boxes alone."""
    def value(text: str) -> str:
        if "--type-scale" in text:
            return text
        parts = _QUOTED.split(text)
        parts[::2] = [_PIXELS.sub(r"calc(\1px*var(--type-scale,1))", part) for part in parts[::2]]
        return "".join(parts)
    return _DECLARATION.sub(lambda found: found[1] + found[2] + value(found[3]), css)


def scale_page(page: str, *, has_control: bool = False) -> str:
    """Give a finished page the reader's text size. Page data after the head is not touched.

    A page that carries the text size control applies the choice itself.
    """
    start = page.find("<style")
    if start < 0:
        return page
    # Styles come before scripts; anything later may be a story that mentions CSS.
    end = page.find("<script", start)
    end = len(page) if end < 0 else end
    head = _STYLE.sub(lambda found: found[1] + scale_css(found[2]) + found[3], page[start:end])
    first = head.index(">") + 1
    head = head[:first] + ":root{font-size:calc(100%*var(--type-scale,1))}" + head[first:]
    script = "" if has_control else f"<script>{_SCRIPT}</script>"
    return page[:start] + script + head + page[end:]
