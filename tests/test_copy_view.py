"""Copy React-view acceptance for ``src/vizzer/render/copy_view.py``.

The renderer must pass the ``read_interface_copy`` result as safely escaped
JSON to the committed React bundle and retain the no-adapter unavailable view.
"""
from html.parser import HTMLParser
import json

from vizzer.config import Config
from vizzer.model import Graph
from vizzer.render import render_all

from test_copy_inventory import _configure_copy_inventory, _owned_entry, _write_catalog


class _Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags: list[tuple[str, dict[str, str | None]]] = []
        self.scripts: list[tuple[dict[str, str | None], str]] = []
        self._script_attributes: dict[str, str | None] | None = None
        self._script_text: list[str] = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        self.tags.append((tag, attributes))
        if tag == "script":
            self._script_attributes = attributes
            self._script_text = []

    def handle_data(self, data):
        if self._script_attributes is not None:
            self._script_text.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._script_attributes is not None:
            self.scripts.append((self._script_attributes, "".join(self._script_text)))
            self._script_attributes = None
            self._script_text = []


def _copy_page(repo):
    return render_all(Graph(), Config.load(repo), repo, only={"copy"})["copy.html"]


def _parse(page: str) -> _Scripts:
    parser = _Scripts()
    parser.feed(page)
    parser.close()
    return parser


def _props(parser: _Scripts) -> dict:
    blocks = [text for attributes, text in parser.scripts if attributes.get("id") == "vizzer-props"]
    assert len(blocks) == 1
    return json.loads(blocks[0])


def test_copy_view_renders_react_bundle_with_escaped_props(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    authored = "Drying </script> is safe <!-- even in a catalog -->."
    _write_catalog(repo, {"wet-media.drying-undo": _owned_entry(authored)})

    page = _copy_page(repo)
    parser = _parse(page)

    assert ("html", {"lang": "en", "data-vizzer-view": "copy"}) in parser.tags
    assert len(parser.scripts) == 4  # the text size, private themes, the JSON props block and the bundled React view
    props = _props(parser)
    assert props["available"] is True
    assert props["entries"][0]["text"] == authored


def test_the_page_is_called_user_interface_text_and_loads_private_themes(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_copy_inventory(repo)
    _write_catalog(repo, {"wet-media.drying-undo": _owned_entry("Dry")})
    page = _copy_page(repo)
    assert "User interface text</title>" in page
    # Before the page's own script, which reads the themes as it starts.
    assert page.index('<script src="local/themes.js"></script>') < page.index('id="vizzer-props"')


def test_copy_view_without_adapter_is_unavailable(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + '\n[project]\nname = "Paint studio"\n')

    page = _copy_page(repo)

    assert ("html", {"lang": "en", "data-vizzer-view": "copy"}) in _parse(page).tags
    props = _props(_parse(page))
    assert props["available"] is False
    assert props["projectName"] == "Paint studio"


def test_copy_view_is_read_only(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")

    parser = _parse(_copy_page(repo))

    # Filter controls are rendered by React at runtime; this checks only the
    # server markup outside script and style content.
    tags = [tag for tag, _ in parser.tags]
    for tag in ("form", "input", "textarea", "button"):
        assert tag not in tags
    assert all("contenteditable" not in attributes for _, attributes in parser.tags)
