"""Waiting-work counters follow the other filters and combine as a union."""
import json
import shutil
import subprocess

import pytest

from test_question_focus import _page
from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM, readable_page

SCRIPT = _CONSTELLATION_COUNT_DOM_SHIM.split('const out={initial:', 1)[0] + r'''
const asks=ev(`DATA.nodes.findIndex(n=>n.t==='Asks')`), other=ev(`DATA.nodes.findIndex(n=>n.t==='Other')`);
ev(`DATA.nodes[${asks}].oq=[0,1]; DATA.testReviews=[{state:'finished'},{state:'running'},{state:'cancelled'},{state:'invalidated'}]; DATA.nodes[${asks}].tr=[0,1]; DATA.nodes[${other}].tr=[1,2]; DATA.nodes[${other}].st='in review'; updateViewStatus()`);
const counts=()=>sandbox.regionModels.counters.items.map(x=>({key:x.key,count:x.count,disabled:x.disabled,on:x.on}));
const out={initial:counts()};
ev(`toggleCounter('tests');syncQuestionFocus();updateViewStatus()`);out.tests=counts();out.testList=ev(`DATA.nodes.map(visible)`);
ev(`DATA.nodes[${asks}].tr=[2]; DATA.nodes[${other}].tr=[1]; updateViewStatus()`);
ev(`setQuestionOnly(true);syncQuestionFocus();updateViewStatus()`);out.union=ev(`DATA.nodes.map(visible)`);out.canvas=ev(`DATA.nodes.map(canvasVisible)`);out.independent=counts();
ev(`DATA.nodes[${asks}].tr=[1]; updateViewStatus()`);out.twoTests=counts();
ev(`filt.ready=false;updateViewStatus()`);out.filtered=counts();out.zeroOn=counts().find(x=>x.key==='tests');
ev(`filt.ready=true;setRoleFocus('reference');updateViewStatus()`);out.role=counts();out.roleProgress=sandbox.regionModels.meter.shipped;
ev(`setRoleFocus('delivery');for(const key of RELS)rfilt[key]=false;updateViewStatus()`);out.release=counts();
ev(`for(const key of RELS)rfilt[key]=true;setCapFocus('missing');updateViewStatus()`);out.capability=counts();
ev(`setCapFocus(null)`);
ev(`filt.ready=true; DATA.nodes[${asks}].tr=[1,2]; DATA.nodes[${other}].tr=[1,3]; DATA.nodes[${other}].st='ready';setQuestionOnly(false);toggleCounter('tests');updateViewStatus()`);out.zero=counts();
ev(`DATA.nodes[${asks}].st='review'`);windowListeners['vizzer-review-stories'][0]({detail:[ev(`DATA.nodes[${asks}].id`),ev(`DATA.nodes[${asks}].id`)]});out.review=counts();
process.stdout.write(JSON.stringify(out));
'''

@pytest.fixture(scope='module')
def result(tmp_path_factory):
    node = shutil.which('node')
    if not node:
        pytest.skip('node is required')
    html = _page(tmp_path_factory.mktemp('counters'))
    done = subprocess.run([node, '-e', SCRIPT], input=readable_page(html), capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr[-3000:]
    return json.loads(done.stdout)


def values(rows):
    return {row['key']: row for row in rows}


def test_counts_latest_test_and_review_status(result):
    rows = values(result['initial'])
    assert [rows[k]['count'] for k in ('questions', 'tests', 'review')] == [2, 1, 1]


def test_counters_are_independent_and_combine_in_the_list(result):
    assert result['testList'] == [True, False]
    assert result['union'] == [True, True]
    assert result['canvas'] == [True, True]
    assert values(result['independent'])['questions']['count'] == 2
    assert values(result['twoTests'])['tests']['count'] == 2


def test_other_filters_and_zero(result):
    assert all(row['count'] == 0 for row in result['filtered'])
    assert result['zeroOn']['on'] and not result['zeroOn']['disabled']
    assert all(row['count'] == 0 for row in result['role'])
    assert all(row['count'] == 0 for row in result['release'])
    assert all(row['count'] == 0 for row in result['capability'])
    assert values(result['zero'])['tests']['disabled'] is True


def test_review_status_and_owner_row_count_once(result):
    assert values(result['review'])['review']['count'] == 1


def test_progress_counts_delivery_stories_whatever_role_is_shown(result):
    assert values(result['role'])['questions']['count'] == 0
    assert result['roleProgress'].endswith('/2 delivery shipped')
