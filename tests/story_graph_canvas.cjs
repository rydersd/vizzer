'use strict';
// Canvas behaviour that does not need a browser: a stub 2D context, fake timers and a scripted fetch.
const assert = require('node:assert');
const path = require('node:path');
const { test } = require('./story_graph_test_helper.cjs');
const ASSETS = path.join(__dirname, '..', 'src', 'vizzer', 'render', 'story_graph_assets');

// ---------------------------------------------------------------- environment
const noop = () => {};
global.self = global;
global.document = { documentElement: {} };
global.MutationObserver = function () { this.observe = noop; };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.requestAnimationFrame = noop;
global.addEventListener = noop;
global.devicePixelRatio = 1;
global.createImageBitmap = () => Promise.resolve({ width: 10, height: 10, close: noop });
global.matchMedia = undefined;
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

function makeCtx(log) {
  const base = { measureText: (s) => ({ width: String(s).length * 6 }) };
  return new Proxy(base, {
    get: (t, k) => (k in t ? t[k] : (...a) => { if (log) log.push([k, ...a]); }),
    set: (t, k, v) => { t[k] = v; if (log && (k === 'lineWidth' || k === 'font')) log.push(['set:' + k, v]); return true; },
  });
}
function makeCanvas(log) {
  const listeners = {};
  const ctx = makeCtx(log);
  return {
    getContext: () => ctx, listeners, ctx,
    getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
    addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
    focus: noop, setPointerCapture: noop, releasePointerCapture: noop, style: {}, width: 0, height: 0,
  };
}
require(path.join(ASSETS, 'layout.js'));
require(path.join(ASSETS, 'canvas.js'));
const C = global.StoryGraphCanvas;

// fake clock for setTimeout
let timers = [], clock = 0;
const realSetTimeout = global.setTimeout;
function useFakeTimers() {
  timers = []; clock = 0;
  global.setTimeout = (f, ms) => { const t = { f, due: clock + (ms || 0) }; timers.push(t); return t; };
  global.clearTimeout = (t) => { timers = timers.filter((x) => x !== t); };
}
function useRealTimers() { global.setTimeout = realSetTimeout; }
async function advance(ms) {
  const end = clock + ms;
  for (;;) {
    await tick();
    timers.sort((a, b) => a.due - b.due);
    if (!timers.length || timers[0].due > end) break;
    const t = timers.shift(); clock = Math.max(clock, t.due); t.f();
  }
  clock = end; await tick();
}

function movements(n, extra) {
  const nodes = {};
  for (let i = 0; i < n; i++) nodes['m' + i] = Object.assign({ id: 'm' + i, level: 'movement', title: 'M' + i, parent: null, order: i, state: 'open', selected: ['p' + i + '.png'], lanes: {} }, extra && extra(i));
  return { graph: { schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: [] }, summaries: {}, changed: {}, thumb_px: 96 };
}
function mk(payload, log) {
  const canvas = makeCanvas(log);
  const view = C.create(canvas, {});
  view.setData(payload); view.resize(); view.drawNow();
  return { view, canvas };
}

// ---------------------------------------------------------------- 1. thumbnail queue (review item 1, 2)
test('a rejected thumbnail fetch after a 202 never leaks a queue slot', async () => {
  useFakeTimers();
  try {
    const calls = [], seen = {};
    global.fetch = (url) => {
      calls.push(url);
      if (url.includes('/thumb')) {
        if (!seen[url]) { seen[url] = 1; return Promise.resolve({ status: 202, ok: true }); }
        return Promise.reject(new Error('net'));
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: { images: [] } }) });
    };
    const small = (n) => Object.assign(movements(n), { thumb_px: 40 }); // narrow cards: five fit on screen
    const { view } = mk(small(4));
    await advance(5000);
    const before = calls.length;
    view.setData(small(5)); view.drawNow();
    await advance(5000);
    assert.ok(calls.slice(before).some((u) => u.includes('id=m4&name=p4.png')), 'the fifth card thumbnail was requested after four rejections');
  } finally { useRealTimers(); }
});

test('thumbnail polling keeps going at most every 8 s for at least 120 s, then says unavailable; a click retries', async () => {
  useFakeTimers();
  try {
    const delays = [], thumbCalls = [];
    const rt = global.setTimeout;
    global.setTimeout = (f, ms) => { delays.push(ms); return rt(f, ms); };
    global.fetch = (url) => {
      if (url.includes('/thumb')) { thumbCalls.push(clock); return Promise.resolve({ status: 202, ok: true }); }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: { images: [] } }) });
    };
    const { view } = mk(movements(1));
    await advance(125000);
    assert.ok(Math.max(...delays) <= 8000, 'longest wait ' + Math.max(...delays));
    assert.ok(thumbCalls[thumbCalls.length - 1] >= 110000, 'still polling near 120 s: last poll at ' + thumbCalls[thumbCalls.length - 1]);
    assert.strictEqual(view.stats().thumbsUnavailable, 1, 'marked unavailable after the window');
    const n = thumbCalls.length;
    await advance(60000);
    assert.strictEqual(thumbCalls.length, n, 'no polling once unavailable');
    const r = view.cardRect('m0');
    view.selectAt(r.x + r.w / 2, r.y + r.h / 2);
    await advance(100);
    assert.ok(thumbCalls.length > n, 'a click on the card retries');
    assert.strictEqual(view.stats().thumbsUnavailable, 0);
  } finally { useRealTimers(); }
});

// ---------------------------------------------------------------- 3. candidate lookups
function detailFetch(entriesById, log) {
  global.fetch = (url) => {
    log.push(url);
    if (url.includes('/node?')) {
      const id = new URL(url, 'http://x').searchParams.get('id');
      const e = entriesById[id];
      if (e === 'fail') return Promise.resolve({ ok: false, status: 500 });
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: { images: e || [] } }) });
    }
    return Promise.resolve({ status: 200, ok: true, blob: () => Promise.resolve({}) });
  };
}
const noImages = (n) => movements(n, () => ({ selected: [] }));

test('candidate lookups skip inlined text and pick the newest image by mtime, ties by last name', async () => {
  const log = [];
  detailFetch({ m0: [
    { name: 'a.png', kind: 'image', mtime: 5 }, { name: 'z.png', kind: 'image', mtime: 1 }, { name: 'b.png', kind: 'image', mtime: 5 },
    { name: 'notes.txt', kind: 'text', mtime: 99 },
  ] }, log);
  const { view } = mk(noImages(1));
  await tick(); view.drawNow();
  assert.ok(log.some((u) => /\/node\?/.test(u) && /(\?|&)text=0(&|$)/.test(u)), log.join(' '));
  assert.ok(log.some((u) => u.includes('/thumb') && u.includes('name=b.png')), 'newest mtime, last name among ties: ' + log.join(' '));
  assert.strictEqual(view.counts('m0').indexOf('2 img') >= 0 || view.counts('m0').indexOf('3 img') >= 0, true, view.counts('m0'));
});

test('queued candidate lookups are cancelled for cards that left the viewport', async () => {
  const log = [], waiting = [];
  global.fetch = (url) => {
    log.push(url);
    if (url.includes('/node?')) return new Promise((res) => waiting.push(() => res({ ok: true, json: () => Promise.resolve({ folders: { images: [] } }) })));
    return new Promise(noop);
  };
  const { view } = mk(noImages(30));
  view.zoomBy(0.4); // many cards in view: the first four lookups run, the rest wait in the queue
  view.drawNow();
  const waitingIds = view.stats().visible;
  assert.ok(waitingIds > 4, 'fixture: more cards in view than lookups in flight: ' + waitingIds);
  const firstWave = log.filter((u) => u.includes('/node?')).length;
  view.panBy(-100000, 0); view.drawNow(); // far away: the queued lookups are for cards no longer in view
  waiting.splice(0).forEach((f) => f());
  await tick();
  const ids = log.filter((u) => u.includes('/node?')).slice(firstWave).map((u) => new URL(u, 'http://x').searchParams.get('id'));
  const stale = ids.filter((id) => Number(id.slice(1)) < 10);
  assert.deepStrictEqual(stale, [], 'lookups for cards that left the view were started: ' + ids.join(','));
});

test('a failed candidate lookup is retried once, then left failed', async () => {
  const log = [];
  detailFetch({ m0: 'fail' }, log);
  mk(noImages(1));
  await tick(); await tick(); await tick();
  assert.strictEqual(log.filter((u) => u.includes('id=m0')).length, 2, log.join(' '));
});

test('at most 500 candidate lookups stay cached', async () => {
  const log = [];
  detailFetch({}, log);
  const { view } = mk(noImages(1));
  assert.ok(typeof view.stats().detailCached === 'number');
  for (let i = 0; i < 600; i++) view._testDetail('x' + i);
  assert.ok(view.stats().detailCached <= 500, String(view.stats().detailCached));
});

// ---------------------------------------------------------------- 4. empty band
test('a band with no cards says how many nodes there are and where they are', () => {
  const nodes = {};
  for (let i = 0; i < 3; i++) nodes['h' + i] = { id: 'h' + i, level: 'shot', title: 'S' + i, parent: null, order: i, state: 'open', selected: [], lanes: {} };
  const { view } = mk({ graph: { schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: ['h0', 'h1', 'h2'] }, summaries: {}, changed: {}, thumb_px: 96 });
  const e = view.stats().emptyBand;
  assert.ok(e && /3 nodes, none at the movement level/.test(e.message), JSON.stringify(e));
  assert.ok(/shot/.test(e.hint) && /unplaced/i.test(e.hint), e && e.hint);
});

test('a populated band has no empty-band message', () => {
  const { view } = mk(movements(2));
  assert.strictEqual(view.stats().emptyBand, null);
});

// ---------------------------------------------------------------- 5. zoom over a node with no children
test('zooming in over a node without children lands on the nearest card, not the start', () => {
  const nodes = {};
  const add = (id, level, parent, order) => { nodes[id] = { id, level, parent, order, title: id, state: 'open', selected: ['x.png'], lanes: {} }; };
  for (let i = 0; i < 8; i++) add('m' + i, 'movement', null, i);
  for (let i = 0; i < 8; i++) add('s' + i, 'scene', 'm' + i, 0);
  delete nodes.s7; // the last movement has no scenes
  global.fetch = () => new Promise(noop);
  const { view } = mk({ graph: { schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: [] }, summaries: {}, changed: {}, thumb_px: 96 });
  view.reveal('m7');
  const r = view.cardRect('m7');
  view.zoomBy(4, r.x + r.w / 2, r.y + r.h / 2);
  const st = view.stats();
  assert.strictEqual(st.bandName, 'scene');
  assert.ok(st.cam.x !== -40 && st.cam.x > 0, 'camera did not reset to the start: ' + st.cam.x);
  assert.ok(st.visible > 0, 'a card is in view');
});

// ---------------------------------------------------------------- 6. frames outermost first, 7. stroke width
test('outer frame labels are drawn before inner ones', () => {
  const nodes = {};
  const add = (id, level, parent, order, title) => { nodes[id] = { id, level, parent, order, title, state: 'open', selected: [], lanes: {} }; };
  add('m', 'movement', null, 0, 'OUTERFRAME'); add('s', 'scene', 'm', 0, 'INNERFRAME'); add('b', 'beat', 's', 0, 'CARD');
  global.fetch = () => new Promise(noop);
  const log = [];
  const canvas = makeCanvas(log);
  const view = C.create(canvas, {});
  view.setData({ graph: { schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: [] }, summaries: {}, changed: {}, thumb_px: 96 });
  view.resize(); view.setBand(2); log.length = 0; view.drawNow();
  const texts = log.filter((l) => l[0] === 'fillText').map((l) => l[1]);
  assert.ok(texts.indexOf('OUTERFRAME') >= 0 && texts.indexOf('INNERFRAME') >= 0, texts.join(','));
  assert.ok(texts.indexOf('OUTERFRAME') < texts.indexOf('INNERFRAME'), texts.join(','));
});

test('card outlines keep a constant on-screen width as the view zooms', () => {
  global.fetch = () => new Promise(noop);
  const log = [];
  const canvas = makeCanvas(log);
  const view = C.create(canvas, {});
  view.setData(movements(2)); view.resize();
  view.zoomBy(0.5); log.length = 0; view.drawNow();
  const widths = log.filter((l) => l[0] === 'set:lineWidth').map((l) => l[1]);
  const scale = view.stats().scale;
  assert.ok(scale < 0.9, 'fixture: zoomed out, scale ' + scale);
  assert.ok(widths.some((w) => Math.abs(w * scale - 1) < 1e-6), 'a 1px outline in world units is 1/scale; got ' + widths.join(','));
});

// ---------------------------------------------------------------- 8. DPR change
test('a devicePixelRatio change with no interaction resizes the backing store', () => {
  global.fetch = () => new Promise(noop);
  const queries = [];
  global.matchMedia = (q) => { const l = []; const mq = { media: q, listeners: l, addEventListener: (_, f) => l.push(f), removeEventListener: noop }; queries.push(mq); return mq; };
  try {
    const { view, canvas } = mk(movements(1));
    void view;
    assert.strictEqual(canvas.width, 800);
    const res = queries.filter((q) => /resolution/.test(q.media));
    assert.ok(res.length, 'a resolution media query is watched: ' + queries.map((q) => q.media).join(' | '));
    global.devicePixelRatio = 2;
    res[res.length - 1].listeners.forEach((f) => f({ matches: false }));
    assert.strictEqual(canvas.width, 1600);
  } finally { global.devicePixelRatio = 1; global.matchMedia = undefined; }
});

// ---------------------------------------------------------------- 9. counts
test('roll-up counts skip unplaced nodes and their descendants', () => {
  const nodes = {};
  const add = (id, level, parent, order) => { nodes[id] = { id, level, parent, order, title: id, state: 'open', selected: ['x.png'], lanes: {} }; };
  add('m', 'movement', null, 0); add('s1', 'scene', 'm', 0); add('s2', 'scene', 'm', 1); add('b', 'beat', 's2', 0);
  global.fetch = () => new Promise(noop);
  const { view } = mk({ graph: { schema: 1, revision: 1, nodes, links: [], alternates: [], unplaced: ['s2'] }, summaries: {}, changed: {}, thumb_px: 96 });
  const text = view.counts('m');
  assert.ok(/1 scene\b/.test(text), text);
  assert.ok(!/beat/.test(text) && !/2 scene/.test(text), text);
  assert.deepStrictEqual(view.cardInfo('m') && view.getLayout().cards[0].childIds, ['s1'], 'dots: only placed children');
});

test('card counts include alternates among the descendants and the node itself', () => {
  const nodes = {};
  const add = (id, level, parent, order) => { nodes[id] = { id, level, parent, order, title: id, state: 'open', selected: ['x.png'], lanes: {} }; };
  add('m', 'movement', null, 0); add('s', 'scene', 'm', 0); add('b1', 'beat', 's', 0); add('b2', 'beat', 's', 1);
  global.fetch = () => new Promise(noop);
  const { view } = mk({ graph: { schema: 1, revision: 1, nodes, links: [], alternates: [{ id: 'a0001', members: ['b1', 'b2'], chosen: null }], unplaced: [] }, summaries: {}, changed: {}, thumb_px: 96 });
  assert.ok(/1 alt group/.test(view.counts('m')), view.counts('m'));
  assert.ok(/1 alt group/.test(view.counts('s')), view.counts('s'));
});

// ---------------------------------------------------------------- 10. smaller items
test('setData tells the selection hook when it drops a vanished node', () => {
  global.fetch = () => new Promise(noop);
  const seen = [];
  const canvas = makeCanvas();
  const view = C.create(canvas, { onSelect: (s) => seen.push(s) });
  view.setData(movements(3)); view.resize();
  view.setSelection(['m1', 'm2']);
  seen.length = 0;
  view.setData(movements(2));
  assert.deepStrictEqual(seen, [['m1']]);
  view.setData(movements(2));
  assert.deepStrictEqual(seen, [['m1']], 'an unchanged selection is not announced again');
});

test('wrapText never splits a surrogate pair', () => {
  const ctx = makeCtx();
  const emoji = '\u{1F600}'.repeat(40);
  for (const w of [30, 31, 37, 60]) {
    const lines = C.wrapText(ctx, emoji, w, 2);
    for (const l of lines) assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(l), 'lone surrogate in ' + JSON.stringify(l) + ' at width ' + w);
  }
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(C.fitOneLine(ctx, emoji, 31)));
});

test('canvas.js has no write-only retryTimers', () => {
  const src = require('node:fs').readFileSync(path.join(ASSETS, 'canvas.js'), 'utf8');
  assert.ok(!/retryTimers/.test(src));
});

// ---------------------------------------------------------------- review of Task 9 and 10
test('a 200 thumbnail whose bitmap cannot be decoded is failed for good, not polled', async () => {
  useFakeTimers();
  const realBitmap = global.createImageBitmap;
  try {
    const thumbCalls = [];
    global.createImageBitmap = () => Promise.reject(new Error('decode'));
    global.fetch = (url) => {
      if (url.includes('/thumb')) { thumbCalls.push(url); return Promise.resolve({ status: 200, ok: true, blob: () => Promise.resolve({}) }); }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: { images: [] } }) });
    };
    const { view } = mk(movements(1));
    await advance(130000);
    assert.strictEqual(thumbCalls.length, 1, 'asked once, not polled: ' + thumbCalls.length);
    assert.strictEqual(view.stats().thumbsUnavailable, 0, 'failed, not "unavailable"');
    assert.strictEqual(view.stats().thumbsFailed, 1);
  } finally { global.createImageBitmap = realBitmap; useRealTimers(); }
});

test('a card whose original changed carries a badge on the canvas', () => {
  global.fetch = () => new Promise(noop);
  const log = [];
  const canvas = makeCanvas(log);
  const view = C.create(canvas, {});
  const p = movements(2); p.changed = [{ node: 'm1', file: 'story/a.md', path: 'wiki/a.md' }];
  view.setData(p); view.resize(); log.length = 0; view.drawNow();
  const texts = log.filter((l) => l[0] === 'fillText').map((l) => l[1]);
  assert.strictEqual(texts.filter((t) => t === 'changed').length, 1, 'exactly one badge: ' + texts.join(','));
  assert.deepStrictEqual(view.stats().changedCards, ['m1']);
  const q = movements(2); view.setData(q); log.length = 0; view.drawNow();
  assert.ok(!log.some((l) => l[0] === 'fillText' && l[1] === 'changed'), 'badge gone when nothing changed');
});

test('the first view and a band change fit the whole band into the view', () => {
  global.fetch = () => new Promise(noop);
  const { view } = mk(movements(2));
  const st = view.stats();
  const a = view.cardRect('m0'), b = view.cardRect('m1');
  assert.ok(a.x >= 0 && b.x + b.w <= 800 && a.y >= 0 && b.y + b.h <= 600, 'both movement cards are on screen: ' + JSON.stringify([a, b]));
  assert.ok((a.x + b.x + b.w) / 2 > 800 * 0.3 && (a.x + b.x + b.w) / 2 < 800 * 0.7, 'and roughly centred, not stuck in a corner');
  assert.strictEqual(st.bandName, 'movement');
});

test('the chosen alternate gets a bigger picture but its text keeps the siblings\' type size', () => {
  global.fetch = () => new Promise(noop);
  const log = [], canvas = makeCanvas(log), view = C.create(canvas, {});
  const p = movements(2); p.graph.alternates = [{ id: 'g1', members: ['m0', 'm1'], chosen: 'm0' }];
  view.setData(p); view.resize(); log.length = 0; view.drawNow();
  const fonts = []; let cur = null;
  for (const l of log) { if (l[0] === 'set:font') cur = l[1]; else if (l[0] === 'fillText' && (l[1] === 'M0' || l[1] === 'M1')) fonts.push(cur); }
  assert.strictEqual(fonts.length, 2, 'both titles drawn: ' + JSON.stringify(log.filter((l) => l[0] === 'fillText').map((l) => l[1])));
  assert.strictEqual(fonts[0], fonts[1], 'same title font: ' + fonts);
});

test('card text height follows measured summary lines (90th percentile, at most 10), not the longest summary', () => {
  global.fetch = () => new Promise(noop);
  const short = 'First sentence. Second sentence.', long = ('word '.repeat(64)).trim(); // 319 chars
  const heightWith = (sums) => {
    const p = movements(sums.length);
    sums.forEach((t, i) => { p.summaries['m' + i] = { text: t, stale: false, pinned: false }; });
    const { view } = mk(p); return view.cardInfo('m0').h;
  };
  const base = heightWith(Array(20).fill(short));
  assert.strictEqual(heightWith(Array(19).fill(short).concat([long])), base, 'one long summary does not grow every card');
  const all = heightWith(Array(20).fill(long));
  assert.ok(all > base, 'when most summaries are long the cards grow');
  const cap = heightWith(Array(20).fill(long + ' ' + long));
  assert.strictEqual(cap, all, 'capped at ten lines');
});

test('a summary longer than the card has room for ends in an ellipsis on the card', () => {
  global.fetch = () => new Promise(noop);
  const log = [], canvas = makeCanvas(log), view = C.create(canvas, {});
  const p = movements(2), huge = ('word '.repeat(200)).trim();
  p.summaries.m0 = { text: huge, stale: false, pinned: false }; p.summaries.m1 = { text: huge, stale: false, pinned: false };
  view.setData(p); view.resize(); log.length = 0; view.drawNow();
  const lines = log.filter((l) => l[0] === 'fillText').map((l) => l[1]);
  assert.ok(lines.some((t) => /…$/.test(t) && t.startsWith('word')), 'the last summary line ends with an ellipsis: ' + JSON.stringify(lines.slice(0, 20)));
});

// ---------------------------------------------------------------- edge hover: the + on a card's edge
test('edge hit test picks the nearest edge of the card under the pointer', () => {
  const r = { x: 100, y: 100, w: 200, h: 150 };
  assert.strictEqual(C.edgeAt(r, 102, 175), 'left');
  assert.strictEqual(C.edgeAt(r, 298, 175), 'right');
  assert.strictEqual(C.edgeAt(r, 200, 102), 'top');
  assert.strictEqual(C.edgeAt(r, 200, 248), 'bottom');
  assert.strictEqual(C.edgeAt(r, 101, 103), 'left', 'near a corner the closer edge wins');
  assert.strictEqual(C.edgeAt(r, 103, 101), 'top');
  assert.strictEqual(C.edgeAt(r, 200, 175), null, 'the middle of the card is no edge');
  assert.strictEqual(C.edgeAt(r, 50, 175), null, 'outside the card, away from a + , nothing');
  assert.strictEqual(C.edgeAt(r, 298, 175, { sides: ['left', 'top'] }), null, 'a side that is not offered is not hit');
  // the + sits outside the edge; the pointer reaches it across the gap without losing the edge
  const plus = C.plusCenter(r, 'right');
  assert.ok(plus.x > r.x + r.w && plus.y === r.y + r.h / 2, 'right + is beyond the right edge, at its middle');
  assert.strictEqual(C.edgeAt(r, plus.x, plus.y, { current: 'right' }), 'right');
  assert.strictEqual(C.edgeAt(r, r.x + r.w + 2, plus.y, { current: 'right' }), 'right', 'the gap between card and + keeps the edge');
  assert.strictEqual(C.edgeAt(r, plus.x + 8, plus.y, {}), null, 'but without a current edge, beyond the edge band, the + alone is not a hover');
  assert.ok(C.plusCenter(r, 'top').y < r.y && C.plusCenter(r, 'left').x < r.x && C.plusCenter(r, 'bottom').y > r.y + r.h);
});

test('hovering a card edge offers the + for that card only, and never over an alternate\'s top or bottom', () => {
  global.fetch = () => new Promise(noop);
  const p = movements(3); p.graph.alternates = [{ id: 'a0001', members: ['m1', 'm2'], chosen: 'm1' }];
  const { view } = mk(p); view.setEditHooks({});
  const a = view.cardRect('m0'), b = view.cardRect('m1');
  const h = view.hover(a.x + a.w - 2, a.y + a.h / 2);
  assert.deepStrictEqual(h, { id: 'm0', side: 'right' });
  assert.strictEqual(view.hover(a.x + a.w / 2, a.y + a.h / 2), null, 'the middle of a card shows nothing');
  assert.strictEqual(view.hover(a.x + a.w + 400, a.y + 2), null, 'empty space shows nothing');
  assert.strictEqual(view.hover(b.x + b.w / 2, b.y + 2), null, 'no top + on an alternate member');
  assert.deepStrictEqual(view.hover(b.x + 2, b.y + b.h / 2), { id: 'm1', side: 'left' }, 'but its sides do');
});

// ---------------------------------------------------------------- minimap
test('minimap maps a click to the matching world point', () => {
  global.fetch = () => new Promise(noop);
  const { view } = mk(movements(12)), mm = view.minimap(), layout = view.getLayout();
  assert.ok(mm && mm.cards.length === 12, 'one shape per card');
  for (const i of [0, 5, 11]) {
    const m = mm.cards[i], k = layout.cards.find((c) => c.id === m.id);
    view.zoomBy(1); // keep the band; the click recentres whatever the camera was
    assert.ok(view.minimapPress(m.x + m.w / 2, m.y + m.h / 2), 'press inside the map');
    const s = view.stats(), sc = s.scale;
    const centre = { x: s.cam.x + 800 / (2 * sc), y: s.cam.y + 600 / (2 * sc) };
    assert.ok(Math.abs(centre.x - (k.x + k.w / 2)) < 2 && Math.abs(centre.y - (k.y + k.h / 2)) < 2,
      'view centred on ' + m.id + ': ' + JSON.stringify(centre) + ' vs ' + JSON.stringify([k.x + k.w / 2, k.y + k.h / 2]));
  }
  assert.strictEqual(view.minimapPress(1, 1), false, 'a press outside the map is not the map\'s');
  assert.deepStrictEqual(view.stats().selected, [], 'the map never selects');
  assert.strictEqual(view.stats().bandName, 'movement', 'and never changes the level');
});

test('minimap viewport rectangle matches the camera', () => {
  global.fetch = () => new Promise(noop);
  const { view } = mk(movements(12));
  const check = (label) => {
    const mm = view.minimap(), s = view.stats(), c0 = view.getLayout().cards[0], m0 = mm.cards[0];
    const k = m0.w / c0.w, v = mm.viewport;
    assert.ok(Math.abs(v.w - 800 / s.scale * k) < 0.01 && Math.abs(v.h - 600 / s.scale * k) < 0.01, label + ': size ' + JSON.stringify(v));
    assert.ok(Math.abs(v.x - (m0.x + (s.cam.x - c0.x) * k)) < 0.01 && Math.abs(v.y - (m0.y + (s.cam.y - c0.y) * k)) < 0.01, label + ': position ' + JSON.stringify(v));
  };
  check('fitted');
  view.panBy(-120, 40); check('panned');
  view.zoomBy(0.8, 400, 300); check('zoomed');
  const box = view.minimap().box;
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 800 && box.y + box.h <= 600, 'the map is inside the canvas');
  assert.ok(box.y > 300 && box.x < 400, 'bottom left, away from the tray at top right');
});

test('dragging the minimap rectangle pans the view with it', () => {
  global.fetch = () => new Promise(noop);
  const { view, canvas } = mk(movements(12));
  const mm = view.minimap(), v = mm.viewport, before = view.stats().cam, sc = view.stats().scale;
  const down = (x, y) => canvas.listeners.pointerdown[0]({ button: 0, clientX: x, clientY: y, pointerId: 1, shiftKey: false });
  const move = (x, y) => canvas.listeners.pointermove[0]({ clientX: x, clientY: y, pointerId: 1 });
  const up = (x, y) => canvas.listeners.pointerup[0]({ type: 'pointerup', clientX: x, clientY: y, pointerId: 1, timeStamp: 0 });
  const gx = v.x + v.w / 2, gy = v.y + v.h / 2;
  down(gx, gy); move(gx + 10, gy); move(gx + 30, gy); up(gx + 30, gy);
  const after = view.stats().cam, k = mm.cards[0].w / view.getLayout().cards[0].w;
  assert.ok(Math.abs((after.x - before.x) - 30 / k) < 1, 'the camera moved by the drag distance in world units: ' + (after.x - before.x) + ' vs ' + 30 / k);
  assert.ok(after.x > before.x, 'dragging right moves the view right: ' + before.x + ' -> ' + after.x);
  assert.deepStrictEqual(view.stats().selected, [], 'a drag on the map selects nothing');
  assert.ok(sc > 0);
});

test('edge hover triggers just outside each edge', () => {
  const r = { x: 100, y: 100, w: 200, h: 150 };
  assert.strictEqual(C.edgeAt(r, 94, 175), 'left');
  assert.strictEqual(C.edgeAt(r, 306, 175), 'right');
  assert.strictEqual(C.edgeAt(r, 200, 94), 'top');
  assert.strictEqual(C.edgeAt(r, 200, 256), 'bottom');
  assert.strictEqual(C.edgeAt(r, 330, 175), null, '30 px out is nothing');
  assert.strictEqual(C.edgeAt(r, 200, 70), null);
  assert.strictEqual(C.edgeAt(r, 306, 80), null, 'beside the corner, past the end of the edge, is nothing');
  global.fetch = () => new Promise(noop);
  const { view } = mk(movements(3)); view.setEditHooks({});
  const a = view.cardRect('m0'), b = view.cardRect('m1'), mid = a.y + a.h / 2;
  assert.ok(b.x - (a.x + a.w) > 8, 'fixture: a gap wider than the two nudges below');
  assert.deepStrictEqual(view.hover(a.x + a.w + 6, mid), { id: 'm0', side: 'right' }, '6 px right of a card');
  assert.deepStrictEqual(view.hover(a.x - 6, mid), { id: 'm0', side: 'left' });
  assert.deepStrictEqual(view.hover(a.x + a.w / 2, a.y - 6), { id: 'm0', side: 'top' });
  assert.deepStrictEqual(view.hover(a.x + a.w / 2, a.y + a.h + 6), { id: 'm0', side: 'bottom' });
  assert.deepStrictEqual(view.hover(a.x + a.w + 3, mid), { id: 'm0', side: 'right' }, 'between two cards, nearer the first');
  assert.deepStrictEqual(view.hover(b.x - 3, mid), { id: 'm1', side: 'left' }, 'between two cards, nearer the second');
  assert.strictEqual(view.hover(a.x + a.w / 2, a.y + a.h / 2), null, 'the interior of a card is not an edge');
  const mm = view.minimap().box;
  assert.strictEqual(view.hover(mm.x + 5, mm.y + 5), null, 'nothing over the minimap');
});
