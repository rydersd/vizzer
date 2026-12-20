"""Journey coverage and both perspectives over one ordered route."""
import json
from pathlib import Path
import subprocess

from vizzer.render.journeys import load_journeys

ROOT = Path(__file__).resolve().parents[1]


def _write(root, checks):
    directory = root / 'vizzer'
    directory.mkdir(exist_ok=True)
    step = dict(id='tile', action='Draw tile', task='Create source',
                outcome='Edit a single source', how='Select <tile>', checks=checks)
    data = [dict(id='facade', title='A < B', goal='Cover a wall', steps=[step])]
    (directory / 'journeys.json').write_text(json.dumps(data))
    return data


def test_linked_coverage_and_unverified_claims(tmp_path):
    _write(tmp_path, [
        dict(name='Master', story='story:alias'),
        dict(name='Reuse', story='story:master', verify='Measure 1,000 visible tiles'),
        dict(name='LOD', story='story:lod'),
        dict(name='Unmatched', story='story:unknown'),
        dict(name='Detail', verify='Compare thin edges'),
    ])
    nodes = [dict(id='story:master', g='shipped'), dict(id='story:lod', g='active')]
    aliases = {'story:alias': 'story:master'}

    def resolved():
        return load_journeys(tmp_path, nodes, aliases)['plans'][0]['steps'][0]['checks']

    assert [(c['node'], c['state']) for c in resolved()] == [
        (0, 'covered'), (0, 'unverified'), (1, 'pending'), (None, 'missing'), (None, 'unverified')]
    nodes[1]['g'] = 'shipped'
    assert [c['state'] for c in resolved()][:3] == ['covered', 'unverified', 'covered']


def test_bad_plan_and_absent_plan(tmp_path):
    assert load_journeys(tmp_path, [], {}) == {'plans': []}
    data = _write(tmp_path, [dict(name='An empty claim')])
    assert 'steps[0].checks[0]' in load_journeys(tmp_path, [], {})['error']
    data[0]['steps'][0]['checks'][0]['verify'] = 'Is it precise?'
    data[0]['steps'] *= 2
    (tmp_path / 'vizzer/journeys.json').write_text(json.dumps(data))
    assert 'steps[1].id' in load_journeys(tmp_path, [], {})['error']


def test_journey_route_and_task_switch(tmp_path):
    _write(tmp_path, [dict(name='First', story='story:master'),
                      dict(name='Edges', verify='Compare <lines>')])
    nodes = [dict(id='story:master', g='shipped', st='done', t='A <source>')]
    data = dict(nodes=nodes, journeys=load_journeys(tmp_path, nodes, {}))
    js = (ROOT / 'src/vizzer/render/constellation/journeys.js').read_text()
    probe = """
const assert=require('node:assert/strict'),DATA=JSON.parse(require('fs').readFileSync(0,'utf8'));
const esc=s=>String(s).replace(/</g,'&lt;').replace(/>/g,'&gt;');
const location={hash:'#journeys?plan=facade&step=tile&mode=user'};
const user=renderJourneys([]);
assert(user.includes('<h2>Draw tile</h2>')&&user.includes('Outside filters'));
assert(user.includes('Select &lt;tile&gt;')&&!user.includes('<tile>'));
assert(user.includes('Gaps · 1')&&user.includes('data-view-node="0"'));
assert(user.includes('A &lt;source&gt;')&&!user.includes('<lines>'));
location.hash=location.hash.replace('user','task');
const task=renderJourneys([{index:0}]);
assert(!task.includes('Select &lt;tile&gt;'));
assert(task.includes('<h2>Create source</h2>')&&!task.includes('Outside filters'));
assert(storyJourneys(0).includes('plan=facade&amp;step=tile&amp;mode=task'));
location.hash=location.hash.replace('task','gaps');
const gaps=renderJourneys([]);
assert(gaps.includes('Compare &lt;lines&gt;')&&!gaps.includes('data-view-node='));
"""
    subprocess.run(['node', '-e', js + probe], input=json.dumps(data),
                   text=True, check=True, timeout=8)
