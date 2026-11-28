'use strict';
// Story graph sidebar. The selected node's five folders as panels (story, script, images, vo+sounds, notes), with
// its summary, state, "wiki says" and "original changed" above them. Everything is built with textContent and
// properties, never markup from data. The first half is pure (Node-testable); `create` is the DOM half.
//
// Browser global `StoryGraphSidebar`; in Node it is `module.exports`.
(function (root) {
  var FOLDERS = ['story', 'script', 'images', 'vo+sounds', 'notes'];
  var TITLES = { story: 'Story', script: 'Script', images: 'Images', 'vo+sounds': 'Voice-over and sounds', notes: 'Notes' };
  var STATES = ['owner-established', 'proposed', 'historical', 'open'];

  // ---------------------------------------------------------------- URLs (every part encoded, including the + of vo+sounds)
  var enc = encodeURIComponent;
  function nodeUrl(api, id) { return api + '/node?id=' + enc(id); }
  function fileUrl(api, id, folder, name) { return api + '/file?id=' + enc(id) + '&folder=' + enc(folder) + '&name=' + enc(name); }
  function thumbUrl(api, id, name) { return api + '/thumb?id=' + enc(id) + '&name=' + enc(name); }
  function uploadUrl(api, id, name) { return api + '/upload?id=' + enc(id) + '&name=' + enc(name); }

  // ---------------------------------------------------------------- panels
  function item(entry, kind) {
    var out = { kind: kind, name: String(entry.name), size: typeof entry.size === 'number' ? entry.size : 0 };
    if (typeof entry.mtime === 'number') out.mtime = entry.mtime;
    return out;
  }
  function panelItem(folder, entry, node, thumbPx) {
    if (!entry || typeof entry.name !== 'string') return null;
    var kind = entry.kind;
    if (kind === 'text' && entry.too_large) return item(entry, 'too_large'); // never carries text
    if (folder === 'images') {
      if (kind === 'image') {
        var selected = ((node && node.selected) || []).indexOf(entry.name) >= 0, it = item(entry, 'image');
        it.selected = selected; it.px = selected ? 2 * thumbPx : thumbPx;
        return it;
      }
      if (kind === 'text' && typeof entry.text === 'string') { var p = item(entry, 'prompt'); p.text = entry.text; return p; }
      return item(entry, 'other');
    }
    if (folder === 'vo+sounds') return item(entry, kind === 'audio' ? 'audio' : 'other');
    if (kind === 'text' && typeof entry.text === 'string') { var t = item(entry, 'text'); t.text = entry.text; return t; }
    return item(entry, 'other');
  }
  // Always five panels in the fixed order, each present even when empty.
  function panelsFor(detail, node, summary, thumbPx) {
    var folders = (detail && detail.folders) || {};
    void summary;
    return FOLDERS.map(function (folder) {
      var list = Array.isArray(folders[folder]) ? folders[folder] : [];
      var items = [];
      list.forEach(function (e) { var it = panelItem(folder, e, node, thumbPx > 0 ? thumbPx : 64); if (it) items.push(it); });
      return { folder: folder, title: TITLES[folder], items: items };
    });
  }

  function wikiSays(node) {
    if (!node || node.wiki_state == null || STATES.indexOf(node.wiki_state) < 0 || node.wiki_state === node.state) return null;
    return { text: 'Wiki says: ' + node.wiki_state, state: node.wiki_state };
  }
  function summaryView(s) {
    if (!s || typeof s.text !== 'string') return { text: '', marks: [], pinned: false };
    var marks = [];
    if (s.stale) marks.push('stale');
    if (s.pinned) marks.push('pinned');
    if (s.kind === 'rollup') marks.push('roll-up');
    return { text: s.text, marks: marks, pinned: !!s.pinned };
  }
  function changedFor(changed, id) {
    return Array.isArray(changed) ? changed.filter(function (c) { return c && c.node === id; }) : [];
  }
  function stateOps(node, state) {
    if (!node || STATES.indexOf(state) < 0 || node.state === state) return [];
    return [{ op: 'set_state', id: node.id, state: state }];
  }
  function pickOps(node, name) {
    var on = ((node && node.selected) || []).indexOf(name) >= 0;
    return [{ op: on ? 'unselect_image' : 'select_image', id: node.id, name: name }];
  }
  function noteOps(node, text) {
    return typeof text === 'string' && text.trim() ? [{ op: 'add_note', id: node.id, text: text }] : [];
  }

  // ---------------------------------------------------------------- owner questions about nodes
  var LINK = 'story-graph:';
  // The node a Vizzer owner question concerns: its evidence holds "story-graph:<node id>".
  function questionNode(q) {
    var ev = q && Array.isArray(q.evidence) ? q.evidence : [];
    for (var i = 0; i < ev.length; i++) if (typeof ev[i] === 'string' && ev[i].indexOf(LINK) === 0 && ev[i].length > LINK.length) return ev[i].slice(LINK.length);
    return null;
  }
  // Where a question's mark is drawn: the node's own card, or, when the node hangs below an unplaced root
  // (no card, no tray entry of its own), that root's tray entry. {id, tray} or null when the node is gone.
  function questionTarget(graph, q) {
    var id = questionNode(q), nodes = graph && graph.nodes;
    if (!id || !nodes || !nodes[id]) return null;
    var unplaced = (graph.unplaced || []), a = id, seen = {};
    while (a != null && nodes[a] && !seen[a]) {
      seen[a] = true;
      if (unplaced.indexOf(a) >= 0) return { id: a, tray: true };
      a = nodes[a].parent;
    }
    return { id: id, tray: false };
  }
  // {target id: [questions]} and which targets are tray entries, from the questions the server lists as open.
  function questionMap(graph, questions) {
    var out = { by: {}, tray: {} };
    (Array.isArray(questions) ? questions : []).forEach(function (q) {
      var t = questionTarget(graph, q);
      if (!t) return;
      (out.by[t.id] = out.by[t.id] || []).push(q);
      if (t.tray) out.tray[t.id] = true;
    });
    return out;
  }
  function answerBody(q, optionId, revision) {
    return { expectedRevision: revision, expectedFingerprint: q.fingerprint, answer: { kind: 'option', optionId: optionId } };
  }
  function answerUrl(q) { return '/api/questions/' + enc(q.id) + '/answer'; }
  // One sentence for what the server says happened to the node after an answer.
  function placementNote(placement) {
    if (!placement) return '';
    if (placement.status === 'placed') return placement.summary || 'Placed.';
    if (placement.status === 'left-unplaced') return 'Left unplaced; the question is closed.';
    if (placement.status === 'failed') return placement.error || 'The placement failed.';
    return placement.message || '';
  }

  // What the note box holds after a send: the owner's later typing is kept; only an unchanged draft is cleared, and only on success.
  function draftAfterSend(current, sent, ok) { return ok && current === sent ? '' : current; }
  // One line for a finished batch of uploads: how many went in, to which node, and which were refused and why.
  function uploadSummary(title, results) {
    var good = results.filter(function (r) { return r.ok; }), bad = results.filter(function (r) { return !r.ok; });
    if (!bad.length) return good.length === 1 ? 'Added ' + good[0].name + ' to the images of "' + title + '".' : 'Added ' + good.length + ' images to "' + title + '".';
    return good.length + ' of ' + results.length + ' added to "' + title + '"; refused: ' + bad.map(function (r) { return r.name + ' — ' + r.error; }).join('; ');
  }

  // Least-recently-used map that hands every dropped value (evicted, replaced, cleared) to onDrop, so the
  // owner can revoke object URLs it created.
  function boundedCache(max, onDrop) {
    var map = {}, keys = [];
    function touch(k) { var i = keys.indexOf(k); if (i >= 0) keys.splice(i, 1); keys.push(k); }
    return {
      get: function (k) { if (!Object.prototype.hasOwnProperty.call(map, k)) return undefined; touch(k); return map[k]; },
      set: function (k, v) {
        if (Object.prototype.hasOwnProperty.call(map, k)) onDrop(k, map[k]);
        map[k] = v; touch(k);
        while (keys.length > max) { var old = keys.shift(); onDrop(old, map[old]); delete map[old]; }
      },
      clear: function () { keys.forEach(function (k) { onDrop(k, map[k]); }); map = {}; keys = []; },
      size: function () { return keys.length; },
    };
  }

  // ---------------------------------------------------------------- DOM half
  function fmtSize(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

  // host: {api, el, getGraph, getSummaries, getChanged, thumbPx, canEdit, apply(kind, ops, ev), post(path, body), upload(url, file),
  //        say(text, opts), reload(), record(kind, t0), getQuestions(id), canAnswer(), answerQuestion(question, optionId, ev)}
  function create(host) {
    var rootEl = host.el, ids = [], details = {}, drafts = {}, seq = 0, thumbs = boundedCache(200, function (k, url) { try { URL.revokeObjectURL(url); } catch (_) { /* gone already */ } }), thumbQueue = [], thumbBusy = 0, editing = {}, scheduled = false, afterAttach = [], jobs = [], activeFetches = 0, queuedFetch = {};
    var doc = rootEl.ownerDocument;

    var MAX_FETCHES = 4;
    function schedule() { // many answers arriving together redraw once per frame
      if (scheduled) return; scheduled = true;
      var run = function () { scheduled = false; render(); }, win = doc.defaultView;
      if (win && win.requestAnimationFrame) win.requestAnimationFrame(run); else setTimeout(run, 0);
    }
    function pending(b, p) { // the clicked button shows it is waiting for the answer
      b.disabled = true; b.setAttribute('aria-busy', 'true'); b.classList.add('sg-pending');
      var done = function () { if (!b.isConnected) return; b.disabled = !host.canEdit(); b.removeAttribute('aria-busy'); b.classList.remove('sg-pending'); };
      p.then(done, done); return p;
    }
    function currentNode(id) { var g = host.getGraph(); return g && g.nodes[id]; }

    function el(tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function button(label, fn, title) {
      var b = el('button', null, label); b.type = 'button';
      if (title) b.title = title;
      b.addEventListener('click', fn);
      return b;
    }
    // Arrow keys, Enter, Escape and space belong to the canvas when nothing here has focus; inside the sidebar they stay here.
    rootEl.addEventListener('keydown', function (ev) { ev.stopPropagation(); });
    rootEl.addEventListener('keyup', function (ev) { ev.stopPropagation(); });

    // ---- thumbnails: fetch (the route answers 202 while it makes one), at most 4 at a time, poll for up to 2 minutes
    // thumbQueue holds {start, img}: a job whose picture has left the page is dropped, never one still on it.
    function pumpThumbs() {
      while (thumbBusy < 4 && thumbQueue.length) {
        var job = thumbQueue.shift();
        if (!job.img.isConnected) { job.img._sgChain = false; continue; }
        thumbBusy += 1; job.start();
      }
    }
    function loadThumb(img, id, name, label, mtime) {
      var key = id + '\u0000' + name + '\u0000' + (mtime || 0);
      var have = thumbs.get(key);
      if (have) { img.src = have; img._sgDone = true; return; }
      img._sgChain = true;
      var tries = 0, start = function () {
        var finished = false, fin = function () { if (!finished) { finished = true; thumbBusy -= 1; pumpThumbs(); } };
        fetch(thumbUrl(host.api, id, name) + (mtime ? '&v=' + encodeURIComponent(mtime) : '')).then(function (res) {
          if (res.status === 202) {
            fin(); tries += 1;
            if (tries < 60) setTimeout(function () { if (img.isConnected) { thumbQueue.push({ start: start, img: img }); pumpThumbs(); } else img._sgChain = false; }, Math.min(8000, 400 * tries)); // a detached picture stops its own polling
            else { label.textContent = 'thumbnail unavailable'; img._sgChain = false; img._sgDone = true; }
            return null;
          }
          if (!res.ok) { label.textContent = 'no preview'; img._sgChain = false; img._sgDone = true; fin(); return null; }
          return res.blob().then(function (b) { var u = URL.createObjectURL(b); thumbs.set(key, u); img.src = u; img._sgChain = false; img._sgDone = true; fin(); });
        }).catch(function () { fin(); label.textContent = 'no preview'; img._sgChain = false; img._sgDone = true; });
      };
      thumbQueue.push({ start: start, img: img }); pumpThumbs();
    }

    // ---- one panel
    function textItem(id, folder, it) {
      var box = el('div', 'sg-file');
      var head = el('div', 'sg-file-head');
      head.appendChild(el('span', 'sg-file-name', it.name));
      var open = el('a', 'sg-open', 'Open file'); open.href = fileUrl(host.api, id, folder, it.name); open.target = '_blank'; open.rel = 'noopener';
      head.appendChild(open);
      box.appendChild(head);
      if (it.kind === 'text') box.appendChild(el('pre', 'sg-text', it.text));
      else box.appendChild(el('div', 'sg-meta', fmtSize(it.size) + (it.kind === 'too_large' ? ' · too large to show here' : ' · cannot be shown here')));
      return box;
    }
    function uploadFiles(id, files) {
      var list = Array.prototype.slice.call(files || []), results = [], node = currentNode(id), title = (node && node.title) || id;
      if (!list.length) return Promise.resolve();
      if (!host.canEdit()) { host.say('Read-only: the server did not provide an edit token, so nothing can be added.', { error: true }); return Promise.resolve(); }
      return list.reduce(function (chain, file) {
        return chain.then(function () {
          var t0 = performance.now();
          host.say('Uploading ' + file.name + ' to "' + title + '" (' + (results.length + 1) + ' of ' + list.length + ')…');
          host.record('upload-feedback', t0);
          return host.upload(uploadUrl(host.api, id, file.name), file).then(function (r) {
            host.record('upload', t0);
            if (r.status === 200) results.push({ name: file.name, ok: true });
            else results.push({ name: file.name, ok: false, error: (r.body && r.body.error) || ('refused (HTTP ' + r.status + ')') });
          }).catch(function (err) { results.push({ name: file.name, ok: false, error: 'failed: ' + (err && err.message ? err.message : err) }); });
        });
      }, Promise.resolve()).then(function () {
        host.say(uploadSummary(title, results), { error: results.some(function (r) { return !r.ok; }) });
        return fetchDetail(id);
      });
    }
    function imagesPanel(id, node, panel, section) {
      var can = host.canEdit();
      var drop = el('div', 'sg-drop', can ? 'Drop images here, or ' : 'Read-only: the server did not provide an edit token, so images cannot be added. ');
      drop.dataset.k = 'drop'; drop.dataset.sig = id + '|' + can + '|' + (node.title || '');
      var pick = el('input'); pick.disabled = !can; pick.type = 'file'; pick.accept = 'image/png,image/jpeg,image/webp'; pick.multiple = true; pick.className = 'sg-pick';
      pick.setAttribute('aria-label', 'Add images to ' + (node.title || id));
      pick.addEventListener('change', function () { uploadFiles(id, pick.files); pick.value = ''; });
      drop.appendChild(pick);
      // the whole Images panel takes the drop, not only the box
      ['dragenter', 'dragover'].forEach(function (n) { section.addEventListener(n, function (ev) { ev.preventDefault(); if (host.canEdit()) section.classList.add('over'); }); });
      section.addEventListener('dragleave', function (ev) { if (!ev.relatedTarget || !section.contains(ev.relatedTarget)) section.classList.remove('over'); });
      section.addEventListener('drop', function (ev) { ev.preventDefault(); ev.stopPropagation(); section.classList.remove('over'); uploadFiles(id, ev.dataTransfer && ev.dataTransfer.files); });
      section.appendChild(drop);
      var grid = el('div', 'sg-grid'); grid.dataset.k = 'grid'; grid.dataset.container = '1';
      var prompts = el('div', 'sg-prompts'), others = el('div', 'sg-others');
      panel.items.forEach(function (it) {
        if (it.kind === 'image') {
          var fig = el('figure', 'sg-thumb' + (it.selected ? ' selected' : ''));
          fig.dataset.k = 'i:' + it.name; fig.dataset.sig = [it.name, it.selected, it.mtime || 0, host.canEdit(), it.px].join('|');
          var frame = el('div', 'sg-frame'); frame.style.width = it.px + 'px'; frame.style.height = it.px + 'px';
          var img = el('img'); img.alt = it.name; img.width = it.px; img.height = it.px;
          var note = el('span', 'sg-frame-note', 'loading');
          frame.appendChild(img); frame.appendChild(note); fig.appendChild(frame);
          img.addEventListener('load', function () { note.textContent = ''; });
          img.dataset.sgId = id; img.dataset.sgName = it.name; img.dataset.sgMtime = it.mtime || 0;
          afterAttach.push(function () { if (img.isConnected) loadThumb(img, id, it.name, note, it.mtime); });
          var cap = el('figcaption', null, it.name + (it.selected ? ' · selected' : ' · candidate')); cap.title = it.name;
          fig.appendChild(cap);
          var b = button(it.selected ? 'Unselect' : 'Select', function (ev) {
            pending(b, host.apply(it.selected ? 'unselect-image' : 'select-image', pickOps(currentNode(id) || node, it.name), ev));
          }, it.selected ? 'Stop using this image as the node\'s picture' : 'Use this image as the node\'s picture');
          b.disabled = !host.canEdit();
          fig.appendChild(b);
          grid.appendChild(fig);
        } else if (it.kind === 'prompt') {
          var pbox = el('div', 'sg-file');
          var head = el('div', 'sg-file-head');
          head.appendChild(el('span', 'sg-file-name', it.name + ' · prompt'));
          head.appendChild(button('Copy', function () {
            if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(it.text).then(function () { host.say('Prompt copied.'); }, function () { host.say('Copy was refused by the browser.', { error: true }); });
            else host.say('Copy is not available in this browser.', { error: true });
          }));
          pbox.appendChild(head); pbox.appendChild(el('pre', 'sg-text', it.text));
          prompts.appendChild(pbox);
        } else others.appendChild(textItem(id, 'images', it));
      });
      if (grid.childNodes.length) section.appendChild(grid);
      if (prompts.childNodes.length) section.appendChild(prompts);
      if (others.childNodes.length) section.appendChild(others);
    }
    function soundsPanel(id, panel, section) {
      panel.items.forEach(function (it) {
        if (it.kind !== 'audio') { section.appendChild(textItem(id, 'vo+sounds', it)); return; }
        var box = el('div', 'sg-file'); box.dataset.k = 'a:' + it.name; box.dataset.sig = [it.name, it.size, it.mtime || 0].join('|');
        box.appendChild(el('div', 'sg-file-name', it.name + ' · ' + fmtSize(it.size)));
        var a = el('audio'); a.controls = true; a.preload = 'none'; a.src = fileUrl(host.api, id, 'vo+sounds', it.name);
        box.appendChild(a); section.appendChild(box);
      });
    }
    function notesPanel(id, node, panel, section) {
      panel.items.forEach(function (it) { section.appendChild(textItem(id, 'notes', it)); });
      var area = el('textarea', 'sg-note'); area.rows = 3; area.placeholder = 'Type a note';
      area.setAttribute('aria-label', 'New note for ' + (node.title || id));
      area.value = drafts[id] || '';
      area.addEventListener('input', function () { drafts[id] = area.value; });
      var add = button('Add note', function (ev) {
        var sent = area.value, ops = noteOps(currentNode(id) || node, sent);
        if (!ops.length) return;
        pending(add, host.apply('note', ops, ev)).then(function (ok) {
          drafts[id] = draftAfterSend(drafts[id] == null ? '' : drafts[id], sent, ok); // typing during the save survives
          if (area.value === sent && ok) area.value = '';
          if (ok) fetchDetail(id);
        });
      });
      add.disabled = !host.canEdit();
      var row = el('div', 'sg-note-row'); row.appendChild(area); row.appendChild(add);
      row.dataset.k = 'note'; row.dataset.sig = id + '|' + host.canEdit() + '|' + (node.title || '');
      section.appendChild(row);
    }

    // ---- open owner questions about a node (or, for an unplaced root, about what hangs below it)
    function questionBlock(q, open) {
      var can = !!(host.canEdit() && host.canAnswer && host.canAnswer());
      var box = el(open === null ? 'div' : 'details', 'sg-question');
      box.dataset.k = 'q:' + q.id; box.dataset.sig = [q.fingerprint, can, open].join('|');
      var head = open === null ? el('p', 'sg-question-prompt', q.prompt) : el('summary', 'sg-question-prompt', q.prompt);
      if (open) box.open = true;
      box.appendChild(head);
      var rec = (q.recommendation || {}).optionId;
      (q.options || []).forEach(function (o) {
        var row = el('div', 'sg-option' + (o.id === rec ? ' sg-recommended' : ''));
        var text = el('div', 'sg-option-text');
        text.appendChild(el('strong', null, o.label)); if (o.id === rec) text.appendChild(el('span', 'sg-mark', 'recommended'));
        text.appendChild(el('div', 'sg-meta', o.tradeoff));
        row.appendChild(text);
        var b = button('Answer', function (ev) { pending(b, host.answerQuestion(q, o.id, ev)); },
          'Answer "' + o.label + '"');
        b.className = 'sg-answer'; b.dataset.option = o.id; b.disabled = !can;
        b.setAttribute('aria-label', 'Answer: ' + o.label);
        row.appendChild(b); box.appendChild(row);
      });
      if (q.recommendation && q.recommendation.rationale) box.appendChild(el('p', 'sg-meta', 'Recommended because: ' + q.recommendation.rationale));
      if (q.falsifier) box.appendChild(el('p', 'sg-meta', 'Wrong if: ' + q.falsifier));
      return box;
    }
    function questionSection(id) {
      var list = (host.getQuestions && host.getQuestions(id)) || [];
      if (!list.length) return null;
      var sec = el('section', 'sg-questions'); sec.dataset.k = 'questions'; sec.dataset.container = '1';
      sec.setAttribute('aria-label', 'Open questions');
      sec.appendChild(el('h3', null, 'Open question' + (list.length === 1 ? '' : 's') + ' (' + list.length + ')'));
      list.forEach(function (q, i) { sec.appendChild(questionBlock(q, list.length === 1 ? null : i === 0)); });
      return sec;
    }

    // ---- one node
    function summaryBlock(id, node) {
      var view = summaryView((host.getSummaries() || {})[id]);
      var box = el('div', 'sg-summary');
      var head = el('div', 'sg-summary-head'); head.appendChild(el('strong', null, 'Summary'));
      view.marks.forEach(function (m) { head.appendChild(el('span', 'sg-mark sg-mark-' + m.replace(/[^a-z]/g, ''), m)); });
      box.appendChild(head);
      if (editing[id]) {
        box.dataset.k = 'summary'; box.dataset.sig = 'edit|' + id; // the open editor is kept as is across redraws
        var area = el('textarea', 'sg-summary-edit'); area.rows = 4; area.value = editing[id].text; area.maxLength = 320;
        area.setAttribute('aria-label', 'Summary of ' + (node.title || id));
        area.addEventListener('input', function () { editing[id].text = area.value; });
        box.appendChild(area);
        var row = el('div', 'sg-row');
        var pin = button('Pin summary', function () {
          var text = area.value.trim(); if (!text) return;
          var t0 = performance.now();
          host.say('Saving the summary…');
          host.record('pin-summary-feedback', t0);
          pending(pin, host.post('/pin-summary', { id: id, summary: text })).then(function (r) {
            host.record('pin-summary', t0);
            if (r.status === 200) {
              host.setSummary(id, { text: text, stale: false, pinned: !r.body || r.body.pinned !== false }); // what the server said, no guessed kind
              host.say('Summary pinned.');
              delete editing[id]; host.refreshCanvas(); render();
            } else host.say((r.body && r.body.error) || ('The summary was refused (HTTP ' + r.status + ').'), { error: true });
          }).catch(function (err) { host.say('Could not save the summary: ' + (err && err.message ? err.message : err), { error: true }); });
        }, 'Keep this text as the summary; it is never regenerated or marked stale');
        row.appendChild(pin);
        row.appendChild(button('Cancel', function () { delete editing[id]; render(); }));
        box.appendChild(row);
      } else {
        box.appendChild(el('p', 'sg-summary-text', view.text || 'No summary yet.'));
        var edit = button('Edit summary', function () { editing[id] = { text: view.text }; render(); });
        edit.disabled = !host.canEdit();
        box.appendChild(edit);
      }
      return box;
    }
    function nodeSection(id) {
      var graph = host.getGraph(), node = graph && graph.nodes[id];
      if (!node) return null;
      var sec = el('section', 'sg-node'); sec.dataset.id = id; sec.dataset.k = id; sec.dataset.container = '1';
      var h = el('h2', null, node.title || id); h.appendChild(el('small', null, ' ' + node.level));
      sec.appendChild(h);
      var qs = questionSection(id); if (qs) sec.appendChild(qs);
      if (host.isShown && !host.isShown(id)) {
        var nrow = el('div', 'sg-row sg-hidden-here', 'Not shown at the ' + host.bandName() + ' level ');
        nrow.appendChild(button('Show', function () { host.showNode(id); }, 'Change the level so this node is drawn, and scroll to it'));
        sec.appendChild(nrow);
      }
      var srow = el('div', 'sg-row'); srow.dataset.k = 'state'; srow.dataset.sig = [id, node.state, host.canEdit(), node.title || ''].join('|');
      var label = el('label', null, 'State '); var sel = el('select');
      sel.setAttribute('aria-label', 'State of ' + (node.title || id));
      STATES.forEach(function (s) { var o = el('option', null, s); o.value = s; if (s === node.state) o.selected = true; sel.appendChild(o); });
      sel.disabled = !host.canEdit();
      sel.addEventListener('change', function (ev) {
        sel.disabled = true;
        host.apply('state', stateOps(currentNode(id) || node, sel.value), ev).then(function (ok) {
          sel.disabled = !host.canEdit();
          if (!ok) { var now = currentNode(id); if (now) sel.value = now.state; } // a refused change shows the real state again
          render();
        });
      });
      label.appendChild(sel); srow.appendChild(label); sec.appendChild(srow);
      var wiki = wikiSays(node);
      if (wiki) {
        var wrow = el('div', 'sg-row sg-wiki'); wrow.appendChild(el('span', null, wiki.text));
        var confirm = button('Confirm', function (ev) { pending(confirm, host.apply('confirm-state', stateOps(currentNode(id) || node, wiki.state), ev)); }, 'Set this node\'s state to what the wiki says');
        confirm.disabled = !host.canEdit();
        wrow.appendChild(confirm); sec.appendChild(wrow);
      }
      changedFor(host.getChanged(), id).forEach(function (c) {
        var crow = el('div', 'sg-row sg-changed'); crow.appendChild(el('span', null, 'Original changed: ' + c.file));
        var pull = button('Pull in', function () {
          var t0 = performance.now();
          host.say('Pulling in the original…');
          host.record('pull-original-feedback', t0);
          pending(pull, host.post('/pull-original', { id: id, file: c.file })).then(function (r) {
            host.record('pull-original', t0);
            if (r.status !== 200) { host.say((r.body && r.body.error) || ('Could not pull in the original (HTTP ' + r.status + ').'), { error: true }); return; }
            if (r.body && r.body.unchanged) host.say('The original has not changed since it was copied; nothing was pulled in.');
            else host.say('Pulled in ' + (r.body && r.body.file ? r.body.file : c.file) + '; the old copy was kept.');
            fetchDetail(id); host.reload();
          }).catch(function (err) { host.say('Could not pull in the original: ' + (err && err.message ? err.message : err), { error: true }); });
        }, 'Copy the current original in beside the old copy');
        pull.disabled = !host.canEdit();
        crow.appendChild(pull); sec.appendChild(crow);
      });
      sec.appendChild(summaryBlock(id, node));
      var d = details[id];
      if (!d || d.state === 'loading') { sec.appendChild(el('p', 'sg-meta', 'Loading the node\'s files…')); return sec; }
      if (d.state === 'error') { sec.appendChild(el('p', 'sg-meta sg-error', d.error)); return sec; }
      panelsFor(d.data, node, null, host.thumbPx()).forEach(function (panel) {
        var s = el('section', 'sg-panel'); s.dataset.folder = panel.folder; s.dataset.k = panel.folder; s.dataset.container = '1';
        s.appendChild(el('h3', null, panel.title + (panel.items.length ? ' (' + panel.items.length + ')' : '')));
        if (panel.folder === 'images') imagesPanel(id, node, panel, s);
        else if (panel.folder === 'vo+sounds') soundsPanel(id, panel, s);
        else if (panel.folder === 'notes') notesPanel(id, node, panel, s);
        else panel.items.forEach(function (it) { s.appendChild(textItem(id, panel.folder, it)); });
        if (!panel.items.length && panel.folder !== 'images' && panel.folder !== 'notes') s.appendChild(el('p', 'sg-meta', 'Nothing here yet.'));
        sec.appendChild(s);
      });
      return sec;
    }

    // Redraw by patching: containers (a node, a panel) stay; a keyed child whose signature is unchanged stays untouched (so a
    // focused note box, an open editor, a playing <audio> or a loaded picture survive); everything else is replaced.
    function patchChildren(oldP, newP) {
      var olds = {}, out = [];
      Array.prototype.forEach.call(oldP.children, function (o) { if (o.dataset && o.dataset.k) olds[o.dataset.k] = o; });
      Array.prototype.slice.call(newP.children).forEach(function (n) {
        var k = n.dataset.k, o = k && olds[k];
        if (o && o.tagName === n.tagName) {
          if (n.dataset.container) { o.className = n.className; patchChildren(o, n); out.push(o); return; }
          if (n.dataset.sig && o.dataset.sig === n.dataset.sig) { out.push(o); return; }
        }
        out.push(n);
      });
      Array.prototype.slice.call(oldP.children).forEach(function (o) { if (out.indexOf(o) < 0) oldP.removeChild(o); });
      out.forEach(function (n, i) { if (oldP.children[i] !== n) oldP.insertBefore(n, oldP.children[i] || null); });
    }
    function render() {
      afterAttach = [];
      var fresh = doc.createElement('div');
      ids.forEach(function (id) { var s = nodeSection(id); if (s) fresh.appendChild(s); });
      patchChildren(rootEl, fresh);
      rootEl.hidden = !rootEl.children.length;
      thumbQueue = thumbQueue.filter(function (j) { return j.img.isConnected; }); // jobs for pictures that left the page
      var todo = afterAttach; afterAttach = [];
      todo.forEach(function (f) { f(); });
      // a kept figure whose picture neither loaded nor has a request pending (or waiting) is asked for again
      Array.prototype.forEach.call(rootEl.querySelectorAll('figure img'), function (img) {
        if (img._sgDone || img._sgChain || !img.dataset.sgName) return;
        loadThumb(img, img.dataset.sgId, img.dataset.sgName, img.parentNode.querySelector('.sg-frame-note') || { textContent: '' }, +img.dataset.sgMtime || 0);
      });
    }
    function pumpFetch() {
      while (activeFetches < MAX_FETCHES && jobs.length) { var j = jobs.shift(); activeFetches += 1; j(); }
    }
    function fetchDetail(id) {
      if (queuedFetch[id]) return queuedFetch[id].p; // already waiting for a slot: share it
      var mine = seq;
      details[id] = details[id] && details[id].data ? Object.assign({}, details[id], { state: 'ready' }) : { state: 'loading' };
      var slot = {}; queuedFetch[id] = slot;
      slot.p = new Promise(function (resolve) {
        jobs.push(function () {
          delete queuedFetch[id];
          if (ids.indexOf(id) < 0) { activeFetches -= 1; resolve(); pumpFetch(); return; } // no longer shown: not worth a request
          fetch(nodeUrl(host.api, id), { headers: { accept: 'application/json' } }).then(function (res) {
            return res.json().then(function (body) { return { res: res, body: body }; });
          }).then(function (r) {
            details[id] = r.res.ok ? { state: 'ready', data: r.body } : { state: 'error', error: (r.body && r.body.error) || ('The node could not be read (HTTP ' + r.res.status + ').') };
          }).catch(function (err) {
            details[id] = { state: 'error', error: 'Could not read the node: ' + (err && err.message ? err.message : err) };
          }).then(function () { activeFetches -= 1; pumpFetch(); if (mine === seq || ids.indexOf(id) >= 0) schedule(); resolve(); });
        });
        pumpFetch();
      });
      return slot.p;
    }

    return {
      // Called when the selection changes: draws at once from what it has, then fills in each node's files.
      show: function (selection) {
        var t0 = performance.now();
        seq += 1; ids = selection.slice();
        render();
        host.record('sidebar-open', t0);
        ids.forEach(function (id) { fetchDetail(id); });
      },
      // Called after the graph or summaries changed: redraw from the files already read.
      update: function () { if (ids.length) render(); },
      refresh: function (id) { return fetchDetail(id); },
      uploadFiles: uploadFiles,
      ids: function () { return ids.slice(); },
    };
  }

  var api = { FOLDERS: FOLDERS, STATES: STATES, panelsFor: panelsFor, wikiSays: wikiSays, summaryView: summaryView,
    changedFor: changedFor, stateOps: stateOps, pickOps: pickOps, noteOps: noteOps, draftAfterSend: draftAfterSend, uploadSummary: uploadSummary, nodeUrl: nodeUrl, fileUrl: fileUrl,
    thumbUrl: thumbUrl, uploadUrl: uploadUrl, boundedCache: boundedCache, questionNode: questionNode, questionTarget: questionTarget,
    questionMap: questionMap, answerBody: answerBody, answerUrl: answerUrl, placementNote: placementNote, create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoryGraphSidebar = api;
})(typeof self !== 'undefined' ? self : this);
