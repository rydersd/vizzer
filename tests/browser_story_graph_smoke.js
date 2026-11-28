'use strict';
// Story graph browser smoke. Usage: node tests/browser_story_graph_smoke.js <chrome> < story-graph.html
// Serves the rendered page and the Task 7 routes (same shapes as story_graph_http.py) on loopback,
// drives headless Chrome over CDP, prints one JSON report on stdout. SG_SHOTS=<dir> keeps screenshots.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib');
const { spawn } = require('child_process');
const { createHash } = require('crypto');

const chrome = process.argv[2];
if (!chrome) { console.error('usage: browser_story_graph_smoke.js <chrome> < page.html'); process.exit(2); }
const pageHtml = fs.readFileSync(0, 'utf8');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (cond, msg) => { if (!cond) throw new Error('ASSERT ' + msg); };

// ---------------------------------------------------------------- fixtures
function makeGraph(o) {
  const nodes = {}, links = [], alternates = [], summaries = {};
  let n = 0, li = 0;
  const add = (id, level, parent, order, extra) => {
    nodes[id] = Object.assign({ id, level, title: id, parent, order, state: ['proposed', 'owner-established', 'open', 'historical'][n++ % 4],
      wiki_state: null, folder: id, lanes: {}, selected: [], origins: [] }, extra || {});
    summaries[id] = { text: 'First sentence about ' + id + '. Second sentence that keeps going for a little while so it needs wrapping.', stale: n % 7 === 0, pinned: false, kind: 'text' };
  };
  for (let m = 0; m < o.m; m++) {
    const M = 'm' + m; add(M, 'movement', null, m, { title: 'Movement ' + m });
    for (let s = 0; s < o.s; s++) {
      const S = M + 's' + s; add(S, 'scene', M, s, { title: 'Scene ' + m + '.' + s + ' with a rather long title that cannot possibly fit on one line of a card' });
      for (let b = 0; b < o.b; b++) {
        const B = S + 'b' + b; add(B, 'beat', S, b, { title: b === 0 && !m && !s ? 'Unbreakable_' + 'W'.repeat(120) : 'Beat ' + m + '.' + s + '.' + b });
        if (b > 0) links.push({ id: 'l' + (li++), source: S + 'b' + (b - 1), target: B, kind: 'causal', label: '' });
        for (let h = 0; h < o.sh; h++) {
          const H = B + 'h' + h;
          add(H, 'shot', B, h, { title: 'Shot ' + h + ' </script><b>', selected: (h === 0 && b === 0) ? ['hero-' + H + '.png'] : [] });
          for (let a = 0; a < (o.angles || 0); a++) {
            const A = H + 'a' + a; add(A, 'angle', H, a, { title: 'Angle ' + a });
            if (a > 0) links.push({ id: 'l' + (li++), source: H + 'a' + (a - 1), target: A, kind: 'cut', label: '' });
          }
        }
      }
    }
  }
  if (o.alt) alternates.push({ id: 'a0001', members: ['m0s0b1', 'm0s0b2'], chosen: 'm0s0b2' });
  if (o.alt) nodes.m0s0b2.selected = ['pick.png'];
  return { schema: 1, revision: 'r1', next_id: 9999, nodes, links, alternates, unplaced: [] , _summaries: summaries };
}
function payload(g) {
  const { _summaries, ...graph } = g;
  return { graph, summaries: _summaries, changed: {}, thumb_px: 64, csrfToken: 'mock-token',
    changed: [{ node: 'm0s0b0', file: 'story/a.md', path: 'wiki/a.md' }] };
}
function png(seed) {
  const w = 32, h = 32, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 60 + seed % 150; raw[o + 1] = 90 + (x * 4); raw[o + 2] = 120 + (y * 3); } }
  const crc = (buf) => { let c, t = png.t || (png.t = Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })); c = 0xffffffff; for (const b of buf) c = t[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Owner questions the way GET /api/questions serves them (Vizzer's own shape); one concerns a placed card, one a shot
// below an unplaced root. `answer` mirrors the real route: ledger revision +1, the question leaves the open list, a placement note.
function makeQuestions(graph) {
  const q = (id, node, prompt, beats) => ({ id, storyId: 'doc:wiki/story/opening-scene', owner: 'Ryder', prompt, fingerprint: createHash('sha256').update(id).digest('hex'),
    options: beats.map((b) => ({ id: 'beat:' + b[0], label: b[1], tradeoff: 'Matched words: ' + b[2] })).concat([{ id: 'unplaced', label: 'Leave unplaced', tradeoff: 'The item stays in the unplaced tray and the question closes.' }]),
    recommendation: { optionId: 'beat:' + beats[0][0], rationale: 'Matched words: ' + beats[0][2] }, falsifier: "The item's text describes a moment from a different beat.",
    evidence: ['story-graph:' + node, 'wiki/story/prompts/04-bell.txt', 'wiki/story/opening-scene.md#' + beats[0][1], 'sha256:' + '0'.repeat(64)] });
  const state = { revision: 0, answered: [], questions: [
    q('question:sg-place-m0s0b0', 'm0s0b0', 'Which beat does Beat 0.0.0 belong to?', [['m0s0b1', 'Beat 0.0.1', 'bell, water'], ['m0s0b2', 'Beat 0.0.2', 'key']]),
    q('question:sg-place-us', 'us', 'Which beat does 04 bell belong to?', [['m0s0b1', 'Beat 0.0.1', 'bell, water'], ['m0s0b2', 'Beat 0.0.2', 'key']]),
  ] };
  state.answer = (id, body) => {
    const hit = state.questions.find((x) => x.id === id);
    if (!hit) return [404, { error: 'unknown open question: ' + id }];
    if (body.expectedFingerprint !== hit.fingerprint || body.expectedRevision !== state.revision) return [409, { error: 'stale question fingerprint' }];
    state.questions = state.questions.filter((x) => x.id !== id); state.revision += 1; state.answered.push(body);
    const optionId = body.answer.optionId;
    if (optionId.startsWith('beat:') && id.endsWith('-us')) { graph.nodes.us.parent = optionId.slice(5); graph.nodes.us.order = 9; graph.revision = 'r2'; }
    return [200, { revision: state.revision, decision: { kind: 'option', optionId }, reloadRequired: true,
      placement: optionId === 'unplaced' ? { status: 'left-unplaced' } : { status: 'placed', summary: 'Placed under ' + optionId.slice(5) } }];
  };
  return state;
}

function serve(mode, graph, qstate) {
  const log = [], seenThumb = new Set(), posts = [];
  let pulls = 0;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); log.push(u.pathname + (u.pathname.endsWith('/thumb') ? '?' + u.searchParams.get('name') : ''));
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (req.method === 'POST') {
      let raw = ''; req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        if (req.headers['x-vizzer-csrf'] !== 'mock-token') return json(403, { error: 'same-origin CSRF check failed' });
        const body = raw ? JSON.parse(raw) : {}; posts.push({ path: u.pathname, body });
        const asked = /^\/api\/questions\/([^/]+)\/answer$/.exec(u.pathname);
        if (asked && qstate) return json(...qstate.answer(decodeURIComponent(asked[1]), body));
        if (u.pathname === '/api/story-graph/pull-original') return json(200, pulls++ ? { file: null, unchanged: true } : { file: 'story/a.updated-2026-11-27.md' });
        if (u.pathname === '/api/story-graph/pin-summary') return json(200, { id: body.id, pinned: true });
        return json(404, { error: 'not in the mock' });
      });
      return;
    }
    if (u.pathname === '/api/questions' && qstate) return json(200, { schema: 1, csrfToken: 'mock-token', revision: qstate.revision, questions: qstate.questions, decisions: [] });
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(pageHtml); }
    if (u.pathname === '/api/story-graph') {
      if (mode === 'bad') return json(500, { error: 'story graph could not be loaded: graph.json is corrupt' });
      if (mode === 'garbled') return json(200, '{"graph": {not json');
      if (mode === 'notoken') { const { csrfToken, ...rest } = payload(graph); return json(200, rest); }
      return json(200, payload(graph));
    }
    if (u.pathname === '/api/story-graph/node') {
      const id = u.searchParams.get('id');
      return json(200, { id, folders: { story: [], script: [], images: [{ name: 'cand-a.png', kind: 'image', size: 10 }, { name: 'cand-b.png', kind: 'image', size: 10 }], 'vo+sounds': [], notes: [] } });
    }
    if (u.pathname === '/api/story-graph/thumb') {
      const key = u.searchParams.get('id') + '|' + u.searchParams.get('name');
      if (mode === 'good' && !seenThumb.has(key)) { seenThumb.add(key); res.writeHead(202, { 'content-type': 'image/png' }); return res.end(); }
      seenThumb.add(key);
      res.writeHead(200, { 'content-type': 'image/png' }); return res.end(png(key.length * 7));
    }
    res.writeHead(404); res.end();
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, log, posts, url: 'http://127.0.0.1:' + server.address().port + '/' })));
}

// ---------------------------------------------------------------- browser
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vizzer-story-graph-')), profile = path.join(root, 'profile');
  fs.mkdirSync(profile);
  const useGroup = process.platform !== 'win32';
  let browser, socket;
  const servers = [];
  const report = {};
  try {
    const small = makeGraph({ m: 2, s: 2, b: 3, sh: 2, angles: 2, alt: true });
    const big = makeGraph({ m: 10, s: 4, b: 5, sh: 6 });
    const qgraph = makeGraph({ m: 2, s: 2, b: 3, sh: 2 });
    Object.assign(qgraph.nodes, {
      u1: { id: 'u1', level: 'scene', title: 'Numbered prompts', parent: null, order: 0, state: 'proposed', wiki_state: null, folder: 'u1', lanes: {}, selected: [], origins: [] },
      ub: { id: 'ub', level: 'beat', title: 'Numbered prompts', parent: 'u1', order: 0, state: 'proposed', wiki_state: null, folder: 'ub', lanes: {}, selected: [], origins: [] },
      us: { id: 'us', level: 'shot', title: '04 bell far out on the water', parent: 'ub', order: 0, state: 'proposed', wiki_state: null, folder: 'us', lanes: {}, selected: [], origins: [] },
    });
    qgraph.unplaced = ['u1'];
    qgraph._summaries.u1 = qgraph._summaries.ub = qgraph._summaries.us = { text: 'x', stale: false, pinned: false, kind: 'text' };
    const qstate = makeQuestions(qgraph);
    const notoken = await serve('notoken', small), good = await serve('good', small), bad = await serve('bad'), garbled = await serve('garbled'), huge = await serve('big', big);
    const asking = await serve('good', qgraph, qstate);
    servers.push(good, bad, garbled, huge, notoken, asking);
    browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--disable-dev-shm-usage', '--remote-debugging-port=0', '--window-size=1400,900', '--user-data-dir=' + profile, 'about:blank'],
    { stdio: 'ignore', detached: useGroup });
    const waitFor = async (fn, label, timeout = 10000) => { const end = Date.now() + timeout; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await delay(40); } throw new Error('timed out waiting for ' + label); };
    const port = await waitFor(() => fs.existsSync(path.join(profile, 'DevToolsActivePort')) && fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], 'DevTools port', 20000);
    const target = await waitFor(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find((t) => t.type === 'page'), 'page target');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { socket.addEventListener('open', res, { once: true }); socket.addEventListener('error', rej, { once: true }); });
    let nextId = 0; const pending = new Map();
    socket.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); const slot = m.id && pending.get(m.id); if (!slot) return; pending.delete(m.id); m.error ? slot.reject(new Error(m.error.message)) : slot.resolve(m.result); });
    const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    const open = async (srv, ready) => { await send('Page.navigate', { url: srv.url }); await waitFor(() => evaluate("document.readyState==='complete'"), 'load'); if (ready) await waitFor(() => evaluate(ready), 'view ready'); };
    const shot = async (name) => { if (!process.env.SG_SHOTS) return; const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.SG_SHOTS, name + '.png'), Buffer.from(r.data, 'base64')); };
    const READY = "!!window.storyGraphView && window.storyGraphView.stats().cards>0";
    const stats = () => evaluate('JSON.stringify(window.storyGraphView.stats())').then(JSON.parse);
    const canvasBox = () => evaluate('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()');

    // ---- 1. small fixture: non-blank canvas, wheel to the shot band, selection, requests
    await open(good, READY);
    await waitFor(async () => (await stats()).placeholders !== undefined, 'stats');
    const nonBlank = await evaluate(`(()=>{const c=document.querySelector('canvas'),x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data;
      const bg=[d[0],d[1],d[2],d[3]];let n=0;for(let i=0;i<d.length;i+=4)if(d[i]!==bg[0]||d[i+1]!==bg[1]||d[i+2]!==bg[2])n++;return n;})()`);
    check(nonBlank > 2000, 'canvas non-blank: ' + nonBlank + ' differing pixels');
    report.nonBlankPixels = nonBlank;
    const box = await canvasBox();
    let st = await stats();
    check(st.bandName === 'movement', 'starts at the movement band, got ' + st.bandName);
    check(st.thumbPx === 64, 'thumbPx taken from the route');
    await shot('01-movements');
    const bands = [st.bandName];
    for (let i = 0; i < 4; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + 300, y: box.y + 200, deltaX: 0, deltaY: -100 });
      await delay(120); bands.push((await stats()).bandName);
    }
    report.wheelBands = bands;
    check(bands[4] === 'shot', 'four wheel steps reach the shot band, got ' + bands.join('>'));
    st = await stats();
    check(st.cards > 0 && st.frames >= 1, 'shot band has cards and frames');

    // beat band: alternates on lanes, chosen at 2x, thumb requests
    await evaluate('window.storyGraphView.setBand(2)');
    const alt = JSON.parse(await evaluate("JSON.stringify([window.storyGraphView.cardInfo('m0s0b1'),window.storyGraphView.cardInfo('m0s0b2')])"));
    check(alt[1].lane === 0 && alt[1].scale === 2 && alt[0].lane === 1 && alt[0].scale === 1 && alt[0].x === alt[1].x, 'alternates: ' + JSON.stringify(alt));
    check(alt[1].w > alt[0].w, 'chosen alternate is drawn larger');
    await shot('02-beats');
    await evaluate('window.storyGraphView.setBand(3)');
    await waitFor(async () => (await stats()).thumbsLoaded > 0, 'a thumbnail to load (202 then retry)', 15000);
    await shot('03-shots');
    await evaluate('window.storyGraphView.setBand(4)');
    st = await stats();
    check(st.wiresByKind.cut >= 1, 'cut links drawn between angles: ' + JSON.stringify(st.wiresByKind));
    await shot('04-angles');

    // click-select through real input
    await evaluate('window.storyGraphView.setBand(2)');
    await evaluate("window.storyGraphView.reveal('m0s0b0')");
    const rect = JSON.parse(await evaluate("JSON.stringify(window.storyGraphView.cardRect('m0s0b0'))"));
    check(rect, 'card rect for m0s0b0');
    const cx = box.x + rect.x + rect.w / 2, cy = box.y + rect.y + rect.h / 2;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
    await delay(80);
    st = await stats();
    check(JSON.stringify(st.selected) === '["m0s0b0"]', 'click selects the card: ' + JSON.stringify(st.selected));
    // drag pans
    const before = st.cam;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x + 700, y: box.y + 700, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 640, y: box.y + 690, button: 'left' });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 640, y: box.y + 690, button: 'left', clickCount: 1 });
    await delay(80);
    st = await stats();
    check(st.cam.x !== before.x || st.cam.y !== before.y, 'drag pans the camera');
    check(JSON.stringify(st.selected) === '["m0s0b0"]', 'a drag does not change the selection');

    // text never overflows: worst-case strings through the card text wrapper
    const wrap = await evaluate(`(()=>{const c=document.createElement('canvas').getContext('2d');c.font='12px sans-serif';
      const cases=['W'.repeat(400),'word '.repeat(80),'\\u4e2d\\u6587'.repeat(60),'a'];const out=[];
      for(const t of cases){const lines=StoryGraphCanvas.wrapText(c,t,120,2);out.push({n:lines.length,max:Math.max(...lines.map(l=>c.measureText(l).width))});}
      return out;})()`);
    for (const w of wrap) check(w.n <= 2 && w.max <= 120.01, 'wrapText overflow ' + JSON.stringify(wrap));
    report.wrapWorstCase = wrap;

    // DPR awareness
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 2, mobile: false });
    await delay(250);
    const dpr = await evaluate('(()=>{const c=document.querySelector("canvas");return {w:c.width,cw:c.clientWidth,dpr:window.devicePixelRatio}})()');
    check(dpr.dpr === 2 && dpr.w === Math.round(dpr.cw * 2), 'canvas backing store follows DPR: ' + JSON.stringify(dpr));
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(250);

    // dark and light both render
    for (const scheme of ['dark', 'light']) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await delay(200);
      const bg = await evaluate('getComputedStyle(document.body).backgroundColor');
      report['bg_' + scheme] = bg;
      await shot('05-' + scheme);
    }
    check(report.bg_dark !== report.bg_light, 'light and dark differ');

    // only thumb routes are used for images; never an original
    const paths = good.log.map((p) => p.split('?')[0]);
    const allowed = new Set(['/', '/api/story-graph', '/api/story-graph/node', '/api/story-graph/thumb', '/api/story-graph/pull-original', '/api/story-graph/pin-summary', '/api/questions', '/favicon.ico']);
    const stray = paths.filter((p) => !allowed.has(p));
    check(!stray.length, 'unexpected requests: ' + stray.join(', '));
    check(paths.includes('/api/story-graph/thumb'), 'thumbnails were requested');
    const retried = good.log.filter((p) => p.startsWith('/api/story-graph/thumb?'));
    check(new Set(retried).size < retried.length, 'a 202 thumbnail was retried');
    report.requests = { total: good.log.length, thumbs: retried.length };

    // ---- 1b. the edit token comes only from /api/story-graph: present -> editable, missing -> read-only with a notice
    check(await evaluate("document.getElementById('sg-notice').hidden"), 'no notice when the server provides a token');
    check(await evaluate("!document.getElementById('sg-add').disabled"), 'edits enabled with a token');
    await open(notoken, READY);
    await waitFor(() => evaluate("!document.getElementById('sg-notice').hidden"), 'no-token notice');
    check(/did not provide an edit token/.test(await evaluate("document.getElementById('sg-notice').innerText")), 'no-token notice text');
    check(await evaluate("document.getElementById('sg-add').disabled && document.getElementById('sg-undo').disabled"), 'read-only: edit buttons disabled');
    check(notoken.log.every((p) => !p.includes('area-chat')), 'no area-chat fallback request');
    // read-only page: the sidebar shows the node but its actions are disabled
    await evaluate("window.storyGraphView.setSelection(['m0s0b0'])");
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side .sg-panel').length===5"), 'sidebar panels (read-only)');
    check(await evaluate("[...document.querySelectorAll('#sg-side button')].filter(b=>/Pull in|Edit summary|Select/.test(b.innerText)).every(b=>b.disabled) && document.querySelector('#sg-side select').disabled"), 'read-only: sidebar actions are disabled');
    await open(good, READY);

    // ---- 1c. original changed: flag, Pull in (token sent), unchanged answer, pin summary
    await evaluate("window.storyGraphView.setSelection(['m0s0b0'])");
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side .sg-panel').length===5"), 'sidebar panels');
    check(/Original changed: story\/a\.md/.test(await evaluate("document.querySelector('#sg-side .sg-changed').innerText")), 'original-changed flag shown');
    await evaluate("document.querySelector('#sg-side .sg-changed button').click()");
    await waitFor(() => evaluate("/Pulled in story\\/a\\.updated/.test(document.getElementById('sg-notice').innerText)"), 'pull notice');
    await evaluate("document.querySelector('#sg-side .sg-changed button').click()");
    await waitFor(() => evaluate("/has not changed/.test(document.getElementById('sg-notice').innerText)"), 'unchanged notice');
    check(JSON.stringify(good.posts.filter((p) => p.path.endsWith('pull-original')).map((p) => p.body)) === JSON.stringify([{ id: 'm0s0b0', file: 'story/a.md' }, { id: 'm0s0b0', file: 'story/a.md' }]), 'pull-original bodies: ' + JSON.stringify(good.posts));
    await evaluate("[...document.querySelectorAll('#sg-side .sg-summary button')].find(b=>/Edit summary/.test(b.innerText)).click()");
    await evaluate("document.querySelector('#sg-side textarea.sg-summary-edit').value='Mine </script>';document.querySelector('#sg-side textarea.sg-summary-edit').dispatchEvent(new Event('input',{bubbles:true}))");
    await evaluate("[...document.querySelectorAll('#sg-side .sg-summary button')].find(b=>/Pin summary/.test(b.innerText)).click()");
    await waitFor(() => evaluate("/pinned/.test(document.querySelector('#sg-side .sg-summary-head').innerText)"), 'pinned mark');
    check(good.posts.some((p) => p.path.endsWith('pin-summary') && p.body.summary === 'Mine </script>' && p.body.id === 'm0s0b0'), 'pin-summary body');
    await evaluate("window.storyGraphView.setSelection([])");

    // ---- 1d. owner questions about nodes: mark, open, answer (each local step <= 60 ms), new questions without a reload
    await open(asking, READY);
    await waitFor(() => evaluate('window.storyGraphBoot.questions().length === 2'), 'both questions read');
    st = await stats();
    check(JSON.stringify(st.questionMarks) === '["m0s0b0"]', 'a card with an open question shows a mark; a node below an unplaced root does not (its root does): ' + JSON.stringify(st.questionMarks));
    check(await evaluate("(()=>{const m=document.querySelector('#sg-tray-list li[data-id=u1] .sg-qmark');return !!m&&m.textContent==='?'&&m.getAttribute('aria-label')==='1 open question about this'})()"), 'the unplaced-tray entry of the root shows the mark');
    // a question that arrives while the page is open appears through the refresh path, with no reload
    await evaluate('window.__sgSame = 1');
    qstate.questions.push(Object.assign({}, qstate.questions[0], { id: 'question:sg-place-m0s0b1', fingerprint: 'b'.repeat(64),
      evidence: ['story-graph:m0s0b1', 'wiki/story/opening-scene.md#Beat 0.0.1', 'sha256:' + '1'.repeat(64)], prompt: 'Which beat does Beat 0.0.1 belong to?' }));
    const tLoad = await evaluate("(async()=>{const t0=performance.now();await window.storyGraphBoot.loadQuestions();return performance.now()-t0;})()");
    st = await stats();
    check(st.questionMarks.includes('m0s0b1') && await evaluate('window.__sgSame === 1'), 'a new question shows its mark without a reload');
    report.questionMarkMs = +tLoad.toFixed(2);
    check(tLoad <= 60, 'reading the questions and showing the marks took ' + tLoad + ' ms');
    qstate.questions.pop(); await evaluate("window.dispatchEvent(new Event('focus'))");
    await waitFor(async () => !(await stats()).questionMarks.includes('m0s0b1'), 'the focus refresh drops an answered-elsewhere question');
    // open it by pressing the mark on the card, with real input
    await evaluate('window.storyGraphView.setBand(2)');
    await evaluate("window.storyGraphView.reveal('m0s0b0')");
    const mark = JSON.parse(await evaluate("JSON.stringify(window.storyGraphView.markRect('m0s0b0'))"));
    check(mark && mark.w > 4, 'the mark has an on-screen rectangle');
    const mx = box.x + mark.x + mark.w / 2, my = box.y + mark.y + mark.h / 2;
    const sideBefore = await evaluate('window.storyGraphBoot.sideTimings.length');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mx, y: my, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mx, y: my, button: 'left', clickCount: 1 });
    await waitFor(() => evaluate("!!document.querySelector('#sg-side .sg-question')"), 'the question opens in the sidebar');
    const opened = await evaluate(`JSON.stringify({ prompt: document.querySelector('#sg-side .sg-question-prompt').textContent,
      options: [...document.querySelectorAll('#sg-side .sg-question .sg-option')].map(o => o.innerText.replace(/\\s+/g, ' ')),
      answers: document.querySelectorAll('#sg-side .sg-question button.sg-answer').length,
      recommended: document.querySelectorAll('#sg-side .sg-question .sg-recommended').length,
      text: document.querySelector('#sg-side .sg-questions').innerText, openMs: window.storyGraphBoot.sideTimings.filter(t => t.kind === 'sidebar-open').slice(-1)[0].localMs })`);
    const op = JSON.parse(opened);
    check(op.prompt === 'Which beat does Beat 0.0.0 belong to?' && op.answers === 3 && op.recommended === 1, 'the question shows its prompt, three options and one recommendation: ' + opened);
    check(/Matched words: bell, water/.test(op.options[0]) && /Leave unplaced/.test(op.options[2]) && /Recommended because: Matched words: bell, water/.test(op.text) && /Wrong if:/.test(op.text), 'tradeoffs, recommendation and falsifier shown: ' + op.text);
    check(op.openMs <= 60, 'opening the question took ' + op.openMs + ' ms');
    report.questionOpenMs = op.openMs;
    // the tray entry opens the questions below its root
    await evaluate("document.querySelector('#sg-tray-list .sg-qmark').click()");
    await waitFor(() => evaluate("document.querySelector('#sg-side .sg-question-prompt')?.textContent==='Which beat does 04 bell belong to?'"), 'the tray mark opens the question of the shot below the root');
    // answer the recommended option with a real click: the request carries the token, revision and fingerprint
    const abox = JSON.parse(await evaluate("JSON.stringify(document.querySelector('#sg-side .sg-recommended button.sg-answer').getBoundingClientRect())"));
    const ax = abox.x + abox.width / 2, ay = abox.y + abox.height / 2, loads = asking.log.filter((p) => p === '/api/questions').length;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: ax, y: ay, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ax, y: ay, button: 'left', clickCount: 1 });
    await waitFor(() => evaluate("window.storyGraphBoot.timings.some(t => t.kind === 'question-answer')"), 'the answer round trip');
    const timing = JSON.parse(await evaluate("JSON.stringify({ feedback: window.storyGraphBoot.sideTimings.filter(t => t.kind === 'question-answer-feedback').slice(-1)[0], answer: window.storyGraphBoot.timings.filter(t => t.kind === 'question-answer').slice(-1)[0] })"));
    check(timing.feedback.localMs <= 60 && timing.answer.ok, 'answering gave feedback within 60 ms: ' + JSON.stringify(timing));
    report.questionAnswer = { feedbackMs: timing.feedback.localMs, localMs: timing.answer.localMs, roundTripMs: timing.answer.totalMs };
    check(qstate.answered.length === 1 && qstate.answered[0].expectedRevision === 0 && qstate.answered[0].answer.kind === 'option'
      && qstate.answered[0].answer.optionId === 'beat:m0s0b1' && /^[0-9a-f]{64}$/.test(qstate.answered[0].expectedFingerprint), 'answer body: ' + JSON.stringify(qstate.answered));
    await waitFor(() => evaluate("/Placed under m0s0b1/.test(document.getElementById('sg-notice').innerText)"), 'the placement is reported');
    await waitFor(async () => asking.log.filter((p) => p === '/api/questions').length > loads, 'the open list is read again after the answer');
    await waitFor(() => evaluate("!document.querySelector('#sg-tray-list .sg-qmark')"), 'the tray mark is gone once the question is answered');
    check(asking.log.filter((p) => p === '/api/story-graph').length >= 2, 'the graph is reloaded after an answer (the node moved)');
    check(await evaluate("window.storyGraphView.getGraph().nodes.us.parent === 'm0s0b1'"), 'the reloaded graph shows the node under the chosen beat');
    check(await evaluate('window.__sgSame === 1'), 'no page reload happened');
    await open(good, READY);

    // ---- 2. corrupt graph: error text in place of the canvas
    for (const [srv, name] of [[bad, 'bad'], [garbled, 'garbled']]) {
      await open(srv, "document.body.innerText.length>20");
      await waitFor(() => evaluate("/corrupt|could not|unreadable|invalid/i.test(document.body.innerText)"), name + ' error text');
      const msg = await evaluate('document.body.innerText');
      const canvasShown = await evaluate('(()=>{const c=document.querySelector("canvas");return !!c&&c.offsetParent!==null&&c.getBoundingClientRect().width>0})()');
      check(!canvasShown, name + ': canvas hidden while the error shows');
      if (name === 'bad') check(msg.includes('graph.json is corrupt'), 'server message shown verbatim: ' + msg);
      report['error_' + name] = msg.trim().slice(0, 100);
    }

    // ---- 3. 300+ node graph: pan / zoom / select <= 60 ms
    await open(huge, READY);
    st = await stats();
    report.bigNodes = Object.keys(big.nodes).length;
    check(report.bigNodes >= 300, 'at least 300 nodes');
    const timings = { pan: [], zoomWithinBand: [], zoomAcrossBand: [], select: [] };
    const frameTime = (js) => evaluate(`(async()=>{const v=window.storyGraphView;const t0=performance.now();${js};const t1=performance.now();
      await new Promise(r=>requestAnimationFrame(()=>r()));return [t1-t0,performance.now()-t0];})()`);
    // measure at the beat band (200 cards) and at the shot band (1200 cards)
    for (const band of [2, 3]) {
      await evaluate(`window.storyGraphView.setBand(${band})`);
      for (let i = 0; i < 20; i++) timings.pan.push(await frameTime(`v.panBy(${i % 2 ? -37 : 41},${i % 2 ? 9 : -11})`));
      for (let i = 0; i < 20; i++) timings.zoomWithinBand.push(await frameTime(`v.zoomBy(${i % 2 ? 0.93 : 1.07},500,300)`));
      await evaluate(`window.storyGraphView.setBand(${band})`);
      const s2 = await stats(); const r = JSON.parse(await evaluate("JSON.stringify(window.storyGraphView.cardRect(window.storyGraphView.stats().firstCardId))"));
      check(r, 'visible first card'); const x = r.x + r.w / 2, y = r.y + r.h / 2;
      for (let i = 0; i < 20; i++) timings.select.push(await frameTime(`v.selectAt(${x},${y})`));
    }
    for (let i = 0; i < 6; i++) { // cross bands in both directions at the busiest band boundary
      await evaluate('window.storyGraphView.setBand(2)');
      timings.zoomAcrossBand.push(await frameTime('v.zoomBy(2.4,500,300)'));
      timings.zoomAcrossBand.push(await frameTime('v.zoomBy(1/2.4,500,300)'));
    }
    const summarize = (a) => { const sync = a.map((x) => x[0]).sort((p, q) => p - q), frame = a.map((x) => x[1]).sort((p, q) => p - q);
      const f = (v) => +v.toFixed(2); return { n: a.length, syncMedian: f(sync[sync.length >> 1]), syncMax: f(sync[sync.length - 1]), frameMedian: f(frame[frame.length >> 1]), frameMax: f(frame[frame.length - 1]) }; };
    report.timings = Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, summarize(v)]));
    for (const [k, v] of Object.entries(report.timings)) check(v.frameMax <= 60 && v.syncMax <= 60, k + ' exceeds 60 ms: ' + JSON.stringify(v));
    const bigStray = huge.log.map((p) => p.split('?')[0]).filter((p) => !allowed.has(p));
    check(!bigStray.length, 'big graph made unexpected requests: ' + bigStray.slice(0, 3).join(', '));
    // minimap cost on the 1200-shot band: what the map adds to a frame
    await evaluate('window.storyGraphView.setBand(3)');
    const miniMs = [];
    for (let i = 0; i < 20; i++) { await evaluate(`window.storyGraphView.panBy(${i % 2 ? -29 : 31},7)`); miniMs.push(await evaluate('window.storyGraphView.stats().miniMs')); }
    miniMs.sort((p, q) => p - q);
    report.minimapDrawMs = { median: +miniMs[10].toFixed(2), max: +miniMs[19].toFixed(2) };
    check(miniMs[10] <= 5, 'the minimap adds a few ms per frame on 1200 shots: ' + JSON.stringify(report.minimapDrawMs));

    // ---- 4. minimap: visible, clear of the tray and panels at every window size, click recentres, drag pans, <= 60 ms
    const mouse = (type, x, y, extra) => send('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }, extra || {}));
    const mini = () => evaluate('JSON.stringify(window.storyGraphView.minimap())').then(JSON.parse);
    const rectsOf = () => evaluate(`(()=>{const r=e=>{const el=document.querySelector(e);if(!el||el.hidden)return null;const b=el.getBoundingClientRect();return b.width>0&&b.height>0?{x:b.left,y:b.top,w:b.width,h:b.height}:null};return {tray:r('#sg-tray'),side:r('#sg-side'),notice:r('#sg-notice'),chooser:r('#sg-chooser')}})()`);
    const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    await open(asking, READY);
    await evaluate("window.storyGraphView.setSelection(['m0s0b1']);0");
    await waitFor(() => evaluate("!document.getElementById('sg-side').hidden && !!document.querySelector('#sg-tray') && !document.getElementById('sg-tray').hidden"), 'the sidebar and the tray are showing');
    const sizes = [[1400, 900], [1100, 700], [900, 600], [700, 500], [1400, 360]];
    report.minimapSizes = [];
    for (const [w, h] of sizes) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await evaluate('window.dispatchEvent(new Event("resize"));0');
      await waitFor(() => evaluate(`window.innerWidth===${w}`), 'viewport ' + w);
      await delay(150);
      const m = await mini(), cb = await canvasBox(), rects = await rectsOf();
      report.minimapSizes.push({ size: w + 'x' + h, shown: !!m });
      if (!m) continue;
      const abs = { x: cb.x + m.box.x, y: cb.y + m.box.y, w: m.box.w, h: m.box.h };
      check(abs.x >= cb.x && abs.y >= cb.y && abs.x + abs.w <= cb.x + cb.w && abs.y + abs.h <= cb.y + cb.h, w + 'x' + h + ': the map is inside the canvas');
      for (const [name, r] of Object.entries(rects)) if (r) check(!overlaps(abs, r), w + 'x' + h + ': the map overlaps #' + name + ': ' + JSON.stringify([abs, r]));
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.dispatchEvent(new Event("resize"));0');
    await delay(150);
    check(report.minimapSizes[0].shown, 'the map shows at 1400x900');
    // click recentres, drag pans, neither changes the level or the selection (real mouse events)
    await open(good, READY);
    await evaluate('window.storyGraphView.setBand(2);window.storyGraphView.zoomBy(2.2,400,300);window.storyGraphView.setSelection([]);0');
    const cb2 = await canvasBox(), m1 = await mini(), st0 = await stats();
    const v = m1.viewport, bx = m1.box;
    check(m1.cards.length === st0.cards, 'one shape per card: ' + m1.cards.length + ' vs ' + st0.cards);
    const c0 = JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.getLayout().cards[0])')), k = m1.cards[0].w / c0.w;
    const outside = [0.15, 0.85, 0.5].map((f) => ({ x: bx.x + bx.w * f, y: bx.y + bx.h / 2 })).find((p) => p.x < v.x || p.x > v.x + v.w);
    check(outside, 'a point in the map outside the rectangle');
    await mouse('mousePressed', cb2.x + outside.x, cb2.y + outside.y); await mouse('mouseReleased', cb2.x + outside.x, cb2.y + outside.y);
    const st1 = await stats();
    const wx = c0.x + (outside.x - m1.cards[0].x) / k, wy = c0.y + (outside.y - m1.cards[0].y) / k;
    const vwpx = await evaluate('document.querySelector("canvas").getBoundingClientRect().width'), vhpx = await evaluate('document.querySelector("canvas").getBoundingClientRect().height');
    const cx1 = st1.cam.x + vwpx / (2 * st1.scale), cy1 = st1.cam.y + vhpx / (2 * st1.scale);
    check(Math.abs(cx1 - wx) < 3 && Math.abs(cy1 - wy) < 3, 'the click centred the view on the point: ' + JSON.stringify({ cx1, cy1, wx, wy }));
    check(st1.band === st0.band && st1.selected.length === 0, 'the click changed neither the level nor the selection');
    check(st1.drawMs <= 60, 'the click frame within 60 ms: ' + st1.drawMs);
    const m2 = await mini(), r2 = m2.viewport;
    const gx = cb2.x + r2.x + r2.w / 2, gy = cb2.y + r2.y + r2.h / 2;
    await mouse('mousePressed', gx, gy);
    const frames = [];
    for (let i = 1; i <= 6; i++) { await mouse('mouseMoved', gx + i * 5, gy, { button: 'left' }); frames.push((await stats()).drawMs); }
    await mouse('mouseReleased', gx + 30, gy);
    const st2 = await stats();
    check(Math.abs((st2.cam.x - st1.cam.x) - 30 / k) < 3, 'dragging the rectangle 30 px moved the view 30/k world units: ' + (st2.cam.x - st1.cam.x) + ' vs ' + 30 / k);
    check(st2.band === st0.band && st2.selected.length === 0, 'the drag changed neither the level nor the selection');
    check(Math.max(...frames) <= 60, 'drag frames within 60 ms: ' + JSON.stringify(frames));
    report.minimap = { clickFrameMs: st1.drawMs, dragFrameMsMax: Math.max(...frames) };
    await shot('06-big');
    process.stdout.write(JSON.stringify(report, null, 1) + '\n');
  } finally {
    if (socket) socket.close();
    for (const s of servers) s.server.close();
    if (browser) {
      const sig = (s) => { try { useGroup ? process.kill(-browser.pid, s) : browser.kill(s); } catch (_) { /* gone */ } };
      sig('SIGTERM'); await delay(800); sig('SIGKILL');
    }
    for (let i = 0; i < 20; i++) { try { fs.rmSync(root, { recursive: true, force: true }); break; } catch (_) { await delay(150); } }
  }
})().then(() => process.exit(0)).catch((e) => { console.error(e && e.stack || e); process.exit(1); });
