"""Owner questions come forward: the filter fades the rest of the map, an open question hides it.

Story: product-spec/stories/owner-question-focus.md
"""
import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest

from vizzer.config import Config, DEFAULTS
from vizzer.model import (Graph, Group, Item, OwnerQuestion, OwnerQuestionOption,
                          OwnerQuestionRecommendation)
from vizzer.render import render_all
from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM, readable_page

SCRIPT = _CONSTELLATION_COUNT_DOM_SHIM.split('const out={initial:', 1)[0] + r'''
const asks=ev(`DATA.nodes.findIndex(n=>n.t==='Asks')`),other=ev(`DATA.nodes.findIndex(n=>n.t==='Other')`);
ev(`DATA.nodes[${asks}].oq=[0]`);
ev(`globalThis.frame=()=>{let flares=[],knocks=0,kept=[];
  const keepFlares=syncPanelFlares,keepKnock=knockBack;
  syncPanelFlares=list=>{flares=[...list]};knockBack=(context,keep=questionPanelActive()?0:QUESTION_KNOCKBACK)=>{knocks++;kept.push(keep)};
  project();P.forEach((p,i)=>{p.x=300+90*i;p.y=300;p.on=canvasVisible(DATA.nodes[i]);p.distant=false;});
  draw();syncPanelFlares=keepFlares;knockBack=keepKnock;
  return{flares:flares.sort(),knocks,kept,canvas:DATA.nodes.map(canvasVisible),listed:DATA.nodes.map(visible)};}`);
const out={asks,other};
ev(`sel=-1;questionOnly=false`);out.plain=ev(`frame()`);
ev(`questionOnly=true`);out.filtered=ev(`frame()`);
ev(`filt.ready=false`);out.lifecycle=ev(`frame()`);ev(`filt.ready=true`);
ev(`DATA.nodes[${asks}].g='parked';filt.parked=false`);out.offscreen=ev(`frame()`);ev(`DATA.nodes[${asks}].g='ready';filt.parked=true`);
ev(`questionOnly=false;sel=${asks};dossier.classList.add('open')`);out.answering=ev(`frame()`);out.active=ev(`questionFocusActive()`);
ev(`searchTerms=['zzz'];searchMatches=DATA.nodes.map(()=>false)`);out.searching=ev(`frame()`);
ev(`searchTerms=[];searchMatches=DATA.nodes.map(()=>true)`);
ev(`dossier.classList.remove('open')`);out.panelHidden=ev(`questionFocusActive()`);ev(`dossier.classList.add('open')`);
ev(`DATA.nodes[${asks}].role='reference'`);out.reference=ev(`questionFocusActive()`);ev(`DATA.nodes[${asks}].role='delivery'`);
ev(`globalThis.at=i=>{project();P.forEach((p,n)=>Object.assign(p,{x:200+200*n,y:300,d:0,s:8,on:true,distant:false}));updatePointerState(200+200*i,300);return hover;}`);
out.pickHidden=ev(`at(${other})`);out.pickAsked=ev(`at(${asks})`);
ev(`nbr[${asks}].up.push(${other});selectedLinks(true)`);out.pickLinked=ev(`at(${other})`);ev(`nbr[${asks}].up.pop();selectedLinks(true)`);
// The question story stays when a filter leaves its kind out; the rest still goes.
ev(`filt.ready=false`);out.askedAgainstFilter=ev(`DATA.nodes.map(canvasVisible)`);ev(`dossier.classList.remove('open')`);
out.filterAlone=ev(`DATA.nodes.map(canvasVisible)`);ev(`dossier.classList.add('open');filt.ready=true`);
// A route looked up in the panel is shown with its arrows.
ev(`setNodePathPreview([${asks},${other}])`);out.pickPreviewed=ev(`at(${other})`);ev(`setNodePathPreview(null)`);
// Recorded work is hidden with the rest, and cannot be pressed either.
ev(`lens.activity=true;sessionHistory.payload={};const now=Date.now()/1000;sessionHistory.points=[{n:${other},step:0,timestamp:now,session:'s'}];sessionHistory.segments=[]`);
ev(`globalThis.trail=()=>{const at=historyPoint(sessionHistory.points[0]);return Boolean(hitSessionHistory(at.x,at.y));}`);
out.trailBeside=ev(`trail()`);ev(`dossier.classList.remove('open')`);out.trailAlone=ev(`trail()`);
ev(`dossier.classList.add('open');sessionHistory.payload=null;sessionHistory.points=[]`);
ev(`sel=${other}`);out.otherSelected=ev(`questionFocusActive()`);
ev(`globalThis.pick=()=>{project();P.forEach(p=>{p.on=false;});
  for(const [i,d] of [[${asks},20],[${other},-20]])Object.assign(P[i],{x:400,y:300,d,s:8,on:true,distant:false});
  updatePointerState(400+nodePaintRadius(${asks})*.95,300);return hover;}`);
ev(`sel=-1;questionOnly=false`);out.pickPlain=ev(`pick()`);
ev(`questionOnly=true`);out.pickFiltered=ev(`pick()`);
// A prerequisite pulled to the edge of the map is in front of everything else.
ev(`Object.assign(P[${other}],{d:-Infinity});updatePointerState(400+nodePaintRadius(${asks})*.95,300)`);out.pickPulled=ev(`hover`);
process.stdout.write(JSON.stringify(out));
'''


def _page(root):
    graph = Graph(groups=[Group(id='capability:a', kind='capability', title='A')], items=[
        Item(id='story:asks', title='Asks', status='ready', group='capability:a'),
        Item(id='story:other', title='Other', status='ready', group='capability:a')])
    graph.owner_questions = [OwnerQuestion(
        id='question:q', story_id='story:asks', owner='Owner', prompt='Which?',
        options=[OwnerQuestionOption(id='a', label='A', tradeoff='T'),
                 OwnerQuestionOption(id='b', label='B', tradeoff='T')],
        recommendation=OwnerQuestionRecommendation(option_id='a', rationale='R'),
        falsifier='F', evidence=['e'])]
    return render_all(graph, Config(data=DEFAULTS), root,
                      only={'constellation'})['constellation.html']


@pytest.fixture(scope='module')
def frames(tmp_path_factory):
    node = shutil.which('node')
    if not node:
        pytest.skip('node is required')
    html = _page(tmp_path_factory.mktemp('focus'))
    result = subprocess.run([node, '-e', SCRIPT], input=readable_page(html), capture_output=True,
                            text=True, encoding='utf-8', timeout=30)
    assert result.returncode == 0, result.stderr[-2000:]
    return json.loads(result.stdout)


def test_question_filter_keeps_other_stories_on_the_map_but_out_of_counts(frames):
    shown = frames['filtered']
    assert shown['canvas'] == [True, True]
    assert shown['listed'][frames['asks']] is True
    assert shown['listed'][frames['other']] is False


def test_other_filters_still_remove_stories_while_questions_are_forward(frames):
    assert frames['lifecycle']['canvas'] == [False, False]


def test_both_canvases_are_knocked_back_only_while_questions_are_forward(frames):
    assert frames['plain']['knocks'] == 0
    assert frames['filtered']['knocks'] == frames['answering']['knocks'] == 2


def test_an_open_question_hides_the_rest_of_the_map(frames):
    assert set(frames['filtered']['kept']) == {0.4}
    assert set(frames['answering']['kept']) == {0}
    # What is hidden cannot be pressed; the story itself and what it is linked to can.
    assert frames['pickHidden'] == -1
    assert frames['pickAsked'] == frames['asks']
    assert frames['pickLinked'] == frames['other']


def test_the_story_being_asked_about_shows_whatever_the_filters_leave_out(frames):
    shown = [False, False]
    assert frames['filterAlone'] == shown
    shown[frames['asks']] = True
    assert frames['askedAgainstFilter'] == shown


def test_a_route_looked_up_beside_a_question_shows_its_stories(frames):
    assert frames['pickPreviewed'] == frames['other']


def test_recorded_work_cannot_be_pressed_while_a_question_hides_it(frames):
    assert frames['trailAlone'] is True
    assert frames['trailBeside'] is False


def test_the_map_stays_faded_when_no_question_story_is_on_screen(frames):
    assert frames['offscreen']['canvas'][frames['asks']] is False
    assert frames['offscreen']['knocks'] == 2


def test_searching_does_not_fade_the_question_being_answered(frames):
    assert frames['searching']['flares'] == [frames['asks']]


def test_faded_stories_do_not_glare_over_the_question(frames):
    assert frames['plain']['flares'] == [0, 1]
    assert frames['filtered']['flares'] == frames['answering']['flares'] == [frames['asks']]


def test_question_story_takes_the_pointer_from_a_nearer_faded_story(frames):
    assert frames['pickPlain'] == frames['other']
    assert frames['pickFiltered'] == frames['asks']


def test_question_story_takes_the_pointer_from_a_pulled_prerequisite(frames):
    assert frames['pickPulled'] == frames['asks']


def test_focus_ends_when_the_panel_is_hidden_or_cannot_show_the_question(frames):
    assert frames['panelHidden'] is False
    assert frames['reference'] is False


def test_focus_follows_a_shown_story_only_when_it_asks_something(frames):
    assert frames['active'] is True
    assert frames['otherSelected'] is False


BROWSER = r"""<style>*{transition:none!important;animation:none!important}</style><pre id="focus-result"></pre><script>
(async()=>{const out={},asks=DATA.nodes.findIndex(n=>(n.oq||[]).length),other=DATA.nodes.findIndex(n=>n.t==='Other');
const opacity=s=>Number(getComputedStyle(document.querySelector(s)).opacity);
const classes=()=>['question-focus','question-answering'].filter(c=>document.documentElement.classList.contains(c));
// Strongest painted alpha over one story, on the canvas that holds its glyph.
const ink=i=>{project();draw();const p=P[i],k=nodeCtx.canvas.width/W,r=Math.ceil(nodeRadius(i)*1.5*k);
  const px=nodeCtx.getImageData(Math.round(p.x*k)-r,Math.round(p.y*k)-r,2*r,2*r).data;
  let most=0;for(let at=3;at<px.length;at+=4)most=Math.max(most,px[at]);return most;};
out.before={other:ink(other),asks:ink(asks),classes:classes()};
setQuestionFilter(true);out.filter={other:ink(other),asks:ink(asks),classes:classes()};
const menu=document.querySelector('#top>details>summary'),part=menu.closest('#top>*');
part.id=part.id||'focus-part';out.faded=opacity('#'+part.id);menu.focus();out.restored=opacity('#'+part.id);menu.blur();
setQuestionFilter(false);openNode(asks);
await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
out.panel={classes:classes(),rail:opacity('#rail'),
  first:[...dbody.children].slice(0,2).map(e=>e.classList[0]),option:opacity('.questionoption'),
  sizes:['.questionoption span','.questionoption b','.recommendation'].map(s=>parseFloat(getComputedStyle(document.querySelector(s)).fontSize))};
const search=document.querySelector('#search input');search.focus();out.search=opacity('#search');search.blur();
dismissDossier();out.closed=classes();
document.getElementById('focus-result').textContent=JSON.stringify(out);})();</script>"""


def test_page_fades_restores_and_reads_in_a_real_browser(tmp_path):
    chrome = next((c for c in (
        os.environ.get('CHROME'), shutil.which('google-chrome'), shutil.which('chromium'),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ) if c and Path(c).is_file()), None)
    if chrome is None:
        pytest.skip('Chrome is required to check the page styles')
    page = tmp_path / 'focus.html'
    page.write_text(readable_page(_page(tmp_path)) + BROWSER, encoding='utf-8')
    # Chrome may use up its virtual time before the page has answered, on a busy computer. An empty answer is asked for once more.
    for attempt in range(2):
        done = subprocess.run([chrome, '--headless', '--disable-features=MacAppCodeSignClone', '--disable-gpu', '--no-sandbox',
                               '--window-size=1400,900', f'--user-data-dir={tmp_path / f"profile-{attempt}"}',
                               '--virtual-time-budget=5000', '--dump-dom', page.as_uri()], capture_output=True, text=True,
                              encoding='utf-8', errors='replace', timeout=60)
        text = done.stdout.split('<pre id="focus-result">', 1)[1].split('</pre>', 1)[0]
        if text:
            break
    assert text, done.stderr[-2000:]
    out = json.loads(text)
    assert out['before']['classes'] == out['closed'] == []
    assert out['filter']['classes'] == ['question-focus']
    assert out['panel']['classes'] == ['question-focus', 'question-answering']
    # The other story is faded, not gone; the question story is as strong as before.
    assert 0 < out['filter']['other'] < .6 * out['before']['other']
    assert out['filter']['asks'] >= out['before']['asks']
    assert out['faded'] < 1 and out['restored'] == 1
    assert out['panel']['rail'] < 1 and out['search'] == 1
    assert out['panel']['first'] == ['questionblocker', 'questioncard']
    assert out['panel']['option'] == 1 and min(out['panel']['sizes']) >= 14
