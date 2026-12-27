"""Ordered journey layout: product-spec/stories/journey-readiness-gates.md.

With the opt-in enabled, stage clusters follow their configured path order;
unstaged work follows the final declared stage.  With it disabled, the
constellation retains its sphere layout.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph, Group, Item
from vizzer.render import render_all
from constellation_scripts import script_file


ROOT = Path(__file__).parents[1]


def _data(html: str) -> dict:
    return json.loads(re.search(r"const DATA=(\{.*?\});\n", html, re.S).group(1))


def _graph() -> Graph:
    return Graph(
        vocab=Config(data=DEFAULTS).vocab,
        groups=[Group(id="capability:journey", kind="capability", title="Journey")],
        items=[
            Item(id="story:sketch-a", title="Sketch A", status="specced",
                 group="capability:journey", facets={"stage": ["sketch"]}),
            Item(id="story:sketch-b", title="Sketch B", status="specced",
                 group="capability:journey", facets={"stage": ["sketch"]}),
            Item(id="story:ink-a", title="Ink A", status="specced",
                 group="capability:journey", facets={"stage": ["ink"]}),
            Item(id="story:ink-b", title="Ink B", status="specced",
                 group="capability:journey", facets={"stage": ["ink"]}),
            Item(id="story:colour-a", title="Colour A", status="specced",
                 group="capability:journey", facets={"stage": ["colour"]}),
            Item(id="story:colour-b", title="Colour B", status="specced",
                 group="capability:journey", facets={"stage": ["colour"]}),
            Item(id="story:later", title="Later", status="specced",
                 group="capability:journey"),
        ],
    )


def _config(ordered: bool) -> Config:
    return Config(data=deep_merge(DEFAULTS, {
        "project": {"name": "journey layout"},
        "render": {"ordered_stage_layout": ordered},
        "stage": [
            {"id": "sketch", "title": "Sketch"},
            {"id": "ink", "title": "Ink"},
            {"id": "colour", "title": "Colour"},
        ],
    }))


def test_ordered_layout_places_stages_in_order(tmp_path):
    """The proposed renderer API keeps layout input explicit and deterministic."""
    if not shutil.which("node"):
        pytest.skip("node not installed")

    graph = _graph()
    ordered = _data(render_all(graph, _config(True), tmp_path,
                               only={"constellation"})["constellation.html"])
    sphere = _data(render_all(graph, _config(False), tmp_path,
                              only={"constellation"})["constellation.html"])

    assert ordered["orderedStageLayout"] is True
    assert ordered["stageOrder"] == ["sketch", "ink", "colour"]
    assert {node["id"]: node["stage"] for node in ordered["nodes"]} == {
        "story:sketch-a": "sketch", "story:sketch-b": "sketch",
        "story:ink-a": "ink", "story:ink-b": "ink",
        "story:colour-a": "colour", "story:colour-b": "colour",
        "story:later": "",
    }
    assert sphere["orderedStageLayout"] is False
    assert sphere["stageOrder"] == ordered["stageOrder"]

    script = r'''
const assert=require('assert'),fs=require('fs'),vm=require('vm');
const source=fs.readFileSync(process.argv[1],'utf8')
  .replace('const DATA=__DATA__;','const DATA=globalThis.DATA;');
const marker='recomputeActivityWeights();\nlayout();';
const prefix=source.slice(0,source.indexOf(marker));
const sandbox={
  DATA:{nodes:[],caps:{},edges:[]},
  document:{documentElement:{}},
  location:{protocol:'file:'},
  getComputedStyle(){return{getPropertyValue(){return '#808080'}}},
  MutationObserver:class{observe(){}},
  matchMedia(){return{matches:false,addEventListener(){}}},
  setTimeout,addEventListener(){},
};
vm.createContext(sandbox);vm.runInContext(prefix,sandbox,{filename:'state.js'});
assert.equal(typeof sandbox.orderedStageLayoutTargets,'function');
const stages=['sketch','ink','colour'];
const nodes=[
  {id:'sketch-a',stage:'sketch'},{id:'sketch-b',stage:'sketch'},
  {id:'ink-a',stage:'ink'},{id:'ink-b',stage:'ink'},
  {id:'colour-a',stage:'colour'},{id:'colour-b',stage:'colour'},
  {id:'later',stage:''},
];
const targets=sandbox.orderedStageLayoutTargets(nodes,stages,true);
assert.equal(targets.length,nodes.length);
for(const target of targets)assert.deepEqual(Object.keys(target).sort(),['x','y','z']);
const centroid=stage=>targets.filter((_,i)=>nodes[i].stage===stage)
  .reduce((sum,target,_,list)=>sum+target.x/list.length,0);
const sketch=centroid('sketch'),ink=centroid('ink'),colour=centroid('colour');
assert(sketch<ink&&ink<colour,{sketch,ink,colour});
assert(targets.at(-1).x>colour,{unstaged:targets.at(-1).x,colour});
assert.equal(sandbox.orderedStageLayoutTargets(nodes,stages,false),null);
'''
    subprocess.run(["node", "-e", script,
                    str(script_file("state.js"))], check=True)
