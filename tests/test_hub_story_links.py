"""The hub must find how a page this engine really renders addresses one story."""
from vizzer import hub_facts
from vizzer.config import DEFAULTS, Config
from vizzer.model import Graph, Item
from vizzer.render import render_all


def test_the_hub_can_link_to_a_story_on_a_page_this_engine_renders(tmp_path):
    item = Item(id="story:a", title="A", status="ready",
                source={"adapter": "spec_tree", "path": "a.md"})
    graph = Graph(items=[item], groups=[], vocab=Config(data=DEFAULTS).vocab)
    page = render_all(graph, Config(data=DEFAULTS), tmp_path,
                      only={"constellation"})["constellation.html"]

    route = hub_facts.story_route(page.encode("utf-8"))

    assert hub_facts.question_url("http://127.0.0.1:1/constellation.html", route, "story:a") == (
        "http://127.0.0.1:1/constellation.html#constellation?story=story%3Aa")
