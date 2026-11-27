'use strict';
const assert = require('node:assert');
const path = require('node:path');
const { test } = require('./story_graph_test_helper.cjs');
const L = require(path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets', 'layout.js'));

function graph(nodeList, extra) {
  const nodes = {};
  for (const [id, level, parent, order, more] of nodeList) {
    nodes[id] = Object.assign({ id, level, parent, order, title: id, state: 'proposed', lanes: {}, selected: [] }, more || {});
  }
  return Object.assign({ schema: 1, nodes, links: [], alternates: [], unplaced: [] }, extra || {});
}
const link = (id, source, target, kind) => ({ id, source, target, kind: kind || 'causal', label: '' });
const byId = (layout) => Object.fromEntries(layout.cards.map((c) => [c.id, c]));
const BEAT = 2;

test('siblings follow causal links before order', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1]],
    { links: [link('l1', 'b', 'a')] });
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 }));
  assert.ok(c.b.x < c.a.x, 'b before a: ' + c.b.x + ' vs ' + c.a.x);
});

test('order toggle changes sequence without mutating graph', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1]],
    { links: [link('l1', 'b', 'a', 'causal'), link('l2', 'a', 'b', 'audience')] });
  const snap = JSON.parse(JSON.stringify(g));
  const causal = byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 }));
  const audience = byId(L.layoutTimeline(g, { order: 'audience', band: 1, thumbPx: 64 }));
  assert.ok(causal.b.x < causal.a.x);
  assert.ok(audience.a.x < audience.b.x);
  assert.deepStrictEqual(g, snap);
});

function altGraph(chosen) {
  return graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0],
    ['b1', 'beat', 's', 0], ['b2', 'beat', 's', 1], ['b3', 'beat', 's', 2], ['b4', 'beat', 's', 3]],
  { alternates: [{ id: 'a0001', members: ['b2', 'b3'], chosen }] });
}

test('alternates share a column on separate lanes, chosen on lane 0 at scale 2', () => {
  const lay = L.layoutTimeline(altGraph('b3'), { order: 'causal', band: BEAT, thumbPx: 64 });
  const c = byId(lay);
  assert.strictEqual(c.b3.lane, 0); assert.strictEqual(c.b3.scale, 2);
  assert.strictEqual(c.b2.lane, 1); assert.strictEqual(c.b2.scale, 1);
  assert.strictEqual(c.b2.x, c.b3.x);
  assert.ok(c.b1.x < c.b2.x && c.b4.x > c.b2.x + c.b2.w);
  assert.strictEqual(lay.lanes, 2);
  assert.ok(c.b2.y > c.b3.y, 'lane 1 sits below lane 0');
});

test('unchosen group puts the first member on lane 0 at scale 1', () => {
  const c = byId(L.layoutTimeline(altGraph(null), { order: 'causal', band: BEAT, thumbPx: 64 }));
  assert.strictEqual(c.b2.lane, 0); assert.strictEqual(c.b2.scale, 1);
  assert.strictEqual(c.b3.lane, 1); assert.strictEqual(c.b3.scale, 1);
});

test('alternate group forks before and rejoins after', () => {
  const lay = L.layoutTimeline(altGraph('b3'), { order: 'causal', band: BEAT, thumbPx: 64 });
  const has = (f, t) => lay.wires.find((w) => w.from === f && w.to === t);
  for (const m of ['b2', 'b3']) {
    assert.ok(has('b1', m) && has('b1', m).branch, 'fork b1 -> ' + m);
    assert.ok(has(m, 'b4') && has(m, 'b4').branch, 'rejoin ' + m + ' -> b4');
  }
});

const twoScenes = () => graph([['m', 'movement', null, 0],
  ['s1', 'scene', 'm', 0], ['s2', 'scene', 'm', 1],
  ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's2', 0]]);

test('frames span their descendants', () => {
  const lay = L.layoutTimeline(twoScenes(), { order: 'causal', band: BEAT, thumbPx: 64 });
  const c = byId(lay), f = Object.fromEntries(lay.frames.map((x) => [x.id, x]));
  assert.strictEqual(f.s1.segments.length, 1);
  assert.strictEqual(f.s1.segments[0].x, c.b1.x);
  assert.strictEqual(f.s1.segments[0].x + f.s1.segments[0].w, c.b2.x + c.b2.w);
  assert.strictEqual(f.s2.segments[0].x, c.b3.x);
  assert.strictEqual(f.m.segments.length, 1);
  assert.strictEqual(f.m.segments[0].x, c.b1.x);
  assert.strictEqual(f.m.segments[0].x + f.m.segments[0].w, c.b3.x + c.b3.w);
  assert.strictEqual(f.s1.laneMin, 0); assert.strictEqual(f.s1.laneMax, 0);
});

test('audience link across scenes splits the scene frame into segments', () => {
  const g = twoScenes();
  g.links = [link('l1', 'b1', 'b3', 'audience'), link('l2', 'b3', 'b2', 'audience')];
  const lay = L.layoutTimeline(g, { order: 'audience', band: BEAT, thumbPx: 64 });
  const c = byId(lay), f = Object.fromEntries(lay.frames.map((x) => [x.id, x]));
  assert.ok(c.b1.x < c.b3.x && c.b3.x < c.b2.x, 'sequence b1, b3, b2');
  assert.strictEqual(f.s1.segments.length, 2);
  assert.strictEqual(f.s2.segments.length, 1);
  assert.strictEqual(f.m.segments.length, 1);
  assert.strictEqual(f.s1.segments[0].x, c.b1.x);
  assert.strictEqual(f.s1.segments[1].x, c.b2.x);
});

test('causal order without cross-parent links keeps every frame in one segment', () => {
  const g = twoScenes();
  g.links = [link('l1', 'b1', 'b3', 'audience'), link('l2', 'b3', 'b2', 'audience'), link('l3', 'b1', 'b2', 'causal')];
  const lay = L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 });
  assert.ok(lay.frames.length === 3);
  for (const fr of lay.frames) assert.strictEqual(fr.segments.length, 1, fr.id);
});

test('cyclic links and cyclic parents terminate', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1], ['c', 'scene', 'm', 2],
    ['x', 'scene', 'y', 0], ['y', 'scene', 'x', 0], ['m1', 'movement', 'm1', 5]],
  { links: [link('l1', 'a', 'b'), link('l2', 'b', 'c'), link('l3', 'c', 'a'), link('l4', 'b', 'a')] });
  const lay = L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 });
  const ids = lay.cards.map((x) => x.id).sort();
  assert.deepStrictEqual(ids, ['a', 'b', 'c', 'x', 'y']);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.strictEqual(lay.wires.length, 4, 'cycle links are still wires');
  const mov = L.layoutTimeline(g, { order: 'causal', band: 0, thumbPx: 64 });
  assert.deepStrictEqual(mov.cards.map((x) => x.id).sort(), ['m', 'm1']);
  const c = byId(lay);
  assert.ok(c.a.x < c.b.x && c.b.x < c.c.x, 'earlier links win over the cycle-closing ones');
});

test('node with several outgoing links forks one lane per extra target', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1], ['c', 'scene', 'm', 2]],
    { links: [link('l1', 'a', 'b'), link('l2', 'a', 'c')] });
  const lay = L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 });
  const c = byId(lay);
  assert.strictEqual(c.a.lane, 0); assert.strictEqual(c.b.lane, 0); assert.strictEqual(c.c.lane, 1);
  assert.ok(lay.wires.every((w) => w.branch));
});

test('stored lane moves a node to that lane', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1, { lanes: { causal: 2 } }]]);
  assert.strictEqual(byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 })).b.lane, 2);
  assert.strictEqual(byId(L.layoutTimeline(g, { order: 'audience', band: 1, thumbPx: 64 })).b.lane, 0);
});

test('unplaced nodes are not on the timeline', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['u', 'scene', null, 0], ['ub', 'beat', 'u', 0]],
    { unplaced: ['u'] });
  const lay = L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 });
  assert.deepStrictEqual(lay.cards.map((x) => x.id), ['a']);
  assert.deepStrictEqual(L.layoutTimeline(g, { order: 'causal', band: 2, thumbPx: 64 }).cards, []);
});

test('hitTest returns the card under a point and null in gaps', () => {
  const lay = L.layoutTimeline(twoScenes(), { order: 'causal', band: BEAT, thumbPx: 64 });
  const c = byId(lay);
  assert.strictEqual(L.hitTest(lay, c.b1.x + 1, c.b1.y + 1), 'b1');
  assert.strictEqual(L.hitTest(lay, c.b3.x + c.b3.w - 1, c.b3.y + c.b3.h - 1), 'b3');
  assert.strictEqual(L.hitTest(lay, c.b1.x + c.b1.w + 1, c.b1.y + 1), null, 'column gap');
  assert.strictEqual(L.hitTest(lay, -5, 0), null);
  assert.strictEqual(L.hitTest(lay, 0, c.b1.y + c.b1.h + 1), null);
});

test('bandForZoom maps zoom to 0..4 monotonically', () => {
  let prev = -1;
  for (let z = 0.1; z < 100; z *= 1.05) {
    const b = L.bandForZoom(z);
    assert.ok(Number.isInteger(b) && b >= 0 && b <= 4, 'range at ' + z);
    assert.ok(b >= prev, 'monotone at ' + z);
    prev = b;
  }
  assert.strictEqual(L.bandForZoom(0.1), 0);
  assert.strictEqual(L.bandForZoom(1000), 4);
  assert.strictEqual(L.bandForZoom(NaN), 0);
  assert.deepStrictEqual(L.BANDS, ['movement', 'scene', 'beat', 'shot', 'angle']);
});

test('synthetic graph lays out and hit-tests within 60 ms', () => {
  const list = [];
  let n = 0;
  const shots = [];
  for (let m = 0; m < 10; m++) {
    const mid = 'm' + m; list.push([mid, 'movement', null, m]);
    for (let s = 0; s < 4; s++) {
      const sid = mid + 's' + s; list.push([sid, 'scene', mid, s]);
      for (let b = 0; b < 5; b++) {
        const bid = sid + 'b' + b; list.push([bid, 'beat', sid, b]);
        for (let h = 0; h < 6; h++) {
          const hid = bid + 'h' + h;
          list.push([hid, 'shot', bid, h, n % 6 === 0 ? { selected: ['pick' + n + '.png'] } : {}]);
          shots.push(hid); n++;
        }
      }
    }
  }
  const g = graph(list);
  for (let i = 0; i + 1 < shots.length; i++) g.links.push(link('l' + i, shots[i], shots[i + 1]));
  assert.strictEqual(shots.length, 1200);
  assert.strictEqual(shots.filter((id) => g.nodes[id].selected.length).length, 200);
  const t0 = performance.now();
  const lay = L.layoutTimeline(g, { order: 'causal', band: 3, thumbPx: 64 });
  let hits = 0;
  for (let i = 0; i < 100; i++) {
    const c = lay.cards[(i * 12) % lay.cards.length];
    if (L.hitTest(lay, c.x + 1, c.y + 1) === c.id) hits++;
  }
  const ms = performance.now() - t0;
  console.log('  60 ms test: layout + 100 hitTests = ' + ms.toFixed(1) + ' ms');
  assert.strictEqual(lay.cards.length, 1200);
  assert.strictEqual(hits, 100);
  assert.ok(ms < 60, 'took ' + ms.toFixed(1) + ' ms');
});
