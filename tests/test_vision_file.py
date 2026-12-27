"""Project vision file: product-spec/stories/product-vision-file.md.

A project names a structured vision file in config. vizzer parses its fixed
sections and clause ids, warns in `check` when the file or a section is missing
or an id repeats, and renders it read-only. Without the setting nothing changes.
"""
from html.parser import HTMLParser
import json
from pathlib import Path

from vizzer.cli import main
from vizzer.config import Config
from vizzer.model import Graph
from vizzer.render import render_all
from vizzer.vision import load_vision, parse_vision

VISION = """# Demo vision

## Intent

A drawing tool for limited-palette illustration.

## Users and workflows

- Illustrators inking and colouring finished pieces.

## Pillars

- `pillar:limited-palette` Work inside a small, named palette.
- `pillar:pen-feel` Strokes feel like a real pen.

## Anti-patterns

- `anti:3d` Illustrator-style 3D.

## Non-goals

- `non:photo` Photo editing.
"""


def _with_vision(repo: Path, rel: str = "product-spec/vision.md") -> Path:
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + f'\n[vision]\npath = "{rel}"\n')
    return repo / rel


def test_sections_and_clause_ids_parse():
    vision, warnings = parse_vision(VISION, "product-spec/vision.md")
    assert warnings == []
    assert vision.intent == "A drawing tool for limited-palette illustration."
    assert [c.id for c in vision.clauses("pillars")] == [
        "pillar:limited-palette", "pillar:pen-feel"]
    assert vision.clause("anti:3d").text == "Illustrator-style 3D."
    assert vision.clause("non:photo").section == "non-goals"
    assert vision.clause("pillar:missing") is None


def test_missing_file_or_section_warns_with_path(tmp_path, make_repo, capsys):
    repo = make_repo(tmp_path, "mixed_proj")
    path = _with_vision(repo)
    cfg = Config.load(repo)

    vision, warnings = load_vision(cfg, repo)
    assert vision is None
    assert any("product-spec/vision.md" in w and "missing" in w for w in warnings)

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(VISION.replace("## Non-goals\n\n- `non:photo` Photo editing.\n", ""))
    _, warnings = load_vision(cfg, repo)
    assert any("product-spec/vision.md" in w and "Non-goals" in w for w in warnings)

    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    capsys.readouterr()
    main(["check", "--root", str(repo)])
    out = capsys.readouterr().out
    assert "vision" in out and "product-spec/vision.md" in out and "Non-goals" in out


def test_duplicate_clause_id_warns():
    text = VISION.replace("- `pillar:pen-feel` Strokes feel like a real pen.",
                          "- `pillar:limited-palette` Strokes feel like a real pen.")
    _, warnings = parse_vision(text, "product-spec/vision.md")
    dupes = [w for w in warnings if "pillar:limited-palette" in w]
    assert len(dupes) == 1
    # both locations are named
    assert "line 13" in dupes[0] and "line 14" in dupes[0]


def test_no_setting_no_warning_no_change(tmp_path, make_repo, capsys):
    repo = make_repo(tmp_path, "mixed_proj")
    cfg = Config.load(repo)
    assert load_vision(cfg, repo) == (None, [])
    assert render_all(Graph(), cfg, repo, only={"vision"}) == {}
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    assert not (repo / "vizzer" / "views" / "vision.html").exists()
    capsys.readouterr()
    main(["check", "--root", str(repo)])
    assert "vision" not in capsys.readouterr().out


def test_vision_view_renders_read_only(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    path = _with_vision(repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(VISION.replace("Photo editing.", "Photo <script>editing</script>."))
    out = render_all(Graph(), Config.load(repo), repo, only={"vision"})
    page = out["vision.html"]
    assert "A drawing tool for limited-palette illustration." in page
    for clause in ("pillar:limited-palette", "pillar:pen-feel", "anti:3d", "non:photo"):
        assert clause in page
    # The React view inlines its bundle and an escaped JSON props block
    # (react-view-platform story); authored text must stay inert data.
    assert "editing</script>" not in page
    assert "Photo <script>editing<\\/script>." in page
    props_block = page.split('<script id="vizzer-props" type="application/json">', 1)[1]
    props = json.loads(props_block.split("</script>", 1)[0])
    non_goals = next(section for section in props["sections"] if section["key"] == "non-goals")
    assert non_goals["clauses"][0]["text"] == "Photo <script>editing</script>."
    tags = []
    editable = []

    class Tags(HTMLParser):
        def handle_starttag(self, tag, attrs):
            tags.append(tag)
            editable.extend(name for name, _ in attrs if name == "contenteditable")

    Tags().feed(page)
    assert tags.count("script") == 3  # the text size, the JSON props block and the bundle
    for tag in ("form", "input", "textarea", "button"):
        assert tag not in tags
    assert editable == []


def test_unknown_heading_ends_the_section_above():
    text = VISION.replace("## Anti-patterns", "## Notes\n\n- `pillar:stray` Not a pillar.\n\n## Anti-patterns")
    vision, warnings = parse_vision(text, "product-spec/vision.md")
    assert warnings == []
    assert vision.clause("pillar:stray") is None
    assert [c.id for c in vision.clauses("pillars")] == ["pillar:limited-palette", "pillar:pen-feel"]


def test_fenced_headings_ignored_and_repeated_section_warns():
    fenced = VISION.replace("## Pillars\n", "```\n## Pillars\n```\n\n## Pillars\n", 1)
    vision, warnings = parse_vision(fenced, "product-spec/vision.md")
    assert warnings == []
    assert [c.id for c in vision.clauses("pillars")] == ["pillar:limited-palette", "pillar:pen-feel"]
    repeated = VISION + "\n## Pillars\n\n- `pillar:late` Late.\n"
    _, warnings = parse_vision(repeated, "product-spec/vision.md")
    assert any("Pillars" in w and "more than once" in w for w in warnings)


def test_nested_bullets_are_not_clauses():
    text = VISION.replace("- `pillar:pen-feel` Strokes feel like a real pen.",
                          "- `pillar:pen-feel` Strokes feel like a real pen.\n  - `sub:x` A note.")
    vision, _ = parse_vision(text, "product-spec/vision.md")
    assert vision.clause("sub:x") is None
