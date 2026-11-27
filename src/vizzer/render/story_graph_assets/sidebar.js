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

  // ---------------------------------------------------------------- DOM half
  function fmtSize(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

  // host: {api, el, getGraph, getSummaries, getChanged, thumbPx, canEdit, apply(kind, ops, ev), post(path, body), upload(url, file),
  //        say(text, opts), reload(), record(kind, t0)}
  function create(host) {
    var rootEl = host.el, ids = [], details = {}, drafts = {}, seq = 0, thumbs = {}, thumbQueue = [], thumbBusy = 0, editing = {};
    var doc = rootEl.ownerDocument;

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
    function pumpThumbs() {
      while (thumbBusy < 4 && thumbQueue.length) { var job = thumbQueue.shift(); thumbBusy += 1; job(); }
    }
    function loadThumb(img, id, name, label) {
      var key = id + '\u0000' + name;
      if (thumbs[key]) { img.src = thumbs[key]; return; }
      var tries = 0, start = function () {
        var finished = false, fin = function () { if (!finished) { finished = true; thumbBusy -= 1; pumpThumbs(); } };
        fetch(thumbUrl(host.api, id, name)).then(function (res) {
          if (res.status === 202) {
            fin(); tries += 1;
            if (tries < 60) setTimeout(function () { thumbQueue.push(start); pumpThumbs(); }, Math.min(8000, 400 * tries));
            else label.textContent = 'thumbnail unavailable';
            return null;
          }
          if (!res.ok) { label.textContent = 'no preview'; fin(); return null; }
          return res.blob().then(function (b) { thumbs[key] = URL.createObjectURL(b); img.src = thumbs[key]; fin(); });
        }).catch(function () { fin(); label.textContent = 'no preview'; });
      };
      thumbQueue.push(start); pumpThumbs();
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
      var list = Array.prototype.slice.call(files || []);
      if (!list.length) return Promise.resolve();
      return list.reduce(function (chain, file) {
        return chain.then(function () {
          var t0 = performance.now();
          host.say('Uploading ' + file.name + '…');
          host.record('upload-feedback', t0);
          return host.upload(uploadUrl(host.api, id, file.name), file).then(function (r) {
            host.record('upload', t0);
            if (r.status === 200) host.say('Added ' + file.name + ' to the images.');
            else host.say((r.body && r.body.error) || ('The upload was refused (HTTP ' + r.status + ').'), { error: true });
          }).catch(function (err) { host.say('The upload failed: ' + (err && err.message ? err.message : err), { error: true }); });
        });
      }, Promise.resolve()).then(function () { return fetchDetail(id); });
    }
    function imagesPanel(id, node, panel, section) {
      var drop = el('div', 'sg-drop', 'Drop images here, or ');
      var pick = el('input'); pick.type = 'file'; pick.accept = 'image/png,image/jpeg,image/webp'; pick.multiple = true; pick.className = 'sg-pick';
      pick.setAttribute('aria-label', 'Add images to ' + (node.title || id));
      pick.addEventListener('change', function () { uploadFiles(id, pick.files); pick.value = ''; });
      drop.appendChild(pick);
      ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.add('over'); }); });
      drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
      drop.addEventListener('drop', function (ev) { ev.preventDefault(); drop.classList.remove('over'); uploadFiles(id, ev.dataTransfer && ev.dataTransfer.files); });
      section.appendChild(drop);
      var grid = el('div', 'sg-grid');
      var prompts = el('div', 'sg-prompts'), others = el('div', 'sg-others');
      panel.items.forEach(function (it) {
        if (it.kind === 'image') {
          var fig = el('figure', 'sg-thumb' + (it.selected ? ' selected' : ''));
          var frame = el('div', 'sg-frame'); frame.style.width = it.px + 'px'; frame.style.height = it.px + 'px';
          var img = el('img'); img.alt = it.name; img.width = it.px; img.height = it.px;
          var note = el('span', 'sg-frame-note', 'loading');
          frame.appendChild(img); frame.appendChild(note); fig.appendChild(frame);
          img.addEventListener('load', function () { note.textContent = ''; });
          loadThumb(img, id, it.name, note);
          var cap = el('figcaption', null, it.name + (it.selected ? ' · selected' : ' · candidate')); cap.title = it.name;
          fig.appendChild(cap);
          var b = button(it.selected ? 'Unselect' : 'Select', function (ev) {
            host.apply(it.selected ? 'unselect-image' : 'select-image', pickOps(node, it.name), ev);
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
        var box = el('div', 'sg-file');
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
        var ops = noteOps(node, area.value);
        if (!ops.length) return;
        host.apply('note', ops, ev).then(function (ok) { if (ok) { drafts[id] = ''; fetchDetail(id); } });
      });
      add.disabled = !host.canEdit();
      var row = el('div', 'sg-note-row'); row.appendChild(area); row.appendChild(add);
      section.appendChild(row);
    }

    // ---- one node
    function summaryBlock(id, node) {
      var view = summaryView((host.getSummaries() || {})[id]);
      var box = el('div', 'sg-summary');
      var head = el('div', 'sg-summary-head'); head.appendChild(el('strong', null, 'Summary'));
      view.marks.forEach(function (m) { head.appendChild(el('span', 'sg-mark sg-mark-' + m.replace(/[^a-z]/g, ''), m)); });
      box.appendChild(head);
      if (editing[id]) {
        var area = el('textarea', 'sg-summary-edit'); area.rows = 4; area.value = editing[id].text; area.maxLength = 320;
        area.setAttribute('aria-label', 'Summary of ' + (node.title || id));
        area.addEventListener('input', function () { editing[id].text = area.value; });
        box.appendChild(area);
        var row = el('div', 'sg-row');
        row.appendChild(button('Pin summary', function () {
          var text = area.value.trim(); if (!text) return;
          var t0 = performance.now();
          host.say('Saving the summary…');
          host.record('pin-summary-feedback', t0);
          host.post('/pin-summary', { id: id, summary: text }).then(function (r) {
            host.record('pin-summary', t0);
            if (r.status === 200) {
              var s = host.getSummaries(); s[id] = { text: text, stale: false, pinned: true, kind: (s[id] && s[id].kind) || 'text' };
              delete editing[id]; host.refreshCanvas(); render();
            } else host.say((r.body && r.body.error) || ('The summary was refused (HTTP ' + r.status + ').'), { error: true });
          }).catch(function (err) { host.say('Could not save the summary: ' + (err && err.message ? err.message : err), { error: true }); });
        }, 'Keep this text as the summary; it is never regenerated or marked stale'));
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
      var sec = el('section', 'sg-node'); sec.dataset.id = id;
      var h = el('h2', null, node.title || id); h.appendChild(el('small', null, ' ' + node.level));
      sec.appendChild(h);
      var srow = el('div', 'sg-row');
      var label = el('label', null, 'State '); var sel = el('select');
      sel.setAttribute('aria-label', 'State of ' + (node.title || id));
      STATES.forEach(function (s) { var o = el('option', null, s); o.value = s; if (s === node.state) o.selected = true; sel.appendChild(o); });
      sel.disabled = !host.canEdit();
      sel.addEventListener('change', function (ev) { host.apply('state', stateOps(node, sel.value), ev).then(function () { render(); }); });
      label.appendChild(sel); srow.appendChild(label); sec.appendChild(srow);
      var wiki = wikiSays(node);
      if (wiki) {
        var wrow = el('div', 'sg-row sg-wiki'); wrow.appendChild(el('span', null, wiki.text));
        var confirm = button('Confirm', function (ev) { host.apply('confirm-state', stateOps(node, wiki.state), ev); }, 'Set this node\'s state to what the wiki says');
        confirm.disabled = !host.canEdit();
        wrow.appendChild(confirm); sec.appendChild(wrow);
      }
      changedFor(host.getChanged(), id).forEach(function (c) {
        var crow = el('div', 'sg-row sg-changed'); crow.appendChild(el('span', null, 'Original changed: ' + c.file));
        var pull = button('Pull in', function () {
          var t0 = performance.now();
          host.say('Pulling in the original…');
          host.record('pull-original-feedback', t0);
          host.post('/pull-original', { id: id, file: c.file }).then(function (r) {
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
        var s = el('section', 'sg-panel'); s.dataset.folder = panel.folder;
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

    function render() {
      thumbQueue.length = 0;
      var keep = doc.activeElement && rootEl.contains(doc.activeElement) ? doc.activeElement : null;
      void keep;
      rootEl.textContent = '';
      ids.forEach(function (id) { var s = nodeSection(id); if (s) rootEl.appendChild(s); });
      rootEl.hidden = !rootEl.childNodes.length;
    }
    function fetchDetail(id) {
      var mine = seq;
      details[id] = details[id] && details[id].data ? Object.assign({}, details[id], { state: 'ready' }) : { state: 'loading' };
      return fetch(nodeUrl(host.api, id), { headers: { accept: 'application/json' } }).then(function (res) {
        return res.json().then(function (body) { return { res: res, body: body }; });
      }).then(function (r) {
        details[id] = r.res.ok ? { state: 'ready', data: r.body } : { state: 'error', error: (r.body && r.body.error) || ('The node could not be read (HTTP ' + r.res.status + ').') };
      }).catch(function (err) {
        details[id] = { state: 'error', error: 'Could not read the node: ' + (err && err.message ? err.message : err) };
      }).then(function () { if (mine === seq || ids.indexOf(id) >= 0) render(); });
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
    changedFor: changedFor, stateOps: stateOps, pickOps: pickOps, noteOps: noteOps, nodeUrl: nodeUrl, fileUrl: fileUrl,
    thumbUrl: thumbUrl, uploadUrl: uploadUrl, create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoryGraphSidebar = api;
})(typeof self !== 'undefined' ? self : this);
