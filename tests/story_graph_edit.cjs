'use strict';
// Pure edit logic of the story graph view: the ops each gesture would POST. No DOM, no network.
const assert = require('node:assert');
const path = require('node:path');
const { test } = require('./story_graph_test_helper.cjs');
const ASSETS = path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets');
const L = require(path.join(ASSETS, 'layout.js'));
const E = require(path.join(ASSETS, 'edit.js'));

function graph(nodeList, extra) {
  const nodes = {};
  for (const [id, level, parent, order, more] of nodeList) {
    nodes[id] = Object.assign({ id, level, parent, order, title: id, state: 'proposed', lanes: {}, selected: [] }, more || {});
  }
  return Object.assign({ schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: [] }, extra || {});
}
const link = (id, source, target, kind) => ({ id, source, target, kind: kind || 'causal', label: '' });
const lay = (g, band, order) => L.layoutTimeline(g, { order: order || 'causal', band, thumbPx: 64 });
const card = (layout, id) => layout.cards.find((c) => c.id === id);
const cx = (c) => c.x + c.w / 2;
const cy = (c) => c.y + c.h / 2;
const BEAT = 2, SCENE = 1, MOVEMENT = 0;

// m > s1 (b1 b2 b3), s2 (b4)
function beats(extra) {
  return graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['s2', 'scene', 'm', 1],
    ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's1', 2], ['b4', 'beat', 's2', 0]], extra);
}

// ---------------------------------------------------------------- drag
test('drop to the left of a sibling reorders', () => {
  const g = beats(), layout = lay(g, BEAT), b1 = card(layout, 'b1'), b3 = card(layout, 'b3');
  const ops = E.dropOps(g, layout, { id: 'b3', x: b1.x + 2, y: cy(b3), order: 'causal' });
  assert.deepStrictEqual(ops, [{ op: 'move_node', id: 'b3', parent: 's1', order: 0 }]);
});

test('drop to the right of the last sibling moves to the end; drop on its own place changes nothing', () => {
  const g = beats(), layout = lay(g, BEAT), b1 = card(layout, 'b1'), b2 = card(layout, 'b2'), b3 = card(layout, 'b3');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b1', x: b3.x + b3.w - 2, y: cy(b1), order: 'causal' }),
    [{ op: 'move_node', id: 'b1', parent: 's1', order: 2 }]);
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b2', x: cx(b2), y: cy(b2), order: 'causal' }), []);
});

test('drop on another lane sets the lane for the active order only', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['a', 'beat', 's', 0], ['b', 'beat', 's', 1], ['c', 'beat', 's', 2]],
    { links: [link('l1', 'a', 'b', 'audience'), link('l2', 'a', 'c', 'audience')] });
  const layout = lay(g, BEAT, 'audience'), b = card(layout, 'b'), c = card(layout, 'c');
  assert.strictEqual(c.lane, 1, 'fixture: c forks onto lane 1');
  const ops = E.dropOps(g, layout, { id: 'b', x: cx(b), y: cy(c), order: 'audience' });
  assert.deepStrictEqual(ops, [{ op: 'set_lane', id: 'b', order_kind: 'audience', lane: 1 }]);
  assert.ok(!ops.some((o) => o.order_kind === 'causal'), 'the other order is untouched');
});

test('drop below the last lane opens a new lane', () => {
  const g = beats(), layout = lay(g, BEAT), b2 = card(layout, 'b2');
  const ops = E.dropOps(g, layout, { id: 'b2', x: cx(b2), y: b2.y + b2.h + 60, order: 'causal' });
  assert.deepStrictEqual(ops, [{ op: 'set_lane', id: 'b2', order_kind: 'causal', lane: layout.lanes }]);
});

test('an alternate member dropped on another lane returns no ops (the group fixes its lanes)', () => {
  const g = beats({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: 'b1' }] });
  const layout = lay(g, BEAT), b1 = card(layout, 'b1'), b2 = card(layout, 'b2');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b2', x: cx(b2), y: cy(b1), order: 'causal' }), []);
});

test('drop onto a frame of the right level regroups', () => {
  const g = beats(), layout = lay(g, BEAT), b4 = card(layout, 'b4'), b2 = card(layout, 'b2');
  const ops = E.dropOps(g, layout, { id: 'b2', x: b4.x + 2, y: cy(b4), order: 'causal' });
  assert.deepStrictEqual(ops, [{ op: 'move_node', id: 'b2', parent: 's2', order: 0 }]);
  const after = E.dropOps(g, layout, { id: 'b2', x: b4.x + b4.w - 2, y: cy(b4), order: 'causal' });
  assert.deepStrictEqual(after, [{ op: 'move_node', id: 'b2', parent: 's2', order: 1 }]);
  assert.ok(b2);
});

test('drop on a frame of the wrong level returns no ops', () => {
  const g = beats(), layout = lay(g, BEAT), b3 = card(layout, 'b3'), b4 = card(layout, 'b4');
  const gapX = (b3.x + b3.w + b4.x) / 2; // between the two scene frames, still inside the movement frame
  const inScene = layout.frames.filter((f) => f.id !== 'm').some((f) => f.segments.some((s) => gapX >= s.x && gapX < s.x + s.w));
  assert.ok(!inScene, 'fixture: the gap point is outside both scene frames');
  assert.ok(layout.frames.some((f) => f.id === 'm' && f.segments.some((s) => gapX >= s.x && gapX < s.x + s.w)), 'fixture: but inside the movement frame');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b3', x: gapX, y: cy(b3), order: 'causal' }), []);
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b3', x: b4.x + b4.w + 500, y: cy(b3), order: 'causal' }), []);
});

test('drop on empty space or on nothing known returns no ops', () => {
  const g = beats(), layout = lay(g, BEAT);
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'b3', x: -900, y: -900, order: 'causal' }), []);
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'nope', x: 0, y: 0, order: 'causal' }), []);
});

test('movements reorder among movements', () => {
  const g = graph([['m1', 'movement', null, 0], ['m2', 'movement', null, 1], ['m3', 'movement', null, 2]]);
  const layout = lay(g, MOVEMENT), m1 = card(layout, 'm1'), m3 = card(layout, 'm3');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'm3', x: m1.x + 2, y: cy(m3), order: 'causal' }),
    [{ op: 'move_node', id: 'm3', parent: null, order: 0 }]);
});

test('an unplaced node dropped on a frame of its parent level is placed there', () => {
  const g = graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['s2', 'scene', 'm', 1],
    ['b1', 'beat', 's1', 0], ['b2', 'beat', 's2', 0], ['u', 'beat', null, 0]], { unplaced: ['u'] });
  const layout = lay(g, BEAT), b2 = card(layout, 'b2');
  assert.strictEqual(card(layout, 'u'), undefined, 'fixture: an unplaced node is not a card');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'u', x: b2.x + b2.w - 2, y: cy(b2), order: 'causal' }),
    [{ op: 'move_node', id: 'u', parent: 's2', order: 1 }]);
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'u', x: -500, y: 0, order: 'causal' }), []);
});

test('an unplaced node dropped where its parent level has no frame (band too far out) returns no ops', () => {
  const g = graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['u', 'shot', null, 0]], { unplaced: ['u'] });
  const layout = lay(g, SCENE), s1 = card(layout, 's1');
  assert.deepStrictEqual(E.dropOps(g, layout, { id: 'u', x: cx(s1), y: cy(s1), order: 'causal' }), []);
});

// ---------------------------------------------------------------- wire
test('wire to self returns no ops', () => {
  assert.deepStrictEqual(E.wireOps(beats(), { from: 'b1', to: 'b1', kind: 'causal' }), []);
});

test('wire adds a link with the chosen kind and label; a pair that already has that kind is not wired twice', () => {
  const g = beats();
  assert.deepStrictEqual(E.wireOps(g, { from: 'b1', to: 'b3', kind: 'audience', label: 'later' }),
    [{ op: 'add_link', source: 'b1', target: 'b3', kind: 'audience', label: 'later' }]);
  assert.deepStrictEqual(E.wireOps(g, { from: 'b1', to: 'b3', kind: 'causal' }),
    [{ op: 'add_link', source: 'b1', target: 'b3', kind: 'causal' }]);
  const wired = beats({ links: [link('l1', 'b1', 'b3', 'causal'), link('l2', 'b1', 'b2', 'related')] });
  assert.deepStrictEqual(E.wireOps(wired, { from: 'b1', to: 'b3', kind: 'causal' }), []);
  assert.strictEqual(E.wireOps(wired, { from: 'b1', to: 'b3', kind: 'audience' }).length, 1, 'another kind on the same pair is allowed');
  assert.strictEqual(E.wireOps(wired, { from: 'b3', to: 'b1', kind: 'causal' }).length, 1, 'the reverse direction is a different causal link');
  assert.deepStrictEqual(E.wireOps(wired, { from: 'b2', to: 'b1', kind: 'related' }), [], 'related has no direction');
});

test('wire refuses an unknown kind or unknown node', () => {
  const g = beats();
  assert.deepStrictEqual(E.wireOps(g, { from: 'b1', to: 'b2', kind: 'friends' }), []);
  assert.deepStrictEqual(E.wireOps(g, { from: 'b1', to: 'zzz', kind: 'causal' }), []);
});

test('angles can be wired together with cut links', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h', 'shot', 'b', 0],
    ['a1', 'angle', 'h', 0], ['a2', 'angle', 'h', 1]]);
  assert.deepStrictEqual(E.wireOps(g, { from: 'a1', to: 'a2', kind: 'cut' }),
    [{ op: 'add_link', source: 'a1', target: 'a2', kind: 'cut' }]);
});

test('a wire to an alternate member attaches to the group; a wire between two members is refused', () => {
  const g = beats({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: null }] });
  assert.deepStrictEqual(E.wireOps(g, { from: 'b2', to: 'b3', kind: 'causal' }),
    [{ op: 'add_link', source: 'a0001', target: 'b3', kind: 'causal' }]);
  assert.deepStrictEqual(E.wireOps(g, { from: 'b3', to: 'b1', kind: 'causal' }),
    [{ op: 'add_link', source: 'b3', target: 'a0001', kind: 'causal' }]);
  assert.deepStrictEqual(E.wireOps(g, { from: 'b1', to: 'b2', kind: 'causal' }), []);
  const wired = beats({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: null }], links: [link('l1', 'a0001', 'b3', 'causal')] });
  assert.deepStrictEqual(E.wireOps(wired, { from: 'b1', to: 'b3', kind: 'causal' }), [], 'already wired through the group');
});

// ---------------------------------------------------------------- group, choose
test('group of mixed parents returns an error', () => {
  const r = E.groupOps(beats(), ['b1', 'b4']);
  assert.ok(r && !Array.isArray(r) && typeof r.error === 'string' && /parent/i.test(r.error), JSON.stringify(r));
});

test('group of mixed levels, a single node, or an already grouped node returns an error', () => {
  const g = beats({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: null }] });
  assert.ok(/level/i.test(E.groupOps(beats(), ['s1', 'b1']).error), 'levels');
  assert.ok(/two|at least/i.test(E.groupOps(beats(), ['b1']).error), 'one node');
  assert.ok(/already|group/i.test(E.groupOps(g, ['b2', 'b3']).error), 'already grouped');
  assert.ok(E.groupOps(beats(), ['b1', 'nope']).error, 'unknown id');
});

test('group of siblings returns one group_alternates in sibling order', () => {
  assert.deepStrictEqual(E.groupOps(beats(), ['b3', 'b1']), [{ op: 'group_alternates', members: ['b1', 'b3'] }]);
});

test('choose names the group and the member, and only for an unchosen member', () => {
  const g = beats({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: 'b1' }] });
  assert.deepStrictEqual(E.chooseOps(g, 'b2'), [{ op: 'choose_alternate', id: 'a0001', chosen: 'b2' }]);
  assert.deepStrictEqual(E.chooseOps(g, 'b1'), []);
  assert.deepStrictEqual(E.chooseOps(g, 'b3'), []);
});

// ---------------------------------------------------------------- add, delete, rename
test('add child adds one level below, at the end', () => {
  const g = beats(), got = E.addChildOps(g, 's1', '  Door opens ');
  assert.deepStrictEqual(got, [{ op: 'add_node', level: 'beat', title: 'Door opens', parent: 's1' }]);
  assert.deepStrictEqual(E.addChildOps(graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h', 'shot', 'b', 0]]), 'h', 'Wide'),
    [{ op: 'add_node', level: 'angle', title: 'Wide', parent: 'h' }]);
});

test('add child with no title uses a level name; no parent adds a movement', () => {
  assert.deepStrictEqual(E.addChildOps(beats(), 's1', '   '), [{ op: 'add_node', level: 'beat', title: 'New beat', parent: 's1' }]);
  assert.deepStrictEqual(E.addChildOps(beats(), null, ''), [{ op: 'add_node', level: 'movement', title: 'New movement', parent: null }]);
});

test('add child under an angle returns an error', () => {
  const g = graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['b', 'beat', 's', 0], ['h', 'shot', 'b', 0], ['a', 'angle', 'h', 0]]);
  const r = E.addChildOps(g, 'a', 'x');
  assert.ok(r && !Array.isArray(r) && /angle/i.test(r.error), JSON.stringify(r));
  assert.ok(E.addChildOps(g, 'ghost', 'x').error);
});

test('delete with children needs confirmation', () => {
  const g = beats();
  assert.deepStrictEqual(E.deleteOps(g, 's1'), { ops: [{ op: 'delete_node', id: 's1' }], needsConfirm: true, childCount: 3 });
  assert.deepStrictEqual(E.deleteOps(g, 'b1'), { ops: [{ op: 'delete_node', id: 'b1' }], needsConfirm: false, childCount: 0 });
  assert.deepStrictEqual(E.deleteOps(g, 'ghost'), { ops: [], needsConfirm: false, childCount: 0 });
});

test('rename to the same or a blank title returns no ops', () => {
  const g = graph([['m', 'movement', null, 0, { title: 'Act One' }]]);
  assert.deepStrictEqual(E.renameOps(g, 'm', 'Act One'), []);
  assert.deepStrictEqual(E.renameOps(g, 'm', '  Act One  '), []);
  assert.deepStrictEqual(E.renameOps(g, 'm', ''), []);
  assert.deepStrictEqual(E.renameOps(g, 'm', '   \n\t '), []);
  assert.deepStrictEqual(E.renameOps(g, 'ghost', 'x'), []);
  assert.deepStrictEqual(E.renameOps(g, 'm', '  Act Two '), [{ op: 'rename_node', id: 'm', title: 'Act Two' }]);
});

test('rename passes hostile text through as plain data', () => {
  const g = graph([['m', 'movement', null, 0, { title: 'x' }]]);
  const t = '<img src=x onerror=alert(1)> "quote" \u{1F600} </script>';
  assert.deepStrictEqual(E.renameOps(g, 'm', t), [{ op: 'rename_node', id: 'm', title: t }]);
});

// ---------------------------------------------------------------- selection
test('rectangle selection returns the cards the rectangle touches', () => {
  const g = beats(), layout = lay(g, BEAT), b1 = card(layout, 'b1'), b2 = card(layout, 'b2');
  const ids = E.cardsInRect(layout, { x0: b1.x + 4, y0: b1.y + 4, x1: b2.x + 4, y1: b2.y + 4 });
  assert.deepStrictEqual(ids.slice().sort(), ['b1', 'b2']);
  assert.deepStrictEqual(E.cardsInRect(layout, { x0: b2.x + 4, y0: b2.y + 4, x1: b1.x + 4, y1: b1.y + 4 }).slice().sort(), ['b1', 'b2'], 'corners in any order');
  assert.deepStrictEqual(E.cardsInRect(layout, { x0: -900, y0: -900, x1: -800, y1: -800 }), []);
});

test('toggling a card in a selection extends or shrinks it', () => {
  assert.deepStrictEqual(E.toggleSelection(['a'], 'b'), ['a', 'b']);
  assert.deepStrictEqual(E.toggleSelection(['a', 'b'], 'a'), ['b']);
  assert.deepStrictEqual(E.unionSelection(['a'], ['a', 'c']), ['a', 'c']);
});

test('edit ops are pure: the graph is not mutated', () => {
  const g = beats({ links: [link('l1', 'b1', 'b3', 'causal')], alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: null }] });
  const snap = JSON.parse(JSON.stringify(g)), layout = lay(g, BEAT);
  E.dropOps(g, layout, { id: 'b3', x: 0, y: 0, order: 'causal' });
  E.wireOps(g, { from: 'b2', to: 'b3', kind: 'causal' });
  E.groupOps(g, ['b3', 'b4']); E.chooseOps(g, 'b2'); E.addChildOps(g, 's1', 'x'); E.deleteOps(g, 's1'); E.renameOps(g, 'b1', 'z');
  assert.deepStrictEqual(g, snap);
});

// ---------------------------------------------------------------- reorder among linked nodes (review of Task 9)
const CTX = (order, band) => ({ order: order || 'causal', band: band == null ? BEAT : band, thumbPx: 64 });
function chain(kind) { // s > a b c d, linked a -> b -> c -> d
  return graph([['m', 'movement', null, 0], ['s', 'scene', 'm', 0], ['a', 'beat', 's', 0], ['b', 'beat', 's', 1], ['c', 'beat', 's', 2], ['d', 'beat', 's', 3]],
    { links: [link('l1', 'a', 'b', kind), link('l2', 'b', 'c', kind), link('l3', 'c', 'd', kind)] });
}

test('dropPlan keeps a reorder that changes the drawn sequence', () => {
  const g = beats(), layout = lay(g, BEAT), b1 = card(layout, 'b1'), b3 = card(layout, 'b3');
  const plan = E.dropPlan(g, layout, { id: 'b3', x: b1.x + 2, y: cy(b3), order: 'causal' }, CTX());
  assert.deepStrictEqual(plan.ops, [{ op: 'move_node', id: 'b3', parent: 's1', order: 0 }]);
  assert.strictEqual(plan.message, null);
});

test('dropPlan writes nothing when links fix the order, and says which links', () => {
  for (const kind of ['causal', 'audience']) {
    const g = chain(kind), layout = lay(g, BEAT, kind), a = card(layout, 'a'), d = card(layout, 'd');
    const plan = E.dropPlan(g, layout, { id: 'd', x: a.x + 2, y: cy(d), order: kind }, CTX(kind));
    assert.deepStrictEqual(plan.ops, [], kind);
    assert.strictEqual(plan.message, 'This order is set by its ' + kind + ' links; rewire to change it.');
  }
});

test('dropPlan: links of the other kind do not fix the active order', () => {
  const g = chain('audience'), layout = lay(g, BEAT, 'causal'), a = card(layout, 'a'), d = card(layout, 'd');
  const plan = E.dropPlan(g, layout, { id: 'd', x: a.x + 2, y: cy(d), order: 'causal' }, CTX('causal'));
  assert.deepStrictEqual(plan.ops, [{ op: 'move_node', id: 'd', parent: 's', order: 0 }]);
});

test('dropPlan keeps a lane move but drops the inert reorder beside it', () => {
  const g = chain('causal'), layout = lay(g, BEAT), a = card(layout, 'a'), d = card(layout, 'd');
  const plan = E.dropPlan(g, layout, { id: 'd', x: a.x + 2, y: d.y + d.h + 90, order: 'causal' }, CTX());
  assert.deepStrictEqual(plan.ops, [{ op: 'set_lane', id: 'd', order_kind: 'causal', lane: layout.lanes }]);
  assert.strictEqual(plan.message, 'The lane changes; the order stays as set by its causal links.', 'the refused half is named');
});

test('dropPlan lets a regroup through whatever the links say', () => {
  const g = chain('causal'); g.nodes.s2 = { id: 's2', level: 'scene', parent: 'm', order: 1, title: 's2', state: 'proposed', lanes: {}, selected: [] };
  g.nodes.e = { id: 'e', level: 'beat', parent: 's2', order: 0, title: 'e', state: 'proposed', lanes: {}, selected: [] };
  const layout = lay(g, BEAT), e = card(layout, 'e'), a = card(layout, 'a');
  const plan = E.dropPlan(g, layout, { id: 'a', x: e.x + 2, y: cy(a), order: 'causal' }, CTX());
  assert.strictEqual(plan.ops.length, 1); assert.strictEqual(plan.ops[0].parent, 's2'); assert.strictEqual(plan.message, null);
});

test('dropPlan does not mutate the graph while simulating', () => {
  const g = chain('causal'), snap = JSON.parse(JSON.stringify(g)), layout = lay(g, BEAT), a = card(layout, 'a'), d = card(layout, 'd');
  E.dropPlan(g, layout, { id: 'd', x: a.x + 2, y: cy(d), order: 'causal' }, CTX());
  assert.deepStrictEqual(g, snap);
});

// ---------------------------------------------------------------- add a card from its edge
// m > s1 (b1 b2 b3) in a causal chain b1 -> b2 -> b3
function edgeChain(extra) {
  return graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's1', 2]],
    Object.assign({ links: [link('l1', 'b1', 'b2'), link('l2', 'b2', 'b3')] }, extra || {}));
}
const NEW = { op: 'add_node', level: 'beat', title: 'New beat', parent: 's1', ref: 'edge-new' };
const ctxOf = (o) => Object.assign({ order: 'causal', lane: 0 }, o || {});

test('edge add right inserts after the card and splices its link', () => {
  const g = edgeChain(), snap = JSON.parse(JSON.stringify(g));
  const r = E.edgeAddOps(g, 'b1', 'right', ctxOf());
  assert.deepStrictEqual(r.ops, [
    Object.assign({}, NEW, { after: 'b1' }),
    { op: 'remove_link', id: 'l1' },
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b2', kind: 'causal' }]);
  assert.deepStrictEqual(g, snap, 'the graph is not mutated');
  // without a link the card is only placed after its sibling
  const bare = beats();
  assert.deepStrictEqual(E.edgeAddOps(bare, 'b1', 'right', ctxOf()).ops, [Object.assign({}, NEW, { after: 'b1' })]);
  // the audience order splices audience links only
  const mixed = edgeChain({ links: [link('l1', 'b1', 'b2', 'audience'), link('l9', 'b1', 'b3', 'causal')] });
  const aud = E.edgeAddOps(mixed, 'b1', 'right', ctxOf({ order: 'audience' })).ops;
  assert.deepStrictEqual(aud.filter((o) => o.op === 'remove_link'), [{ op: 'remove_link', id: 'l1' }]);
  assert.ok(aud.filter((o) => o.op === 'add_link').every((o) => o.kind === 'audience'));
});

test('edge add left inserts before the card', () => {
  const g = edgeChain();
  assert.deepStrictEqual(E.edgeAddOps(g, 'b2', 'left', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b1' }),
    { op: 'remove_link', id: 'l1' },
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b2', kind: 'causal' }]);
  // the first sibling has nothing before it: the new card is moved to the front, no link invented
  assert.deepStrictEqual(E.edgeAddOps(g, 'b1', 'left', ctxOf()).ops, [
    NEW, { op: 'move_node', id: '@edge-new', parent: 's1', order: 0 }]);
  // movements have no parent
  const mv = graph([['x', 'movement', null, 0], ['y', 'movement', null, 1]]);
  assert.deepStrictEqual(E.edgeAddOps(mv, 'y', 'right', ctxOf()).ops, [{ op: 'add_node', level: 'movement', title: 'New movement', parent: null, after: 'y', ref: 'edge-new' }]);
});

test('edge add bottom forks from the previous card and rejoins at the next', () => {
  const g = edgeChain();
  assert.deepStrictEqual(E.edgeAddOps(g, 'b2', 'bottom', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b2' }),
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b3', kind: 'causal' },
    { op: 'set_lane', id: '@edge-new', order_kind: 'causal', lane: 1 }]);
  // a card already in lane 2 opens lane 3, in the active order only
  const aud = E.edgeAddOps(graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0]]), 'b1', 'bottom', ctxOf({ order: 'audience', lane: 2 })).ops;
  assert.deepStrictEqual(aud[aud.length - 1], { op: 'set_lane', id: '@edge-new', order_kind: 'audience', lane: 3 });
});

test('edge add top on a main-line card swaps the lanes', () => {
  const g = edgeChain();
  assert.deepStrictEqual(E.edgeAddOps(g, 'b2', 'top', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b1' }),
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b3', kind: 'causal' },
    { op: 'set_lane', id: '@edge-new', order_kind: 'causal', lane: 0 },
    { op: 'set_lane', id: 'b2', order_kind: 'causal', lane: 1 }]);
  // from a branch lane the new card opens the lane above and the hovered card stays put
  const up = E.edgeAddOps(g, 'b2', 'top', ctxOf({ lane: 2 })).ops;
  assert.deepStrictEqual(up[up.length - 1], { op: 'set_lane', id: '@edge-new', order_kind: 'causal', lane: 1 });
  assert.ok(!up.some((o) => o.op === 'set_lane' && o.id === 'b2'));
});

test('edge add at a sequence end does not invent links', () => {
  const g = edgeChain();
  assert.deepStrictEqual(E.edgeAddOps(g, 'b3', 'right', ctxOf()).ops, [Object.assign({}, NEW, { after: 'b3' })], 'right of the last card');
  assert.deepStrictEqual(E.edgeAddOps(g, 'b3', 'bottom', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b3' }),
    { op: 'add_link', source: 'b2', target: '@edge-new', kind: 'causal' },
    { op: 'set_lane', id: '@edge-new', order_kind: 'causal', lane: 1 }], 'a branch off the last card does not rejoin');
  assert.deepStrictEqual(E.edgeAddOps(g, 'b1', 'top', ctxOf()).ops, [
    NEW, { op: 'move_node', id: '@edge-new', parent: 's1', order: 0 },
    { op: 'add_link', source: '@edge-new', target: 'b2', kind: 'causal' },
    { op: 'set_lane', id: '@edge-new', order_kind: 'causal', lane: 0 },
    { op: 'set_lane', id: 'b1', order_kind: 'causal', lane: 1 }], 'a branch over the first card starts in its column');
  const lone = graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0]]);
  assert.ok(!E.edgeAddOps(lone, 'b1', 'bottom', ctxOf()).ops.some((o) => o.op === 'add_link'), 'a lone card has nothing to link');
});

test('edge add refuses what the graph cannot hold', () => {
  const g = edgeChain({ alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: 'b1' }] });
  assert.ok(E.edgeAddOps(g, 'b2', 'top', ctxOf()).error, 'alternate members get no top');
  assert.ok(E.edgeAddOps(g, 'b2', 'bottom', ctxOf()).error, 'alternate members get no bottom');
  assert.ok(E.edgeAddOps(g, 'b2', 'right', ctxOf()).ops, 'but the sides still work');
  assert.ok(E.edgeAddOps(g, 'gone', 'right', ctxOf()).error);
  assert.ok(E.edgeAddOps(edgeChain(), 'b1', 'diagonal', ctxOf()).error);
});

// ---------------------------------------------------------------- edge add follows the drawn sequence and group links
function fourBeats(links, extra) {
  return graph([['m', 'movement', null, 0], ['s1', 'scene', 'm', 0], ['b1', 'beat', 's1', 0], ['b2', 'beat', 's1', 1], ['b3', 'beat', 's1', 2], ['b4', 'beat', 's1', 3]],
    Object.assign({ links }, extra || {}));
}
const addLinks = (ops) => ops.filter((o) => o.op === 'add_link').map((o) => o.source + '>' + o.target);

test('edge add right with a competing long-range link splices only the immediate link', () => {
  // listed out of drawn order: b1>b3 first, but the line is b1 > b2 > b3
  const g = edgeChain({ links: [link('l1', 'b1', 'b3'), link('l2', 'b1', 'b2'), link('l3', 'b2', 'b3')] });
  assert.deepStrictEqual(E.edgeAddOps(g, 'b1', 'right', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b1' }),
    { op: 'remove_link', id: 'l2' },
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b2', kind: 'causal' }]);
  const left = E.edgeAddOps(g, 'b3', 'left', ctxOf()).ops;
  assert.deepStrictEqual(left.filter((o) => o.op === 'remove_link'), [{ op: 'remove_link', id: 'l3' }], 'left splices the link from the card drawn before');
});

test('edge add bottom with a long-range link forks and rejoins at the drawn neighbours', () => {
  const g = fourBeats([link('l1', 'b2', 'b4'), link('l2', 'b1', 'b2'), link('l3', 'b2', 'b3'), link('l4', 'b3', 'b4')]);
  const ops = E.edgeAddOps(g, 'b2', 'bottom', ctxOf()).ops;
  assert.deepStrictEqual(addLinks(ops), ['b1>@edge-new', '@edge-new>b3'], 'not b4, which is only linked from afar');
  assert.ok(!ops.some((o) => o.op === 'remove_link'), 'a branch splices nothing');
});

test('edge add beside an alternate group splices the group link', () => {
  // b1 > a0001 (b2, b3 are alternates) > b4: the links attach to the group
  const g = fourBeats([link('l1', 'b1', 'a0001'), link('l2', 'a0001', 'b4')], { alternates: [{ id: 'a0001', members: ['b2', 'b3'], chosen: 'b2' }] });
  assert.deepStrictEqual(E.edgeAddOps(g, 'b1', 'right', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b1' }),
    { op: 'remove_link', id: 'l1' },
    { op: 'add_link', source: 'b1', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'a0001', kind: 'causal' }], 'node to group');
  assert.deepStrictEqual(E.edgeAddOps(g, 'b4', 'left', ctxOf()).ops, [
    Object.assign({}, NEW, { after: 'b3' }),
    { op: 'remove_link', id: 'l2' },
    { op: 'add_link', source: 'a0001', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b4', kind: 'causal' }], 'group to node');
  const out = E.edgeAddOps(g, 'b2', 'right', ctxOf()).ops;
  assert.deepStrictEqual([out[0].after, out[1], addLinks(out)], ['b3', { op: 'remove_link', id: 'l2' }, ['a0001>@edge-new', '@edge-new>b4']], 'from a group member, the group is the endpoint');
  const inn = E.edgeAddOps(g, 'b3', 'left', ctxOf()).ops;
  assert.deepStrictEqual([inn[0].after, inn[1], addLinks(inn)], ['b1', { op: 'remove_link', id: 'l1' }, ['b1>@edge-new', '@edge-new>a0001']]);
});

// ---------------------------------------------------------------- edge add across a parent boundary
function twoScenes() {
  return graph([['m', 'movement', null, 0], ['S1', 'scene', 'm', 0], ['S2', 'scene', 'm', 1], ['a', 'beat', 'S1', 0], ['b', 'beat', 'S2', 0]],
    { links: [link('l1', 'a', 'b')] });
}

test('edge add right across a scene boundary splices the cross-parent link', () => {
  const g = twoScenes();
  assert.deepStrictEqual(E.edgeAddOps(g, 'a', 'right', ctxOf()).ops, [
    { op: 'add_node', level: 'beat', title: 'New beat', parent: 'S1', ref: 'edge-new', after: 'a' },
    { op: 'remove_link', id: 'l1' },
    { op: 'add_link', source: 'a', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b', kind: 'causal' }], 'the new card stays under the hovered card\'s scene');
  assert.deepStrictEqual(E.edgeAddOps(g, 'b', 'left', ctxOf()).ops, [
    { op: 'add_node', level: 'beat', title: 'New beat', parent: 'S2', ref: 'edge-new' },
    { op: 'move_node', id: '@edge-new', parent: 'S2', order: 0 },
    { op: 'remove_link', id: 'l1' },
    { op: 'add_link', source: 'a', target: '@edge-new', kind: 'causal' },
    { op: 'add_link', source: '@edge-new', target: 'b', kind: 'causal' }], 'left of the first card of the next scene');
  const bottom = E.edgeAddOps(g, 'a', 'bottom', ctxOf()).ops;
  assert.deepStrictEqual(addLinks(bottom), ['@edge-new>b'], 'a branch rejoins at the card drawn next, in the other scene');
});
