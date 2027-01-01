"""Check rendered palettes and execute production appearance functions."""
import itertools
import json
import re
import shutil
import subprocess
from pathlib import Path
from constellation_scripts import readable_page, map_script

ROOT = Path(__file__).parents[1] / 'src/vizzer/render/constellation'


THEMES = ('cyber', 'rez', 'orange', 'slate')


def theme(name):
    css = (ROOT / 'tokens.css').read_text()
    body = css.split(':root[data-theme="%s"]{' % name, 1)[1].split('}', 1)[0]
    return dict(re.findall(r'--([\w-]+):\s*([^;]+);', body))


def palettes():
    css = (ROOT / 'tokens.css').read_text()
    blocks = re.findall(r'\{([^{}]+)\}', css)
    return [dict(re.findall(r'--([\w-]+):(#\w{6});', block)) for block in blocks
            if '--sky-top:' in block][:2] + [theme(name) for name in THEMES]


def rgb(h):
    return [int(h[i:i+2], 16) for i in (1, 3, 5)]


def luminance(c):
    return sum(w*(v/255/12.92 if v/255 <= .04045 else ((v/255+.055)/1.055)**2.4)
               for w, v in zip([.2126, .7152, .0722], c))


def ratio(a, b):
    x, y = sorted([luminance(a), luminance(b)])
    return (y+.05)/(x+.05)


def test_text_and_control_palette_contrast_across_gradient():
    for palette in palettes():
        surfaces = [rgb(palette[k]) for k in ['bg', 'bg2', 'panel']]
        stops = [rgb(palette[k]) for k in ['sky-top', 'sky-mid', 'sky-bottom']]
        surfaces += [[a+(b-a)*t/100 for a,b in zip(start,end)]
                     for start,end in zip(stops,stops[1:]) for t in range(101)]
        for key in ['ink', 'mut', 'active', 'ready', 'buggap', 'shipped', 'accent',
                    'owner-override', 'specced', 'faint', 'parked', 'foundation']:
            assert min(ratio(rgb(palette[key]), bg) for bg in surfaces) >= 4.5, key
        assert min(ratio(rgb(palette['line']), bg) for bg in surfaces[:3]) >= 3


def test_production_node_colors_keep_contrast_for_low_contrast_tags():
    source = map_script('state.js').split('function relativeLuminance', 1)[1]
    source = 'function relativeLuminance'+source.split('const canvasVisible', 1)[0]
    script = 'const palettes='+json.dumps(palettes())+''';
const mixA=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
const parse=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
let RGB={};const contrastColors=new Map();
''' + source + '''
const out=[];
for(const p of palettes){RGB={ink:parse(p.ink),sky:['sky-top','sky-mid','sky-bottom'].map(k=>parse(p[k]))};contrastColors.clear();
for(const input of [[255,255,255],[0,0,0],[128,128,128],[255,0,255]]){
for(const target of [3.1,4.5,7])out.push({target,color:contrastNodeColor(input,target),sky:RGB.sky});}}
process.stdout.write(JSON.stringify(out));
'''
    result = subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                            text=True, check=True, timeout=5)
    for row in json.loads(result.stdout):
        assert min(ratio(row['color'], bg) for bg in row['sky']) >= row['target']


def lab(h):
    lin = [v/255/12.92 if v/255 <= .04045 else ((v/255+.055)/1.055)**2.4 for v in rgb(h)]
    xyz = [(.4124*lin[0]+.3576*lin[1]+.1805*lin[2])/.95047,
           .2126*lin[0]+.7152*lin[1]+.0722*lin[2],
           (.0193*lin[0]+.1192*lin[1]+.9505*lin[2])/1.08883]
    f = [t**(1/3) if t > 216/24389 else (24389/27*t+16)/116 for t in xyz]
    return 116*f[1]-16, 500*(f[0]-f[1]), 200*(f[1]-f[2])


def distance(a, b):
    """CIE76: 8 separates two states at a glance, 25 is clearly another hue."""
    return sum((p-q)**2 for p, q in zip(lab(a), lab(b)))**.5


def test_named_themes_are_complete_and_keep_problems_outside_the_ramp():
    css = (ROOT/'tokens.css').read_text()
    reviewed = next(block for block in re.findall(r':root\{([^{}]+)\}', css) if '--sky-top:' in block)
    tokens = set(re.findall(r'--([\w-]+):', reviewed))
    ordinary = ['shipped', 'active', 'ready', 'specced', 'faint', 'parked', 'foundation', 'accent']
    problem = ['buggap', 'conflict', 'owner-override']
    trails = [f'agent-trail-{i}' for i in range(1, 7)]
    for name in THEMES:
        # Equal specificity with the light-appearance block: order decides.
        assert css.index(':root[data-theme="%s"]' % name) > css.rindex('prefers-color-scheme')
        palette = theme(name)
        assert tokens - set(palette) == set(), name
        for group in (ordinary, problem):
            for a, b in itertools.combinations(group, 2):
                assert distance(palette[a], palette[b]) >= 8, (name, a, b)
        for a, b in itertools.product(problem, ordinary+trails):
            assert distance(palette[a], palette[b]) >= 25, (name, a, b)


def test_theme_choice_persists_and_system_removes_override():
    source = map_script('preferences.js').split('// ---- title-bar',1)[0]
    script = '''
const assert=require('assert');const attrs={},store={},regions={};
const document={documentElement:{setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}},querySelectorAll(){return []}};
const localStorage={getItem:k=>store[k],setItem(k,v){store[k]=v}};let recolors=0;const recolor=()=>recolors++;
const window={VizzerReact:{renderRegion(name,model,actions){regions[name]={model,actions}}}};
''' + source + '''
const options=regions.themes.model.options.map(option=>option.value);
assert.deepEqual(options,['system','cyber','rez','orange','slate']);
const pick=mode=>regions.themes.actions.theme(mode);
assert.equal(regions.themes.model.theme,'system');
for(const mode of options.slice(1)){
  pick(mode);assert.equal(attrs['data-theme'],mode);assert.equal(store['vizzer:color-mode'],mode);}
pick('system');assert.equal(attrs['data-theme'],undefined);assert.equal(store['vizzer:color-mode'],'system');
assert.equal(recolors,6);
// Light, dark and the computer's setting are a choice of their own.
const scheme=value=>regions.scheme.actions.scheme(value);
assert.deepEqual(regions.scheme.model,{scheme:'auto',theme:'Standard',fixed:false});
scheme('dark');assert.equal(attrs['data-theme'],'dark');assert.equal(store['vizzer:theme-scheme'],'dark');
pick('rez');assert.equal(attrs['data-theme'],'rez');assert.equal(regions.scheme.model.fixed,true);
pick('system');assert.equal(attrs['data-theme'],'dark'); // the choice outlives a theme that cannot follow it
scheme('auto');assert.equal(attrs['data-theme'],undefined);assert.equal(store['vizzer:color-mode'],'system');
applyColorMode('retired-theme');assert.equal(attrs['data-theme'],undefined);assert.equal(regions.themes.model.theme,'system');
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_a_choice_made_in_another_tab_shows_here_too():
    source = map_script('preferences.js').split('// ---- title-bar', 1)[0]
    script = '''
const assert=require('assert');const attrs={},saved=[],regions={},heard=[];
const document={documentElement:{setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}},querySelectorAll(){return []}};
const localStorage={getItem:()=>null,setItem(...pair){saved.push(pair)}};let recolors=0;const recolor=()=>recolors++;
const addEventListener=(name,listen)=>{if(name==='storage')heard.push(listen)};
const window={VizzerReact:{renderRegion(name,model,actions){regions[name]={model,actions}}}};
''' + source + '''
const elsewhere=(key,newValue)=>{const before=recolors;for(const listen of heard)listen({key,newValue});return recolors-before;};
assert.equal(elsewhere('vizzer:color-mode','rez'),1);assert.equal(attrs['data-theme'],'rez');assert.equal(regions.themes.model.theme,'rez');
elsewhere('vizzer:color-mode','system');
assert.equal(elsewhere('vizzer:theme-scheme','dark'),1);assert.equal(attrs['data-theme'],'dark');assert.equal(regions.scheme.model.scheme,'dark');
elsewhere('vizzer:theme-scheme',null);assert.equal(attrs['data-theme'],undefined);
assert.deepEqual(saved,[]); // it is saved already; saving again would echo between the tabs
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_a_saved_light_or_dark_theme_becomes_the_light_or_dark_choice():
    source = map_script('preferences.js').split('// ---- title-bar',1)[0]
    script = '''
const assert=require('assert');
for(const old of ['light','dark']){
  const attrs={},regions={},store={'vizzer:color-mode':old,'vizzer:theme-scheme':old==='light'?'dark':'light'};
  const document={documentElement:{setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}},querySelectorAll(){return []}};
  const localStorage={getItem:k=>store[k],setItem(k,v){store[k]=v}};const recolor=()=>{};
  const window={VizzerReact:{renderRegion(name,model,actions){regions[name]={model,actions}}}};
''' + source + '''
  assert.equal(attrs['data-theme'],old);assert.equal(regions.themes.model.theme,'system');
  assert.equal(regions.scheme.model.scheme,old);
  assert.deepEqual(store,{'vizzer:color-mode':'system','vizzer:theme-scheme':old});
}
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_earlier_cyber_names_keep_the_saved_theme_and_depth():
    theme_source = map_script('preferences.js').split('// ---- title-bar', 1)[0]
    optics_source = '// ---- Cyber scanlines' + map_script('preferences.js').split('// ---- Cyber scanlines', 1)[1]
    canvas = map_script('canvas.js')
    depth_source = canvas[canvas.index('let cyberDepth='):canvas.index('let depthCluster=')]
    script = '''
const assert=require('assert');
function boot(store){
  const attrs={},dataset={},regions={};
  const document={documentElement:{dataset,setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}},querySelectorAll(){return []}};
  const localStorage={getItem:k=>store[k]??null,setItem(k,v){store[k]=String(v)}};
  const recolor=()=>{},markInteraction=()=>{};
  const window={VizzerReact:{renderRegion(name,model,actions){regions[name]={model,actions}}}};
''' + theme_source + optics_source + depth_source + '''
  return {theme:attrs['data-theme'],depth:()=>cyberDepth,pick:value=>regions.background.actions.depth(value,true)};
}
for(const old of ['matrix','cyper']){
  const store={'vizzer:color-mode':old,'vizzer:cyper-depth':'20'};
  const page=boot(store);
  assert.equal(page.theme,'cyber');assert.equal(store['vizzer:color-mode'],'cyber');
  assert.equal(page.depth(),.2);
  // A later choice wins over the value saved under the old name.
  page.pick(0);
  assert.equal(boot(store).depth(),0);
}
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_cyber_scanlines_crawl_seamlessly_and_hold_still_for_reduced_motion():
    css = (ROOT / 'fui.css').read_text()
    raster = css.split(':root[data-theme="cyber"] body::after{', 1)[1].split('}', 1)[0]
    period = int(re.search(r'(\d+)px\);', raster).group(1))
    seconds, steps = re.search(r'animation:cyber-scan ([\d.]+)s steps\((\d+)\) infinite', raster).groups()
    # Eye test, 2026-12-22: quarter-period jumps at 8 a second flickered in place.
    # Motion needs small jumps, quickly.
    assert int(steps) >= 8 and int(steps)/float(seconds) >= 24
    # A broad band rolls the whole screen, so the direction is unmistakable.
    band = css.split(':root[data-theme="cyber"] body::before{', 1)[1].split('}', 1)[0]
    assert re.search(r'animation:cyber-roll \d+s linear infinite', band)  # it glides
    assert 'pointer-events:none' in band
    roll = css.split('@keyframes cyber-roll{', 1)[1].split('}}', 1)[0]
    assert roll == 'from{transform:translateY(-100%)}to{transform:translateY(100vh)'
    forced = [b.split('\n}', 1)[0] for b in css.split('@media(forced-colors:active){')[1:]]
    for layer in ('before', 'after'):
        assert any('body::%s' % layer in b and 'display:none!important' in b for b in forced)
    # One whole raster period per loop, moved by the compositor without repaint.
    frames = css.split('@keyframes cyber-scan{', 1)[1].split('}}', 1)[0]
    assert frames.strip() == 'to{transform:translateY(%dpx)' % period
    # The layer starts a period above the screen so the crawl never bares an edge.
    assert 'inset:-%dpx 0 0' % period in raster
    reduced = css.split('@media(prefers-reduced-motion:reduce){', 1)[1].split('\n}', 1)[0]
    assert ':root[data-theme="cyber"] body::after{animation:none}' in reduced
    assert ':root[data-theme="cyber"] body::before{display:none}' in reduced


def test_cyber_glare_appears_only_where_nodes_overlap_and_stays_bounded():
    source = map_script('fui.js')
    script = '''
const assert=require('assert');
''' + source + '''
const glare=(points,radius=()=>10,limit)=>overlapGlares(points.map((_,i)=>i),points,radius,limit);
const at=x=>({x,y:0});
assert.deepEqual(glare([at(0),at(20),at(60)]),[]);           // touching or apart: none
const [slight]=glare([at(0),at(18)]),[deep]=glare([at(0),at(6)]);
assert(slight.strength>0&&deep.strength>slight.strength&&deep.strength<=1);
assert.equal(slight.x,9);assert.equal(slight.y,0);           // sits on the overlap
const [uneven]=glare([at(0),at(28)],i=>i?10:20);
assert.equal(uneven.x,19);
assert.equal(glare([at(-3),at(3)]).length,1);                // across a grid cell boundary
const crowd=Array.from({length:400},(_,i)=>({x:i%20,y:Math.floor(i/20)}));
const dense=glare(crowd,undefined,50);
assert.equal(dense.length,50);
assert(dense.every(g=>g.alpha<.2*deep.alpha));               // a crowd does not white out
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=20)


def test_cluster_focus_preserves_context_but_respects_explicit_filters(tmp_path):
    from vizzer.config import Config, DEFAULTS
    from vizzer.model import Graph, Group, Item
    from vizzer.render import render_all
    from test_render_constellation import _CONSTELLATION_COUNT_DOM_SHIM
    graph = Graph(groups=[Group(id='capability:a', kind='capability', title='A'),
                          Group(id='capability:b', kind='capability', title='B')], items=[
        Item(id='story:a', title='A', status='ready', group='capability:a'),
        Item(id='story:b', title='B', status='ready', group='capability:b')])
    html = render_all(graph, Config(data=DEFAULTS), tmp_path, only={'constellation'})['constellation.html']
    script = _CONSTELLATION_COUNT_DOM_SHIM.split('const out={initial:', 1)[0]+'''
ev(`capFocus=DATA.nodes[0].c;groupFocus=null`);
const before=ev(`DATA.nodes.map(n=>({canvas:canvasVisible(n),outside:outsideCluster(n),focused:visible(n)}))`);
ev(`filt.ready=false`);
const filtered=ev(`DATA.nodes.map(canvasVisible)`);
process.stdout.write(JSON.stringify({before,filtered}));
'''
    result = subprocess.run([shutil.which('node'), '-e', script], input=readable_page(html),
                            capture_output=True, text=True, check=True, timeout=5)
    data = json.loads(result.stdout)
    assert data['before'] == [{'canvas': True, 'outside': False, 'focused': True},
                              {'canvas': True, 'outside': True, 'focused': False}]
    assert data['filtered'] == [False, False]


def test_foundation_chip_uses_authored_membership_and_handles_parent_cycles():
    source=map_script('filters.js')
    functions=source[source.index('function foundationalGroup'):source.index('const focusExitActions')]
    script="""
const DATA={groups:[{id:'root',kind:'foundation'},{id:'epic',parent:'root'},
{id:'cycle',parent:'cycle'}],edges:[],nodes:[],work:[]};
const structuralKindLabel=value=>value,capabilityMeters=new Map();
const filt={ready:true},rfilt={R1:true},relKey=()=> 'R1';
const countersActive=()=>false;
"""+functions+"""
const tagged={id:'tagged',g:'ready',role:'delivery',tags:['foundational']};
const ordinary={id:'ordinary',g:'ready',role:'delivery',tags:['unrelated']};
const results=[foundationalGroup(DATA.groups[1]),foundationalGroup(DATA.groups[2]),
foundationalGroup(null,[tagged]),foundationalGroup(null,[ordinary]),
railMeterModel('epic','Epic',[tagged],{kind:'epic',foundational:true}).foundational,
railMeterModel('other','Other',[ordinary],{kind:'epic'}).foundational];
console.log(JSON.stringify(results));
"""
    result=subprocess.run([shutil.which('node'),'-e',script],capture_output=True,text=True,check=True)
    assert json.loads(result.stdout)==[True,False,True,False,True,False]


def test_fui_readout_uses_only_direct_hard_dependencies_and_escapes_labels():
    source = map_script('fui.js')
    script = """
const assert=require('assert');
const DATA={nodes:[
  {t:'Finished',g:'shipped'},
  {t:'<open prerequisite>',g:'ready'},
  {t:'Focus',g:'active',aw:[0,1]},
  {t:'Pending child',g:'active'},
  {t:'Completed child',g:'shipped'},
  {t:'Soft relation',g:'ready'}
],work:[{active:true,checkpoint:'<checkpoint>'},{active:false}]};
const nbr=[{}, {}, {up:[0,1],dn:[3,4]}];
const relNbr=[{}, {}, {out:[[5,'related']]}];
const ownerQuestions=i=>i===2?[{}]:[];
const freshWork=w=>w.active;
const esc=s=>String(s).replace(/</g,'&lt;').replace(/>/g,'&gt;');
""" + source + """
const before=JSON.stringify(DATA);
const markup=nodeFlowMarkup(2);
assert(markup.includes('Prereqs shipped')&&markup.includes('1/2'));
assert(markup.includes('Dependents unshipped')&&markup.includes('--fraction:50%'));
assert(markup.includes('&lt;open prerequisite&gt;'));
assert(markup.includes('1 unanswered owner question'));
assert(markup.includes('1 active work record')&&markup.includes('&lt;checkpoint&gt;'));
assert(!markup.includes('Soft relation')&&!markup.includes('<open prerequisite>'));
assert.equal(JSON.stringify(DATA),before);
nbr[2]={up:[],dn:[]};
const isolated=nodeFlowMarkup(2);
assert.equal(isolated.split('0/0').length-1,2);
assert(!isolated.includes('Unshipped prerequisite'));
"""
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_cyber_glitch_schedule_respects_theme_visibility_and_reduced_motion():
    source = map_script('fui.js')
    script = """
const assert=require('assert');
let mode='dark',timer=null,changed,visibility;
const motion={matches:false,addEventListener(k,f){this.change=f}};
const forced={matches:false,addEventListener(k,f){this.change=f}};
const mediaQuery=q=>q.includes('reduced-motion')?motion:forced;
const document={documentElement:{getAttribute:()=>mode},hidden:false,
  addEventListener(k,f){visibility=f}};
const setTimeout=(fn,delay)=>{assert(delay>=5000&&delay<=13500);timer=fn;return 1};
const clearTimeout=()=>{timer=null};
class MutationObserver{constructor(fn){changed=fn}observe(){}}
""" + source + """
startCyberGlitches();assert.equal(timer,null);
mode='cyber';changed();assert.equal(typeof timer,'function');
mode='rez';changed();assert.equal(timer,null);
mode='cyber';motion.matches=true;changed();assert.equal(timer,null);
motion.matches=false;motion.change();assert.equal(typeof timer,'function');
document.hidden=true;visibility();assert.equal(timer,null);
document.hidden=false;visibility();assert.equal(typeof timer,'function');
forced.matches=true;forced.change();assert.equal(timer,null);
"""
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_node_insights_distinguish_final_input_shared_work_cycles_and_peers():
    source = map_script('panel.js')
    script = """
const assert = require('node:assert/strict');
const DATA={nodes:['Focus','Unfinished <unsafe>','Done','Multiple','Only','Diamond',
  'Isolated','Question','Soft relation'].map((t,i)=>({t,g:i===2?'shipped':'active',
    c:i===4?'remote':'local', group:i>=6?'others':'here'}))};
const nbr=DATA.nodes.map(()=>({up:[],dn:[]}));
for(const [a,b] of [[1,0],[2,0],[0,3],[1,3],[0,4],[2,4],[3,5],[4,5],[5,0]]){
  nbr[a].dn.push(b);nbr[b].up.push(a);
}
const visible=n=>n.c==='local',capabilityTitle=c=>c,ownerQuestions=i=>i===7?[{}]:[];
const freshWork=w=>w.active;
const hasActivityCount=value=>Number.isInteger(value)&&value>=0;
const downstreamRoutes=root=>{const routes=new Map([[root,root]]),queue=[root];while(queue.length){const current=queue.shift();for(const next of nbr[current].dn)if(!routes.has(next)){routes.set(next,current);queue.push(next);}}return routes;};
let nodeInspector=null,nodePathPreview=null,linkLabels=[];
""" + source + """
const original=JSON.stringify(DATA);
let model=nodeInsightModel(0);
assert.equal(model.pages.flow[2].text,'Prerequisites shipped · 1 / 3 →');
assert.equal(model.stories['1'].title,'Unfinished <unsafe>');
assert.deepEqual(model.pages.impact[0].rows[0].facts.map(f=>f.text),['Last open prerequisite is this story','remote','Outside filters','active']);
assert.equal(model.pages.impact[1].rows[0].facts[0].text,'1 other open input');
assert.equal(model.pages.impact[2].title,'Further downstream · unshipped');
assert.equal(model.pages.impact[2].rows[0].title,'Diamond');
assert.deepEqual(model.pages.impact[2].rows.map(row=>row.route),[[0,3,5]]);
assert.deepEqual(model.pages.impact[0].rows[0].route,[0,4]);
assert(!Object.values(model.stories).some(story=>story.title==='Soft relation'));
assert.equal(JSON.stringify(DATA),original);
DATA.nodes[0].g='shipped';
assert(!JSON.stringify(nodeInsightModel(0)).includes('Last open prerequisite'));
const peers=nodeInsightModel(6);
assert.equal(peers.pages.flow[0].text,'In this group · work, bugs or questions');
assert.equal(peers.pages.flow[1].rows[0].title,'Question');
assert.deepEqual(peers.pages.flow[1].rows.map(row=>row.title),['Question']);
DATA.nodes[6].group=null;
assert.equal(nodeInsightModel(6).first,'context');
assert(!nodeInsightModel(6).pages.group);
DATA.nodes[6].ac='<b>invalid</b>';DATA.nodes[6].am=-1;
assert(!nodeInsightModel(6).pages.activity);
DATA.nodes[6].am=2;assert.equal(nodeInsightModel(6).pages.activity[0].counts,'2 document mentions');
model=nodeInsightModel(0);
assert.equal(model.pages.inputs[1].title,'Shipped');
assert(model.pages.impact.some(section=>section.title==='Further downstream · unshipped'));
assert(!JSON.stringify(model.pages.impact).includes('Only this input remains'));
DATA.nodes[0].g='active';
DATA.nodes[0].pg={events:[{at:'2026-12-12',kind:'assign',detail:'<first>'},
  {at:'2026-12-17',kind:'merge',detail:'Later'}]};
model=nodeInsightModel(0);
assert.equal(model.pages.impact[0].title,'Only this input remains');
assert.equal(model.pages.activity[0].entries[0].detail,'Later');
assert.equal(model.pages.activity[0].entries[1].detail,'<first>');
assert.equal(nodeInsightModel(7).pages.questions[0].questions[0].id,undefined);
"""
    subprocess.run([shutil.which('node'), '-e', script], check=True, timeout=5)


def test_slate_uses_yellow_as_an_accent_not_a_fill():
    """Owner 2026-12-21: "a lot of yellow in slate ... yellow used as an accent color"."""
    palette = theme('slate')
    r, g, b = rgb(palette['bg'])
    assert b > r and max(r, g, b) - min(r, g, b) <= 40, 'background is a blue gray'
    r, g, b = rgb(palette['accent'])
    assert r >= 0xE0 and g >= 0xC0 and b <= 0x40, 'accent is bright yellow'
    layout = (ROOT/'layout.css').read_text()
    slate_rules = re.findall(r'([^{}]*\[data-theme="slate"\][^{}]*)\{([^{}]*)\}', layout)
    for selector, body in slate_rules:
        assert not re.search(r'background(-color)?:\s*var\(--(bar|accent)\)', body), selector
    top = ''.join(body for selector, body in slate_rules if selector.strip().endswith('#top'))
    assert 'var(--accent)' in top, 'a yellow accent rule under the header'
    heads = ''.join(body for selector, body in slate_rules if '#dossierhead' in selector)
    assert 'var(--accent)' in heads, 'section heads carry a yellow accent edge'
    edged = re.search(r':is\(([^)]*)\)', next(s for s, b in slate_rules if '#dossierhead' in s and 'var(--accent)' in b)).group(1).split(',')
    padded = ''.join(selector for selector, body in slate_rules if re.search(r'padding-left:\s*(?:[89]|[1-9]\d)px', body))
    padded += '#dossierhead'  # 16px of its own
    for head in edged:
        assert head in padded, f'{head} text clears the accent edge'
    assert ratio(rgb(palette['accent']), rgb(palette['bg2'])) >= 4.5
    assert ratio(rgb(palette['ink']), rgb(palette['bg2'])) >= 7


ACCENT_LINES = {'#railresize', '#dossierresize'}  # 2-3px resize grips: a line, not a fill


def test_slate_has_no_yellow_fills_in_any_stylesheet():
    """Every solid --accent fill (hover, buttons) has a Slate override that is not a fill."""
    rules = []
    for path in sorted(ROOT.glob('*.css')):
        css = re.sub(r'/\*.*?\*/', '', path.read_text(), flags=re.S)
        rules += [(s.strip(), b) for s, b in re.findall(r'([^{}]+)\{([^{}]*)\}', css)]
    fill = re.compile(r'background(?:-color)?:\s*var\(--(?:accent|bar)\)')
    slate = {}
    for selector, body in rules:
        for part in selector.split(','):
            if part.strip().startswith(':root[data-theme="slate"]'):
                slate.setdefault(part.split(']', 1)[1].strip(), []).append(body)
    filled = [part.strip() for selector, body in rules if fill.search(body)
              and 'data-theme="slate"' not in selector for part in selector.split(',')]
    assert filled, 'the probe finds the ordinary-theme accent fills'
    for part in filled:
        if part.split(':', 1)[0].split('.', 1)[0] in ACCENT_LINES:
            continue
        overrides = slate.get(part, [])
        assert overrides, f'{part} fills yellow in Slate'
        assert any(re.search(r'background(?:-color)?:', b) and not fill.search(b)
                   for b in overrides), f'{part} Slate override still fills yellow'


def test_slate_owner_questions_are_warm_orange_not_pink():
    """Owner 2026-12-21: "the pink doesn't fit". Problems stay off the yellow ramp."""
    palette = theme('slate')
    r, g, b = rgb(palette['owner-override'])
    assert r >= 0xF0 and 0x60 <= g <= 0xA0 and b <= 0x50, 'a warm orange beside the yellow'
    assert ratio(rgb(palette['owner-override']), rgb(palette['bg2'])) >= 4.5


def _hue_saturation(h):
    r, g, b = [v/255 for v in rgb(h)]
    top, low = max(r, g, b), min(r, g, b)
    if top == low:
        return 0.0, 0.0
    if top == r:
        hue = 60*((g-b)/(top-low) % 6)
    elif top == g:
        hue = 60*((b-r)/(top-low)+2)
    else:
        hue = 60*((r-g)/(top-low)+4)
    return hue, (top-low)/top


def test_slate_has_no_pink_tokens():
    """Pink is a pale red or any magenta; Slate's warm colors are red to yellow at full strength."""
    for key, value in theme('slate').items():
        if not re.fullmatch(r'#[0-9a-fA-F]{6}', value.strip()):
            continue
        hue, sat = _hue_saturation(value.strip())
        if sat < .3:
            continue  # grays and blue-grays
        assert not (hue >= 290 or (hue <= 15 and sat < .6)), f'--{key} {value} reads as pink'


def test_inactive_question_count_stays_legible():
    """Owner 2026-12-21: the question count "is illegible when not active"."""
    css = ''.join(path.read_text() for path in ROOT.glob('*.css'))
    disabled = ''.join(re.findall(r'#counters \.counter:disabled\{([^}]*)\}', css))
    assert disabled, 'a disabled style exists'
    assert 'opacity' not in disabled
    assert 'color:var(--mut)' in disabled
    for palette in palettes():
        assert ratio(rgb(palette['mut']), rgb(palette['bg2'])) >= 4.5, palette['bg2']


INLINE_TYPE = {'.storymd code', '#hint kbd'}  # type inside prose, not controls


def _horizontal_paddings():
    """Yield (file, selector, value-in-px) for every left/right padding declared."""
    for path in sorted(ROOT.glob('*.css')):
        css = re.sub(r'/\*.*?\*/', '', path.read_text(), flags=re.S)
        for selector, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
            for _name, sel, value in _horizontal_paddings_in(selector, body):
                yield path.name, sel, value


def _horizontal_paddings_in(selector, body):
    """Yield (None, selector, px) for each left/right padding in one rule."""
    for prop, value in re.findall(
            r'(padding(?:-left|-right|-inline(?:-start|-end)?)?)\s*:\s*([^;]+)', body):
        parts = value.split()
        if prop == 'padding':
            sides = [parts[1] if len(parts) > 1 else parts[0]]
            sides += [parts[3]] if len(parts) == 4 else []
        elif prop == 'padding-inline':
            sides = parts[:2]
        else:
            sides = parts[:1]
        for side in sides:
            match = re.fullmatch(r'([\d.]+)px|(0)', side.strip())
            if match:
                yield None, selector.strip(), float(match.group(1) or 0)


def _boxed_zero_paddings():
    """Selectors that draw a side edge, a frame or a fill yet set a side padding of 0.

    A top-only border is a row divider, and a fixed-size icon button centres its glyph;
    neither has text running to its side edge."""
    for path in sorted(ROOT.glob('*.css')):
        css = re.sub(r'/\*.*?\*/', '', path.read_text(), flags=re.S)
        for selector, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
            if re.search(r'(?<![-\w])width:\s*\d', body) and re.search(r'(?<![-\w])height:\s*\d', body):
                continue
            border = re.search(r'border(?:-left|-right)?\s*:\s*(?!0|none)[^;]*\dpx', body)
            fill = re.search(r'background(?:-color)?\s*:\s*(?!transparent|none|0)', body)
            if not (border or fill):
                continue
            for name, sel, value in _horizontal_paddings_in(selector, body):
                if value == 0:
                    yield path.name, sel


def test_boxed_elements_never_drop_side_padding_to_zero():
    """Owner 2026-12-21: side padding "non existent" on cards. Lines and grips are not boxes."""
    zero = [(name, sel) for name, sel in _boxed_zero_paddings()
            if sel.split(':', 1)[0].split('::', 1)[0] not in ACCENT_LINES]
    assert zero == []


def test_ui_elements_keep_at_least_8px_side_padding():
    """Owner 2026-12-21: "padding left right is either very small or non existent keep it 8px min"."""
    small = [(name, selector, value) for name, selector, value in _horizontal_paddings()
             if 0 < value < 8 and selector not in INLINE_TYPE]
    assert small == []
    railhead = [value for _name, selector, value in _horizontal_paddings() if selector == '.railhead']
    assert railhead and min(railhead) >= 8, 'rail section heads are padded'


def test_cyber_glass_panels_keep_text_contrast_over_the_brightest_node():
    css = (ROOT / 'fui.css').read_text()
    opacity = int(re.search(r'--fui-glass:color-mix\(in srgb,var\(--panel\) (\d+)%,transparent\)', css).group(1))/100
    assert opacity < 1
    palette = theme('cyber')
    worst = [v*opacity+255*(1-opacity) for v in rgb(palette['panel'])]  # full white glare behind
    for key in ['ink', 'mut', 'active', 'ready', 'buggap', 'shipped', 'accent', 'owner-override']:
        assert ratio(rgb(palette[key]), worst) >= 4.5, key


def test_cyber_text_flares_only_over_nodes_behind_a_panel():
    source = map_script('fui.js')
    script = """
const assert=require('assert');
""" + source + """
const panel={left:100,top:100,right:300,bottom:400};
const points=[{x:200,y:200},{x:50,y:200},{x:101,y:300},{x:NaN,y:0},{x:250,y:390}];
const flares=panelFlares([0,1,2,3,4],points,()=>10,[panel]);
assert.deepEqual(flares.map(f=>f.i).sort(),[0,2,4]);          // open map: no text to light
const by=i=>flares.find(f=>f.i===i);
assert.equal(by(0).alpha,1);assert(by(2).alpha<.2);           // eases in at the panel edge
const f=by(4),bottom=f.y+f.size/2-f.clip[2];
assert(bottom<=panel.bottom+1e-6);                            // never spills past the panel
const many=Array.from({length:300},(_,i)=>({x:110+i%180,y:200}));
const crowd=panelFlares(many.map((_,i)=>i),many,()=>10,[panel]);
assert(crowd.length>=1&&crowd.length<=10);
// Stacked flares would compound to white and swallow the letters.
for(const a of crowd)for(const b of crowd)
  assert(a===b||Math.hypot(a.x-b.x,a.y-b.y)>=.7*(a.size+b.size)/2);
"""
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)


def test_cyber_scanlines_switch_off_and_stay_off():
    source = map_script('preferences.js').split('// ---- Cyber scanlines', 1)[1]
    script = '''
const assert=require('assert');
function boot(store,broken=false){
  const dataset={},regions={},document={documentElement:{dataset}};
  const localStorage={getItem(k){if(broken)throw Error('blocked');return store[k]??null;},
    setItem(k,v){if(broken)throw Error('blocked');store[k]=String(v);}};
  const window={VizzerReact:{renderRegion(name,model,actions){regions[name]={model,actions}}}};
  // ''' + source + '''
  return {dataset,pick(on){regions.background.actions.scanlines(on);},checked:()=>regions.background.model.scanlines};
}
const store={};let page=boot(store);
assert.equal(page.checked(),true);assert.equal(page.dataset.scanlines,undefined);
page.pick(false);assert.equal(page.dataset.scanlines,'off');
page=boot(store);assert.equal(page.checked(),false);assert.equal(page.dataset.scanlines,'off');
page.pick(true);assert.equal(page.dataset.scanlines,undefined);
assert.equal(boot(store).checked(),true);
page=boot({},true);page.pick(false);assert.equal(page.dataset.scanlines,'off');  // storage blocked
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True,
                   text=True, check=True, timeout=5)
    css = (ROOT/'fui.css').read_text()
    off = ':root[data-theme="cyber"][data-scanlines="off"] body::'
    assert off+'before,' in css and off+'after{display:none}' in css
    component = (ROOT.parents[3]/'web/src/views/constellation/top-preferences.tsx').read_text()
    assert 'id="cyber-scanlines"' in component and 'checked={model.scanlines}' in component
