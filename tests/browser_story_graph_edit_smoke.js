'use strict';
// Story graph editing smoke against a REAL Vizzer server (started by tests/test_render_story_graph.py).
// Usage: node tests/browser_story_graph_edit_smoke.js <chrome> <base-url> <python> <project-root> <store-folder>
// Drives headless Chrome over CDP with real mouse and key events; every change is checked on the server's
// own graph. Prints one JSON report (timings included) on stdout. PYTHONPATH must make `vizzer` importable
// (the 409 step runs the real CLI as another writer).
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');

const [chrome, base, python, projectRoot, storeName] = process.argv.slice(2);
if (!chrome || !base || !python || !projectRoot || !storeName) { console.error('usage: <chrome> <base-url> <python> <project-root> <store-folder>'); process.exit(2); }
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (cond, msg) => { if (!cond) throw new Error('ASSERT ' + msg); };
const HOSTILE = '<img src=x onerror="window.__pwned=1">&amp; "q" </script>';

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vizzer-story-edit-')), profile = path.join(root, 'profile');
  fs.mkdirSync(profile);
  const useGroup = process.platform !== 'win32';
  let browser, socket;
  const report = { timings: {} };
  try {
    browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--disable-dev-shm-usage', '--remote-debugging-port=0', '--window-size=1400,900', '--user-data-dir=' + profile, 'about:blank'],
    { stdio: 'ignore', detached: useGroup });
    const waitFor = async (fn, label, timeout = 10000) => { const end = Date.now() + timeout; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await delay(30); } throw new Error('timed out waiting for ' + label); };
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

    // ------------------------------------------------------------ helpers
    const server = async () => (await (await fetch(base + 'api/story-graph')).json()).graph;
    const byTitle = (g, t) => Object.values(g.nodes).find((n) => n.title === t);
    const open = async () => { await send('Page.navigate', { url: base + 'story-graph.html' }); await waitFor(() => evaluate("document.readyState==='complete'"), 'load'); await waitFor(() => evaluate('!!window.storyGraphView && window.storyGraphView.stats().cards>0'), 'view ready'); };
    const edits = "window.storyGraphBoot.timings.filter(t=>t.kind!=='wire-open')";
    const nTimings = () => evaluate(edits + '.length');
    const lastTiming = () => evaluate('JSON.stringify((() => { const l = ' + edits + '; return l[l.length-1]; })())').then(JSON.parse);
    const afterEdit = async (n, label) => { await waitFor(async () => (await nTimings()) > n, label + ' to finish'); const t = await lastTiming(); report.timings[t.kind] = report.timings[t.kind] || []; report.timings[t.kind].push(t); return t; };
    const box = () => evaluate('(()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()');
    const idOf = async (title) => evaluate(`(()=>{const g=window.storyGraphView.getGraph();return Object.values(g.nodes).find(n=>n.title===${JSON.stringify(title)}).id})()`);
    const rectOf = async (id) => { await evaluate(`window.storyGraphView.reveal(${JSON.stringify(id)})`); const r = JSON.parse(await evaluate(`JSON.stringify(window.storyGraphView.cardRect(${JSON.stringify(id)}))`)); const b = await box(); return r && { x: b.x + r.x, y: b.y + r.y, w: r.w, h: r.h }; };
    const titlePoint = async (id) => { const t = JSON.parse(await evaluate(`JSON.stringify(window.storyGraphView.titleRect(${JSON.stringify(id)}))`)); const b = await box(); return { x: b.x + t.x + 20, y: b.y + t.y + t.h / 2 }; };
    const mouse = (type, x, y, extra) => send('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra || {}));
    const click = async (x, y, extra) => { await mouse('mousePressed', x, y, extra); await mouse('mouseReleased', x, y, extra); };
    const drag = async (x0, y0, x1, y1, extra) => {
      await mouse('mousePressed', x0, y0, extra);
      for (let i = 1; i <= 6; i++) await send('Input.dispatchMouseEvent', Object.assign({ type: 'mouseMoved', x: x0 + (x1 - x0) * i / 6, y: y0 + (y1 - y0) * i / 6, button: 'left' }, extra || {}));
      await mouse('mouseReleased', x1, y1, extra);
    };
    const key = async (k, code, vk, text) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, text }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); };
    const ENTER = () => key('Enter', 'Enter', 13, '\r'), ESC = () => key('Escape', 'Escape', 27), F2 = () => key('F2', 'F2', 113);
    const select = async (...ids) => evaluate(`window.storyGraphView.setSelection(${JSON.stringify(ids)})`);
    const setBand = (b) => evaluate(`window.storyGraphView.setBand(${b})`);
    const sel = (id) => `document.getElementById('${id}')`;
    const visible = (id) => evaluate(`(()=>{const e=${sel(id)};return !!e && !e.hidden && e.getBoundingClientRect().width>0})()`);
    const noticeText = () => evaluate("document.getElementById('sg-notice').hidden ? '' : document.getElementById('sg-notice').innerText");
    const beatsOf = (g, parentTitle) => { const p = byTitle(g, parentTitle); return Object.values(g.nodes).filter((n) => n.parent === p.id).sort((a, b) => a.order - b.order).map((n) => n.title); };

    // ------------------------------------------------------------ 0. load, edit token
    await open();
    const csrf = await evaluate("fetch('/api/story-graph').then(r=>r.json()).then(b=>typeof b.csrfToken==='string'&&b.csrfToken.length>8)");
    check(csrf, 'the server hands out an edit token at /api/story-graph');
    await setBand(2);
    let g = await server();
    check(beatsOf(g, 'Arrival').join() === 'Door,Hall,Stairs', 'fixture beats: ' + beatsOf(g, 'Arrival'));

    // ------------------------------------------------------------ 1. rename: double-click, text only, Enter / Escape
    let n = await nTimings(), rev = (await server()).revision;
    const hall = await idOf('Hall');
    let p = await titlePoint(hall);
    await click(p.x, p.y); await mouse('mousePressed', p.x, p.y, { clickCount: 2 }); await mouse('mouseReleased', p.x, p.y, { clickCount: 2 });
    await waitFor(() => visible('sg-rename'), 'rename input after double-click');
    check(await evaluate(`${sel('sg-rename')}.value`) === 'Hall', 'input holds the current title');
    check(await evaluate(`document.activeElement===${sel('sg-rename')}`), 'the input has focus');
    // keys typed in the input never reach document listeners (arrow/Enter/space belong to canvas navigation)
    await evaluate("window.__keys=[];document.addEventListener('keydown',e=>window.__keys.push(e.key));0");
    await evaluate(`${sel('sg-rename')}.value=''`);
    await send('Input.insertText', { text: HOSTILE });
    await key('ArrowRight', 'ArrowRight', 39); await key(' ', 'Space', 32, ' ');
    check((await evaluate('window.__keys.join()')) === '', 'typing in the rename input leaks no keys to the page: ' + await evaluate('window.__keys.join()'));
    await ENTER();
    const t1 = await afterEdit(n, 'rename');
    g = await server();
    check(byTitle(g, HOSTILE) && byTitle(g, HOSTILE).id === hall, 'hostile title stored verbatim, folder unchanged: ' + JSON.stringify(Object.values(g.nodes).map((x) => x.title)));
    check(g.nodes[hall].folder.indexOf('hall') >= 0, 'rename keeps the folder name: ' + g.nodes[hall].folder);
    check(!(await visible('sg-rename')), 'input closed');
    check(await evaluate("document.querySelectorAll('img').length===0 && window.__pwned===undefined"), 'no HTML injected');
    check(await evaluate(`window.storyGraphView.getGraph().nodes['${hall}'].title===${JSON.stringify(HOSTILE)}`), 'the canvas shows the server title');
    report.renameTotalMs = t1.totalMs;

    // Escape cancels; blank and unchanged make no change
    n = await nTimings(); rev = (await server()).revision;
    await select(hall); await F2();
    await waitFor(() => visible('sg-rename'), 'F2 opens the input');
    await evaluate(`${sel('sg-rename')}.value='zzz'`); await ESC();
    check(!(await visible('sg-rename')), 'Escape closes the input');
    await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 again');
    await evaluate(`${sel('sg-rename')}.value='   '`); await ENTER();
    await delay(150);
    check((await nTimings()) === n && (await server()).revision === rev, 'cancel and blank rename change nothing');
    // F2 with nothing selected does nothing; arrows, Enter, space are not taken when no input is focused
    await select(); await F2(); await delay(80);
    check(!(await visible('sg-rename')), 'F2 with no selection does nothing');
    await evaluate('window.__bandBefore=window.storyGraphView.stats().band');
    await evaluate("window.__k2=[];window.__prevented=[];document.addEventListener('keydown',e=>{window.__k2.push(e.key);setTimeout(()=>window.__prevented.push(e.defaultPrevented),0)});document.getElementById('sg-canvas').focus();0");
    for (const [k, c, v, t] of [['ArrowRight', 'ArrowRight', 39], ['ArrowDown', 'ArrowDown', 40], ['Enter', 'Enter', 13, '\r'], [' ', 'Space', 32, ' '], ['Escape', 'Escape', 27]]) await key(k, c, v, t);
    await delay(50);
    check((await evaluate('window.__k2.join("|")')) === 'ArrowRight|ArrowDown|Enter| |Escape', 'reserved keys reach the page: ' + await evaluate('window.__k2.join("|")'));
    await evaluate("window.__band0=1;0");
    await evaluate('window.storyGraphView.setSelection([])'); await setBand(await evaluate('window.__bandBefore'));
    // ------------------------------------------------------------ 1b. keyboard: arrows, Enter, Escape, Space
    {
      const arrival = await idOf('Arrival');
      const selNow = () => evaluate('window.storyGraphView.stats().selected.join()');
      const live = () => evaluate("document.getElementById('sg-live').textContent");
      await setBand(2); await select();
      await evaluate("document.getElementById('sg-canvas').focus();window.__sp=[];document.addEventListener('keydown',e=>{if(e.key===' ')setTimeout(()=>window.__sp.push(e.defaultPrevented),0)});0");
      const camBefore = await evaluate('JSON.stringify(window.storyGraphView.stats().cam)');
      await key('ArrowRight', 'ArrowRight', 39);
      const first = await selNow();
      check(first && !first.includes(','), 'an arrow with nothing selected selects one card: ' + first);
      const mainFirst = await evaluate(`(()=>{const L=window.storyGraphView.getLayout().cards.filter(c=>c.lane===0).sort((a,b)=>a.x-b.x);return L[0].id})()`);
      check(first === mainFirst, 'it is the first main-line card: ' + first + ' vs ' + mainFirst);
      await delay(60);
      check((await live()).length > 0 && (await live()).startsWith(await evaluate(`window.storyGraphView.getGraph().nodes['${first}'].title`)), 'the live region announces the selected node: ' + await live());
      await key('ArrowRight', 'ArrowRight', 39);
      const second = await selNow();
      check(second !== first, 'ArrowRight moves the selection: ' + first + ' -> ' + second);
      await key('ArrowLeft', 'ArrowLeft', 37);
      check((await selNow()) === first, 'ArrowLeft moves back');
      check(await evaluate(`window.storyGraphView.cardRect('${first}').x>=0`), 'the selected card is on screen');
      await select(arrival); await evaluate("document.getElementById('sg-canvas').focus();0");
      await setBand(1); await select(arrival); await evaluate("document.getElementById('sg-canvas').focus();0");
      await key('Enter', 'Enter', 13, '\r');
      check((await evaluate('window.storyGraphView.stats().band')) === 2, 'Enter zooms one band in');
      const kid = await selNow();
      check(await evaluate(`window.storyGraphView.getGraph().nodes['${kid}'].parent==='${arrival}'`), 'and selects a child of the node: ' + kid);
      await key('Escape', 'Escape', 27);
      check((await evaluate('window.storyGraphView.stats().band')) === 1 && (await selNow()) === arrival, 'Escape zooms one band out and selects the parent');
      // Space: never prevents nothing-but-scroll, and a held Space turns a drag into a pan without moving the card
      await setBand(2); await select(); await evaluate("document.getElementById('sg-canvas').focus();0");
      await key(' ', 'Space', 32, ' ');
      await delay(30);
      check((await evaluate('window.__sp.every(Boolean) && window.__sp.length>0')), 'Space is not left to scroll the page');
      const cardId = await idOf('Stairs'); const rc = await rectOf(cardId);
      rev = (await server()).revision;
      const cam1 = JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats().cam)'));
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
      await drag(rc.x + rc.w / 2, rc.y + rc.h / 3, rc.x + rc.w / 2 - 60, rc.y + rc.h / 3 - 20);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await delay(120);
      const cam2 = JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats().cam)'));
      check(cam1.x !== cam2.x || cam1.y !== cam2.y, 'Space held + drag panned: ' + JSON.stringify([cam1, cam2]));
      check((await server()).revision === rev, 'and moved no card');
      // typing into a text control leaves the graph alone
      await select(await idOf('Stairs'));
      await waitFor(() => evaluate("!!document.querySelector('#sg-side textarea.sg-note')"), 'note box');
      const selBefore = await selNow(), camT = await evaluate('JSON.stringify(window.storyGraphView.stats().cam)');
      await evaluate("document.querySelector('#sg-side textarea.sg-note').focus();0");
      for (const [k2, c2, v2, t2] of [['a', 'KeyA', 65, 'a'], [' ', 'Space', 32, ' '], ['ArrowRight', 'ArrowRight', 39], ['Enter', 'Enter', 13, '\r']]) await key(k2, c2, v2, t2);
      check((await selNow()) === selBefore && (await evaluate('JSON.stringify(window.storyGraphView.stats().cam)')) === camT, 'typing space, arrows and Enter into the note box does not move the graph');
      check((await evaluate("document.querySelector('#sg-side textarea.sg-note').value")).startsWith('a '), 'the text went into the note');
      await evaluate("(()=>{const t=document.querySelector('#sg-side textarea.sg-note');t.value='';t.dispatchEvent(new Event('input'));t.blur();0})()");
      await select(); await setBand(await evaluate('window.__bandBefore'));
    }
    // put the title back through the UI (also undo coverage below)
    n = await nTimings();
    await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2'); await evaluate(`${sel('sg-rename')}.value='Hall'`); await ENTER(); await afterEdit(n, 'rename back');

    // ------------------------------------------------------------ 2. drag: reorder, lane, regroup
    const b = await box();
    const door = await idOf('Door'), stairs = await idOf('Stairs'), window_ = await idOf('Window');
    let rs = await rectOf(stairs), rd = await rectOf(door);
    n = await nTimings();
    await drag(rs.x + rs.w / 2, rs.y + rs.h / 3, rd.x + 6, rd.y + rd.h / 3);
    const tDrag = await afterEdit(n, 'reorder drag');
    g = await server();
    check(beatsOf(g, 'Arrival').join() === 'Stairs,Door,Hall', 'dragged Stairs to the front: ' + beatsOf(g, 'Arrival'));
    report.reorder = tDrag;

    // lane: drop Hall below the main line -> lanes.causal only
    const hallRect = await rectOf(hall);
    n = await nTimings();
    await drag(hallRect.x + hallRect.w / 2, hallRect.y + hallRect.h / 3, hallRect.x + hallRect.w / 2, hallRect.y + hallRect.h + 90);
    await afterEdit(n, 'lane drag');
    g = await server();
    check(g.nodes[hall].lanes && g.nodes[hall].lanes.causal === 1 && g.nodes[hall].lanes.audience === undefined, 'lane set for the causal order only: ' + JSON.stringify(g.nodes[hall].lanes));
    check(await evaluate(`window.storyGraphView.cardInfo('${hall}').lane`) === 1, 'the card now draws on lane 1');

    // order toggle: the audience order is untouched by that lane move
    await evaluate("document.getElementById('sg-order').click()");
    check(await evaluate(`window.storyGraphView.cardInfo('${hall}').lane`) === 0, 'in the audience order the card is still on the main line');
    await evaluate("document.getElementById('sg-order').click()");

    // regroup: Door onto the Departure scene frame
    const rw = await rectOf(window_), rdoor = await rectOf(door);
    n = await nTimings();
    await drag(rdoor.x + rdoor.w / 2, rdoor.y + rdoor.h / 3, rw.x + rw.w - 6, rw.y + rw.h / 3);
    await afterEdit(n, 'regroup drag');
    g = await server();
    check(beatsOf(g, 'Departure').join() === 'Window,Door', 'Door moved under Departure: ' + beatsOf(g, 'Departure'));
    // a drop that changes nothing says so and writes nothing
    rev = (await server()).revision;
    const rwin = await rectOf(window_);
    await drag(rwin.x + 10, rwin.y + 10, b.x + b.w - 5, b.y + 5);
    await delay(150);
    check((await server()).revision === rev, 'a drop on empty space writes nothing');

    // ------------------------------------------------------------ 3. wire: chooser, no duplicates, refusal shown
    await setBand(2);
    const a1 = await rectOf(stairs), a2 = await rectOf(hall);
    n = await nTimings();
    await drag(a1.x + a1.w - 4, a1.y + a1.h / 2, a2.x + a2.w / 2, a2.y + a2.h / 2);
    await waitFor(() => visible('sg-chooser'), 'link-kind chooser');
    report.timings['wire-open'] = JSON.parse(await evaluate("JSON.stringify(window.storyGraphBoot.timings.filter(t=>t.kind==='wire-open'))"));
    const kinds = JSON.parse(await evaluate("JSON.stringify([...document.querySelectorAll('#sg-chooser button[data-kind]')].map(b=>[b.dataset.kind,b.disabled]))"));
    check(kinds.length === 4 && kinds.every((k) => !k[1]), 'four kinds offered: ' + JSON.stringify(kinds));
    await evaluate("document.querySelector('#sg-chooser button[data-kind=causal]').click()");
    await afterEdit(n, 'wire');
    g = await server();
    check(g.links.some((l) => l.source === stairs && l.target === hall && l.kind === 'causal'), 'causal link stored: ' + JSON.stringify(g.links));
    // again: causal is now disabled
    const c1 = await rectOf(stairs), c2 = await rectOf(hall);
    rev = (await server()).revision;
    await drag(c1.x + c1.w - 4, c1.y + c1.h / 2, c2.x + c2.w / 2, c2.y + c2.h / 2);
    await waitFor(() => visible('sg-chooser'), 'chooser again');
    check(await evaluate("document.querySelector('#sg-chooser button[data-kind=causal]').disabled"), 'the existing kind is disabled');
    await evaluate("document.getElementById('sg-chooser-cancel').click()");
    check((await server()).revision === rev, 'cancel writes nothing');
    // a cycle is refused by the server: the problems are shown and nothing changes
    const d1 = await rectOf(hall), d2 = await rectOf(stairs);
    n = await nTimings(); rev = (await server()).revision;
    await drag(d1.x + d1.w - 4, d1.y + d1.h / 2, d2.x + d2.w / 2, d2.y + d2.h / 2);
    await waitFor(() => visible('sg-chooser'), 'chooser for the cycle');
    await evaluate("document.querySelector('#sg-chooser button[data-kind=causal]').click()");
    await afterEdit(n, 'refused wire');
    check(/refused/i.test(await noticeText()) && /cycle/i.test(await noticeText()), 'refusal shown with its problem: ' + await noticeText());
    check((await server()).revision === rev, 'the refused wire changed nothing');
    check(await evaluate(`window.storyGraphBoot.revision()===${rev}`), 'the canvas still shows the server revision');

    // ------------------------------------------------------------ 3b. review fixes: inert reorder among linked nodes, rename text kept, busy, repeat
    const settle = async (n0, label) => waitFor(async () => (await nTimings()) > n0, label); // wait without recording a timing row
    {
      // Stairs -> Hall is wired: the links fix their order, so dragging Hall in front of Stairs shows nothing and must write nothing
      await setBand(2);
      const sRect = await rectOf(stairs), hRect = await rectOf(hall);
      rev = (await server()).revision; n = await nTimings();
      await drag(hRect.x + hRect.w / 2, hRect.y + hRect.h / 3, sRect.x + 6, hRect.y + hRect.h / 3);
      await waitFor(async () => /links; rewire/.test(await noticeText()), 'the "set by its links" notice');
      check(/This order is set by its causal links; rewire to change it\./.test(await noticeText()), 'inert reorder says why: ' + await noticeText());
      check((await server()).revision === rev && (await nTimings()) === n, 'inert reorder writes nothing and adds no undo step');
      report.inertReorder = { revision: rev };

      // a drop that changes the lane but not the (link-fixed) order applies the lane and says the order was not changed
      {
        const s2 = await rectOf(stairs), h2 = await rectOf(hall); n = await nTimings();
        await drag(h2.x + h2.w / 2, h2.y + h2.h / 3, s2.x + 6, h2.y + h2.h + 100);
        await settle(n, 'lane move beside an inert reorder');
        await waitFor(async () => /order stays as set by its causal links/.test(await noticeText()), 'the half-refused drag says so');
        check((await server()).nodes[hall].lanes.causal === 2 || (await server()).revision > rev, 'the lane half applied: ' + JSON.stringify((await server()).nodes[hall].lanes));
      }
      rev = (await server()).revision;
      // a refused State change puts the select back to the real state
      await select(hall); await waitFor(() => evaluate("!!document.querySelector('#sg-side .sg-node select')"), 'state select');
      await evaluate("window.__fetch6=window.fetch;window.fetch=(u,o)=>/story-graph\\/apply/.test(String(u))?Promise.reject(new TypeError('lost')):window.__fetch6(u,o);0");
      const stateNow = await evaluate(`window.storyGraphView.getGraph().nodes['${hall}'].state`);
      await evaluate(`(()=>{const e=document.querySelector('#sg-side .sg-node select');e.value=[...e.options].map(o=>o.value).find(v=>v!=='${stateNow}');e.dispatchEvent(new Event('change',{bubbles:true}));0})()`);
      await waitFor(async () => /Lost contact|Reloaded/.test(await noticeText()), 'the failed state change');
      await delay(200);
      await evaluate('window.fetch=window.__fetch6;0');
      check(await evaluate(`document.querySelector('#sg-side .sg-node select').value==='${stateNow}'`), 'the state select shows the real state again after a failed change');
      // Enter in the rename box while another save is in flight keeps the text
      await evaluate("window.__fetch7=window.fetch;window.fetch=(u,o)=>/story-graph\\/apply/.test(String(u))?new Promise(r=>setTimeout(r,500)).then(()=>window.__fetch7(u,o)):window.__fetch7(u,o);0");
      await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 for the busy Enter');
      await evaluate(`${sel('sg-rename')}.value='Typed while saving'`);
      n = await nTimings();
      await evaluate(`(()=>{const e=document.querySelector('#sg-side .sg-node select');e.value=[...e.options].map(o=>o.value).find(v=>v!=='${stateNow}');e.dispatchEvent(new Event('change',{bubbles:true}));0})()`);
      await evaluate(`${sel('sg-rename')}.focus()`); await ENTER();
      check(await visible('sg-rename') && (await evaluate(`${sel('sg-rename')}.value`)) === 'Typed while saving', 'Enter while saving keeps the input open with its text');
      check(/Still saving/.test(await noticeText()), 'and says why: ' + await noticeText());
      await settle(n, 'the slow state save'); await delay(100);
      await evaluate('window.fetch=window.__fetch7;0');
      await evaluate(`${sel('sg-rename')}.focus()`); await ESC();
      // queued /node requests of nodes no longer shown are skipped
      await evaluate("window.__nodeReq=0;window.__fetch8=window.fetch;window.fetch=(u,o)=>{if(/story-graph\\/node\\?/.test(String(u)))window.__nodeReq++;return window.__fetch8(u,o)};0");
      await evaluate("window.storyGraphView.setSelection(Object.keys(window.storyGraphView.getGraph().nodes).slice(0,40))");
      await evaluate("window.storyGraphView.setSelection([Object.keys(window.storyGraphView.getGraph().nodes)[0]])");
      await delay(400);
      check((await evaluate('window.__nodeReq')) <= 12, 'a replaced selection does not fetch every queued node: ' + await evaluate('window.__nodeReq'));
      await evaluate('window.fetch=window.__fetch8;0');
      // Escape closes the help popover even from inside a text box
      await evaluate("document.getElementById('sg-help').click();0");
      check(await visible('sg-help-pop'), 'help opens');
      await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 for the help check');
      await ESC();
      check(!(await visible('sg-help-pop')), 'Escape closes the help popover from a text box');
      await evaluate(`${sel('sg-rename')}.focus()`); await ESC();
      await select();
      rev = (await server()).revision;

      // rename: blur and band change keep typed text; Escape discards it
      await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 for the blur check');
      await evaluate(`${sel('sg-rename')}.value='Typed text'`);
      await evaluate(`${sel('sg-rename')}.blur()`);
      await delay(80);
      check(await visible('sg-rename') && (await evaluate(`${sel('sg-rename')}.value`)) === 'Typed text', 'blur keeps the typed text open');
      check(/Enter to save, Esc to cancel/.test(await noticeText()), 'blur says how to finish: ' + await noticeText());
      await evaluate('window.storyGraphView.setBand(1)'); await delay(80);
      check(await visible('sg-rename') && (await evaluate(`${sel('sg-rename')}.value`)) === 'Typed text', 'a band change keeps the typed text open');
      check((await server()).revision === rev, 'nothing saved on blur');
      await evaluate(`${sel('sg-rename')}.focus()`); await ESC();
      check(!(await visible('sg-rename')), 'Escape discards the typed text');
      await setBand(2);

      // an edit while a save is in flight says so; Cmd/Ctrl+Z held does not repeat
      await evaluate("window.__fetch0=window.fetch;window.fetch=(u,o)=>/story-graph\\/(apply|undo)/.test(String(u))?new Promise(r=>setTimeout(r,400)).then(()=>window.__fetch0(u,o)):window.__fetch0(u,o);0");
      n = await nTimings();
      await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 for the busy check');
      await evaluate(`${sel('sg-rename')}.value='Hall (saving)'`); await ENTER();
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
      check(/Still saving the last change/.test(await noticeText()), 'an undo while saving says so: ' + await noticeText());
      await settle(n, 'the slow save'); await delay(50);
      check((await server()).nodes[hall].title === 'Hall (saving)', 'the save itself went through');
      await evaluate('window.fetch=window.__fetch0;0');
      // held Cmd+Z: only the first keydown undoes
      rev = (await server()).revision; n = await nTimings();
      await select(hall); await evaluate('document.getElementById("sg-canvas").focus();0');
      for (const repeat of [false, true, true, true]) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4, autoRepeat: repeat });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
      await settle(n, 'the held undo'); await delay(250);
      check((await server()).revision === rev + 1, 'held Cmd+Z undoes once: revision ' + rev + ' -> ' + (await server()).revision);
      check((await server()).nodes[hall].title === 'Hall', 'the one undo restored the title');

      // a held Enter commits once and does not leak into the canvas
      await evaluate("window.__k4=[];document.addEventListener('keydown',e=>window.__k4.push(e.key+(e.repeat?'*':'')));0");
      await select(hall); await F2(); await waitFor(() => visible('sg-rename'), 'F2 for the held Enter');
      await evaluate(`${sel('sg-rename')}.value='Hall'`);
      for (const repeat of [false, true, true]) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: repeat });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await delay(120);
      const leaked = await evaluate('window.__k4.filter(k=>k==="Enter*").length');
      check(leaked === 0, 'held Enter leaks no repeat to the page after the commit: ' + await evaluate('window.__k4.join()'));
    }

    // ------------------------------------------------------------ 4. add child, delete with children, tray, undo
    await setBand(1);
    const arrival = await idOf('Arrival'), departure = await idOf('Departure');
    let ra = await rectOf(arrival);
    await click(ra.x + ra.w / 2, ra.y + ra.h / 3);
    check(await evaluate("!document.getElementById('sg-add').disabled"), 'Add child enabled with one card selected');
    n = await nTimings();
    await evaluate("document.getElementById('sg-add').click()");
    await afterEdit(n, 'add child');
    g = await server();
    check(beatsOf(g, 'Arrival').includes('New beat'), 'a beat was added under Arrival: ' + beatsOf(g, 'Arrival'));
    await waitFor(() => visible('sg-rename'), 'the new node opens its title for editing');
    check(await evaluate(`${sel('sg-rename')}.value`) === 'New beat', 'rename input holds the default title');
    await ESC();
    check((await evaluate('window.storyGraphView.stats().bandName')) === 'beat', 'zoomed to the new node level');
    // add a movement when nothing is selected
    await select();
    n = await nTimings();
    await evaluate("document.getElementById('sg-add').click()");
    await afterEdit(n, 'add movement');
    check(!!byTitle(await server(), 'New movement'), 'a movement was added');
    await ESC();

    // delete with children asks first; children go to the tray
    await setBand(1);
    ra = await rectOf(departure);
    await click(ra.x + ra.w / 2, ra.y + ra.h / 3);
    rev = (await server()).revision;
    await evaluate("document.getElementById('sg-delete').click()");
    await waitFor(() => visible('sg-confirm'), 'confirmation');
    check(/Departure/.test(await evaluate("document.getElementById('sg-confirm-text').innerText")) && /2 children/.test(await evaluate("document.getElementById('sg-confirm-text').innerText")), 'confirmation names the node and children: ' + await evaluate("document.getElementById('sg-confirm-text').innerText"));
    await evaluate("document.getElementById('sg-confirm-no').click()");
    check((await server()).revision === rev && byTitle(await server(), 'Departure'), 'cancel keeps the node');
    await evaluate("document.getElementById('sg-delete').click()");
    await waitFor(() => visible('sg-confirm'), 'confirmation again');
    n = await nTimings();
    await evaluate("document.getElementById('sg-confirm-yes').click()");
    await afterEdit(n, 'delete');
    g = await server();
    check(!byTitle(g, 'Departure') && g.unplaced.length === 2, 'Departure deleted, its two beats unplaced: ' + JSON.stringify(g.unplaced));
    await waitFor(() => visible('sg-tray'), 'the unplaced tray');
    check((await evaluate("document.querySelectorAll('#sg-tray-list li').length")) === 2, 'tray lists both');

    // drag one back out of the tray onto the Arrival frame (beat band)
    await setBand(2);
    const trayItem = JSON.parse(await evaluate("JSON.stringify((()=>{const r=document.querySelector('#sg-tray-list li').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})())"));
    const trayId = await evaluate("document.querySelector('#sg-tray-list li').dataset.id");
    const tgt = await rectOf(stairs);
    n = await nTimings();
    await drag(trayItem.x, trayItem.y, tgt.x + tgt.w - 4, tgt.y + tgt.h / 2);
    await afterEdit(n, 'place from tray');
    g = await server();
    check(g.nodes[trayId].parent === arrival && g.unplaced.length === 1, 'tray node placed under Arrival: ' + JSON.stringify(g.nodes[trayId]));

    // undo steps back one revision per click; undoing the placement puts it back in the tray
    n = await nTimings(); rev = (await server()).revision;
    await evaluate("document.getElementById('sg-undo').click()");
    await afterEdit(n, 'undo');
    g = await server();
    check(g.revision === rev + 1 && g.unplaced.length === 2 && g.nodes[trayId].parent === null, 'undo restored the tray state');
    n = await nTimings();
    await evaluate("document.getElementById('sg-undo').click()");
    await afterEdit(n, 'undo delete');
    g = await server();
    check(!!byTitle(g, 'Departure') && g.unplaced.length === 0, 'second undo restored the deleted node with its children');
    check(await evaluate('window.storyGraphBoot.revision()') === g.revision, 'the view shows the server revision after undo');

    // ------------------------------------------------------------ 5. group, choose, reload
    await setBand(2);
    g = await server();
    const kids = beatsOf(g, 'Arrival');
    check(kids.length >= 3, 'beats to group: ' + kids);
    const ids = kids.map((t) => Object.values(g.nodes).find((x) => x.title === t).id);
    const ga = await rectOf(ids[0]), gb = await rectOf(ids[1]);
    await click(ga.x + ga.w / 2, ga.y + ga.h / 3);
    await click(gb.x + gb.w / 2, gb.y + gb.h / 3, { modifiers: 8 });
    check(JSON.stringify((await evaluate('window.storyGraphView.stats().selected')).sort()) === JSON.stringify([ids[0], ids[1]].sort()), 'shift-click extends the selection');
    check(await evaluate("!document.getElementById('sg-group').disabled"), 'Group enabled for two siblings');
    n = await nTimings();
    await evaluate("document.getElementById('sg-group').click()");
    await afterEdit(n, 'group');
    g = await server();
    check(g.alternates.length === 1 && g.alternates[0].members.slice().sort().join() === [ids[0], ids[1]].sort().join(), 'group stored');
    const unchosen = g.alternates[0].members[1];
    await select(unchosen);
    check(await evaluate("!document.getElementById('sg-choose').disabled"), 'Choose enabled on a member');
    n = await nTimings();
    await evaluate("document.getElementById('sg-choose').click()");
    await afterEdit(n, 'choose');
    g = await server();
    check(g.alternates[0].chosen === unchosen, 'chosen stored');
    await open(); await setBand(2);
    const ci = JSON.parse(await evaluate(`JSON.stringify(window.storyGraphView.cardInfo('${unchosen}'))`));
    const other = g.alternates[0].members.find((m) => m !== unchosen);
    const oi = JSON.parse(await evaluate(`JSON.stringify(window.storyGraphView.cardInfo('${other}'))`));
    check(ci.lane === 0 && ci.scale === 2 && ci.w > oi.w && oi.lane === 1, 'after reload the chosen one is on lane 0 and drawn larger: ' + JSON.stringify([ci, oi]));
    // a group of a node and its parent level is not offered
    await select(ids[0], arrival);
    check(await evaluate("document.getElementById('sg-group').disabled"), 'Group disabled for mixed levels');

    // marquee selection
    await select();
    const m0 = await rectOf(ids[2]);
    await drag(b.x + 4, m0.y - 30, m0.x + m0.w + 20, m0.y + m0.h + 30, { modifiers: 8 });
    check((await evaluate('window.storyGraphView.stats().selected.length')) >= 2, 'shift-drag rectangle selects several cards');

    // ------------------------------------------------------------ 5b. sidebar: panels, notes, images, sounds, wiki says, summary
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const folderOf = (id, sub) => path.join(projectRoot, storeName, g.nodes[id].folder, sub);
    g = await server();
    const door5 = Object.values(g.nodes).find((x) => x.title === 'Door').id;
    const wide = Object.values(g.nodes).find((x) => x.title === 'Wide').id;
    // files placed by hand, as the owner would in Finder
    fs.writeFileSync(path.join(folderOf(wide, 'images'), 'prompt.txt'), 'wide shot of a door <img src=x onerror="window.__pwned=1">');
    fs.writeFileSync(path.join(folderOf(wide, 'story'), 'big.md'), 'x'.repeat(300000));
    fs.writeFileSync(path.join(folderOf(wide, 'story'), '<i>odd & name.md'), 'Text with <script>window.__pwned=2</script> inside');
    fs.writeFileSync(path.join(folderOf(wide, 'vo+sounds'), 'line.wav'), Buffer.from('RIFF....WAVEfmt '));
    fs.writeFileSync(path.join(folderOf(wide, 'vo+sounds'), 'mix.bin'), Buffer.alloc(2048));
    await setBand(3);
    const sideOpen = () => evaluate("document.getElementById('sg-side').hidden");
    await select();
    check(await sideOpen(), 'the sidebar is closed with nothing selected');
    await select(wide);
    await waitFor(() => evaluate(`document.querySelectorAll('#sg-side .sg-node[data-id="${wide}"] .sg-panel').length===5`), 'five panels');
    const heads = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('#sg-side .sg-node[data-id="${wide}"] .sg-panel h3')].map(h=>h.textContent))`));
    check(['Story', 'Script', 'Images', 'Voice-over and sounds', 'Notes'].every((t, i) => heads[i].startsWith(t)), 'five headings in order: ' + heads);
    check(await evaluate("document.querySelector('#sg-side .sg-node h2').textContent.startsWith('Wide')"), 'the node title heads the sidebar');
    check(!(await sideOpen()), 'the sidebar opens on selection');
    // text is shown as text; oversize is listed with an open link; weird names are data
    check(await evaluate("document.querySelectorAll('#sg-side [data-folder=story] pre').length===1"), 'one text file shown, the oversize one is not inlined');
    check(await evaluate("/big\\.md/.test(document.querySelector('#sg-side [data-folder=story]').innerText) && /too large/.test(document.querySelector('#sg-side [data-folder=story]').innerText)"), 'oversize file listed by name and size');
    check(await evaluate("[...document.querySelectorAll('#sg-side [data-folder=story] a.sg-open')].every(a=>a.href.includes('/api/story-graph/file?id=')&&a.href.includes('folder=story'))"), 'open links go through /file');
    check(await evaluate("window.__pwned===undefined && !document.querySelector('#sg-side i') && !document.querySelector('#sg-side script')"), 'file text and names never become markup');
    const open1 = await evaluate("fetch(document.querySelector('#sg-side [data-folder=story] a.sg-open').href).then(r=>r.status)");
    check(open1 === 200, 'the open link serves the file: ' + open1);
    // prompt listed as a prompt, not an image
    check(await evaluate("/prompt\\.txt · prompt/.test(document.querySelector('#sg-side [data-folder=images]').innerText) && document.querySelectorAll('#sg-side [data-folder=images] figure').length===0"), 'prompt.txt listed as a prompt');
    // sounds: audio control for the playable file (folder name with +), by name and size for the rest
    const audioSrc = await evaluate("(document.querySelector('#sg-side [data-folder=\"vo+sounds\"] audio')||{}).src||''");
    check(/folder=vo%2Bsounds/.test(audioSrc), 'audio element reads vo+sounds as vo%2Bsounds: ' + audioSrc);
    check((await evaluate("fetch('" + audioSrc + "').then(r=>r.status)")) === 200, 'the audio file is reachable');
    check(await evaluate("document.querySelectorAll('#sg-side [data-folder=\"vo+sounds\"] audio').length===1 && /mix\\.bin/.test(document.querySelector('#sg-side [data-folder=\"vo+sounds\"]').innerText)"), 'the unplayable file has no audio control');
    // review fixes: a redraw keeps focus, caret and the very same <audio> element; a stray file drop does not navigate away
    await evaluate("window.__aud=document.querySelector('#sg-side [data-folder=\"vo+sounds\"] audio');window.__href=location.href;0");
    await evaluate("(()=>{const t=document.querySelector('#sg-side textarea.sg-note');t.focus();t.value='keep me';t.dispatchEvent(new Event('input'));t.setSelectionRange(2,4);window.__ta=t;0})()");
    await evaluate('window.storyGraphBoot.sidebar().update()');
    check(await evaluate("document.activeElement===window.__ta && window.__ta.selectionStart===2 && window.__ta.selectionEnd===4 && window.__ta.value==='keep me'"), 'a sidebar redraw keeps the note box, its focus, caret and text');
    check(await evaluate("document.querySelector('#sg-side [data-folder=\"vo+sounds\"] audio')===window.__aud && window.__aud.isConnected"), 'the <audio> element survives a redraw');
    await evaluate("window.storyGraphBoot.sidebar().refresh('" + wide + "')"); await delay(250);
    check(await evaluate("document.querySelector('#sg-side [data-folder=\"vo+sounds\"] audio')===window.__aud && document.activeElement===window.__ta"), 'and a refresh of the node\'s files');
    check(await evaluate("(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(4)],'stray.png',{type:'image/png'}));const e=new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});document.body.dispatchEvent(e);const o=new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true});document.body.dispatchEvent(o);return e.defaultPrevented&&o.defaultPrevented&&location.href===window.__href})()"), 'a file dropped outside the drop targets is not opened by the browser');
    // a lost save keeps the typed note
    await evaluate("window.__fetch2=window.fetch;window.fetch=(u,o)=>/story-graph\\/apply/.test(String(u))?Promise.reject(new TypeError('network lost')):window.__fetch2(u,o);0");
    await evaluate("[...document.querySelectorAll('#sg-side button')].find(b=>b.textContent==='Add note').click()");
    await waitFor(async () => /Lost contact|Reloaded/.test(await noticeText()), 'the failed note save');
    check(await evaluate("window.__ta.isConnected && window.__ta.value==='keep me'"), 'a failed Add note keeps the typed text');
    await evaluate("window.fetch=window.__fetch2;0");
    await evaluate('window.storyGraphBoot.load()'); // a reload settles whether the lost write happened
    await evaluate("(()=>{window.__ta.value='';window.__ta.dispatchEvent(new Event('input'));window.__ta.blur();0})()");
    // upload through the file input
    fs.writeFileSync(path.join(root, 'one.png'), PNG); fs.writeFileSync(path.join(root, 'two.png'), PNG);
    const doc = await send('DOM.getDocument', { depth: 0 });
    const inp = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#sg-side [data-folder=images] input.sg-pick' });
    await send('DOM.setFileInputFiles', { nodeId: inp.nodeId, files: [path.join(root, 'one.png'), path.join(root, 'two.png')] });
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side [data-folder=images] figure').length===2"), 'two uploaded images in the grid');
    check(fs.existsSync(path.join(folderOf(wide, 'images'), 'one.png')) && fs.existsSync(path.join(folderOf(wide, 'images'), 'two.png')), 'uploads landed in images/');
    // every sidebar picture really loads from the server (a rejected thumbnail request would leave it blank)
    await waitFor(() => evaluate("(()=>{const l=[...document.querySelectorAll('#sg-side [data-folder=images] figure img')];return l.length>=2&&l.every(i=>i.complete&&i.naturalWidth>0)})()"), 'sidebar thumbnails load (naturalWidth > 0)');
    check(await evaluate("[...document.querySelectorAll('#sg-side [data-folder=images] figure img')].every(i=>i.naturalWidth>0)"), 'every sidebar <img> loaded');
    // thumbnail requests held while the panel is refreshed: nothing stays "loading" forever once they are released
    fs.writeFileSync(path.join(root, 'held.png'), PNG);
    await evaluate("window.__gate=null;window.__held=new Promise(r=>{window.__gate=r});window.__fetch5=window.fetch;window.fetch=(u,o)=>/story-graph\\/thumb/.test(String(u))?window.__held.then(()=>window.__fetch5(u,o)):window.__fetch5(u,o);0");
    await send('DOM.setFileInputFiles', { nodeId: (await send('DOM.querySelector', { nodeId: (await send('DOM.getDocument', { depth: 0 })).root.nodeId, selector: '#sg-side [data-folder=images] input.sg-pick' })).nodeId, files: [path.join(root, 'held.png')] });
    await waitFor(() => evaluate("[...document.querySelectorAll('#sg-side [data-folder=images] figure img')].some(i=>i.alt==='held.png')"), 'the held picture is in the grid');
    for (let i = 0; i < 3; i++) { await evaluate('window.storyGraphBoot.sidebar().update()'); await delay(30); }
    await evaluate('window.__gate();window.fetch=window.__fetch5;0');
    await waitFor(() => evaluate("[...document.querySelectorAll('#sg-side [data-folder=images] figure img')].every(i=>i.complete&&i.naturalWidth>0)"), 'every picture loads after the held requests are released');
    // a drop on the panel and a drop on the canvas card both upload
    await evaluate(`(()=>{const b=atob('${PNG.toString('base64')}');const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);
      const dt=new DataTransfer();dt.items.add(new File([u],'dropped.png',{type:'image/png'}));
      document.querySelector('#sg-side [data-folder=images] .sg-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));0})()`);
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side [data-folder=images] figure').length===4"), 'panel drop uploaded');
    const wr = await rectOf(wide);
    await evaluate(`(()=>{const b=atob('${PNG.toString('base64')}');const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);
      const dt=new DataTransfer();dt.items.add(new File([u],'oncard.png',{type:'image/png'}));
      document.getElementById('sg-canvas').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:${wr.x + wr.w / 2},clientY:${wr.y + wr.h / 2},bubbles:true,cancelable:true}));0})()`);
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side [data-folder=images] figure').length===5"), 'card drop uploaded');
    check(fs.existsSync(path.join(folderOf(wide, 'images'), 'oncard.png')), 'the card drop landed in images/');
    // non-image upload is refused and writes nothing
    const before = fs.readdirSync(folderOf(wide, 'images')).length;
    await evaluate(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['not an image'],'evil.png',{type:'image/png'}));
      document.querySelector('#sg-side [data-folder=images] .sg-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));0})()`);
    await waitFor(() => evaluate("/valid PNG|refused|not a valid/i.test(document.getElementById('sg-notice').innerText)"), 'refusal shown');
    check(fs.readdirSync(folderOf(wide, 'images')).length === before, 'a refused upload writes nothing');
    // pick: Select marks it (double size), Unselect clears it
    const thumbPx = (await server(), await evaluate('window.storyGraphView.stats().thumbPx'));
    n = await nTimings();
    await evaluate("[...document.querySelectorAll('#sg-side [data-folder=images] figure')].find(f=>/one\\.png/.test(f.innerText)).querySelector('button').click()");
    const tPick = await afterEdit(n, 'select image');
    check((await server()).nodes[wide].selected.join() === 'one.png', 'select_image stored');
    const sizes = JSON.parse(await evaluate("JSON.stringify([...document.querySelectorAll('#sg-side [data-folder=images] figure')].map(f=>[f.innerText.split('\\n').find(t=>/png/.test(t)),f.classList.contains('selected'),f.querySelector('.sg-frame').offsetWidth]))"));
    const one = sizes.find((x) => /one/.test(x[0])), two = sizes.find((x) => /two/.test(x[0]));
    check(one[1] && one[2] === 2 * thumbPx && two[2] === thumbPx, 'the selected image is drawn at twice the size: ' + JSON.stringify(sizes));
    check(tPick.totalMs <= 60, 'pick within 60 ms: ' + JSON.stringify(tPick));
    n = await nTimings();
    await evaluate("[...document.querySelectorAll('#sg-side [data-folder=images] figure')].find(f=>/one\\.png/.test(f.innerText)).querySelector('button').click()");
    await afterEdit(n, 'unselect image');
    check((await server()).nodes[wide].selected.length === 0, 'unselect_image stored');
    // notes: typing never moves the graph or reaches page shortcuts; Add note writes a timestamped file
    await evaluate("window.__k3=[];document.addEventListener('keydown',e=>window.__k3.push(e.key));document.querySelector('#sg-side textarea.sg-note').focus();0");
    const cam0 = JSON.stringify((JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats())'))).cam);
    await send('Input.insertText', { text: 'Check the door ' });
    await key('ArrowRight', 'ArrowRight', 39); await key(' ', 'Space', 32, ' '); await key('Enter', 'Enter', 13, '\r');
    await send('Input.insertText', { text: 'twice.' });
    check((await evaluate('window.__k3.join()')) === '', 'note typing leaks no keys to the page: ' + await evaluate('window.__k3.join()'));
    check(JSON.stringify((JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats())'))).cam) === cam0, 'the graph did not move while typing a note');
    const typed = await evaluate("document.querySelector('#sg-side textarea.sg-note').value");
    check(typed.startsWith('Check the door ') && typed.includes('twice.') && typed.includes('\n'), 'text, space and Enter went into the note: ' + JSON.stringify(typed));
    n = await nTimings();
    await evaluate("document.querySelector('#sg-side .sg-note-row button').click()");
    const tNote = await afterEdit(n, 'add note');
    const noteFiles = fs.readdirSync(folderOf(wide, 'notes'));
    check(noteFiles.length === 1 && /\.md$/.test(noteFiles[0]), 'a note file appeared in notes/: ' + noteFiles);
    check(fs.readFileSync(path.join(folderOf(wide, 'notes'), noteFiles[0]), 'utf8').includes('Check the door'), 'note content saved');
    await waitFor(() => evaluate("/Check the door/.test(document.querySelector('#sg-side [data-folder=notes]').innerText)"), 'the note shows in the panel');
    check(await evaluate("document.querySelector('#sg-side textarea.sg-note').value===''"), 'the note box is cleared');
    check(tNote.totalMs <= 60, 'add note within 60 ms: ' + JSON.stringify(tNote));
    // summary: edit and pin
    await select(door5);
    await waitFor(() => evaluate(`!!document.querySelector('#sg-side .sg-node[data-id="${door5}"] .sg-summary')`), 'summary block');
    check(await evaluate("/No summary yet/.test(document.querySelector('#sg-side .sg-summary').innerText)"), 'no summary yet');
    await evaluate("[...document.querySelectorAll('#sg-side .sg-summary button')].find(b=>/Edit summary/.test(b.innerText)).click()");
    await evaluate("document.querySelector('#sg-side textarea.sg-summary-edit').focus();0");
    await send('Input.insertText', { text: 'The door opens inward.' });
    await evaluate("[...document.querySelectorAll('#sg-side .sg-summary button')].find(b=>/Pin summary/.test(b.innerText)).click()");
    await waitFor(() => evaluate("/pinned/.test(document.querySelector('#sg-side .sg-summary-head').innerText)"), 'pinned mark');
    const sums = await (await fetch(base + 'api/story-graph')).json();
    check(sums.summaries[door5] && sums.summaries[door5].pinned && sums.summaries[door5].text === 'The door opens inward.', 'summary pinned on the server: ' + JSON.stringify(sums.summaries[door5]));
    check(/Summary pinned/.test(await noticeText()) && !/Saving the summary/.test(await noticeText()), 'the "Saving the summary…" notice is replaced on success: ' + await noticeText());
    // wiki says: Confirm sets the state; the state control sets it too
    check(await evaluate("/Wiki says: owner-established/.test(document.querySelector('#sg-side .sg-wiki').innerText)"), 'Wiki says row shown');
    check(g.nodes[door5].state === 'proposed', 'seeded state is still proposed');
    n = await nTimings();
    await evaluate("document.querySelector('#sg-side .sg-wiki button').click()");
    const tConfirm = await afterEdit(n, 'confirm state');
    check((await server()).nodes[door5].state === 'owner-established', 'Confirm set the state');
    check(await evaluate("!document.querySelector('#sg-side .sg-wiki')"), 'the wiki row is gone once they agree');
    check(tConfirm.totalMs <= 60, 'confirm within 60 ms: ' + JSON.stringify(tConfirm));
    n = await nTimings();
    await evaluate("(()=>{const s=document.querySelector('#sg-side .sg-node select');s.value='historical';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await afterEdit(n, 'state control');
    check((await server()).nodes[door5].state === 'historical', 'the state control set historical');
    // several nodes selected: each node's panels follow in selection order
    await select(wide, door5);
    await waitFor(() => evaluate("document.querySelectorAll('#sg-side .sg-node').length===2 && document.querySelectorAll('#sg-side .sg-panel').length===10"), 'two nodes, ten panels');
    check(await evaluate("[...document.querySelectorAll('#sg-side .sg-node')].map(n=>n.dataset.id).join()") === wide + ',' + door5, 'panels follow selection order');
    // the sidebar never blocks the canvas: a wheel step still zooms
    const zb = await evaluate('window.storyGraphView.stats().zoom');
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: b.x + 300, y: b.y + 200, deltaX: 0, deltaY: 100 });
    await delay(120);
    check((await evaluate('window.storyGraphView.stats().zoom')) !== zb, 'the canvas still zooms with the sidebar open');
    await setBand(2);
    report.sidebarTimings = JSON.parse(await evaluate('JSON.stringify(window.storyGraphBoot.sideTimings)'));
    // what the owner sees at once (the panel, the "Uploading…"/"Saving…" notice) must be within 60 ms; the upload and pin round trips write to disk and are reported, not asserted
    for (const t of report.sidebarTimings.filter((x) => x.kind === 'sidebar-open' || /-feedback$/.test(x.kind))) check(t.totalMs <= 60, 'sidebar feedback within 60 ms: ' + JSON.stringify(t));
    check(report.sidebarTimings.some((t) => t.kind === 'sidebar-open') && report.sidebarTimings.some((t) => t.kind === 'upload-feedback') && report.sidebarTimings.some((t) => t.kind === 'pin-summary-feedback'), 'sidebar timings recorded');

    // ------------------------------------------------------------ 6. another writer: 409 reloads, change not applied
    await select(ids[2]);
    const reqFile = path.join(root, 'req.json');
    fs.writeFileSync(reqFile, JSON.stringify({ ops: [{ op: 'rename_node', id: ids[2], title: 'Renamed by the CLI' }] }));
    const cli = spawnSync(python, ['-m', 'vizzer', 'story', 'apply', '--root', projectRoot, '--file', reqFile], { encoding: 'utf8' });
    check(cli.status === 0, 'CLI apply: ' + cli.stdout + cli.stderr);
    const staleRev = await evaluate('window.storyGraphBoot.revision()');
    check(staleRev < (await server()).revision, 'the page is now behind the server');
    n = await nTimings();
    await F2(); await waitFor(() => visible('sg-rename'), 'rename on a stale page');
    await evaluate(`${sel('sg-rename')}.value='My stale edit'`); await ENTER();
    await afterEdit(n, 'conflict');
    check(/changed elsewhere; reloaded/i.test(await noticeText()), 'conflict notice: ' + await noticeText());
    g = await server();
    check(g.nodes[ids[2]].title === 'Renamed by the CLI', 'the stale edit was not applied');
    check(await evaluate('window.storyGraphBoot.revision()') === g.revision, 'the view reloaded to the server revision');
    check(await evaluate(`window.storyGraphView.getGraph().nodes['${ids[2]}'].title`) === 'Renamed by the CLI', 'the canvas shows the other writer\'s title');
    check(await visible('sg-rename') && (await evaluate(`${sel('sg-rename')}.value`)) === 'My stale edit', 'a 409 reopens the input with the typed text');
    await evaluate(`${sel('sg-rename')}.focus()`); await ESC();

    // 6b. a lost response (the write committed, the answer never came): the next 409 says it may be the owner's own change
    {
      await evaluate("window.__fetch1=window.fetch;window.fetch=(u,o)=>/story-graph\\/apply/.test(String(u))?window.__fetch1(u,o).then(()=>{throw new TypeError('network lost')}):window.__fetch1(u,o);0");
      n = await nTimings(); await select(ids[2]); await F2(); await waitFor(() => visible('sg-rename'), 'rename for the lost response');
      await evaluate(`${sel('sg-rename')}.value='Lost response A'`); await ENTER(); await settle(n, 'the lost response');
      await evaluate('window.fetch=window.__fetch1;0');
      check((await server()).nodes[ids[2]].title === 'Lost response A', 'the write did commit');
      await waitFor(async () => /Reloaded from the server/.test(await noticeText()), 'the reload after a lost response');
      check(!/not applied/.test(await noticeText()), 'a lost response never claims "not applied": ' + await noticeText());
      check(await evaluate(`window.storyGraphView.getGraph().nodes['${ids[2]}'].title`) === 'Lost response A', 'the page reloaded and shows the committed title');
    }

    // ------------------------------------------------------------ 6c. add a card from its edge: hover, +, click, one undo
    {
      await setBand(2); await select();
      const edgeId = await evaluate(`(()=>{const v=window.storyGraphView,g=v.getGraph(),alt=new Set((g.alternates||[]).flatMap(a=>a.members));const cs=v.getLayout().cards.filter(c=>c.lane===0&&!alt.has(c.id)&&g.nodes[c.id].level==='beat');return cs.length>2?cs[Math.floor(cs.length/2)].id:null})()`);
      check(edgeId, 'a main-line beat card to hover');
      const shape = (gr) => JSON.stringify({ nodes: gr.nodes, links: gr.links, alternates: gr.alternates });
      const moveTo = (x, y) => mouse('mouseMoved', x, y, { button: 'none' });
      const hoverNow = () => evaluate('JSON.stringify(window.storyGraphView.stats().hover)').then(JSON.parse);
      const geom = async (side) => { // client coordinates of a point just inside the edge, and of the + beyond it
        const r = await rectOf(edgeId), c = JSON.parse(await evaluate(`JSON.stringify(StoryGraphCanvas.plusCenter(window.storyGraphView.cardRect(${JSON.stringify(edgeId)}), ${JSON.stringify(side)}))`)), bx = await box();
        const edge = { right: [r.x + r.w - 3, r.y + r.h / 2], left: [r.x + 3, r.y + r.h / 2], top: [r.x + r.w / 2, r.y + 3], bottom: [r.x + r.w / 2, r.y + r.h - 3] }[side];
        const out = { right: [r.x + r.w + 6, r.y + r.h / 2], left: [r.x - 6, r.y + r.h / 2], top: [r.x + r.w / 2, r.y - 6], bottom: [r.x + r.w / 2, r.y + r.h + 6] }[side];
        return { edge: { x: edge[0], y: edge[1] }, out: { x: out[0], y: out[1] }, plus: { x: bx.x + c.x, y: bx.y + c.y } };
      };
      // hover: the + appears at the edge, is painted, goes when the pointer leaves
      let pt = await geom('right');
      await moveTo(pt.edge.x - 40, pt.edge.y);
      check((await hoverNow()) === null, 'nothing hovered inside the card, away from its edges');
      await moveTo(pt.edge.x, pt.edge.y);
      check(JSON.stringify(await hoverNow()) === JSON.stringify({ id: edgeId, side: 'right' }), 'the right edge is hovered: ' + JSON.stringify(await hoverNow()));
      const painted = await evaluate(`(()=>{const c=document.querySelector('canvas'),x=c.getContext('2d'),b=c.getBoundingClientRect(),px=${pt.plus.x}-b.left,py=${pt.plus.y}-b.top;const d=x.getImageData(px-6,py-6,12,12).data;const bg=[d[0],d[1],d[2]];let n=0;for(let i=0;i<d.length;i+=4)if(d[i]!==bg[0]||d[i+1]!==bg[1]||d[i+2]!==bg[2])n++;return n})()`);
      check(painted > 10, 'the + is painted on the canvas: ' + painted + ' differing pixels');
      await moveTo(pt.plus.x, pt.plus.y);
      check((await hoverNow()) && (await hoverNow()).side === 'right', 'the edge stays hovered while the pointer reaches the +');
      await moveTo(b.x + 5, b.y - 20);
      await waitFor(async () => (await hoverNow()) === null, 'the + goes when the pointer leaves');
      const hoverMs = JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats().hoverMs)'));
      check(hoverMs.length >= 1 && Math.max(...hoverMs) <= 60, 'showing the + within 60 ms: ' + JSON.stringify(hoverMs));
      report.edgeHoverMs = hoverMs;
      // each side adds one card at the hovered card's level and parent, in the right place; one undo removes it
      const before = await server();
      for (const side of ['right', 'left', 'bottom', 'top']) {
        pt = await geom(side);
        // right and bottom start from just OUTSIDE the border, left and top from just inside it
        const start = side === 'right' || side === 'bottom' ? pt.out : pt.edge;
        await moveTo(start.x - 60, start.y - 60); await moveTo(start.x, start.y);
        check(JSON.stringify(await hoverNow()) === JSON.stringify({ id: edgeId, side }), side + ': hover from ' + (start === pt.out ? 'outside' : 'inside') + ' the border: ' + JSON.stringify(await hoverNow()));
        await moveTo(pt.plus.x, pt.plus.y);
        check((await hoverNow()) && (await hoverNow()).side === side, side + ' + is hovered');
        n = await nTimings(); rev = (await server()).revision;
        await click(pt.plus.x, pt.plus.y);
        const t = await afterEdit(n, 'edge add ' + side);
        check(t.kind === 'edge-add' && t.ok, side + ': the change was accepted: ' + JSON.stringify(t));
        g = await server();
        const fresh = Object.values(g.nodes).filter((x) => !before.nodes[x.id]);
        check(fresh.length === 1 && fresh[0].level === before.nodes[edgeId].level && fresh[0].parent === before.nodes[edgeId].parent, side + ': one card, same level and parent: ' + JSON.stringify(fresh));
        const sibs = Object.values(g.nodes).filter((x) => x.parent === fresh[0].parent && x.level === fresh[0].level).sort((x, y) => x.order - y.order).map((x) => x.id);
        const at = sibs.indexOf(fresh[0].id), hov = sibs.indexOf(edgeId);
        if (side === 'right') check(at === hov + 1, 'right: directly after the hovered card');
        if (side === 'left' || side === 'top') check(at === hov - 1, side + ': directly before the hovered card');
        if (side === 'bottom') check(at === hov + 1 && fresh[0].lanes.causal === 1, 'bottom: after it, in the lane below: ' + JSON.stringify(fresh[0].lanes));
        if (side === 'top') check(fresh[0].lanes.causal === 0 && g.nodes[edgeId].lanes.causal === 1, 'top on the main line swaps the lanes: ' + JSON.stringify([fresh[0].lanes, g.nodes[edgeId].lanes]));
        check(await evaluate(`window.storyGraphView.stats().selected.join()===${JSON.stringify(fresh[0].id)}`), side + ': the new card is selected');
        await waitFor(() => visible('sg-rename'), side + ': its title opens for editing');
        check(await evaluate(`${sel('sg-rename')}.value`) === 'New beat', 'the title box holds the new title');
        await ESC();
        n = await nTimings();
        await evaluate("document.getElementById('sg-undo').click()");
        await waitFor(async () => (await nTimings()) > n, side + ' undo');
        check(shape(await server()) === shape(before), side + ': one undo restores the graph exactly');
        await evaluate('window.storyGraphView.setSelection([])');
      }
      // a refused change shows the store's message and adds nothing
      await evaluate("window.__f2=window.fetch;window.fetch=(u,o)=>/story-graph\\/apply/.test(String(u))?Promise.resolve(new Response(JSON.stringify({error:'refused',problems:['edge test problem']}),{status:400})):window.__f2(u,o);0");
      pt = await geom('right'); rev = (await server()).revision; n = await nTimings();
      await moveTo(pt.edge.x, pt.edge.y); await moveTo(pt.plus.x, pt.plus.y); await click(pt.plus.x, pt.plus.y);
      await waitFor(async () => (await nTimings()) > n, 'the refused edge add to finish');
      await evaluate('window.fetch=window.__f2;0');
      check(/refused/.test(await noticeText()) && /edge test problem/.test(await noticeText()), 'the store\'s message is shown: ' + await noticeText());
      check((await server()).revision === rev && shape(await server()) === shape(before), 'a refused edge add changes nothing');
      await moveTo(b.x + 5, b.y - 20);
    }

    // ------------------------------------------------------------ 7. every interaction <= 60 ms
    const worst = {};
    for (const [kind, list] of Object.entries(report.timings)) worst[kind] = { n: list.length, localMax: Math.max(...list.map((t) => t.localMs)), totalMax: Math.max(...list.map((t) => t.totalMs)) };
    report.worst = worst;
    for (const kind of ['drag', 'wire', 'rename', 'group', 'edge-add']) {
      check(worst[kind], 'timings recorded for ' + kind);
      check(worst[kind].localMax <= 60, kind + ' local handling exceeds 60 ms: ' + JSON.stringify(worst[kind]));
      check(worst[kind].totalMax <= 60, kind + ' round trip exceeds 60 ms: ' + JSON.stringify(worst[kind]));
    }
    check(report.timings['wire-open'].length >= 1 && report.timings['wire-open'].every((t) => t.totalMs <= 60), 'the link chooser opens within 60 ms: ' + JSON.stringify(report.timings['wire-open']));

    // ------------------------------------------------------------ 8. 1200-shot graph: drag frames, drop computation, selection
    await evaluate(`(()=>{
      const nodes={};let k=0;const add=(id,level,parent,order)=>{nodes[id]={id,level,parent,order,title:id,state:['proposed','open'][k++%2],wiki_state:null,folder:id,lanes:{},selected:[],origins:[]};};
      for(let m=0;m<10;m++){add('M'+m,'movement',null,m);for(let s=0;s<4;s++){const S='M'+m+'S'+s;add(S,'scene','M'+m,s);for(let b=0;b<5;b++){const B=S+'B'+b;add(B,'beat',S,b);for(let h=0;h<6;h++)add(B+'H'+h,'shot',B,h);}}}
      window.__big={graph:{schema:1,revision:1,nodes,links:[],alternates:[],unplaced:[]},summaries:{},changed:{},thumb_px:64};
      window.storyGraphView.setData(window.__big);window.storyGraphView.setBand(3);0})()`);
    const ids3 = JSON.parse(await evaluate("JSON.stringify(window.storyGraphView.getLayout().cards.length)"));
    check(ids3 >= 1200, 'synthetic graph has 1200 shot cards: ' + ids3);
    const first = await evaluate("window.storyGraphView.stats().firstCardId");
    const fr = await rectOf(first);
    const frames = [];
    await mouse('mousePressed', fr.x + fr.w / 2, fr.y + fr.h / 3);
    for (let i = 1; i <= 20; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fr.x + fr.w / 2 + i * 9, y: fr.y + fr.h / 3 + i * 4, button: 'left' });
      frames.push(await evaluate('window.storyGraphView.stats().drawMs'));
    }
    const dropMs = await evaluate(`(()=>{const v=window.storyGraphView,L=v.getLayout(),t=performance.now();for(let i=0;i<100;i++)StoryGraphEdit.dropOps(window.__big.graph,L,{id:'${first}',x:200+i*7,y:30,order:'causal'});return (performance.now()-t)/100})()`);
    await mouse('mouseReleased', b.x + 5, b.y - 20); // released over the toolbar: changes nothing
    await delay(100);
    check(/changes nothing/.test(await noticeText()), 'the big-graph drag really was a card drag that ended in a no-op drop: ' + await noticeText());
    report.bigGraph = { cards: ids3, dragFrameMs: { max: +Math.max(...frames).toFixed(2), median: +frames.slice().sort((x, y) => x - y)[10].toFixed(2) }, dropOpsMs: +dropMs.toFixed(3) };
    check(Math.max(...frames) <= 60, 'drag frames within 60 ms on 1200 shots: ' + JSON.stringify(report.bigGraph));
    check(dropMs <= 60, 'dropOps within 60 ms');
    // held arrows on the big graph: each synthetic key press (select + reveal + redraw) within 60 ms
    await evaluate("window.storyGraphView.setSelection([]);document.getElementById('sg-canvas').focus();0");
    const keyMs = await evaluate(`(()=>{const c=document.getElementById('sg-canvas'),out=[];for(let i=0;i<40;i++){const t=performance.now();c.dispatchEvent(new KeyboardEvent('keydown',{key:i<30?'ArrowRight':'ArrowDown',bubbles:true,cancelable:true,repeat:i>0}));out.push(performance.now()-t)}return out})()`);
    report.bigGraph.keyStepMs = { max: +Math.max(...keyMs).toFixed(2), median: +keyMs.slice().sort((x, y) => x - y)[20].toFixed(2) };
    check(Math.max(...keyMs) <= 60, 'arrow steps within 60 ms on 1200 shots: ' + JSON.stringify(report.bigGraph.keyStepMs));

    // hovering a card edge on the 1200-shot graph: the + within 60 ms
    await evaluate("window.storyGraphView.setSelection([]);0");
    {
      const fr2 = await rectOf(first);
      await mouse('mouseMoved', fr2.x + fr2.w - 3, fr2.y + fr2.h / 2, { button: 'none' });
      await waitFor(() => evaluate('!!window.storyGraphView.stats().hover'), 'the + on the big graph');
      const hm = JSON.parse(await evaluate('JSON.stringify(window.storyGraphView.stats().hoverMs)'));
      report.bigGraph.edgeHoverMs = hm[hm.length - 1];
      check(hm.length && hm[hm.length - 1] <= 60, 'the + within 60 ms on 1200 shots: ' + JSON.stringify(hm.slice(-3)));
    }

    process.stdout.write(JSON.stringify(report, null, 1) + '\n');
  } finally {
    if (socket) socket.close();
    if (browser) {
      const sig = (s) => { try { useGroup ? process.kill(-browser.pid, s) : browser.kill(s); } catch (_) { /* gone */ } };
      sig('SIGTERM'); await delay(800); sig('SIGKILL');
    }
    for (let i = 0; i < 20; i++) { try { fs.rmSync(root, { recursive: true, force: true }); break; } catch (_) { await delay(150); } }
  }
})().then(() => process.exit(0)).catch((e) => { console.error(e && e.stack || e); process.exit(1); });
