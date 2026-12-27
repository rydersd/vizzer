"""Private themes and web fonts that live on one computer, never in a project.

Both are read from ``~/.vizzer`` (or ``VIZZER_HOME``) and copied to a ``local``
folder beside the generated views. That folder ignores itself in Git, so a
project that commits its views cannot commit a licensed font by accident, and
the generated pages are identical whether or not private themes exist.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

from .render.type_scale import scale_css

LOCAL_DIR = "local"
SCHEMES = ("light", "dark")
MANIFEST = "files.json"  # what vizzer wrote there, so nothing else is ever removed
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
        members = families.setdefault(face["family"], [])
        if any(other["path"].name.lower() == path.name.lower() and other["path"] != path
               for other in members):
            raise LocalThemeError(f"two different files are named {path.name}; rename one")
        if face not in members:
            members.append(face)
    # A home inside a repository, such as a dotfiles one, must not leak fonts.
    rule = b"# Private themes and fonts.\n*\n"
    _write(home() / "fonts" / ".gitignore", rule)
    if not (home() / ".gitignore").exists():
        _write(home() / ".gitignore", rule)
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


def _theme_folders(store: Path) -> list[tuple[str, Path, str]]:
    """Each theme's name, folder and group. ``paper/warm`` is ``paper-warm`` in Paper."""
    found = []
    for folder in sorted(path for path in store.iterdir() if path.is_dir()):
        members = sorted(path for path in folder.iterdir()
                         if path.is_dir() and (path / "theme.css").is_file())
        group = folder.name.replace("-", " ").title() if members else ""
        if (folder / "theme.css").is_file() or not members:
            found.append((folder.name, folder, group))
        found += [(f"{folder.name}-{member.name}", member, group) for member in members]
    return found


def installed_themes() -> tuple[list[dict], list[str]]:
    """Return usable themes and a warning for each folder that is not one."""
    store, themes, warnings = home() / "themes", [], []
    if not store.is_dir():
        return themes, warnings
    folders = _theme_folders(store)
    direct = {name for name, folder, _ in folders if folder.parent == store}
    for name, folder, group in folders:
        try:
            if not _THEME_ID.fullmatch(name) or name in BUILT_IN:
                raise LocalThemeError("the folder name is not a free theme name")
            if (folder.parent != store and name in direct) or any(
                    name == theme["id"] for theme in themes):
                raise LocalThemeError(f"{folder.relative_to(store)} repeats another theme's name")
            css = (folder / "theme.css").read_text(encoding="utf-8")
            schemes = {scheme: (folder / f"{scheme}.css").read_text(encoding="utf-8")
                       for scheme in SCHEMES if (folder / f"{scheme}.css").is_file()}
            if len(schemes) == 1:
                raise LocalThemeError("light.css and dark.css must come as a pair")
            label = name.replace("-", " ").title()
            details = folder / "theme.json"
            if details.is_file():
                value = json.loads(details.read_text(encoding="utf-8")).get("label", label)
                if not isinstance(value, str) or not 0 < len(value.strip()) <= 40:
                    raise LocalThemeError("the label must be 1 to 40 characters")
                label = value.strip()
        except (OSError, ValueError, AttributeError) as exc:
            warnings.append(f"theme {name} skipped: {exc}")
            continue
        themes.append({"id": name, "label": label, "group": group, "css": css,
                       "schemes": schemes})
    return themes, warnings


def used_fonts(themes: list[dict]) -> dict[str, list[dict]]:
    """The installed families that some theme names; no other font is handed out."""
    styles = "\n".join(css for theme in themes for css in (theme["css"], *theme["schemes"].values()))
    return {family: faces for family, faces in installed_fonts().items()
            if re.search(rf"['\"]{re.escape(family)}['\"]", styles)}


def _script(themes: list[dict], fonts: dict[str, list[dict]]) -> bytes:
    rules = [
        f'@font-face{{font-family:"{family}";font-weight:{face["weight"]};'
        f'font-style:{face["style"]};font-display:swap;'
        f'src:url("{LOCAL_DIR}/fonts/{family}/{face["file"]}") format("woff2")}}'
        for family, faces in fonts.items() for face in faces]
    css = "\n".join(rules + [scale_css(theme["css"]) for theme in themes])
    menu = [{"id": theme["id"], "label": theme["label"],
             **({"group": theme["group"]} if theme["group"] else {}),
             **({"schemes": True} if theme["schemes"] else {})} for theme in themes]
    sheets = [["", css]] + [
        [scheme, "\n".join(scale_css(theme["schemes"][scheme]) for theme in themes if theme["schemes"])]
        for scheme in SCHEMES if any(theme["schemes"] for theme in themes)]
    # Added as inline sheets, not links, so the palette is there before the map
    # first reads its colours. Light and dark follow the computer until the page
    # sets another media rule on them.
    return (f"window.VIZZER_LOCAL_THEMES={json.dumps(menu)};\n"
            f"for(const [scheme,css] of {json.dumps(sheets)}){{const sheet=document.createElement('style');"
            "sheet.nonce=document.currentScript?.nonce||'';"  # for pages with a strict CSP
            "if(scheme){sheet.dataset.vizzerScheme=scheme;sheet.media=`(prefers-color-scheme:${scheme})`;}"
            "sheet.textContent=css;document.head.append(sheet);}\n").encode()


def _digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _listed(target: Path) -> dict[str, str]:
    """Files an earlier run wrote, with the content they had then."""
    try:
        names = json.loads((target / MANIFEST).read_text(encoding="utf-8"))
        return {name: digest for name, digest in names.items() if name == "themes.js" or (
            name.startswith("fonts/") and ".." not in Path(name).parts)}
    except (OSError, ValueError, TypeError, AttributeError):
        return {}


def _remove(target: Path, listed: dict[str, str]) -> None:
    """Remove what vizzer wrote. A file changed since then is someone else's."""
    for name, digest in listed.items():
        path = target / name
        if not path.is_file() or _digest(path.read_bytes()) != digest:
            continue
        path.unlink()
        for folder in path.parents:
            if folder == target or any(folder.iterdir()):
                break
            folder.rmdir()


def signature() -> tuple:
    """Changes whenever a private theme or font does."""
    found = []
    for folder in (home() / "themes", home() / "fonts"):
        for path in sorted([*folder.glob("*/*"), *folder.glob("*/*/*")]):
            try:
                facts = path.stat()
            except OSError:
                continue
            found.append((str(path), facts.st_mtime_ns, facts.st_size))
    return tuple(found)


def served_files() -> dict[str, bytes]:
    """What a page needs for private themes, by the only names it may ask for."""
    themes = installed_themes()[0]
    files, fonts = {}, {}
    for family, faces in used_fonts(themes).items():
        for face in faces:
            files[f"{LOCAL_DIR}/fonts/{family}/{face['file']}"] = (
                home() / "fonts" / family / face["file"]).read_bytes()
        fonts[family] = faces
    files[f"{LOCAL_DIR}/themes.js"] = _script(themes, fonts)
    return files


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
        if target.is_dir() and any(path.is_symlink() for path in target.rglob("*")):
            # Writing or deleting through a link would reach outside the views.
            warnings.append(f"{target} contains a symbolic link; private themes not updated")
            return warnings
        earlier = _listed(target)
        if not themes:
            if target.is_dir():
                _remove(target, earlier)
                if {path.name for path in target.iterdir()} <= {".gitignore", MANIFEST}:
                    for path in (target / MANIFEST, marker):
                        path.unlink(missing_ok=True)
                    target.rmdir()
            return warnings
        fonts = used_fonts(themes)
        files = {f"fonts/{family}/{face['file']}":
                 (home() / "fonts" / family / face["file"]).read_bytes()
                 for family, faces in fonts.items() for face in faces}
        files["themes.js"] = _script(themes, fonts)
        wanted = {name: _digest(content) for name, content in files.items()}
        # The ignore rule goes first: nothing private is ever there without it.
        _write(marker, MARKER.encode())
        _write(target / MANIFEST, json.dumps({**earlier, **wanted}, indent=2).encode())
        for name, content in files.items():
            _write(target / name, content)
        _remove(target, {name: digest for name, digest in earlier.items() if name not in wanted})
        _write(target / MANIFEST, json.dumps(wanted, indent=2).encode())
        return warnings
    except (OSError, UnicodeError) as exc:
        return [f"private themes not copied: {exc}"]
