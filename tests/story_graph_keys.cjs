'use strict';
// Pure keyboard navigation of the story graph view: which card an arrow, Enter or Escape lands on.
const assert = require('node:assert');
const path = require('node:path');
const { test } = require('./story_graph_test_helper.cjs');
const ASSETS = path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets');
const K = require(path.join(ASSETS, 'keys.js'));

const card = (id, x, lane, childIds) => ({ id, x, y: lane * 100, w: 50, h: 80, lane, childIds: childIds || [] });
const layout = (cards) => ({ cards, frames: [], wires: [], width: 1000, lanes: 1 + Math.max(...cards.map((c) => c.lane)) });
// main line a b d e; alternate lane: c under b..d
const L = layout([card('a', 0, 0), card('b', 100, 0), card('d', 300, 0), card('e', 400, 0), card('c', 190, 1, ['k1', 'k2'])]);

test('right moves along the lane', () => {
  assert.strictEqual(K.nextSelection(L, 'a', 'ArrowRight'), 'b');
  assert.strictEqual(K.nextSelection(L, 'b', 'ArrowRight'), 'd');
  assert.strictEqual(K.nextSelection(L, 'e', 'ArrowLeft'), 'd');
  assert.strictEqual(K.nextSelection(L, 'a', 'ArrowLeft'), 'a', 'nothing further left: stay');
  assert.strictEqual(K.nextSelection(L, 'e', 'ArrowRight'), 'e', 'nothing further right: stay');
});
test('right at the end of a branch rejoins the main line', () => {
  assert.strictEqual(K.nextSelection(L, 'c', 'ArrowRight'), 'd');
  assert.strictEqual(K.nextSelection(L, 'c', 'ArrowLeft'), 'b');
});
test('down moves to the alternate lane at the nearest x', () => {
  assert.strictEqual(K.nextSelection(L, 'b', 'ArrowDown'), 'c');
  assert.strictEqual(K.nextSelection(L, 'd', 'ArrowDown'), 'c');
  assert.strictEqual(K.nextSelection(L, 'c', 'ArrowUp'), 'b', 'back up, nearest x on the lane above (c centre 215: b 125, d 325)');
  assert.strictEqual(K.nextSelection(L, 'c', 'ArrowDown'), 'c', 'no lane below: stay');
  assert.strictEqual(K.nextSelection(L, 'a', 'ArrowUp'), 'a', 'no lane above: stay');
});
test('no selection selects first main-line card', () => {
  for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) assert.strictEqual(K.nextSelection(L, null, k), 'a', k);
  assert.strictEqual(K.nextSelection(L, 'gone', 'ArrowRight'), 'a', 'a selection that is not drawn counts as none');
});
test('enter on a childless node returns the same id', () => {
  assert.strictEqual(K.nextSelection(L, 'a', 'Enter'), 'a');
  assert.strictEqual(K.nextSelection(L, 'c', 'Enter'), 'k1', 'with children: the first child');
});
test('single card: every arrow returns it', () => {
  const one = layout([card('only', 0, 0)]);
  for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Enter']) assert.strictEqual(K.nextSelection(one, 'only', k), 'only', k);
});
test('an empty layout selects nothing', () => {
  assert.strictEqual(K.nextSelection(layout([]), null, 'ArrowRight'), null);
});
test('a lane that skips an index is stepped over', () => {
  const g = layout([card('a', 0, 0), card('z', 0, 2)]);
  assert.strictEqual(K.nextSelection(g, 'a', 'ArrowDown'), 'z');
  assert.strictEqual(K.nextSelection(g, 'z', 'ArrowUp'), 'a');
});

const G = { nodes: {
  m: { id: 'm', level: 'movement', parent: null, order: 0 }, s: { id: 's', level: 'scene', parent: 'm', order: 0 },
  b2: { id: 'b2', level: 'beat', parent: 's', order: 2 }, b1: { id: 'b1', level: 'beat', parent: 's', order: 1 },
  h: { id: 'h', level: 'shot', parent: 'b1', order: 0 }, an: { id: 'an', level: 'angle', parent: 'h', order: 0 } } };
test('enter goes one level in to the first child by order; none at the angle level or without children', () => {
  assert.deepStrictEqual(K.enterTarget(G, 's'), { id: 'b1', band: 2 });
  assert.strictEqual(K.enterTarget(G, 'b2'), null);
  assert.strictEqual(K.enterTarget(G, 'an'), null);
  assert.strictEqual(K.enterTarget(G, 'nope'), null);
});
test('escape goes one level out to the parent; none at the top', () => {
  assert.deepStrictEqual(K.exitTarget(G, 'h'), { id: 'b1', band: 2 });
  assert.strictEqual(K.exitTarget(G, 'm'), null);
});
test('keys are ignored while a text control, a menu or the help popover has focus', () => {
  const el = (tag, extra) => Object.assign({ tagName: tag, isContentEditable: false, closest: () => null }, extra || {});
  assert.strictEqual(K.typingTarget(el('INPUT')), true);
  assert.strictEqual(K.typingTarget(el('TEXTAREA')), true);
  assert.strictEqual(K.typingTarget(el('SELECT')), true);
  assert.strictEqual(K.typingTarget(el('DIV', { isContentEditable: true })), true);
  assert.strictEqual(K.typingTarget(el('BUTTON', { closest: (s) => (s === '#sg-help-wrap' ? {} : null) })), true);
  assert.strictEqual(K.typingTarget(el('CANVAS')), false);
});
