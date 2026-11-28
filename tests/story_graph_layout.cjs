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
  for (let i = 0; i < 5; i++) assert.strictEqual(L.bandForZoom(L.ZOOM_AT[i]), i, 'ZOOM_AT[' + i + ']');
  for (let i = 1; i < 5; i++) assert.strictEqual(L.bandForZoom(L.ZOOM_AT[i] * 0.999), i - 1, 'just below ZOOM_AT[' + i + ']');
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

test('hitTest is half-open at the right and bottom edges', () => {
  const lay = L.layoutTimeline(twoScenes(), { order: 'causal', band: BEAT, thumbPx: 64 });
  const c = byId(lay).b1;
  assert.strictEqual(L.hitTest(lay, c.x + c.w, c.y + 1), null);
  assert.strictEqual(L.hitTest(lay, c.x + 1, c.y + c.h), null);
  assert.strictEqual(L.hitTest(lay, c.x + c.w - 1, c.y + c.h - 1), 'b1');
});

test('siblings follow stored order, not id order', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 1], ['b', 'scene', 'm', 0]]);
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 }));
  assert.ok(c.b.x < c.a.x);
});

test('a selected image doubles the thumbnail size', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0, { selected: ['pick.png'] }], ['b', 'scene', 'm', 1, { selected: ['notes.txt'] }], ['c', 'scene', 'm', 2]]);
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 100 }));
  assert.strictEqual(c.c.h, 100 + 64);
  assert.strictEqual(c.a.h, 200 + 64);
  assert.strictEqual(c.a.w, 200 + 16);
  assert.strictEqual(c.b.h, c.c.h, 'a non-image selection is not a thumbnail');
});

test('a causal link between scenes orders their beats at the beat band', () => {
  const g = graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['s2', 'scene', 'm', 1],
    ['b1', 'beat', 's1', 0], ['b2', 'beat', 's2', 0]], { links: [link('l1', 's2', 's1')] });
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 }));
  assert.ok(c.b2.x < c.b1.x);
});

test('frame lane range covers its cards', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b1', 'beat', 's', 0], ['b2', 'beat', 's', 1, { lanes: { causal: 2 } }]]);
  const f = L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 }).frames.find((x) => x.id === 's');
  assert.strictEqual(f.laneMin, 0); assert.strictEqual(f.laneMax, 2);
});

test('width is the right edge of the last column', () => {
  const g = graph([['m', 'movement', null, 0], ['a', 'scene', 'm', 0], ['b', 'scene', 'm', 1], ['c', 'scene', 'm', 2]]);
  const lay = L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 });
  const c = byId(lay);
  assert.strictEqual(lay.width, c.c.x + c.c.w);
  assert.strictEqual(lay.width, 3 * 144 + 2 * 40);
});

test('childIds lists the direct children sorted by order then id', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b3', 'beat', 's', 1], ['b2', 'beat', 's', 0], ['b1', 'beat', 's', 0],
    ['h', 'shot', 'b1', 0]]);
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: 1, thumbPx: 64 }));
  assert.deepStrictEqual(c.s.childIds, ['b1', 'b2', 'b3']);
  assert.deepStrictEqual(byId(L.layoutTimeline(g, { order: 'causal', band: 2, thumbPx: 64 })).b1.childIds, ['h']);
});

test('a node in two alternate groups appears once; the first group wins', () => {
  const g = graph([['m', 'movement', null, 0], ['b1', 'beat', 'm', 0], ['b2', 'beat', 'm', 1], ['b3', 'beat', 'm', 2]],
    { alternates: [{ id: 'a1', members: ['b1', 'b2'], chosen: null }, { id: 'a2', members: ['b2', 'b3'], chosen: 'b3' }] });
  const lay = L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 });
  assert.deepStrictEqual(lay.cards.map((x) => x.id).sort(), ['b1', 'b2', 'b3']);
  const c = byId(lay);
  assert.strictEqual(c.b1.x, c.b2.x); assert.strictEqual(c.b2.lane, 1);
  assert.ok(c.b3.x > c.b2.x); assert.strictEqual(c.b3.scale, 1);
});

test('a parent loop above a beat terminates and the beat appears once', () => {
  const g = graph([['x', 'scene', 'y', 0], ['y', 'scene', 'x', 0], ['b', 'beat', 'x', 0]]);
  const lay = L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 });
  assert.deepStrictEqual(lay.cards.map((c) => c.id), ['b']);
  assert.deepStrictEqual(lay.frames.map((f) => f.id).sort(), ['x', 'y']);
});

test('angle band: cut links order angles of one shot and fork lanes', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h', 'shot', 'b', 0],
    ['a', 'angle', 'h', 0], ['b1', 'angle', 'h', 1], ['c', 'angle', 'h', 2], ['d', 'angle', 'h', 3]],
  { links: [link('l1', 'c', 'a', 'cut'), link('l2', 'a', 'b1', 'cut')] });
  const c = byId(L.layoutTimeline(g, { order: 'causal', band: 4, thumbPx: 64 }));
  assert.ok(c.c.x < c.a.x && c.a.x < c.b1.x);
  const g2 = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h', 'shot', 'b', 0],
    ['a', 'angle', 'h', 0], ['b', 'angle', 'h', 1], ['c', 'angle', 'h', 2]],
  { links: [link('l1', 'a', 'b', 'cut'), link('l2', 'a', 'c', 'cut')] });
  const f = byId(L.layoutTimeline(g2, { order: 'causal', band: 4, thumbPx: 64 }));
  assert.strictEqual(f.b.lane, 0); assert.strictEqual(f.c.lane, 1);
  // at the shot band a cut link does not order
  const g3 = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h1', 'shot', 'b', 0], ['h2', 'shot', 'b', 1]],
    { links: [link('l1', 'h2', 'h1', 'cut')] });
  const k = byId(L.layoutTimeline(g3, { order: 'causal', band: 3, thumbPx: 64 }));
  assert.ok(k.h1.x < k.h2.x);
});

function bigGraph(reverse, fan) {
  const list = [], shots = [];
  for (let m = 0; m < 10; m++) {
    list.push(['m' + m, 'movement', null, m]);
    for (let s = 0; s < 4; s++) {
      list.push(['m' + m + 's' + s, 'scene', 'm' + m, s]);
      for (let b = 0; b < 5; b++) {
        list.push(['m' + m + 's' + s + 'b' + b, 'beat', 'm' + m + 's' + s, b]);
        for (let h = 0; h < 6; h++) {
          const id = 'm' + m + 's' + s + 'b' + b + 'h' + h;
          list.push([id, 'shot', 'm' + m + 's' + s + 'b' + b, h, shots.length % 6 === 0 ? { selected: ['p.png'] } : {}]);
          shots.push(id);
        }
      }
    }
  }
  const g = graph(list);
  for (let i = 0; i + 1 < shots.length; i++) g.links.push(link('l' + i, shots[i], shots[i + 1]));
  if (fan) for (let i = 0; i + 20 < shots.length; i += 5) {
    g.links.push(link('f' + i, shots[i], shots[i + 7]));
    g.links.push(link('g' + i, shots[i], shots[i + 20]));
  }
  if (reverse) g.links.reverse();
  return g;
}
function timeBig(g) {
  const opts = { order: 'causal', band: 3, thumbPx: 64 };
  L.layoutTimeline(g, opts);
  const t0 = performance.now();
  const lay = L.layoutTimeline(g, opts);
  for (let i = 0; i < 100; i++) { const c = lay.cards[(i * 12) % lay.cards.length]; L.hitTest(lay, c.x + 1, c.y + 1); }
  const ms = performance.now() - t0;
  console.log('  layout + 100 hitTests = ' + ms.toFixed(1) + ' ms');
  assert.strictEqual(lay.cards.length, 1200);
  return ms;
}
test('reverse-ordered chain lays out within 60 ms', () => {
  const ms = timeBig(bigGraph(true, false));
  assert.ok(ms < 60, 'took ' + ms.toFixed(1) + ' ms');
});
test('reverse-ordered chain with fan-out lays out within 60 ms', () => {
  const ms = timeBig(bigGraph(true, true));
  assert.ok(ms < 60, 'took ' + ms.toFixed(1) + ' ms');
});

// ---------------------------------------------------------------- edge add: the result draws where the edge said
const E = require(path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets', 'edit.js'));
// Applies the ops the way the store does, for the few ops edge add uses.
function applyOps(g, ops) {
  const out = JSON.parse(JSON.stringify(g)), refs = {};
  const sib = (parent, level) => Object.values(out.nodes).filter((n) => n.parent === parent && n.level === level).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const place = (n, at) => { const l = sib(n.parent, n.level).filter((x) => x.id !== n.id); l.splice(at === undefined ? l.length : at, 0, n); l.forEach((x, i) => { x.order = i; }); };
  const R = (v) => (typeof v === 'string' && v[0] === '@' ? refs[v.slice(1)] : v);
  let seq = 0;
  for (const op of ops) {
    if (op.op === 'add_node') {
      const id = 'new' + (++seq);
      out.nodes[id] = { id, level: op.level, parent: op.parent, order: 0, title: op.title, state: 'proposed', lanes: {}, selected: [] };
      if (op.ref) refs[op.ref] = id;
      const l = sib(op.parent, op.level).filter((x) => x.id !== id);
      place(out.nodes[id], op.after ? l.findIndex((x) => x.id === op.after) + 1 : undefined);
    } else if (op.op === 'move_node') place(out.nodes[R(op.id)], op.order);
    else if (op.op === 'remove_link') out.links = out.links.filter((l) => l.id !== op.id);
    else if (op.op === 'add_link') out.links.push({ id: 'k' + (++seq), source: R(op.source), target: R(op.target), kind: op.kind, label: '' });
    else if (op.op === 'set_lane') out.nodes[R(op.id)].lanes[op.order_kind] = op.lane;
    else throw new Error('unexpected op ' + op.op);
  }
  return { graph: out, fresh: Object.keys(out.nodes).find((id) => /^new/.test(id)) };
}
function edgeFixture() {
  return graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's1', 2]],
    { links: [link('l1', 'b1', 'b2'), link('l2', 'b2', 'b3')] });
}
function edgeResult(id, side, lane, graphIn) {
  const g = graphIn || edgeFixture(), before = byId(L.layoutTimeline(g, { order: 'causal', band: BEAT, thumbPx: 64 }));
  const r = E.edgeAddOps(g, id, side, { order: 'causal', lane: lane === undefined ? before[id].lane : lane });
  assert.ok(r.ops, 'ops for ' + id + ' ' + side + ': ' + JSON.stringify(r));
  const done = applyOps(g, r.ops), after = byId(L.layoutTimeline(done.graph, { order: 'causal', band: BEAT, thumbPx: 64 }));
  const seq = (m) => Object.values(m).filter((c) => c.id !== done.fresh).sort((a, b) => a.x - b.x).map((c) => c.id).join();
  assert.strictEqual(seq(after), seq(before), 'no other card changes column');
  return { before, after, fresh: after[done.fresh] };
}

test('edge add results draw where the edge said', () => {
  let r = edgeResult('b2', 'right');
  assert.ok(r.fresh.x > r.after.b2.x && r.fresh.x < r.after.b3.x && r.fresh.lane === r.after.b2.lane, 'right: next column, same lane');
  r = edgeResult('b2', 'left');
  assert.ok(r.fresh.x < r.after.b2.x && r.fresh.x > r.after.b1.x && r.fresh.lane === r.after.b2.lane, 'left: previous column, same lane');
  r = edgeResult('b2', 'bottom');
  assert.ok(r.fresh.lane === r.after.b2.lane + 1 && r.after.b2.lane === 0, 'bottom: the lane below, hovered card stays');
  assert.ok(r.fresh.x > r.after.b2.x && r.fresh.x < r.after.b3.x, 'bottom: between the hovered card and the rejoin');
  r = edgeResult('b2', 'top');
  assert.ok(r.fresh.lane === 0 && r.after.b2.lane === 1, 'top on the main line: new card takes it, hovered card drops to the branch');
  assert.ok(r.fresh.x < r.after.b2.x && r.fresh.x > r.after.b1.x, 'top: the new card sits before the hovered one');
  // a sequence end, main-line top, and the sides of a branch card
  r = edgeResult('b3', 'right'); assert.ok(r.fresh.x > r.after.b3.x && r.fresh.lane === 0, 'after the last card');
  r = edgeResult('b3', 'bottom'); assert.ok(r.fresh.lane === 1 && r.fresh.x > r.after.b3.x, 'a branch off the last card');
  r = edgeResult('b1', 'top'); assert.ok(r.fresh.lane === 0 && r.after.b1.lane === 1 && r.fresh.x < r.after.b1.x, 'top over the first card');
  r = edgeResult('b1', 'left'); assert.ok(r.fresh.x < r.after.b1.x, 'before the first card');
});

test('edge add results draw where the edge said, with a long-range link and beside a group', () => {
  const four = (links, extra) => graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's1', 2], ['b4', 'beat', 's1', 3]], Object.assign({ links }, extra || {}));
  let g = four([link('l1', 'b1', 'b3'), link('l2', 'b1', 'b2'), link('l3', 'b2', 'b3'), link('l4', 'b3', 'b4')]);
  let r = edgeResult('b1', 'right', 0, g);
  assert.ok(r.fresh.x > r.after.b1.x && r.fresh.x < r.after.b2.x, 'right: one place right, before b2');
  g = four([link('l1', 'b2', 'b4'), link('l2', 'b1', 'b2'), link('l3', 'b2', 'b3'), link('l4', 'b3', 'b4')]);
  r = edgeResult('b2', 'bottom', 0, g);
  assert.ok(r.fresh.lane === 1 && r.fresh.x > r.after.b2.x && r.fresh.x < r.after.b3.x, 'bottom: in the lane below, before the next drawn card');
  g = four([link('l1', 'b1', 'a0001'), link('l2', 'a0001', 'b4')], { alternates: [{ id: 'a0001', members: ['b2', 'b3'], chosen: 'b2' }] });
  r = edgeResult('b1', 'right', 0, g);
  assert.ok(r.fresh.x > r.after.b1.x && r.fresh.x < r.after.b2.x, 'node to group: between the node and the group');
  r = edgeResult('b4', 'left', 0, g);
  assert.ok(r.fresh.x > r.after.b2.x && r.fresh.x < r.after.b4.x, 'group to node: between the group and the node');
});

test('edge add across a scene boundary draws between the two cards', () => {
  const g = graph([['m', 'movement', null, 0], ['S1', 'scene', 'm', 0], ['S2', 'scene', 'm', 1], ['a', 'beat', 'S1', 0], ['b', 'beat', 'S2', 0]], { links: [link('l1', 'a', 'b')] });
  let r = edgeResult('a', 'right', 0, g);
  assert.ok(r.fresh.x > r.after.a.x && r.fresh.x < r.after.b.x, 'right of a: between a and b');
  r = edgeResult('b', 'left', 0, g);
  assert.ok(r.fresh.x > r.after.a.x && r.fresh.x < r.after.b.x, 'left of b: between a and b');
  r = edgeResult('a', 'bottom', 0, g);
  assert.ok(r.fresh.lane === 1 && r.fresh.x > r.after.a.x && r.fresh.x < r.after.b.x, 'bottom of a: a branch before b');
});
