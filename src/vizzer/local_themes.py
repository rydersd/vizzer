"""Private themes and web fonts that live on one computer, never in a project.

Both are read from ``~/.vizzer`` (or ``VIZZER_HOME``) and copied to a ``local``
folder beside the generated views. That folder ignores itself in Git, so a
project that commits its views cannot commit a licensed font by accident, and
the generated pages are identical whether or not private themes exist.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
from pathlib import Path

LOCAL_DIR = "local"
MARKER = "# Written by vizzer: private themes and fonts, never committed.\n*\n"
MAX_FONT_BYTES = 25 * 1024 * 1024
BUILT_IN = frozenset({"system", "light", "dark", "cyber", "cyper", "matrix",
                      "rez", "orange", "slate"})
_THEME_ID = re.compile(r"[a-z][a-z0-9-]{0,31}")
_FAMILY = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,60}")
_FONT_FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._ -]{0,120}\.woff2", re.I)
_WEIGHTS = (  # longest names first, so "extrabold" is not read as "bold"
    ("ultralight", 200), ("extralight", 200), ("extrablack", 950),
    ("extrabold", 800), ("ultrabold", 800), ("semibold", 600),
    ("demibold", 600), ("hairline", 100), ("medium", 500), ("light", 300),
    ("black", 900), ("heavy", 900), ("thin", 100), ("bold", 700), ("book", 350),
)


class LocalThemeError(ValueError):
    """A private theme or font folder that cannot be used."""


def home() -> Path:
    override = os.environ.get("VIZZER_HOME")
    return Path(override).expanduser() if override else Path.home() / ".vizzer"


def _is_woff2(path: Path) -> bool:
    if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_FONT_BYTES:
        return False
    with path.open("rb") as stream:
        return stream.read(4) == b"wOF2"


def _faces_from_css(folder: Path) -> list[dict]:
    faces = []
    for sheet in sorted(folder.rglob("*.css")):
        for block in re.findall(r"@font-face\s*\{([^}]*)\}",
                                sheet.read_text(encoding="utf-8", errors="replace"), re.I):
            rules = {key.lower(): value.strip() for key, value
                     in re.findall(r"([\w-]+)\s*:\s*([^;]+)", block)}
            source = re.search(r"url\(\s*['\"]?([^'\")]+\.woff2)", rules.get("src", ""), re.I)
            family = rules.get("font-family", "").strip("'\" ")
            if not source or not family:
                continue
            path = sheet.parent / source.group(1)
            if folder.resolve() not in path.resolve().parents:
                raise LocalThemeError(f"{sheet.name} points outside the folder: {source.group(1)}")
            weight = {"normal": "400", "bold": "700"}.get(
                rules.get("font-weight", "400"), rules.get("font-weight", "400"))
            faces.append({
                "family": family, "path": path,
                "weight": weight if re.fullmatch(r"\d{1,4}( \d{1,4})?", weight) else "400",
                "style": "italic" if rules.get("font-style", "") in ("italic", "oblique")
                else "normal"})
    return faces


def _faces_from_names(folder: Path) -> list[dict]:
    faces = []
    for path in sorted(folder.rglob("*.woff2")):
        # Only the part after the family name says what the style is.
        words = re.sub(r"[^a-z]", "", path.stem.lower().split("-", 1)[-1])
        faces.append({
            "family": folder.name, "path": path,
            "weight": str(next((value for name, value in _WEIGHTS if name in words), 400)),
            "style": "italic" if "italic" in words or "oblique" in words else "normal"})
    return faces


def _write(target: Path, content: bytes) -> None:
    """Replace one file atomically, leaving an unchanged file alone."""
    if target.is_file() and not target.is_symlink() and target.read_bytes() == content:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=f".{target.name}.", dir=str(target.parent))
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(content)
        os.chmod(name, 0o644)
        os.replace(name, target)
    except BaseException:
        Path(name).unlink(missing_ok=True)
        raise


def install_fonts(folder: Path) -> dict[str, int]:
    """Copy a web font folder into the private store; return styles per family."""
    folder = Path(folder).expanduser().resolve()
    if not folder.is_dir():
        raise LocalThemeError(f"not a folder: {folder}")
    faces = _faces_from_css(folder) or _faces_from_names(folder)
    if not faces:
        raise LocalThemeError("no .woff2 files found; desktop fonts must be converted first")
    families: dict[str, list[dict]] = {}
    for face in faces:
        path = face["path"]
        if not _FAMILY.fullmatch(face["family"]):
            raise LocalThemeError(f"unusable font family name: {face['family']!r}")
        if not _FONT_FILE.fullmatch(path.name) or not _is_woff2(path):
            raise LocalThemeError(f"not a usable WOFF2 file: {path.name}")
        families.setdefault(face["family"], []).append(face)
    # Everything was checked above, so a bad file cannot leave half a family.
    for family, members in families.items():
        store = home() / "fonts" / family
        for face in members:
            _write(store / face["path"].name, face["path"].read_bytes())
        listing = [{"file": face["path"].name, "weight": face["weight"],
                    "style": face["style"]} for face in members]
        _write(store / "faces.json", (json.dumps(listing, indent=2) + "\n").encode())
    return {family: len(members) for family, members in families.items()}


def installed_fonts() -> dict[str, list[dict]]:
    store, found = home() / "fonts", {}
    if not store.is_dir():
        return found
    for folder in sorted(store.iterdir()):
        try:
            listing = json.loads((folder / "faces.json").read_text(encoding="utf-8"))
            faces = [face for face in listing
                     if _FONT_FILE.fullmatch(face["file"])
                     and re.fullmatch(r"\d{1,4}( \d{1,4})?", face["weight"])
                     and face["style"] in ("normal", "italic")
                     and _is_woff2(folder / face["file"])]
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if faces and _FAMILY.fullmatch(folder.name):
            found[folder.name] = faces
    return found


def installed_themes() -> tuple[list[dict], list[str]]:
    """Return usable themes and a warning for each folder that is not one."""
    store, themes, warnings = home() / "themes", [], []
    if not store.is_dir():
        return themes, warnings
    for folder in sorted(path for path in store.iterdir() if path.is_dir()):
        try:
            if not _THEME_ID.fullmatch(folder.name) or folder.name in BUILT_IN:
                raise LocalThemeError("the folder name is not a free theme name")
            css = (folder / "theme.css").read_text(encoding="utf-8")
            label = folder.name.replace("-", " ").title()
            details = folder / "theme.json"
            if details.is_file():
                value = json.loads(details.read_text(encoding="utf-8")).get("label", label)
                if not isinstance(value, str) or not 0 < len(value.strip()) <= 40:
                    raise LocalThemeError("the label must be 1 to 40 characters")
                label = value.strip()
        except (OSError, ValueError, AttributeError) as exc:
            warnings.append(f"theme {folder.name} skipped: {exc}")
            continue
        themes.append({"id": folder.name, "label": label, "css": css})
    return themes, warnings


def _script(themes: list[dict], fonts: dict[str, list[dict]]) -> bytes:
    rules = [
        f'@font-face{{font-family:"{family}";font-weight:{face["weight"]};'
        f'font-style:{face["style"]};font-display:swap;'
        f'src:url("{LOCAL_DIR}/fonts/{family}/{face["file"]}") format("woff2")}}'
        for family, faces in fonts.items() for face in faces]
    css = "\n".join(rules + [theme["css"] for theme in themes])
    menu = [{"id": theme["id"], "label": theme["label"]} for theme in themes]
    # Added as an inline sheet, not a link, so the palette is there before the
    # map first reads its colours.
    return (f"window.VIZZER_LOCAL_THEMES={json.dumps(menu)};\n"
            "{const sheet=document.createElement('style');"
            f"sheet.textContent={json.dumps(css)};document.head.append(sheet);}}\n").encode()


def publish(output_dir: Path) -> list[str]:
    """Copy private themes beside the views. Returns warnings; never raises OSError."""
    target = Path(output_dir) / LOCAL_DIR
    try:
        themes, warnings = installed_themes()
        marker = target / ".gitignore"
        if target.is_symlink() or (target.exists() and not (
                marker.is_file() and marker.read_text(encoding="utf-8") == MARKER)):
            if themes:
                warnings.append(f"{target} was not created by vizzer; private themes not copied")
            return warnings
        if not themes:
            if target.is_dir():
                shutil.rmtree(target)
            return warnings
        styles = "\n".join(theme["css"] for theme in themes)
        fonts = {family: faces for family, faces in installed_fonts().items()
                 if re.search(rf"['\"]{re.escape(family)}['\"]", styles)}
        # The ignore rule goes first: nothing private is ever there without it.
        _write(marker, MARKER.encode())
        wanted = {marker, target / "themes.js"}
        for family, faces in fonts.items():
            for face in faces:
                copy = target / "fonts" / family / face["file"]
                _write(copy, (home() / "fonts" / family / face["file"]).read_bytes())
                wanted.add(copy)
        _write(target / "themes.js", _script(themes, fonts))
        for path in target.rglob("*"):
            if (path.is_file() or path.is_symlink()) and path not in wanted:
                path.unlink()
        return warnings
    except (OSError, UnicodeError) as exc:
        return [f"private themes not copied: {exc}"]
