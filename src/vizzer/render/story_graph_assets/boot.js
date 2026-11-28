'use strict';
// Story graph boot: reads the page bootstrap JSON, fetches /api/story-graph and hands it to the canvas, and
// wires every edit. An edit is never applied locally: the ops go to POST /api/story-graph/apply with the
// revision the view is showing, and the canvas shows only what the server answers. 409 reloads, 400 lists
// the problems. An error response (or an unreadable body) replaces the canvas with its message.
(function () {
  var boot = JSON.parse(document.getElementById('story-graph-boot').textContent);
  var api = boot.api || '/api/story-graph';
  var E = window.StoryGraphEdit;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('sg-canvas'), message = $('sg-message'), bandLabel = $('sg-band'), notice = $('sg-notice');
  var tray = $('sg-tray'), trayList = $('sg-tray-list'), chooser = $('sg-chooser'), confirmBox = $('sg-confirm'), renameInput = $('sg-rename');
  var btn = { order: $('sg-order'), add: $('sg-add'), del: $('sg-delete'), group: $('sg-group'), choose: $('sg-choose'), undo: $('sg-undo') };
  $('sg-title').textContent = boot.title || 'Story graph';

  var keyMove = false, sideRaf = 0, sideIds = null;
  var QUESTIONS = '/api/questions', SB = window.StoryGraphSidebar, QUESTION_POLL_MS = 30000;
  var qState = { list: [], revision: 0, token: null, map: { by: {}, tray: {} } }, qBusy = false;
  var sidebar = null, lastPayload = null, busy = false, token = null, noToken = false, selection = [], order = 'causal', timings = [], sideTimings = [], lostResponse = false, swallowEnter = false;

  function show(text, isError) {
    message.textContent = text;
    message.className = isError ? 'error' : '';
    message.hidden = false;
    canvas.hidden = true;
  }
  function showCanvas() { message.hidden = true; canvas.hidden = false; }
  function cap(name) { return name.charAt(0).toUpperCase() + name.slice(1) + ' level'; }

  var view = window.StoryGraphCanvas.create(canvas, {
    api: api,
    onBand: function (name) { bandLabel.textContent = cap(name); closeRename(false); },
    onSelect: function (ids) {
      selection = ids; updateTools();
      if (keyMove) { announce(ids); sideSoon(ids); return; } // a held arrow redraws the panels once per frame, not per key
      if (sidebar) sidebar.show(ids);
    },
  });
  window.storyGraphView = view;

  function sideSoon(ids) {
    sideIds = ids;
    if (sideRaf) return;
    sideRaf = requestAnimationFrame(function () { sideRaf = 0; if (sidebar) sidebar.show(sideIds); });
  }
  function announce(ids) { // screen readers hear the selected node
    var g = view.getGraph(), n = ids.length === 1 && g && g.nodes[ids[0]];
    $('sg-live').textContent = n ? (n.title || n.id) + ', ' + n.level : ids.length ? ids.length + ' nodes selected' : 'Nothing selected';
  }

  // ---------------------------------------------------------------- notices
  var noticeTimer = 0;
  function say(text, opts) {
    opts = opts || {};
    notice.textContent = '';
    notice.className = opts.error ? 'error' : '';
    var p = document.createElement('p');
    p.textContent = text;
    notice.appendChild(p);
    if (opts.problems && opts.problems.length) {
      var ul = document.createElement('ul');
      opts.problems.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      notice.appendChild(ul);
    }
    notice.hidden = false;
    clearTimeout(noticeTimer);
    if (!opts.error) noticeTimer = setTimeout(function () { notice.hidden = true; }, 6000);
  }
  notice.addEventListener('click', function () { notice.hidden = true; });

  // ---------------------------------------------------------------- showing a graph
  function currentGraph() { return view.getGraph(); }
  function showPayload(body) {
    lastPayload = body;
    if (!Object.keys(body.graph.nodes).length) {
      view.setData(body);
      show('The story graph has no nodes yet. Seed it with the story seed command, or use "Add child" to add a first movement.', false);
      updateTools();
      return false;
    }
    showCanvas();
    view.resize();
    view.setData(body);
    computeMarks();
    var s = view.stats();
    bandLabel.textContent = cap(s.bandName);
    view.drawNow();
    updateTools();
    if (sidebar) sidebar.update();
    return true;
  }

  // ---------------------------------------------------------------- open owner questions about nodes
  // They are Vizzer's own questions (GET /api/questions); a question concerns a node when its evidence holds
  // "story-graph:<node id>". A card shows a mark; a node below an unplaced root shows it on that root's tray entry.
  function computeMarks() {
    var g = view.getGraph();
    qState.map = g ? SB.questionMap(g, qState.list) : { by: {}, tray: {} };
    var marks = {};
    Object.keys(qState.map.by).forEach(function (id) { if (!qState.map.tray[id]) marks[id] = qState.map.by[id].length; });
    view.setQuestionMarks(marks);
  }
  function applyQuestions() { computeMarks(); updateTools(); if (sidebar) sidebar.update(); }
  // Resolves to true when the list was read. A failure keeps what is shown; the next poll tries again.
  function loadQuestions() {
    return fetch(QUESTIONS, { cache: 'no-store', headers: { accept: 'application/json' } }).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (body) {
      if (!body || !Array.isArray(body.questions)) return false;
      qState.list = body.questions.filter(function (q) { return SB.questionNode(q); });
      qState.revision = typeof body.revision === 'number' ? body.revision : 0;
      qState.token = typeof body.csrfToken === 'string' && body.csrfToken ? body.csrfToken : null;
      applyQuestions();
      return true;
    }).catch(function () { return false; });
  }
  function answerQuestion(q, optionId, ev) {
    if (noToken || !qState.token) { say('The server did not provide an edit token; questions cannot be answered.', { error: true }); return Promise.resolve(false); }
    if (qBusy) { say('Still saving the last answer'); return Promise.resolve(false); }
    qBusy = true;
    var t0 = ev && ev.timeStamp ? ev.timeStamp : performance.now(), tSent = performance.now();
    say('Saving the answer…');
    record('question-answer-feedback', t0);
    return fetch(SB.answerUrl(q), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vizzer-CSRF': qState.token },
      body: JSON.stringify(SB.answerBody(q, optionId, qState.revision)) }).then(function (res) {
      return res.text().then(function (text) {
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (_) { /* not JSON */ }
        return { status: res.status, body: parsed };
      });
    }).then(function (r) {
      var ok = r.status === 200, placement = ok && r.body ? r.body.placement : null;
      if (ok) {
        var note = SB.placementNote(placement);
        say('Answer saved.' + (note ? ' ' + note : ''), { error: !!placement && placement.status === 'failed' });
      } else if (r.status === 409) say('That question changed or was already answered; reloaded. Nothing was recorded.', { error: true });
      else say((r.body && r.body.error) || ('The answer could not be saved (HTTP ' + r.status + ').'), { error: true });
      return Promise.all([load(), loadQuestions()]).then(function () { return ok; });
    }, function () {
      say('Lost contact with the server; your answer may or may not have been saved. Reloading…', { error: true });
      return Promise.all([load(), loadQuestions()]).then(function () { return false; });
    }).then(function (ok) {
      var t1 = performance.now();
      timings.push({ kind: 'question-answer', ok: !!ok, localMs: +(tSent - t0).toFixed(2), totalMs: +(t1 - t0).toFixed(2) });
      qBusy = false;
      return ok;
    });
  }
  // New questions arrive without a reload: re-read when the page returns to the front and every 30 s while it is showing.
  setInterval(function () { if (!document.hidden) loadQuestions(); }, QUESTION_POLL_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadQuestions(); });
  window.addEventListener('focus', function () { loadQuestions(); });

  // Resolves to true when the graph is showing. Safe to call again to reload (an edit does it after a 409).
  function load() {
    return fetch(api, { headers: { accept: 'application/json' } }).then(function (res) {
      return res.text().then(function (text) {
        var body;
        try { body = JSON.parse(text); } catch (_) {
          show('The story graph response could not be read (it is not valid JSON).', true); return false;
        }
        if (!res.ok) { show((body && body.error) || ('The story graph could not be loaded (HTTP ' + res.status + ').'), true); return false; }
        if (!body || !body.graph || typeof body.graph.nodes !== 'object' || body.graph.nodes === null) {
          show('The story graph response is unreadable: it has no graph.', true); return false;
        }
        // The edit token comes only from this response and is refreshed on every reload. Without it the page stays read-only.
        token = typeof body.csrfToken === 'string' && body.csrfToken ? body.csrfToken : null;
        noToken = !token;
        lostResponse = false;
        var shown = showPayload(body);
        view.setBusy(noToken || busy);
        updateTools();
        if (noToken) say('The server did not provide an edit token; the graph is read-only.', { error: true });
        return shown;
      });
    }).catch(function (err) {
      show('Could not reach the story graph server: ' + (err && err.message ? err.message : err) +
        '. Open this page through the Vizzer server.', true);
      return false;
    });
  }

  // ---------------------------------------------------------------- posting
  function post(path, body) {
    if (!token) return Promise.reject(new Error('the server did not provide an edit token'));
    return fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vizzer-CSRF': token }, body: JSON.stringify(body) }).then(function (res) {
      return res.text().then(function (text) {
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (_) { /* not JSON */ }
        return { status: res.status, body: parsed };
      });
    });
  }
  function setBusy(b) { busy = b; view.setBusy(b || noToken); updateTools(); }

  // kind: timing label; t0: the input event's own timeStamp; after(graph): runs once the server's answer is showing.
  function send(kind, path, body, t0, after) {
    var tSent = performance.now(), later = null;
    setBusy(true);
    return post(path, body).then(function (r) {
      var ok = r.status === 200 && r.body && r.body.graph;
      if (ok) {
        showPayload(Object.assign({}, lastPayload, { graph: r.body.graph }));
        if (after) later = function () { after(r.body.graph); };
        notice.hidden = true;
      } else if (r.status === 409) {
        var possiblyOwn = lostResponse;
        return load().then(function () {
          say(possiblyOwn ? 'The graph changed since your last view (possibly your own last change); reloaded.'
            : 'The graph changed elsewhere; reloaded. Your change was not applied.', { error: true });
          return false;
        });
      } else if (r.status === 400) {
        var probs = (r.body && r.body.problems) || [r.body && r.body.error].filter(Boolean);
        say('The change was refused and nothing was applied.', { error: true, problems: probs });
      } else {
        say((r.body && r.body.error) || ('The change could not be saved (HTTP ' + r.status + ').'), { error: true });
      }
      return !!ok;
    }).catch(function (err) {
      lostResponse = true; // the write may have been committed even though its answer never arrived
      say('Lost contact with the server; your change may or may not have been saved. Reloading…', { error: true });
      return load().then(function (shown) {
        if (shown) say('Reloaded from the server. Your last change may or may not be in it; check before repeating it.', { error: true });
        return false;
      });
    }).then(function (ok) {
      var t1 = performance.now();
      timings.push({ kind: kind, ok: !!ok, localMs: +(tSent - (t0 || tSent)).toFixed(2), totalMs: +(t1 - (t0 || tSent)).toFixed(2) });
      setBusy(false);
      if (ok && later) later(); // follow-ups (zoom, rename) run once edits are accepted again
      return ok;
    });
  }
  function apply(kind, ops, ev, after) {
    if (!ops.length || noToken) return Promise.resolve(false);
    if (busy) { say('Still saving the last change'); return Promise.resolve(false); }
    var rev = (currentGraph() || {}).revision;
    return send(kind, '/apply', { expected_revision: rev, ops: ops }, ev && ev.timeStamp, after);
  }

  // ---------------------------------------------------------------- toolbar
  function isText(el) { return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable); }
  var addReason = document.createElement('span');
  addReason.id = 'sg-add-why'; addReason.className = 'sg-sr';
  btn.add.parentNode.insertBefore(addReason, btn.add.nextSibling);
  function updateTools() {
    var g = currentGraph(), has = !!g, locked = busy || noToken;
    var grp = has && selection.length ? E.groupOps(g, selection) : null;
    btn.group.disabled = locked || !grp || !Array.isArray(grp);
    btn.group.title = grp && grp.error ? grp.error : 'Group the selected nodes as alternates';
    btn.choose.disabled = locked || !has || selection.length !== 1 || !E.chooseOps(g, selection[0]).length;
    btn.del.disabled = locked || !has || selection.length !== 1;
    var addWhy = '';
    if (has && selection.length > 1) addWhy = 'Select one node to add a child under it.';
    else if (has && selection.length === 1) addWhy = E.addChildOps(g, selection[0], '').error || '';
    btn.add.disabled = locked || !!addWhy;
    var addTip = addWhy && !locked ? addWhy : 'Add a sub-node under the selected node (a movement when nothing is selected)';
    btn.add.title = addTip;
    addReason.textContent = addWhy && !locked ? addWhy : '';
    if (addWhy && !locked) btn.add.setAttribute('aria-describedby', 'sg-add-why'); else btn.add.removeAttribute('aria-describedby');
    btn.undo.disabled = locked || !has || (Array.isArray(g.undo_stack) && !g.undo_stack.length);
    btn.order.textContent = 'Order: ' + order;
    var un = has && Array.isArray(g.unplaced) ? g.unplaced.filter(function (id) { return g.nodes[id]; }) : [];
    trayList.textContent = '';
    un.forEach(function (id) {
      var li = document.createElement('li');
      li.dataset.id = id;
      li.textContent = g.nodes[id].title || id;
      var tag = document.createElement('small'); tag.textContent = ' ' + g.nodes[id].level; li.appendChild(tag);
      var asked = qState.map.by[id] || [];
      if (asked.length) {
        var mark = document.createElement('button');
        mark.type = 'button'; mark.className = 'sg-qmark'; mark.dataset.id = id;
        mark.textContent = asked.length > 1 ? '? ' + asked.length : '?';
        mark.title = asked.length + (asked.length === 1 ? ' open question' : ' open questions') + ' about this';
        mark.setAttribute('aria-label', mark.title);
        li.appendChild(mark);
      }
      trayList.appendChild(li);
    });
    tray.hidden = !un.length;
  }
  btn.order.addEventListener('click', function () { order = order === 'causal' ? 'audience' : 'causal'; view.setOrder(order); updateTools(); });
  btn.add.addEventListener('click', function (ev) {
    var g = currentGraph(), parent = selection.length === 1 ? selection[0] : null;
    var ops = E.addChildOps(g || { nodes: {} }, parent, '');
    if (ops.error) { say(ops.error, { error: true }); return; }
    var before = g ? Object.keys(g.nodes) : [];
    apply('add', ops, ev, function (ng) {
      var fresh = Object.keys(ng.nodes).filter(function (id) { return before.indexOf(id) < 0; })[0];
      if (!fresh) return;
      view.setBand(E.LEVELS.indexOf(ng.nodes[fresh].level));
      view.setSelection([fresh]);
      view.reveal(fresh);
      startRename(fresh, true);
    });
  });
  btn.del.addEventListener('click', function (ev) {
    var g = currentGraph(), id = selection[0], r = E.deleteOps(g, id);
    if (!r.ops.length) return;
    if (!r.needsConfirm) { apply('delete', r.ops, ev); return; }
    $('sg-confirm-text').textContent = 'Delete "' + g.nodes[id].title + '"? Its ' + r.childCount + (r.childCount === 1 ? ' child moves' : ' children move') + ' to the Unplaced tray.';
    confirmBox.hidden = false;
    $('sg-confirm-yes').onclick = function (e2) { confirmBox.hidden = true; apply('delete', r.ops, e2); };
    $('sg-confirm-yes').focus();
  });
  $('sg-confirm-no').addEventListener('click', function () { confirmBox.hidden = true; });
  confirmBox.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') confirmBox.hidden = true; });
  btn.group.addEventListener('click', function (ev) {
    var ops = E.groupOps(currentGraph(), selection);
    if (ops.error) { say(ops.error, { error: true }); return; }
    apply('group', ops, ev);
  });
  btn.choose.addEventListener('click', function (ev) { apply('choose', E.chooseOps(currentGraph(), selection[0]), ev); });
  function undo(ev) {
    if (noToken) return;
    if (busy) { say('Still saving the last change'); return; }
    send('undo', '/undo', { expected_revision: (currentGraph() || {}).revision }, ev && ev.timeStamp, null);
  }
  btn.undo.addEventListener('click', undo);

  // ---------------------------------------------------------------- inline rename
  var renaming = null;
  function renameDirty() { return !!renaming && renameInput.value !== renaming.original; }
  // force=false (blur, band change, wheel) keeps an edited input open: typed text is never lost silently.
  function closeRename(force) {
    if (!renaming) return;
    if (force === false && renameDirty()) { say('Enter to save, Esc to cancel'); return; }
    renaming = null; renameInput.hidden = true;
  }
  function startRename(id, typed) {
    var g = currentGraph(), rect = view.titleRect(id);
    if (!g || !g.nodes[id] || !rect || busy || noToken) return;
    closeRename(true);
    renaming = { id: id, original: g.nodes[id].title == null ? '' : String(g.nodes[id].title) };
    renameInput.style.left = Math.max(0, rect.x) + 'px';
    renameInput.style.top = Math.max(0, rect.y) + 'px';
    renameInput.style.width = Math.max(120, rect.w) + 'px';
    renameInput.value = typeof typed === 'string' ? typed : renaming.original; // text only, never HTML
    renameInput.hidden = false;
    renameInput.setAttribute('aria-label', 'Title of ' + (g.nodes[id].title || id));
    renameInput.focus();
    renameInput.select();
  }
  renameInput.addEventListener('keydown', function (ev) {
    ev.stopPropagation(); // typing never reaches the canvas shortcuts
    if (ev.isComposing) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (ev.repeat) return; // a held Enter commits once
      var r = renaming; if (!r) return;
      if (busy) { say('Still saving the last change'); return; } // the text stays in the box until a save is accepted
      var typed = renameInput.value, ops = E.renameOps(currentGraph(), r.id, typed);
      closeRename(true);
      swallowEnter = true; // the rest of this key press must not reach the canvas
      canvas.focus({ preventScroll: true });
      if (ops.length) apply('rename', ops, ev).then(function (ok) { if (!ok && !busy && !renaming) startRename(r.id, typed); });
    } else if (ev.key === 'Escape') {
      ev.preventDefault(); closeRename(true); canvas.focus({ preventScroll: true });
    }
  });
  renameInput.addEventListener('keyup', function (ev) { ev.stopPropagation(); });
  renameInput.addEventListener('blur', function () { closeRename(false); });
  window.addEventListener('keydown', function (ev) {
    if (swallowEnter && ev.key === 'Enter' && ev.target !== renameInput) { if (ev.repeat) { ev.stopPropagation(); ev.preventDefault(); } else swallowEnter = false; }
  }, true);
  window.addEventListener('keyup', function (ev) {
    if (swallowEnter && ev.key === 'Enter') { swallowEnter = false; if (ev.target !== renameInput) { ev.stopPropagation(); } }
  }, true);
  // Only F2 and Cmd/Ctrl+Z are taken here, and only when no text field has focus: arrows, Enter, Escape and
  // space stay free for the keyboard navigation of the canvas.
  document.addEventListener('keydown', function (ev) {
    if (isText(ev.target) || ev.defaultPrevented) return;
    if (ev.key === 'F2' && selection.length && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); startRename(selection[selection.length - 1]); return; }
    if ((ev.key === 'z' || ev.key === 'Z') && (ev.metaKey || ev.ctrlKey) && !ev.shiftKey) { ev.preventDefault(); if (!ev.repeat) undo(ev); }
  });
  canvas.addEventListener('wheel', function () { closeRename(false); }, { passive: true });

  // ---------------------------------------------------------------- keyboard (the canvas has focus)
  var K = window.StoryGraphKeys;
  function keyGo(id, band) {
    if (band != null) view.setBand(band);
    keyMove = true; view.setSelection([id]); keyMove = false;
    view.reveal(id);
  }
  canvas.addEventListener('keydown', function (ev) {
    if (K.typingTarget(ev.target) || ev.metaKey || ev.ctrlKey || ev.altKey || ev.defaultPrevented || noticeIsBlocking()) return;
    var cur = selection.length ? selection[selection.length - 1] : null, g = currentGraph();
    if (!g) return;
    if (ev.key === ' ') { ev.preventDefault(); view.setSpace(true); return; } // never scrolls the page; a held Space turns drags into pans
    if (K.ARROWS.indexOf(ev.key) >= 0) {
      ev.preventDefault();
      var id = K.nextSelection(view.getLayout(), cur, ev.key);
      if (id && !(id === cur && selection.length === 1)) keyGo(id, null);
    } else if (ev.key === 'Enter' && cur) {
      var t = K.enterTarget(g, cur);
      if (t) { ev.preventDefault(); keyGo(t.id, t.band); }
    } else if (ev.key === 'Escape' && cur) {
      var x = K.exitTarget(g, cur);
      if (x) { ev.preventDefault(); keyGo(x.id, x.band); }
    }
  });
  function noticeIsBlocking() { return !confirmBox.hidden || !chooser.hidden; }
  canvas.addEventListener('keyup', function (ev) { if (ev.key === ' ') view.setSpace(false); });
  canvas.addEventListener('blur', function () { view.setSpace(false); });

  // ---------------------------------------------------------------- gestures from the canvas
  view.setEditHooks({
    drop: function (d) {
      var s = view.stats(), plan = E.dropPlan(currentGraph(), view.getLayout(), { id: d.id, x: d.x, y: d.y, order: order },
        { order: order, band: s.band, thumbPx: s.thumbPx });
      if (!plan.ops.length) { say(plan.message || 'That drop changes nothing.'); return; }
      apply('drag', plan.ops, d, plan.message ? function () { say(plan.message); } : null);
    },
    blocked: function () { say('Still saving the last change'); },
    edgeAdd: function (d) { // the + on a card's edge: one batch, one undo; the new card is selected with its title open
      var g = currentGraph(), info = view.cardInfo(d.id);
      var r = E.edgeAddOps(g || { nodes: {} }, d.id, d.side, { order: order, lane: info ? info.lane : 0 });
      if (r.error) { say(r.error, { error: true }); return; }
      var before = Object.keys(g.nodes);
      apply('edge-add', r.ops, d, function (ng) {
        var fresh = Object.keys(ng.nodes).filter(function (id) { return before.indexOf(id) < 0; })[0];
        if (!fresh) return;
        view.setSelection([fresh]);
        view.reveal(fresh);
        startRename(fresh, true);
      });
    },
    wire: function (w) {
      var g = currentGraph(), any = false;
      chooser.querySelectorAll('button[data-kind]').forEach(function (b) {
        var ok = E.wireOps(g, { from: w.from, to: w.to, kind: b.dataset.kind }).length > 0;
        b.disabled = !ok; any = any || ok;
        b.onclick = function (ev) { chooser.hidden = true; apply('wire', E.wireOps(g, { from: w.from, to: w.to, kind: b.dataset.kind }), ev); };
      });
      if (!any) { say('Those two nodes are already wired, or cannot be wired.'); return; }
      var stage = canvas.parentElement.getBoundingClientRect();
      chooser.style.left = Math.max(0, Math.min(w.clientX - stage.left, stage.width - 260)) + 'px';
      chooser.style.top = Math.max(0, Math.min(w.clientY - stage.top, stage.height - 60)) + 'px';
      chooser.hidden = false;
      var ms = +(performance.now() - w.timeStamp).toFixed(2);
      timings.push({ kind: 'wire-open', ok: true, localMs: ms, totalMs: ms });
      var first = chooser.querySelector('button[data-kind]:not([disabled])'); if (first) first.focus();
    },
    rename: function (id) { startRename(id); },
  });
  $('sg-chooser-cancel').addEventListener('click', function () { chooser.hidden = true; });
  chooser.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') { chooser.hidden = true; canvas.focus({ preventScroll: true }); } });

  // ---------------------------------------------------------------- unplaced tray: drag a node out onto the canvas
  var ghost = null;
  trayList.addEventListener('click', function (ev) { // the mark opens the node's questions in the sidebar
    var mark = ev.target.closest('.sg-qmark'); if (!mark || !sidebar) return;
    sidebar.show([mark.dataset.id]);
  });
  trayList.addEventListener('pointerdown', function (ev) {
    if (ev.target.closest('.sg-qmark')) return; // a press on the mark is a click, never a drag
    var li = ev.target.closest('li'); if (!li || ev.button !== 0 || busy) return;
    ev.preventDefault();
    var id = li.dataset.id, x0 = ev.clientX, y0 = ev.clientY, moved = false;
    function move(e) {
      if (!moved && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 4) return;
      moved = true;
      if (!ghost) { ghost = document.createElement('div'); ghost.id = 'sg-ghost'; ghost.textContent = li.firstChild.textContent; document.body.appendChild(ghost); }
      ghost.style.left = e.clientX + 8 + 'px'; ghost.style.top = e.clientY + 8 + 'px';
    }
    function up(e) {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      if (ghost) { ghost.remove(); ghost = null; }
      if (!moved || e.type !== 'pointerup') return;
      var r = canvas.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      var g = currentGraph(), w = view.toWorld(e.clientX - r.left, e.clientY - r.top);
      var ops = E.dropOps(g, view.getLayout(), { id: id, x: w.x, y: w.y, order: order });
      if (!ops.length) { say('Drop it onto a frame of the parent level, at a zoom where that frame shows.'); return; }
      apply('place', ops, e);
    }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });

  // ---------------------------------------------------------------- sidebar and file drops
  function record(kind, t0) { var ms = +(performance.now() - t0).toFixed(2); sideTimings.push({ kind: kind, ok: true, localMs: ms, totalMs: ms }); }
  function upload(url, file) {
    if (!token) return Promise.reject(new Error('the server did not provide an edit token'));
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Vizzer-CSRF': token }, body: file }).then(function (res) {
      return res.text().then(function (text) {
        var parsed = null; try { parsed = JSON.parse(text); } catch (_) { /* not JSON */ }
        return { status: res.status, body: parsed };
      });
    });
  }
  sidebar = window.StoryGraphSidebar.create({
    api: api, el: $('sg-side'),
    getGraph: currentGraph,
    getSummaries: function () { return (lastPayload && lastPayload.summaries) || {}; },
    setSummary: function (id, entry) { // the canvas and the panel read the same table
      if (!lastPayload) return;
      lastPayload.summaries = Object.assign({}, lastPayload.summaries || {});
      lastPayload.summaries[id] = entry;
      view.setData(lastPayload);
    },
    isShown: function (id) { return !!view.cardInfo(id); },
    bandName: function () { return view.stats().bandName; },
    showNode: function (id) {
      var g = currentGraph(), n = g && g.nodes[id]; if (!n) return;
      view.setBand(E.LEVELS.indexOf(n.level)); view.reveal(id); if (sidebar) sidebar.update();
    },
    getChanged: function () { return lastPayload && lastPayload.changed; },
    thumbPx: function () { return (lastPayload && lastPayload.thumb_px) || 64; },
    canEdit: function () { return !noToken; },
    getQuestions: function (id) { return qState.map.by[id] || []; },
    canAnswer: function () { return !!qState.token; },
    answerQuestion: answerQuestion,
    apply: apply, post: post, upload: upload, say: say, reload: load, record: record,
    refreshCanvas: function () { view.drawNow(); },
  });
  // Dropping image files on a card uploads them into that node's images folder, like dropping them on the panel.
  canvas.addEventListener('dragover', function (ev) {
    if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) ev.preventDefault();
  });
  canvas.addEventListener('drop', function (ev) {
    if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
    ev.preventDefault();
    var r = canvas.getBoundingClientRect(), id = view.hitAt(ev.clientX - r.left, ev.clientY - r.top);
    if (!id) { say('Drop the image onto a card to add it to that node.'); return; }
    if (noToken) { say('The server did not provide an edit token; the graph is read-only.', { error: true }); return; }
    if (selection.length !== 1 || selection[0] !== id) view.setSelection([id]); // the panel then shows where the files went
    sidebar.uploadFiles(id, ev.dataTransfer.files);
  });

  // A file dropped anywhere else must not make the browser navigate away (the page holds unsaved drafts).
  function hasFiles(ev) { return !!(ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0); }
  window.addEventListener('dragover', function (ev) { if (hasFiles(ev)) ev.preventDefault(); });
  window.addEventListener('drop', function (ev) { if (hasFiles(ev)) ev.preventDefault(); });

  // The "?" help: keyboard reachable, closes on Escape or a click elsewhere.
  var helpBtn = $('sg-help'), helpPop = $('sg-help-pop');
  function helpOpen(open) { helpPop.hidden = !open; helpBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  helpBtn.addEventListener('click', function (ev) { ev.stopPropagation(); helpOpen(helpPop.hidden); });
  helpBtn.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') { helpOpen(false); } });
  document.addEventListener('click', function () { helpOpen(false); });
  window.addEventListener('keydown', function (ev) { // from anywhere, even inside a text box
    if (ev.key === 'Escape' && !helpPop.hidden) { helpOpen(false); ev.stopPropagation(); ev.preventDefault(); }
  }, true);

  window.storyGraphBoot = { sidebar: function () { return sidebar; }, sideTimings: sideTimings, load: load, api: api, timings: timings,
    loadQuestions: loadQuestions, questions: function () { return qState.list.slice(); },
    revision: function () { var g = view.getGraph(); return g ? g.revision : null; } };
  load().then(function () { loadQuestions(); });
})();
