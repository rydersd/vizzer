"""Journey coverage and both perspectives over one ordered route."""
import json

from vizzer.render.journeys import load_journeys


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
