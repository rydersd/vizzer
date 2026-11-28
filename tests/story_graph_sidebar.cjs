'use strict';
// Pure part of the sidebar: what each panel lists, and the ops/bodies its buttons send. No DOM, no network.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./story_graph_test_helper.cjs');
const FILE = path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets', 'sidebar.js');
const S = require(FILE);

const node = (more) => Object.assign({ id: 'n0001', level: 'shot', title: 'T', state: 'proposed', wiki_state: null, selected: [], origins: [] }, more || {});
const FOLDERS = ['story', 'script', 'images', 'vo+sounds', 'notes'];

test('five panels in fixed order even when empty', () => {
  for (const detail of [null, undefined, {}, { id: 'n0001', folders: {} }, { id: 'n0001', folders: { notes: [], story: [] } }]) {
    const panels = S.panelsFor(detail, node(), null, 64);
    assert.deepStrictEqual(panels.map((p) => p.folder), FOLDERS);
    assert.ok(panels.every((p) => Array.isArray(p.items) && typeof p.title === 'string' && p.title));
    assert.ok(panels.every((p) => p.items.length === 0));
  }
  const full = S.panelsFor({ id: 'n0001', folders: { notes: [{ name: 'a.md', kind: 'text', size: 3, text: 'hi' }], story: [{ name: 's.md', kind: 'text', size: 2, text: 'ok' }] } }, node(), null, 64);
  assert.deepStrictEqual(full.map((p) => p.folder), FOLDERS);
  assert.strictEqual(full[0].items.length, 1);
  assert.strictEqual(full[4].items.length, 1);
});

test('selected image item has double size', () => {
  const detail = { id: 'n0001', folders: { images: [{ name: 'a.png', kind: 'image', size: 10 }, { name: 'b.png', kind: 'image', size: 10 }] } };
  const items = S.panelsFor(detail, node({ selected: ['b.png'] }), null, 64)[2].items;
  assert.deepStrictEqual(items.map((i) => [i.name, i.kind, i.selected, i.px]), [['a.png', 'image', false, 64], ['b.png', 'image', true, 128]]);
});

test('too_large item has no text', () => {
  const detail = { id: 'n0001', folders: { story: [{ name: 'big.md', kind: 'text', size: 999999, too_large: true }], vo_: [] } };
  const item = S.panelsFor(detail, node(), null, 64)[0].items[0];
  assert.strictEqual(item.kind, 'too_large');
  assert.strictEqual(item.name, 'big.md'); assert.strictEqual(item.size, 999999);
  assert.ok(!('text' in item), 'no text field');
  // an entry that carries text anyway is not trusted when the route flagged it too large
  const sneaky = S.panelsFor({ folders: { story: [{ name: 'x.md', kind: 'text', size: 9, too_large: true, text: 'LEAK' }] } }, node(), null, 64)[0].items[0];
  assert.ok(!('text' in sneaky));
});

test('prompt text in images is listed as a prompt, not an image', () => {
  const detail = { id: 'n0001', folders: { images: [{ name: 'a.png', kind: 'image', size: 1 }, { name: 'a.txt', kind: 'text', size: 8, text: 'a prompt' }, { name: 'raw.psd', kind: 'other', size: 5 }] } };
  const items = S.panelsFor(detail, node(), null, 64)[2].items;
  assert.deepStrictEqual(items.map((i) => i.kind), ['image', 'prompt', 'other']);
  assert.strictEqual(items[1].text, 'a prompt');
  assert.ok(!('text' in items[2]) && items[2].size === 5);
});

test('a prompt file too large to inline is still a prompt, with no text', () => {
  const items = S.panelsFor({ folders: { images: [{ name: 'p.md', kind: 'text', size: 9e6, too_large: true }] } }, node(), null, 64)[2].items;
  assert.deepStrictEqual(items.map((i) => i.kind), ['too_large']);
  assert.ok(!('text' in items[0]));
});

test('vo+sounds lists audio as playable and everything else by name and size only', () => {
  const detail = { folders: { 'vo+sounds': [{ name: 'line.wav', kind: 'audio', size: 5 }, { name: 'notes.txt', kind: 'text', size: 4, text: 'secret' }, { name: 'x.bin', kind: 'other', size: 7 }] } };
  const items = S.panelsFor(detail, node(), null, 64)[3].items;
  assert.deepStrictEqual(items.map((i) => i.kind), ['audio', 'other', 'other']);
  assert.ok(items.every((i) => !('text' in i)));
  assert.deepStrictEqual(items.map((i) => i.size), [5, 4, 7]);
});

test('differing wiki_state shows a confirm action', () => {
  assert.deepStrictEqual(S.wikiSays(node({ state: 'proposed', wiki_state: 'owner-established' })),
    { text: 'Wiki says: owner-established', state: 'owner-established' });
  assert.strictEqual(S.wikiSays(node({ state: 'open', wiki_state: 'open' })), null);
  assert.strictEqual(S.wikiSays(node({ state: 'open', wiki_state: null })), null);
  assert.strictEqual(S.wikiSays(node({ state: 'open' })), null);
  assert.strictEqual(S.wikiSays(node({ state: 'open', wiki_state: 'not-a-state' })), null, 'only the four states');
});

test('confirm and the state control send an owner set_state op, and nothing when unchanged', () => {
  assert.deepStrictEqual(S.stateOps(node({ state: 'proposed' }), 'historical'), [{ op: 'set_state', id: 'n0001', state: 'historical' }]);
  assert.deepStrictEqual(S.stateOps(node({ state: 'proposed' }), 'proposed'), []);
  assert.deepStrictEqual(S.stateOps(node(), 'bogus'), []);
});

test('picking an image selects it, picking it again unselects it', () => {
  assert.deepStrictEqual(S.pickOps(node({ selected: [] }), 'a.png'), [{ op: 'select_image', id: 'n0001', name: 'a.png' }]);
  assert.deepStrictEqual(S.pickOps(node({ selected: ['a.png'] }), 'a.png'), [{ op: 'unselect_image', id: 'n0001', name: 'a.png' }]);
});

test('a typed note is an add_note op; blank notes send nothing', () => {
  assert.deepStrictEqual(S.noteOps(node(), 'Check the door. \u{1F600}'), [{ op: 'add_note', id: 'n0001', text: 'Check the door. \u{1F600}' }]);
  assert.deepStrictEqual(S.noteOps(node(), '  \n '), []);
});

test('summary view marks stale and pinned and handles a missing summary', () => {
  assert.deepStrictEqual(S.summaryView({ text: 'Two lines.', stale: true, pinned: false, kind: 'text' }), { text: 'Two lines.', marks: ['stale'], pinned: false });
  assert.deepStrictEqual(S.summaryView({ text: 'Mine.', stale: false, pinned: true, kind: 'text' }), { text: 'Mine.', marks: ['pinned'], pinned: true });
  assert.deepStrictEqual(S.summaryView({ text: 'Roll.', stale: false, pinned: false, kind: 'rollup' }), { text: 'Roll.', marks: ['roll-up'], pinned: false });
  assert.deepStrictEqual(S.summaryView(null), { text: '', marks: [], pinned: false });
});

test('changed originals are listed per node, in the route\'s order', () => {
  const changed = [{ node: 'n0001', file: 'story/a.md', path: 'wiki/a.md' }, { node: 'n0002', file: 'story/b.md', path: 'wiki/b.md' }, { node: 'n0001', file: 'script/c.md', path: 'wiki/c.md' }];
  assert.deepStrictEqual(S.changedFor(changed, 'n0001').map((c) => c.file), ['story/a.md', 'script/c.md']);
  assert.deepStrictEqual(S.changedFor(null, 'n0001'), []);
  assert.deepStrictEqual(S.changedFor({}, 'n0001'), []);
});

test('file and thumbnail URLs encode every part, including the + in vo+sounds', () => {
  const u = S.fileUrl('/api/story-graph', 'n0001', 'vo+sounds', 'a&b #1?.wav');
  assert.strictEqual(u, '/api/story-graph/file?id=n0001&folder=vo%2Bsounds&name=a%26b%20%231%3F.wav');
  const t = new URL(S.thumbUrl('/api/story-graph', 'n0001', 'x y.png'), 'http://h');
  assert.strictEqual(t.searchParams.get('name'), 'x y.png');
  assert.strictEqual(S.nodeUrl('/api/story-graph', 'n0001'), '/api/story-graph/node?id=n0001');
  assert.strictEqual(new URL(S.uploadUrl('/api/story-graph', 'n0001', 'p&q.png'), 'http://h').searchParams.get('name'), 'p&q.png');
});

test('panel items carry hostile text through as data, untouched', () => {
  const evil = '<img src=x onerror=alert(1)></script>';
  const items = S.panelsFor({ folders: { notes: [{ name: evil + '.md', kind: 'text', size: 1, text: evil }] } }, node(), null, 64)[4].items;
  assert.strictEqual(items[0].text, evil); assert.strictEqual(items[0].name, evil + '.md');
});

test('the sidebar never builds markup from data', () => {
  const src = fs.readFileSync(FILE, 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src.replace(/&#\d+;/g, '')), 'no hard-coded colour');
});

test('panelsFor does not mutate its inputs', () => {
  const detail = { id: 'n0001', folders: { images: [{ name: 'a.png', kind: 'image', size: 1 }] } };
  const n = node({ selected: ['a.png'] }), snapD = JSON.stringify(detail), snapN = JSON.stringify(n);
  S.panelsFor(detail, n, { text: 'x', stale: false, pinned: false }, 64);
  assert.strictEqual(JSON.stringify(detail), snapD); assert.strictEqual(JSON.stringify(n), snapN);
});

test('the thumbnail cache is bounded and tells the owner of each evicted entry', () => {
  const evicted = [], c = S.boundedCache(3, (k, v) => evicted.push([k, v]));
  c.set('a', 1); c.set('b', 2); c.set('c', 3);
  assert.strictEqual(c.get('a'), 1);          // a is now the newest
  c.set('d', 4);                              // b is the oldest
  assert.deepStrictEqual(evicted, [['b', 2]]);
  assert.strictEqual(c.get('b'), undefined); assert.strictEqual(c.size(), 3);
  c.set('a', 10);                             // replacing evicts nothing but hands back the old value
  assert.deepStrictEqual(evicted, [['b', 2], ['a', 1]]);
  c.clear();
  assert.strictEqual(c.size(), 0); assert.strictEqual(evicted.length, 5);
});

test('no "Wiki says" row without a wiki state, or when it agrees with the state', () => {
  assert.strictEqual(S.wikiSays({ id: 'n', state: 'proposed', wiki_state: null }), null);
  assert.strictEqual(S.wikiSays({ id: 'n', state: 'proposed' }), null);
  assert.strictEqual(S.wikiSays({ id: 'n', state: 'historical', wiki_state: 'historical' }), null);
  assert.strictEqual(S.wikiSays({ id: 'n', state: 'proposed', wiki_state: 'not-a-state' }), null);
  assert.strictEqual(S.wikiSays({ id: 'n', state: 'proposed', wiki_state: 'historical' }).state, 'historical');
});

test('the note draft survives a refused, conflicting or lost save, and typing during the save', () => {
  assert.strictEqual(S.draftAfterSend('hello', 'hello', true), '', 'a saved, unchanged draft is cleared');
  assert.strictEqual(S.draftAfterSend('hello', 'hello', false), 'hello', '400, 409 or a network error keep the text');
  assert.strictEqual(S.draftAfterSend('hello world', 'hello', true), 'hello world', 'text typed during the save is kept');
});

test('a batch of uploads reports how many went in, where, and why the rest were refused', () => {
  assert.strictEqual(S.uploadSummary('Door', [{ name: 'a.png', ok: true }]), 'Added a.png to the images of "Door".');
  assert.strictEqual(S.uploadSummary('Door', [{ name: 'a.png', ok: true }, { name: 'b.png', ok: true }]), 'Added 2 images to "Door".');
  assert.strictEqual(S.uploadSummary('Door', [{ name: 'a.png', ok: true }, { name: 'x.mov', ok: false, error: 'name must end in .png' }]),
    '1 of 2 added to "Door"; refused: x.mov — name must end in .png');
});

test('a question concerns the node named by its story-graph evidence, for every question not only suggestions', () => {
  const q = (evidence) => ({ id: 'question:x', evidence });
  assert.strictEqual(S.questionNode(q(['a.md:1', 'story-graph:n0007', 'sha256:ab'])), 'n0007');
  assert.strictEqual(S.questionNode(q(['a.md:1'])), null);
  assert.strictEqual(S.questionNode(q(['story-graph:'])), null);
  assert.strictEqual(S.questionNode({ id: 'question:x' }), null);
});

test('a node below an unplaced root is marked on the root\'s tray entry, a placed node on its own card', () => {
  const g = { nodes: { m: { parent: null }, s: { parent: 'm' }, u: { parent: null }, ub: { parent: 'u' }, us: { parent: 'ub' } }, unplaced: ['u'] };
  const q = (node, id) => ({ id: id || 'question:' + node, evidence: ['story-graph:' + node] });
  assert.deepStrictEqual(S.questionTarget(g, q('us')), { id: 'u', tray: true });
  assert.deepStrictEqual(S.questionTarget(g, q('u')), { id: 'u', tray: true });
  assert.deepStrictEqual(S.questionTarget(g, q('s')), { id: 's', tray: false });
  assert.strictEqual(S.questionTarget(g, q('gone')), null);
  const map = S.questionMap(g, [q('us', 'question:a'), q('ub', 'question:b'), q('s'), q('gone')]);
  assert.deepStrictEqual(Object.keys(map.by).sort(), ['s', 'u']);
  assert.strictEqual(map.by.u.length, 2);
  assert.deepStrictEqual(map.tray, { u: true });
  assert.deepStrictEqual(S.questionMap(g, null), { by: {}, tray: {} });
});

test('an answer is the standard Vizzer answer body, to the served answer route', () => {
  const q = { id: 'question:sg-place-n0003', fingerprint: 'f'.repeat(64) };
  assert.deepStrictEqual(S.answerBody(q, 'beat:n0005', 4), { expectedRevision: 4, expectedFingerprint: 'f'.repeat(64), answer: { kind: 'option', optionId: 'beat:n0005' } });
  assert.strictEqual(S.answerUrl(q), '/api/questions/question%3Asg-place-n0003/answer');
  assert.strictEqual(S.placementNote({ status: 'placed', summary: 'Placed under Hear the bell' }), 'Placed under Hear the bell');
  assert.strictEqual(S.placementNote({ status: 'failed', error: 'The placement failed: beat n0005 no longer exists' }), 'The placement failed: beat n0005 no longer exists');
  assert.strictEqual(S.placementNote(null), '');
});
