'use strict';
// Story graph canvas: draws StoryGraphLayout on one 2D canvas, redrawing only when something changed
// (an animation frame is requested on demand; an idle view schedules nothing). Colours are read from
// the --sg-* CSS tokens in app.css. Browser global `StoryGraphCanvas`.
//
// Seams for later tasks: view.setSelection / onSelect (editing, sidebar), view.setOrder (order toggle),
// view.reveal(id) (keyboard), view.getLayout / cardRect / cardInfo (drag and drop), view.setData (reload).
(function (root) {
  var L = root.StoryGraphLayout || (typeof require === 'function' ? require('./layout.js') : null);
  var BANDS = L.BANDS, ZOOM_AT = L.ZOOM_AT;
  var MIN_ZOOM = 0.35, MAX_ZOOM = ZOOM_AT[4] * 2 - 0.01, MARGIN = 40, HALO = 7, MAX_DOTS = 16;
  var IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|svg|heic)$/i;
  var STATES = ['owner-established', 'proposed', 'historical', 'open'];
  var TOKENS = ['bg', 'card', 'card-line', 'ink', 'muted', 'frame', 'frame-line', 'wire', 'wire-audience', 'wire-cut',
    'wire-related', 'select', 'placeholder', 'chip', 'state-owner-established', 'state-proposed', 'state-historical', 'state-open'];

  // ---- text: lines that never exceed maxW (long words break by character; the last line ends in an ellipsis)
  function wrapText(ctx, text, maxW, maxLines) {
    text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!text || !(maxW > 0) || maxLines < 1) return [];
    var w = function (s) { return ctx.measureText(s).width; };
    var lines = [], cur = '', words = text.split(' '), truncated = false;
    function fitPrefix(s) { // longest prefix of s that fits maxW (at least one char)
      var lo = 1, hi = s.length;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (w(s.slice(0, mid)) <= maxW) lo = mid; else hi = mid - 1; }
      if (lo < s.length && isHigh(s.charCodeAt(lo - 1))) lo = lo > 1 ? lo - 1 : 2; // never split a surrogate pair
      return lo;
    }
    for (var i = 0; i < words.length && !truncated; i++) {
      var word = words[i], tryLine = cur ? cur + ' ' + word : word;
      if (w(tryLine) <= maxW) { cur = tryLine; continue; }
      if (cur) { lines.push(cur); cur = ''; if (lines.length >= maxLines) { truncated = true; break; } }
      while (word && w(word) > maxW) {
        var n = fitPrefix(word);
        lines.push(word.slice(0, n)); word = word.slice(n);
        if (lines.length >= maxLines) { truncated = true; break; }
      }
      if (!truncated) cur = word;
    }
    if (!truncated && cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; truncated = true; }
    if (truncated) lines[lines.length - 1] = ellipsize(ctx, lines[lines.length - 1] + ' ', maxW);
    return lines;
  }
  function ellipsize(ctx, s, maxW) {
    s = s.replace(/\s+$/, '');
    while (s && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1).replace(/\s+$/, '');
    if (s && isHigh(s.charCodeAt(s.length - 1))) s = s.slice(0, -1);
    return s + '…';
  }
  function isHigh(code) { return code >= 0xD800 && code <= 0xDBFF; }
  function fitOneLine(ctx, s, maxW) { return ctx.measureText(s).width <= maxW ? s : ellipsize(ctx, s, maxW); }

  // ---- the + on a card's edge. r is a card's screen rectangle. The + sits PLUS_OFF px outside the edge's middle so it never
  // covers the wire handle at the right edge; the line along the edge is only drawn, the + circle is what a press hits.
  var SIDES = ['left', 'right', 'top', 'bottom'], EDGE_NEAR = 10, EDGE_OUT = 14, PLUS_R = 9, PLUS_OFF = 14, MIN_EDGE_CARD = 48;
  function plusCenter(r, side) {
    var mx = r.x + r.w / 2, my = r.y + r.h / 2;
    return side === 'left' ? { x: r.x - PLUS_OFF, y: my } : side === 'right' ? { x: r.x + r.w + PLUS_OFF, y: my }
      : side === 'top' ? { x: mx, y: r.y - PLUS_OFF } : { x: mx, y: r.y + r.h + PLUS_OFF };
  }
  function inBridge(r, side, x, y) { // the strip from the edge out to the far side of its +, so the pointer can travel to it
    var c = plusCenter(r, side), e = PLUS_R + 1;
    if (side === 'right') return x >= r.x + r.w && x <= c.x + e && Math.abs(y - c.y) <= e;
    if (side === 'left') return x < r.x && x >= c.x - e && Math.abs(y - c.y) <= e;
    if (side === 'bottom') return y >= r.y + r.h && y <= c.y + e && Math.abs(x - c.x) <= e;
    return y < r.y && y >= c.y - e && Math.abs(x - c.x) <= e;
  }
  function overPlus(r, side, x, y) { var c = plusCenter(r, side), dx = x - c.x, dy = y - c.y; return dx * dx + dy * dy <= (PLUS_R + 2) * (PLUS_R + 2); }
  // The nearest of `sides` whose band holds the point: EDGE_NEAR px inside the card to EDGE_OUT px outside it (so the band
  // reaches the +), along the edge's own length. Returns {side, d} (d = distance from the edge line) or null.
  function edgeNear(r, x, y, sides) {
    var near = Math.min(EDGE_NEAR, r.w * 0.25, r.h * 0.25), best = null, bd = Infinity;
    for (var i = 0; i < sides.length; i++) {
      var sd = sides[i], d, along;
      if (sd === 'left') { d = x - r.x; along = y >= r.y && y < r.y + r.h; }
      else if (sd === 'right') { d = r.x + r.w - x; along = y >= r.y && y < r.y + r.h; }
      else if (sd === 'top') { d = y - r.y; along = x >= r.x && x < r.x + r.w; }
      else { d = r.y + r.h - y; along = x >= r.x && x < r.x + r.w; }
      var a = Math.abs(d);
      if (along && d <= near && d >= -EDGE_OUT && a < bd) { bd = a; best = sd; }
    }
    return best ? { side: best, d: bd } : null;
  }
  // The edge the pointer is at, or `current` while the pointer is on its way out to its +.
  function edgeAt(r, x, y, o) {
    o = o || {};
    var sides = o.sides || SIDES;
    if (o.current && sides.indexOf(o.current) >= 0 && inBridge(r, o.current, x, y)) return o.current;
    var e = edgeNear(r, x, y, sides);
    return e ? e.side : null;
  }

  // ---- the minimap: a fixed box in the bottom left corner of the canvas (the tray is top right, the panels beside the canvas)
  var MINI_W = 180, MINI_H = 110, MINI_MARGIN = 12, MINI_PAD = 6, MINI_MIN_VW = 440, MINI_MIN_VH = 300;

  function create(canvas, opts) {
    opts = opts || {};
    var api = opts.api || '/api/story-graph';
    var ctx = canvas.getContext('2d');
    var dpr = 1, vw = 0, vh = 0;
    var st = {
      graph: null, summaries: {}, changed: {}, thumbPx: 96, order: 'causal',
      zoom: 1, band: 0, cx: -MARGIN, cy: 0, selected: [], cameraSet: false,
    };
    var spaceHeld = false; // Space held: a drag pans, even over a card
    var edit = { on: false, busy: false, drop: null, wire: null, rename: null, blocked: null, edgeAdd: null };
    var hover = null, hoverT0 = null, hoverTimes = [], altMember = {}, lastMiniMs = 0;
    var tok = null, fontFamily = 'sans-serif';
    var cache = null;      // layout + indexes for (band, order, data version)
    var dataVersion = 0;
    var rollups = {}, parentOf = {}, hidden = {}, altCount = {};
    var wrapCache = {};
    var dirty = false, raf = 0, lastDrawMs = 0, visibleIds = [], visibleSet = {}, firstFullId = null, placeholders = 0, thumbsLoaded = 0;
    var hooks = { select: opts.onSelect || null, band: opts.onBand || null };

    // ------------------------------------------------------------ tokens, size
    function readTokens() {
      var cs = getComputedStyle(canvas), t = {};
      TOKENS.forEach(function (k) { t[k] = (cs.getPropertyValue('--sg-' + k) || '').trim() || 'currentColor'; });
      fontFamily = (cs.getPropertyValue('--sg-font') || '').trim() || 'sans-serif';
      tok = t;
      wrapCache = {};
    }
    function resize() {
      var r = canvas.getBoundingClientRect();
      dpr = root.devicePixelRatio || 1;
      vw = Math.max(1, Math.round(r.width)); vh = Math.max(1, Math.round(r.height));
      var pw = Math.round(r.width * dpr), ph = Math.round(r.height * dpr);
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      if (st.fitPending) { st.fitPending = false; fitView(); }
      invalidate();
    }

    // ------------------------------------------------------------ data
    function levelOf(id) { return BANDS.indexOf(st.graph.nodes[id].level); }
    function buildIndexes() {
      var nodes = st.graph.nodes, ids = Object.keys(nodes);
      parentOf = {}; rollups = {}; hidden = {}; altCount = {}; altMember = {};
      ((st.graph && st.graph.alternates) || []).forEach(function (g) { (g.members || []).forEach(function (m) { altMember[m] = true; }); });
      ids.forEach(function (id) { var p = nodes[id].parent; if (p != null && nodes[p] && p !== id) parentOf[id] = p; });
      // unplaced nodes and everything below them are not on the timeline (same rule as layout.js)
      var unplacedSet = {};
      ((st.graph && st.graph.unplaced) || []).forEach(function (id) { unplacedSet[id] = true; });
      ids.forEach(function (id) {
        var seen = {}, a = id;
        while (a != null && !seen[a]) { seen[a] = true; if (unplacedSet[a]) { hidden[id] = true; break; } a = parentOf[a]; }
      });
      // roll-ups: descendants by level and by state, accumulated child -> ancestors (cycle-safe walk)
      ids.forEach(function (id) { rollups[id] = { level: {}, state: {}, total: 0 }; });
      ((st.graph && st.graph.alternates) || []).forEach(function (g) { // groups at or below each node, counted once per node
        var mark = {};
        (g.members || []).forEach(function (m) {
          var seen = {}, a = m;
          while (a != null && nodes[a] && !seen[a] && !hidden[m]) { seen[a] = true; mark[a] = true; a = parentOf[a]; }
        });
        Object.keys(mark).forEach(function (id) { altCount[id] = (altCount[id] || 0) + 1; });
      });
      ids.forEach(function (id) {
        if (hidden[id]) return;
        var seen = {}, a = parentOf[id];
        seen[id] = true;
        while (a != null && !seen[a]) {
          seen[a] = true;
          var r = rollups[a];
          r.level[nodes[id].level] = (r.level[nodes[id].level] || 0) + 1;
          r.state[nodes[id].state] = (r.state[nodes[id].state] || 0) + 1;
          r.total += 1;
          a = parentOf[a];
        }
      });
    }
    function setData(payload) {
      var g = payload && payload.graph;
      st.graph = g;
      st.summaries = payload.summaries || {};
      st.changed = payload.changed || {};
      changedNodes = {};
      (Array.isArray(payload.changed) ? payload.changed : []).forEach(function (e) { if (e && e.node) changedNodes[e.node] = true; });
      if (payload.thumb_px > 0) st.thumbPx = payload.thumb_px;
      var kept = st.selected.filter(function (id) { return g.nodes[id]; });
      var selChanged = kept.length !== st.selected.length;
      st.selected = kept;
      sizeText();
      dataVersion += 1; cache = null; wrapCache = {};
      buildIndexes();
      if (!st.cameraSet) { st.cameraSet = true; st.cx = -MARGIN; st.cy = -topPad(st.band); if (vw) fitView(); else st.fitPending = true; }
      invalidate();
      if (selChanged && hooks.select) hooks.select(st.selected.slice());
    }

    function sizeText() { // room for the summary: the 90th percentile of measured line counts, at most 10 lines
      var counts = [], textW = 2 * st.thumbPx;
      ctx.font = font(10.5, 400);
      Object.keys(st.summaries).forEach(function (id) {
        var s = st.summaries[id];
        if (s && s.text) counts.push(wrapText(ctx, s.text, textW, 40).length);
      });
      counts.sort(function (x, y) { return x - y; });
      var p90 = counts.length ? counts[Math.floor(0.9 * (counts.length - 1))] : 2;
      sumLines = Math.max(2, Math.min(10, p90));
      textH = Math.ceil(27 + sumLines * 11.5 + 6 + 3 * 10.5 + 5);
    }
    // Zoom (within the current band) and centre so the whole band's content fills the view; a short content is centred.
    function fitView() {
      if (!st.graph || !vw || !vh) return;
      var cards = getCache().layout.cards; if (!cards.length) return;
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      cards.forEach(function (k) { x0 = Math.min(x0, k.x); y0 = Math.min(y0, k.y); x1 = Math.max(x1, k.x + k.w); y1 = Math.max(y1, k.y + k.h); });
      var bw = x1 - x0, bh = y1 - y0, pad = topPad(st.band), b = st.band;
      var lo = b === 0 ? MIN_ZOOM : 1, hi = (b === BANDS.length - 1 ? (MAX_ZOOM / ZOOM_AT[b]) : (ZOOM_AT[b + 1] / ZOOM_AT[b])) * 0.999;
      if (b === 0) hi = ZOOM_AT[1] * 0.999;
      var sc = Math.max(lo, Math.min(hi, Math.min((vw - 2 * MARGIN) / bw, (vh - pad - MARGIN) / bh)));
      st.zoom = b === 0 ? sc : sc * ZOOM_AT[b];
      st.cx = bw * sc + 2 * MARGIN <= vw ? x0 + bw / 2 - vw / (2 * sc) : x0 - MARGIN / sc;
      st.cy = bh * sc + pad + MARGIN <= vh ? y0 + bh / 2 - vh / (2 * sc) + pad / (2 * sc) : y0 - pad / sc;
    }
    function topPad(band) { return 18 * band + 30; }

    // ------------------------------------------------------------ layout cache
    function getCache() {
      if (cache && cache.band === st.band) return cache;
      var layout = st.graph ? L.layoutTimeline(st.graph, { order: st.order, band: st.band, thumbPx: st.thumbPx, textH: textH })
        : { cards: [], frames: [], wires: [], width: 0, lanes: 0 };
      var byId = {}, laneTop = [], laneBot = [];
      layout.cards.forEach(function (c) {
        byId[c.id] = c;
        laneTop[c.lane] = laneTop[c.lane] === undefined ? c.y : Math.min(laneTop[c.lane], c.y);
        laneBot[c.lane] = Math.max(laneBot[c.lane] === undefined ? -Infinity : laneBot[c.lane], c.y + c.h);
      });
      var wiresByKind = {};
      layout.wires.forEach(function (w) { wiresByKind[w.kind] = (wiresByKind[w.kind] || 0) + 1; });
      var frames = layout.frames.map(function (f) {
        var d = st.band - levelOf(f.id), side = 4 + 3 * d, topP = 18 * d + 4;
        var top = laneTop[f.laneMin] !== undefined ? laneTop[f.laneMin] : 0;
        var bot = laneBot[f.laneMax] !== undefined ? laneBot[f.laneMax] : top;
        return { id: f.id, d: d, side: side, top: top - topP, bottom: bot + side, segs: f.segments };
      }).sort(function (p, q) { return q.d - p.d; }); // outermost first, so an outer fill never dims an inner label
      var mk = function (name) { return name; };
      var bb = null;
      layout.cards.forEach(function (k) {
        if (!bb) bb = { x0: k.x, y0: k.y, x1: k.x + k.w, y1: k.y + k.h };
        else { bb.x0 = Math.min(bb.x0, k.x); bb.y0 = Math.min(bb.y0, k.y); bb.x1 = Math.max(bb.x1, k.x + k.w); bb.y1 = Math.max(bb.y1, k.y + k.h); }
      });
      cache = { band: st.band, layout: layout, byId: byId, frames: frames, wiresByKind: wiresByKind, mk: mk, bbox: bb };
      return cache;
    }
    function scaleFor(zoom, band) { return band === 0 ? zoom : zoom / ZOOM_AT[band]; }
    function scale() { return scaleFor(st.zoom, st.band); }

    // ------------------------------------------------------------ camera
    function clampCamera() {
      var c = getCache(), sc = scale(), keep = 80 / sc;
      var minX = -vw / sc + keep, maxX = c.layout.width + MARGIN - keep;
      st.cx = Math.min(Math.max(st.cx, Math.min(minX, maxX)), Math.max(minX, maxX));
      var h = 0;
      c.layout.cards.forEach(function (k) { h = Math.max(h, k.y + k.h); });
      var minY = -vh / sc + keep - topPad(st.band), maxY = h + MARGIN - keep;
      st.cy = Math.min(Math.max(st.cy, Math.min(minY, maxY)), Math.max(minY, maxY));
    }
    function nodeAtBand(id, band, cards) { // the card standing for node id at `band`, else null
      var lv = levelOf(id);
      if (lv === band) return cards[id] || null;
      if (lv > band) {
        var a = parentOf[id], guard = 0;
        while (a != null && guard++ < 8) { if (levelOf(a) === band) return cards[a] || null; a = parentOf[a]; }
        return null;
      }
      var best = null;
      Object.keys(cards).forEach(function (cid) {
        var k = cid, hop = 0;
        while (k != null && hop++ < 8 && k !== id) k = parentOf[k];
        if (k === id && (!best || cards[cid].x < best.x)) best = cards[cid];
      });
      return best;
    }
    function applyZoom(newZoom, ax, ay) {
      newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom));
      var oldBand = st.band, newBand = L.bandForZoom(newZoom), sc = scale();
      if (newBand === oldBand) {
        var wx = st.cx + ax / sc, wy = st.cy + ay / sc;
        st.zoom = newZoom;
        var ns = scale();
        st.cx = wx - ax / ns; st.cy = wy - ay / ns;
        return;
      }
      var c = getCache(), wx0 = st.cx + ax / sc, wy0 = st.cy + ay / sc, oldWidth = Math.max(1, c.layout.width);
      var anchor = L.hitTest(c.layout, wx0, wy0), fx = 0.5, fy = 0.5;
      if (anchor) { var k = c.byId[anchor]; fx = (wx0 - k.x) / k.w; fy = (wy0 - k.y) / k.h; }
      else if (c.layout.cards.length) { // nearest card by x
        var best = null, bd = Infinity;
        c.layout.cards.forEach(function (k2) { var d = Math.abs(k2.x + k2.w / 2 - wx0); if (d < bd) { bd = d; best = k2; } });
        anchor = best.id;
      }
      st.band = newBand; st.zoom = newZoom; cache = null;
      var c2 = getCache(), target = anchor ? nodeAtBand(anchor, newBand, c2.byId) : null, ns2 = scale();
      if (!target && c2.layout.cards.length) { // nothing below this node at the new band: the card nearest by relative x
        var want = Math.max(0, wx0) / oldWidth * c2.layout.width, bd2 = Infinity;
        c2.layout.cards.forEach(function (k3) { var d3 = Math.abs(k3.x + k3.w / 2 - want); if (d3 < bd2) { bd2 = d3; target = k3; } });
        fx = 0.5; fy = 0.5;
      }
      if (target) { st.cx = target.x + fx * target.w - ax / ns2; st.cy = target.y + fy * target.h - ay / ns2; }
      else { st.cx = -MARGIN; st.cy = -topPad(newBand); }
      if (hooks.band) hooks.band(BANDS[newBand], newBand);
    }

    // ------------------------------------------------------------ thumbnails
    // Thumbnail attempts: every attempt gives its queue slot back exactly once. A 202 (the server is still making
    // it) or a network failure schedules another poll, at most 8 s apart, for at least POLL_WINDOW_MS; after that the
    // thumbnail is "unavailable" until the owner clicks the card.
    var POLL_WINDOW_MS = 120000, POLL_MAX_MS = 8000, DETAIL_CAP = 500;
    var changedNodes = {};
    var questionMarks = {}; // node id -> number of open questions drawn as a badge on its card
    var sumLines = 2, textH = 64; // the summary's room under the picture: sized so the longest summary shows whole
    var bitmaps = {}, bitmapOrder = [];  // key -> {state, bmp, tries, waited}
    var detail = {}, detailOrder = [];   // node id -> {state, candidate, images, prompts, tries}
    var queue = [], dqueue = [], inflight = 0, MAX_INFLIGHT = 4;
    function thumbUrl(id, name) { return api + '/thumb?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name); }
    function pump() {
      while (inflight < MAX_INFLIGHT && (queue.length || dqueue.length)) {
        var job = queue.length ? queue.shift() : dqueue.shift();
        inflight += 1; job();
      }
    }
    function done() { inflight -= 1; pump(); }
    function wantThumb(id, name) {
      var key = id + '\u0000' + name, rec = bitmaps[key];
      if (rec) return rec;
      rec = bitmaps[key] = { state: 'queued', bmp: null, tries: 0, waited: 0 };
      var attempt = function () {
        var finished = false;
        function finish() { if (!finished) { finished = true; done(); } }
        function later() { // not ready yet (202) or the request failed: poll again, within the window
          finish();
          rec.tries += 1;
          if (rec.waited >= POLL_WINDOW_MS) { rec.state = 'unavailable'; invalidate(); return; }
          var delay = Math.min(POLL_MAX_MS, 250 * Math.pow(1.6, rec.tries - 1));
          rec.waited += delay; rec.state = 'pending';
          setTimeout(function () { queue.push(attempt); pump(); }, delay);
          invalidate();
        }
        rec.state = rec.state === 'pending' ? 'pending' : 'loading';
        fetch(thumbUrl(id, name)).then(function (res) {
          if (res.status === 202) { later(); return null; }
          if (!res.ok) { rec.state = 'failed'; finish(); invalidate(); return null; }
          return res.blob().then(function (b) { return createImageBitmap(b); }).then(function (bmp) {
            rec.bmp = bmp; rec.state = 'ready'; thumbsLoaded += 1; bitmapOrder.push(key); evict(); finish(); invalidate();
          }, function () { rec.state = 'failed'; finish(); invalidate(); }); // a 200 that cannot be decoded will not improve
        }).catch(function () { if (!finished) later(); else { rec.state = 'failed'; invalidate(); } });
      };
      queue.push(attempt); pump();
      return rec;
    }
    function retryThumb(id) { // a click on a card whose thumbnail gave up asks again
      var n = st.graph && st.graph.nodes[id]; if (!n) return;
      var sel = n.selected || [], d = detail[id], name = null;
      for (var i = 0; i < sel.length && !name; i++) if (typeof sel[i] === 'string' && IMAGE_RE.test(sel[i])) name = sel[i];
      if (!name && d && d.candidate) name = d.candidate;
      if (!name) return;
      var key = id + '\u0000' + name, rec = bitmaps[key];
      if (rec && (rec.state === 'unavailable' || rec.state === 'failed')) { delete bitmaps[key]; invalidate(); }
    }
    function evict() {
      while (bitmapOrder.length > 400) {
        var k = bitmapOrder.shift(), r = bitmaps[k];
        if (r && r.bmp) { try { r.bmp.close(); } catch (_) { /* already closed */ } }
        delete bitmaps[k];
      }
    }
    // Node lookups (newest candidate image, image and prompt counts): only for cards in view, newest by mtime
    // (ties: last name), one retry, at most DETAIL_CAP kept (least recently used out).
    function touchDetail(id) {
      var i = detailOrder.indexOf(id); if (i >= 0) detailOrder.splice(i, 1);
      detailOrder.push(id);
      while (detailOrder.length > DETAIL_CAP) {
        var gone = null;
        for (var j = 0; j < detailOrder.length; j++) { var dd = detail[detailOrder[j]]; if (!dd || dd.state !== 'queued') { gone = j; break; } }
        if (gone === null) break;
        delete detail[detailOrder.splice(gone, 1)[0]];
      }
    }
    function runDetail(id, d) {
      if (!visibleSet[id]) { delete detail[id]; var i = detailOrder.indexOf(id); if (i >= 0) detailOrder.splice(i, 1); done(); return; }
      d.state = 'loading';
      fetch(api + '/node?id=' + encodeURIComponent(id) + '&text=0').then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      }).then(function (body) {
        var imgs = (body && body.folders && body.folders.images || []).filter(function (e) { return e && e.kind === 'image' && typeof e.name === 'string'; });
        var texts = (body && body.folders && body.folders.images || []).filter(function (e) { return e && e.kind === 'text'; });
        imgs.sort(function (a, b) {
          var ma = typeof a.mtime === 'number' ? a.mtime : 0, mb = typeof b.mtime === 'number' ? b.mtime : 0;
          return ma !== mb ? ma - mb : (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        });
        d.candidate = imgs.length ? imgs[imgs.length - 1].name : null;
        d.images = imgs.length; d.prompts = texts.length; d.state = 'ready';
      }).catch(function () {
        if (d.tries < 1) { d.tries += 1; d.state = 'queued'; dqueue.push(function () { runDetail(id, d); }); } else d.state = 'failed';
      }).then(function () { done(); invalidate(); });
    }
    function wantDetail(id) {
      var d = detail[id];
      if (d) { touchDetail(id); return d; }
      d = detail[id] = { state: 'queued', candidate: null, images: 0, prompts: 0, tries: 0 };
      touchDetail(id);
      dqueue.push(function () { runDetail(id, d); });
      pump();
      return d;
    }
    function thumbFor(id) { // {name, candidate} or null
      var sel = st.graph.nodes[id].selected || [];
      for (var i = 0; i < sel.length; i++) if (typeof sel[i] === 'string' && IMAGE_RE.test(sel[i])) return { name: sel[i], candidate: false };
      var d = wantDetail(id);
      return d.candidate ? { name: d.candidate, candidate: true } : null;
    }

    // ------------------------------------------------------------ drawing
    function font(size, weight) { return (weight || 400) + ' ' + size + 'px ' + fontFamily; }
    function roundRect(x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r); ctx.lineTo(x + r, y + h);
      ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
    }
    function stateColor(state) { return tok['state-' + state] || tok.muted; }
    function wrapped(key, size, weight, text, maxW, maxLines) {
      var k = key + '|' + size + '|' + maxW + '|' + maxLines;
      var hit = wrapCache[k];
      if (hit && hit.text === text) return hit.lines;
      ctx.font = font(size, weight);
      var lines = wrapText(ctx, text, maxW, maxLines);
      wrapCache[k] = { text: text, lines: lines };
      return lines;
    }
    function countsText(id) {
      var n = st.graph.nodes[id], r = rollups[id], parts = [n.state], d = detail[id];
      if (d && d.state === 'ready') {
        if (d.images) parts.push(d.images + ' img');
        if (d.prompts) parts.push(d.prompts + (d.prompts === 1 ? ' prompt' : ' prompts'));
      }
      if (altCount[id]) parts.push(altCount[id] + (altCount[id] === 1 ? ' alt group' : ' alt groups'));
      if (r && r.total) {
        for (var i = levelOf(id) + 1; i < BANDS.length; i++) {
          var c = r.level[BANDS[i]];
          if (c) parts.push(c + ' ' + BANDS[i] + (c === 1 ? '' : 's'));
        }
      }
      return parts.join(' · ');
    }
    function drawCard(c, sc, px, selected) {
      var n = st.graph.nodes[c.id], k = 1, x = c.x, y = c.y, w = c.w, h = c.h;
      var inset = 8 * k, thumbH = h - textH, textX = x + inset, textW = w - 2 * inset;
      roundRect(x, y, w, h, 6 * k); ctx.fillStyle = tok.card; ctx.fill();
      ctx.lineWidth = (selected ? 2.5 : 1) / px; ctx.strokeStyle = selected ? tok.select : tok['card-line']; ctx.stroke();
      ctx.save(); roundRect(x, y, w, h, 6 * k); ctx.clip();
      ctx.fillStyle = stateColor(n.state); ctx.fillRect(x, y, 4 * k, h);
      var small = px * k < 0.34; // too small to read: blocks only (px is already device pixels per world unit)
      // thumbnail box
      var tx = textX, ty = y + 4 * k, tw = textW, th = thumbH - 4 * k;
      ctx.fillStyle = tok.placeholder; ctx.globalAlpha = 0.55; ctx.fillRect(tx, ty, tw, th); ctx.globalAlpha = 1;
      var label = null, candidate = false;
      if (!small) {
        wantDetail(c.id); // counts of images and prompts
        var t = thumbFor(c.id);
        if (t) {
          candidate = t.candidate;
          var rec = wantThumb(c.id, t.name);
          if (rec.state === 'ready' && rec.bmp) {
            var ar = rec.bmp.width / rec.bmp.height, bw = tw, bh = tw / ar;
            if (bh > th) { bh = th; bw = th * ar; }
            ctx.drawImage(rec.bmp, tx + (tw - bw) / 2, ty + (th - bh) / 2, bw, bh);
          } else {
            label = rec.state === 'unavailable' ? 'thumbnail unavailable · click to retry'
              : (rec.state === 'failed' ? 'no preview' : null);
            placeholders += 1;
          }
        } else { label = 'no image'; }
        if (label) {
          ctx.fillStyle = tok.muted; ctx.font = font(11 * k, 400); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
          ctx.save(); ctx.beginPath(); ctx.rect(tx, ty, tw, th); ctx.clip();
          var lines = wrapped(c.id + ':ph', 11 * k, 400, label, tw - 8 * k, 2), lh = 13 * k;
          for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], tx + tw / 2, ty + th / 2 + (i - (lines.length - 1) / 2) * lh);
          ctx.restore(); ctx.textAlign = 'left';
        }
        // marks: "candidate" (unselected newest image) and "stale" summary
        var s = st.summaries[c.id], marks = [];
        if (candidate) { // an unselected newest image: a subtle dashed border (the sidebar says "candidate")
          ctx.save(); ctx.setLineDash([4 / px * 2, 3 / px * 2]); ctx.lineWidth = 1.2 / px; ctx.strokeStyle = tok.muted; ctx.strokeRect(tx, ty, tw, th); ctx.restore();
        }
        if (s && s.stale) marks.push('stale');
        if (changedNodes[c.id]) marks.push('changed'); // the wiki original moved on: pull it from the panel
        if (marks.length) {
          ctx.font = font(9 * k, 600); ctx.textBaseline = 'middle';
          var mx = tx + 4 * k;
          marks.forEach(function (m) {
            var mw = ctx.measureText(m).width + 8 * k;
            if (mx + mw > tx + tw) return;
            ctx.fillStyle = tok.chip; ctx.globalAlpha = 0.9; roundRect(mx, ty + 4 * k, mw, 13 * k, 3 * k); ctx.fill(); ctx.globalAlpha = 1;
            ctx.fillStyle = tok.bg; ctx.fillText(m, mx + 4 * k, ty + 4 * k + 7 * k); mx += mw + 4 * k;
          });
        }
        // text block
        var ly = y + thumbH;
        ctx.save(); ctx.beginPath(); ctx.rect(x, ly, w, textH); ctx.clip();
        ctx.textBaseline = 'alphabetic'; ctx.fillStyle = tok.ink;
        var tl = wrapped(c.id + ':t', 12 * k, 600, n.title || c.id, textW, 1);
        ctx.font = font(12 * k, 600); if (tl[0]) ctx.fillText(tl[0], textX, ly + 14 * k);
        var sum = s && s.text ? s.text : '';
        if (sum) {
          ctx.fillStyle = tok.muted;
          var sl = wrapped(c.id + ':s', 10.5 * k, 400, sum, textW, sumLines);
          ctx.font = font(10.5 * k, 400);
          for (var j = 0; j < sl.length; j++) ctx.fillText(sl[j], textX, ly + (27 + 11.5 * j) * k);
        }
        ctx.fillStyle = tok.muted;
        var ct = wrapped(c.id + ':c', 9.5 * k, 400, countsText(c.id), textW, 3), my = ly + textH - 5 - 10.5 * (ct.length - 1);
        ctx.font = font(9.5 * k, 400); for (var q = 0; q < ct.length; q++) ctx.fillText(ct[q], textX, my + 10.5 * q);
        ctx.restore();
      }
      // roll-up bar: descendant states, by share
      var r = rollups[c.id];
      if (r && r.total) {
        var bx = x, bw2 = w;
        STATES.forEach(function (stt) {
          var cnt = r.state[stt]; if (!cnt) return;
          var segW = bw2 * cnt / r.total;
          ctx.fillStyle = stateColor(stt); ctx.fillRect(bx, y + h - 3 * k, segW, 3 * k); bx += segW;
        });
      }
      if (questionMarks[c.id]) { // an open owner question concerns this node: a round "?" badge, top right
        var qr = 8 * k, qx = x + w - qr - 5 * k, qy = y + qr + 5 * k;
        ctx.beginPath(); ctx.arc(qx, qy, qr, 0, 6.2832); ctx.fillStyle = tok.chip; ctx.fill();
        ctx.lineWidth = 1.5 / px; ctx.strokeStyle = tok.bg; ctx.stroke();
        ctx.fillStyle = tok.bg; ctx.font = font(11 * k, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('?', qx, qy + 0.5 * k); ctx.textAlign = 'left';
      }
      ctx.restore();
      // constellation halo: one dot per child, coloured by state
      var kids = c.childIds || [];
      if (kids.length && !small) {
        var nDots = Math.min(kids.length, MAX_DOTS), rx = w / 2 + HALO, ry = h / 2 + HALO, mxc = x + w / 2, myc = y + h / 2;
        for (var d = 0; d < nDots; d++) {
          var ang = -Math.PI / 2 + 2 * Math.PI * (d + 0.5) / nDots, kid = st.graph.nodes[kids[d]];
          ctx.beginPath(); ctx.arc(mxc + rx * Math.cos(ang), myc + ry * Math.sin(ang), 2.6, 0, 6.2832);
          ctx.fillStyle = stateColor(kid ? kid.state : 'open'); ctx.fill();
        }
      }
    }
    function emptyBand(layout) { // why a band shows no cards, or null
      if (!st.graph || layout.cards.length) return null;
      var ids = Object.keys(st.graph.nodes), n = ids.length;
      if (!n) return null;
      var perLevel = {}, unplaced = 0;
      ids.forEach(function (id) { var lv = st.graph.nodes[id].level; perLevel[lv] = (perLevel[lv] || 0) + 1; if (hidden[id]) unplaced += 1; });
      var msg = n + (n === 1 ? ' node' : ' nodes') + ', none at the ' + BANDS[st.band] + ' level', hint = '';
      for (var i = st.band + 1; i < BANDS.length && !hint; i++) if (perLevel[BANDS[i]]) hint = 'Zoom in to the ' + BANDS[i] + ' level: ' + perLevel[BANDS[i]] + ' ' + BANDS[i] + (perLevel[BANDS[i]] === 1 ? '' : 's') + '.';
      for (var j = st.band - 1; j >= 0 && !hint; j--) if (perLevel[BANDS[j]]) hint = 'Zoom out to the ' + BANDS[j] + ' level: ' + perLevel[BANDS[j]] + ' ' + BANDS[j] + (perLevel[BANDS[j]] === 1 ? '' : 's') + '.';
      if (unplaced) hint += (hint ? ' ' : '') + unplaced + ' unplaced (no parent): drag them into place from the Unplaced tray.';
      return { message: msg, hint: hint };
    }
    function wirePath(a, b) {
      var x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      if (x2 >= x1) { var m = Math.max(12, (x2 - x1) / 2); ctx.bezierCurveTo(x1 + m, y1, x2 - m, y2, x2, y2); }
      else { ctx.bezierCurveTo(x1 + 60, y1 - 70, x2 - 60, y2 - 70, x2, y2); }
      return { x2: x2, y2: y2, ax: x2 >= x1 ? 1 : 0.6 };
    }
    function draw() {
      var t0 = performance.now();
      if (!tok) readTokens();
      if ((root.devicePixelRatio || 1) !== dpr) resize();
      var sc = scale(), px = dpr * sc;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = tok.bg; ctx.fillRect(0, 0, vw, vh);
      visibleIds = []; visibleSet = {}; firstFullId = null; placeholders = 0;
      if (st.graph) {
        var c = getCache();
        ctx.setTransform(px, 0, 0, px, -st.cx * px, -st.cy * px);
        var vx0 = st.cx, vy0 = st.cy, vx1 = st.cx + vw / sc, vy1 = st.cy + vh / sc;
        var textOk = sc * 11 >= 4.5;
        // frames, outermost first (getCache sorts them)
        for (var f = 0; f < c.frames.length; f++) {
          var fr = c.frames[f];
          if (fr.top > vy1 || fr.bottom < vy0) continue;
          for (var s = 0; s < fr.segs.length; s++) {
            var sg = fr.segs[s], fx = sg.x - fr.side, fw = sg.w + 2 * fr.side;
            if (fx > vx1 || fx + fw < vx0) continue;
            roundRect(fx, fr.top, fw, fr.bottom - fr.top, 8); ctx.globalAlpha = 0.45; ctx.fillStyle = tok.frame; ctx.fill();
            ctx.globalAlpha = 0.9; ctx.lineWidth = 1 / px; ctx.strokeStyle = tok['frame-line']; ctx.stroke(); ctx.globalAlpha = 1;
            if (textOk) {
              var title = st.graph.nodes[fr.id].title || fr.id, lab = wrapped(fr.id + ':f' + s, 11, 600, title, Math.max(8, fw - 12), 1);
              ctx.save(); ctx.beginPath(); ctx.rect(fx, fr.top, fw, 18 * fr.d + 4); ctx.clip();
              ctx.fillStyle = tok.muted; ctx.font = font(11, 600); ctx.textBaseline = 'alphabetic';
              if (lab[0]) { // pinned to the visible left edge of the frame while that edge is off-screen
                var lx = Math.max(fx + 6, Math.min(vx0 + 6, fx + fw - 6 - ctx.measureText(lab[0]).width));
                ctx.fillText(lab[0], lx, fr.top + 14);
              }
              ctx.restore();
            }
          }
        }
        // wires
        var byId = c.byId;
        c.layout.wires.forEach(function (w) {
          var a = byId[w.from], b = byId[w.to];
          if (!a || !b) return;
          var minX = Math.min(a.x, b.x), maxX = Math.max(a.x + a.w, b.x + b.w);
          if (minX > vx1 || maxX < vx0) return;
          var isOrder = w.kind === st.order || w.kind === 'cut';
          ctx.globalAlpha = isOrder ? 1 : 0.6;
          ctx.strokeStyle = w.kind === 'audience' ? tok['wire-audience'] : w.kind === 'cut' ? tok['wire-cut'] : w.kind === 'related' ? tok['wire-related'] : tok.wire;
          ctx.lineWidth = (w.kind === 'cut' ? 1.5 : 2) / px;
          ctx.setLineDash(w.kind === 'audience' ? [8 / px, 5 / px] : w.kind === 'related' ? [2 / px, 4 / px] : w.kind === 'cut' ? [4 / px, 3 / px] : []);
          var e = wirePath(a, b); ctx.stroke(); ctx.setLineDash([]);
          var ah = 7 / px * 1.4; ctx.fillStyle = ctx.strokeStyle; ctx.beginPath();
          ctx.moveTo(e.x2, e.y2); ctx.lineTo(e.x2 - ah * 1.3, e.y2 - ah * 0.6); ctx.lineTo(e.x2 - ah * 1.3, e.y2 + ah * 0.6); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1;
        });
        // cards
        var sel = {}; st.selected.forEach(function (id) { sel[id] = true; });
        c.layout.cards.forEach(function (k) {
          if (k.x > vx1 + 20 || k.x + k.w < vx0 - 20 || k.y > vy1 + 20 || k.y + k.h < vy0 - 20) return;
          visibleIds.push(k.id);
          if (!firstFullId && k.x >= vx0 && k.x + k.w <= vx1 && k.y >= vy0 && k.y + k.h <= vy1) firstFullId = k.id;
          visibleSet[k.id] = true;
          drawCard(k, sc, px, !!sel[k.id]);
        });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var eb = emptyBand(c.layout);
        if (eb) {
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = tok.ink; ctx.font = font(15, 600); ctx.fillText(fitOneLine(ctx, eb.message, vw - 32), vw / 2, vh / 2 - 10);
          ctx.fillStyle = tok.muted; ctx.font = font(12, 400);
          if (eb.hint) ctx.fillText(fitOneLine(ctx, eb.hint, vw - 32), vw / 2, vh / 2 + 14);
          ctx.textAlign = 'left';
        }
        overlay();
        drawMinimap();
      }
      lastDrawMs = performance.now() - t0;
      if (hoverT0 != null) { if (hover) { hoverTimes.push(+(performance.now() - hoverT0).toFixed(2)); if (hoverTimes.length > 50) hoverTimes.shift(); } hoverT0 = null; }
      dirty = false;
    }
    function frame() { raf = 0; if (dirty) draw(); }
    function invalidate() { dirty = true; if (!raf) raf = requestAnimationFrame(frame); }
    function drawNow() { clampCamera(); draw(); }

    // ------------------------------------------------------------ interaction (every call redraws synchronously)
    function panBy(dx, dy) { var sc = scale(); st.cx -= dx / sc; st.cy -= dy / sc; drawNow(); }
    function zoomBy(factor, x, y) {
      var oldBand = st.band;
      applyZoom(st.zoom * factor, x == null ? vw / 2 : x, y == null ? vh / 2 : y);
      drawNow();
      return st.band !== oldBand;
    }
    function setBand(b) {
      b = Math.max(0, Math.min(BANDS.length - 1, b | 0));
      var was = st.band;
      applyZoom(b === 0 ? 1 : ZOOM_AT[b], vw / 2, vh / 2);
      if (st.band !== was) fitView();
      drawNow();
    }
    function toWorld(x, y) { var sc = scale(); return { x: st.cx + x / sc, y: st.cy + y / sc }; }
    function hitAt(x, y) { var w = toWorld(x, y); return L.hitTest(getCache().layout, w.x, w.y); }
    function setSelection(ids) {
      st.selected = (ids || []).filter(function (id) { return st.graph && st.graph.nodes[id]; });
      if (hooks.select) hooks.select(st.selected.slice());
      drawNow();
    }
    function selectAt(x, y) { var id = hitAt(x, y); if (id) retryThumb(id); setSelection(id ? [id] : []); return id; }
    function cardRect(id) {
      var k = getCache().byId[id], sc = scale();
      return k ? { x: (k.x - st.cx) * sc, y: (k.y - st.cy) * sc, w: k.w * sc, h: k.h * sc } : null;
    }
    function setQuestionMarks(map) { // {node id: count}; only cards that are drawn show one
      questionMarks = {};
      Object.keys(map || {}).forEach(function (id) { if (map[id] > 0) questionMarks[id] = map[id]; });
      invalidate();
    }
    function markRect(id) { // screen rectangle of a card's question badge, or null
      var r = questionMarks[id] ? cardRect(id) : null, sc = scale();
      return r ? { x: r.x + r.w - 21 * sc, y: r.y + 5 * sc, w: 16 * sc, h: 16 * sc } : null;
    }
    function cardInfo(id) { var k = getCache().byId[id]; return k ? { x: k.x, y: k.y, w: k.w, h: k.h, lane: k.lane, scale: k.scale } : null; }
    function reveal(id) {
      var k = getCache().byId[id], sc = scale(); if (!k) return;
      if (k.x < st.cx) st.cx = k.x - 24 / sc; else if (k.x + k.w > st.cx + vw / sc) st.cx = k.x + k.w - vw / sc + 24 / sc;
      if (k.y < st.cy) st.cy = k.y - 24 / sc; else if (k.y + k.h > st.cy + vh / sc) st.cy = k.y + k.h - vh / sc + 24 / sc;
      drawNow();
    }
    function setOrder(order) { st.order = order === 'audience' ? 'audience' : 'causal'; cache = null; drawNow(); }

    // Gestures. A press on a card's right edge starts a wire, a press on the card a move, Shift on empty space a
    // rectangle selection; anything else pans. The canvas only reports the gesture; edit hooks post the change.
    var drag = null, EDGE_PX = 14;
    function edgeHit(id, sx) { var r = cardRect(id); return !!r && sx >= r.x + r.w - Math.min(EDGE_PX, r.w * 0.25); }
    function overlay() { // screen-space drawing over the cards: wire handles and the gesture in progress
      if (!edit.on || !tok) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.selected.forEach(function (id) {
        var r = cardRect(id); if (!r || r.x > vw || r.x + r.w < 0) return;
        ctx.beginPath(); ctx.arc(r.x + r.w, r.y + r.h / 2, 4.5, 0, 6.2832);
        ctx.fillStyle = tok.select; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = tok.bg; ctx.stroke();
      });
      if (hover) drawEdge(hover);
      if (!drag || !drag.moved) return;
      if (drag.mode === 'card') {
        var r0 = cardRect(drag.cardId); if (!r0) return;
        ctx.globalAlpha = 0.55; roundRect(drag.x - r0.w / 2, drag.y - r0.h / 2, r0.w, r0.h, 6);
        ctx.fillStyle = tok.card; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = tok.select; ctx.stroke();
      } else if (drag.mode === 'wire') {
        var rf = cardRect(drag.cardId); if (!rf) return;
        var hov = hitAt(drag.x, drag.y);
        if (hov && hov !== drag.cardId) { var rh = cardRect(hov); roundRect(rh.x, rh.y, rh.w, rh.h, 6); ctx.lineWidth = 3; ctx.strokeStyle = tok.select; ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(rf.x + rf.w, rf.y + rf.h / 2); ctx.lineTo(drag.x, drag.y);
        ctx.lineWidth = 2; ctx.strokeStyle = tok.select; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
      } else if (drag.mode === 'marquee') {
        var x0 = Math.min(drag.sx, drag.x), y0 = Math.min(drag.sy, drag.y);
        ctx.globalAlpha = 0.15; ctx.fillStyle = tok.select; ctx.fillRect(x0, y0, Math.abs(drag.x - drag.sx), Math.abs(drag.y - drag.sy)); ctx.globalAlpha = 1;
        ctx.lineWidth = 1; ctx.strokeStyle = tok.select; ctx.strokeRect(x0, y0, Math.abs(drag.x - drag.sx), Math.abs(drag.y - drag.sy));
      }
    }
    function sidesFor(id) { return altMember[id] ? ['left', 'right'] : SIDES; } // alternates already stack in lanes
    function drawEdge(h) { // a line along the hovered edge and a + joined to its middle
      var r = cardRect(h.id); if (!r) return;
      var c = plusCenter(r, h.side), ex = h.side === 'left' ? r.x : r.x + r.w, ey = h.side === 'top' ? r.y : r.y + r.h, horiz = h.side === 'top' || h.side === 'bottom';
      ctx.save();
      ctx.lineCap = 'round'; ctx.strokeStyle = tok.select; ctx.lineWidth = 2.5;
      ctx.beginPath();
      if (horiz) { ctx.moveTo(r.x, ey); ctx.lineTo(r.x + r.w, ey); ctx.moveTo(c.x, ey); ctx.lineTo(c.x, c.y); }
      else { ctx.moveTo(ex, r.y); ctx.lineTo(ex, r.y + r.h); ctx.moveTo(ex, c.y); ctx.lineTo(c.x, c.y); }
      ctx.stroke();
      ctx.beginPath(); ctx.arc(c.x, c.y, PLUS_R, 0, 6.2832); ctx.fillStyle = tok.select; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = tok.bg; ctx.beginPath();
      ctx.moveTo(c.x - 4, c.y); ctx.lineTo(c.x + 4, c.y); ctx.moveTo(c.x, c.y - 4); ctx.lineTo(c.x, c.y + 4); ctx.stroke();
      ctx.restore();
    }
    function setHover(next, t0) { // redraws at once when the + appears, moves or goes
      var same = (!hover && !next) || (hover && next && hover.id === next.id && hover.side === next.side);
      if (same) return;
      hover = next;
      if (next && t0 != null) hoverT0 = t0;
      if (st.graph && tok) drawNow(); else invalidate();
    }
    // The card whose edge band holds the point: the card under it (only its own band), else the nearest band outside.
    function edgeFind(sx, sy) {
      var sc = scale(), w = toWorld(sx, sy), cards = getCache().layout.cards, m = (EDGE_OUT + 1) / sc, best = null, bd = Infinity;
      for (var i = 0; i < cards.length; i++) {
        var k = cards[i];
        if (w.x < k.x - m || w.x > k.x + k.w + m || w.y < k.y - m || w.y > k.y + k.h + m) continue;
        var r = { x: (k.x - st.cx) * sc, y: (k.y - st.cy) * sc, w: k.w * sc, h: k.h * sc };
        if (r.w < MIN_EDGE_CARD || r.h < MIN_EDGE_CARD) continue;
        var e = edgeNear(r, sx, sy, sidesFor(k.id));
        if (!e) continue;
        var inside = sx >= r.x && sx < r.x + r.w && sy >= r.y && sy < r.y + r.h;
        if (inside) return { id: k.id, side: e.side }; // inside a card only that card's band counts
        if (e.d < bd) { bd = e.d; best = { id: k.id, side: e.side }; }
      }
      if (best && L.hitTest(getCache().layout, w.x, w.y)) return null; // over another card's interior: not an edge of this one
      return best;
    }
    function hoverAt(sx, sy, t0) { // {id, side} of the edge under the pointer, or null; sets the hover
      var next = null;
      if (edit.on && !edit.busy && !spaceHeld && st.graph && !miniHit(sx, sy)) {
        var id = null, side = null, r;
        if (hover) {
          r = cardRect(hover.id);
          if (r) { side = edgeAt(r, sx, sy, { sides: sidesFor(hover.id), current: hover.side }); if (side) id = hover.id; }
        }
        if (!side) { var f = edgeFind(sx, sy); if (f) { id = f.id; side = f.side; } }
        if (side) next = { id: id, side: side };
      }
      setHover(next, t0);
      return next ? { id: next.id, side: next.side } : null;
    }

    // ------------------------------------------------------------ minimap
    function miniGeo() { // null when the canvas is too small for it to stay clear of the tray, or there is nothing to show
      if (!st.graph || vw < MINI_MIN_VW || vh < MINI_MIN_VH) return null;
      var bb = getCache().bbox; if (!bb) return null;
      var x = MINI_MARGIN, y = vh - MINI_MARGIN - MINI_H, bw = bb.x1 - bb.x0, bh = bb.y1 - bb.y0;
      var k = Math.min((MINI_W - 2 * MINI_PAD) / bw, (MINI_H - 2 * MINI_PAD) / bh);
      return { x: x, y: y, w: MINI_W, h: MINI_H, k: k, ox: x + (MINI_W - bw * k) / 2 - bb.x0 * k, oy: y + (MINI_H - bh * k) / 2 - bb.y0 * k };
    }
    function miniHit(sx, sy) { var g = miniGeo(); return !!g && sx >= g.x && sx < g.x + g.w && sy >= g.y && sy < g.y + g.h; }
    function miniViewport(g) { var sc = scale(); return { x: g.ox + st.cx * g.k, y: g.oy + st.cy * g.k, w: vw / sc * g.k, h: vh / sc * g.k }; }
    // A press in the map centres the view on the point. A press inside the rectangle waits (grab.wait): a drag then moves the
    // rectangle from where it is, and a release without a drag centres.
    function miniStart(sx, sy, wait) {
      var g = miniGeo(); if (!g || !miniHit(sx, sy)) return null;
      var v = miniViewport(g), inside = sx >= v.x && sx < v.x + v.w && sy >= v.y && sy < v.y + v.h;
      if (wait && inside) return { x: sx - (v.x + v.w / 2), y: sy - (v.y + v.h / 2), wait: true };
      miniMove(sx, sy, { x: 0, y: 0 });
      return { x: 0, y: 0 };
    }
    function miniMove(sx, sy, grab) {
      var g = miniGeo(); if (!g) return;
      var sc = scale();
      st.cx = (sx - grab.x - g.ox) / g.k - vw / (2 * sc); st.cy = (sy - grab.y - g.oy) / g.k - vh / (2 * sc);
      drawNow();
    }
    function minimap() {
      var g = miniGeo(); if (!g) return null;
      return { box: { x: g.x, y: g.y, w: g.w, h: g.h }, viewport: miniViewport(g),
        cards: getCache().layout.cards.map(function (c) { return { id: c.id, x: g.ox + c.x * g.k, y: g.oy + c.y * g.k, w: c.w * g.k, h: c.h * g.k }; }) };
    }
    function drawMinimap() {
      var g = miniGeo(); if (!g || !tok) return;
      var tm = performance.now();
      var c = getCache(), cards = c.layout.cards, k = g.k;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      roundRect(g.x, g.y, g.w, g.h, 6); ctx.globalAlpha = 0.92; ctx.fillStyle = tok.card; ctx.fill(); ctx.globalAlpha = 1;
      ctx.lineWidth = 1; ctx.strokeStyle = tok['card-line']; ctx.stroke(); ctx.clip();
      ctx.fillStyle = tok.muted; ctx.globalAlpha = 0.85;
      for (var i = 0; i < cards.length; i++) { var m = cards[i]; ctx.fillRect(g.ox + m.x * k, g.oy + m.y * k, Math.max(1.5, m.w * k), Math.max(1.5, m.h * k)); }
      ctx.fillStyle = tok.select; ctx.globalAlpha = 1;
      st.selected.forEach(function (id) { var m = c.byId[id]; if (m) ctx.fillRect(g.ox + m.x * k, g.oy + m.y * k, Math.max(2, m.w * k), Math.max(2, m.h * k)); });
      var v = miniViewport(g);
      ctx.globalAlpha = 0.14; ctx.fillRect(v.x, v.y, v.w, v.h); ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5; ctx.strokeStyle = tok.select; ctx.strokeRect(v.x, v.y, v.w, v.h);
      ctx.restore();
      lastMiniMs = performance.now() - tm;
    }
    function titleRect(id) { // screen rectangle of a card's title row (the inline rename input sits here)
      var k = getCache().byId[id], sc = scale(); if (!k) return null;
      var top = k.y + k.h - textH;
      return { x: (k.x + 6 - st.cx) * sc, y: (top - st.cy) * sc, w: (k.w - 12) * sc, h: 20 * sc };
    }
    canvas.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      var r = canvas.getBoundingClientRect(), dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY;
      zoomBy(Math.exp(-Math.max(-400, Math.min(400, dy)) * 0.0047), ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
    canvas.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return;
      var r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
      drag = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, x: sx, y: sy, px: ev.clientX, py: ev.clientY, sx: sx, sy: sy,
        moved: false, mode: 'pan', cardId: null, shift: !!ev.shiftKey };
      var grab = miniStart(sx, sy, true); // a press in the minimap never reaches the cards behind it
      if (grab) { drag.mode = 'minimap'; drag.grab = grab; try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic pointer */ } canvas.focus({ preventScroll: true }); return; }
      var hv = edit.on && !edit.busy && !spaceHeld ? hoverAt(sx, sy, ev.timeStamp) : null, hr = hv && cardRect(hv.id);
      if (hv && hr && overPlus(hr, hv.side, sx, sy)) { // the + itself: a click adds a card, a drag does nothing
        drag.mode = 'plus'; drag.plus = hv; drag.cardId = hv.id;
        try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic pointer */ }
        canvas.focus({ preventScroll: true });
        return;
      }
      if (edit.on && !edit.busy && !spaceHeld) {
        var hid = hitAt(sx, sy);
        if (hid) { drag.cardId = hid; drag.mode = edgeHit(hid, sx) ? 'wire' : 'card'; }
        else if (ev.shiftKey) drag.mode = 'marquee';
      } else if (edit.on && edit.busy && edit.blocked && hitAt(sx, sy)) edit.blocked();
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic pointer */ }
      canvas.focus({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', function (ev) {
      var r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
      if (!drag) {
        if (miniHit(sx, sy)) { setHover(null); canvas.style.cursor = 'default'; return; }
        if (edit.on && !edit.busy) {
          var eh = hoverAt(sx, sy, ev.timeStamp), er = eh && cardRect(eh.id), h = hitAt(sx, sy);
          canvas.style.cursor = er && overPlus(er, eh.side, sx, sy) ? 'pointer' : h ? (edgeHit(h, sx) ? 'crosshair' : 'move') : '';
        } else canvas.style.cursor = '';
        return;
      }
      if (ev.pointerId !== drag.id) return;
      if (drag.mode === 'minimap') {
        if (drag.grab.wait) { if (Math.abs(ev.clientX - drag.x0) + Math.abs(ev.clientY - drag.y0) < 4) return; drag.grab.wait = false; drag.moved = true; }
        miniMove(sx, sy, drag.grab); return;
      }
      if (!drag.moved) {
        if (Math.abs(ev.clientX - drag.x0) + Math.abs(ev.clientY - drag.y0) < 4) return; // a click, not a drag
        drag.moved = true;
      }
      if (drag.mode === 'pan') {
        var dx = ev.clientX - drag.px, dy = ev.clientY - drag.py;
        drag.px = ev.clientX; drag.py = ev.clientY;
        panBy(dx, dy);
      } else { drag.x = sx; drag.y = sy; drawNow(); }
    });
    function end(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var d = drag; drag = null;
      try { canvas.releasePointerCapture(ev.pointerId); } catch (_) { /* not captured */ }
      if (d.mode === 'minimap') {
        if (d.grab.wait && ev.type === 'pointerup') { var mr = canvas.getBoundingClientRect(); miniMove(ev.clientX - mr.left, ev.clientY - mr.top, { x: 0, y: 0 }); }
        return;
      }
      if (ev.type !== 'pointerup') { if (d.moved && d.mode !== 'pan') drawNow(); return; }
      var rr = canvas.getBoundingClientRect(), sx = ev.clientX - rr.left, sy = ev.clientY - rr.top;
      if (d.mode === 'plus') {
        var pr = cardRect(d.plus.id);
        if (!d.moved && pr && overPlus(pr, d.plus.side, sx, sy) && edit.edgeAdd) edit.edgeAdd({ id: d.plus.id, side: d.plus.side, clientX: ev.clientX, clientY: ev.clientY, timeStamp: ev.timeStamp });
        return;
      }
      if (!d.moved) {
        if (d.shift && d.cardId) {
          var next = st.selected.indexOf(d.cardId) >= 0 ? st.selected.filter(function (x) { return x !== d.cardId; }) : st.selected.concat([d.cardId]);
          setSelection(next);
        } else if (!d.shift) selectAt(d.sx, d.sy);
        return;
      }
      if (d.mode === 'pan') return;
      var w = toWorld(sx, sy);
      if (d.mode === 'card') { drawNow(); if (edit.drop) edit.drop({ id: d.cardId, x: w.x, y: w.y, clientX: ev.clientX, clientY: ev.clientY, timeStamp: ev.timeStamp }); }
      else if (d.mode === 'wire') {
        var to = hitAt(sx, sy); drawNow();
        if (to && to !== d.cardId && edit.wire) edit.wire({ from: d.cardId, to: to, clientX: ev.clientX, clientY: ev.clientY, timeStamp: ev.timeStamp });
      } else if (d.mode === 'marquee') {
        var a = toWorld(d.sx, d.sy), x0 = Math.min(a.x, w.x), x1 = Math.max(a.x, w.x), y0 = Math.min(a.y, w.y), y1 = Math.max(a.y, w.y);
        var ids = getCache().layout.cards.filter(function (c) { return c.x < x1 && c.x + c.w > x0 && c.y < y1 && c.y + c.h > y0; })
          .map(function (c) { return c.id; });
        setSelection(st.selected.concat(ids.filter(function (id) { return st.selected.indexOf(id) < 0; })));
      }
    }
    canvas.addEventListener('pointerleave', function () { if (!drag) setHover(null); });
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('dblclick', function (ev) { // a double-click on a card's title row renames it
      if (edit.on && edit.busy && edit.blocked) { edit.blocked(); return; }
      if (!edit.on || edit.busy || !edit.rename) return;
      var r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top, id = hitAt(sx, sy);
      if (!id) return;
      var t = titleRect(id);
      if (t && sy >= t.y && sy <= t.y + t.h) edit.rename(id, ev);
    });

    root.addEventListener('resize', function () { resize(); });
    function watchDpr() { // moving the window to another display changes devicePixelRatio without any resize event
      if (!root.matchMedia) return;
      var mq = root.matchMedia('(resolution: ' + (root.devicePixelRatio || 1) + 'dppx)');
      var on = function () { if (mq.removeEventListener) mq.removeEventListener('change', on); resize(); watchDpr(); };
      if (mq.addEventListener) mq.addEventListener('change', on);
    }
    watchDpr();
    if (typeof ResizeObserver === 'function') new ResizeObserver(function () { resize(); }).observe(canvas);
    if (root.matchMedia) {
      var mq = root.matchMedia('(prefers-color-scheme: dark)');
      var onScheme = function () { tok = null; invalidate(); };
      if (mq.addEventListener) mq.addEventListener('change', onScheme);
    }
    new MutationObserver(function () { tok = null; invalidate(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    resize();

    return {
      setData: setData, drawNow: drawNow, resize: resize, panBy: panBy, zoomBy: zoomBy, setBand: setBand,
      selectAt: selectAt, setSelection: setSelection, setOrder: setOrder, reveal: reveal,
      setQuestionMarks: setQuestionMarks, markRect: markRect,
      cardRect: cardRect, cardInfo: cardInfo, hitAt: hitAt, toWorld: toWorld, titleRect: titleRect,
      counts: countsText, retryThumb: retryThumb,
      setEditHooks: function (h) { edit.on = true; edit.drop = h.drop || null; edit.wire = h.wire || null; edit.rename = h.rename || null; edit.blocked = h.blocked || null; edit.edgeAdd = h.edgeAdd || null; invalidate(); },
      setSpace: function (on) { spaceHeld = !!on; canvas.style.cursor = on ? 'grab' : ''; },
      setBusy: function (b) { edit.busy = !!b; if (b) { drag = null; setHover(null); } },
      hover: function (sx, sy) { return hoverAt(sx, sy, null); }, minimap: minimap,
      minimapPress: function (sx, sy) { return !!miniStart(sx, sy); },
      _testDetail: function (id) { detail[id] = { state: 'ready', candidate: null, images: 0, prompts: 0, tries: 0 }; touchDetail(id); },
      getLayout: function () { return getCache().layout; }, getGraph: function () { return st.graph; },
      onSelect: function (fn) { hooks.select = fn; }, onBand: function (fn) { hooks.band = fn; },
      stats: function () {
        var c = getCache();
        return { band: st.band, bandName: BANDS[st.band], zoom: st.zoom, scale: scale(), cam: { x: st.cx, y: st.cy },
          cards: c.layout.cards.length, frames: c.layout.frames.length, wires: c.layout.wires.length, wiresByKind: c.wiresByKind,
          lanes: c.layout.lanes, selected: st.selected.slice(), drawMs: lastDrawMs, thumbsLoaded: thumbsLoaded,
          placeholders: placeholders, thumbPx: st.thumbPx, emptyBand: emptyBand(c.layout), detailCached: detailOrder.length,
          thumbsFailed: Object.keys(bitmaps).filter(function (k) { return bitmaps[k].state === 'failed'; }).length, changedCards: Object.keys(changedNodes), questionMarks: Object.keys(questionMarks),
          thumbsUnavailable: Object.keys(bitmaps).filter(function (k) { return bitmaps[k].state === 'unavailable'; }).length, order: st.order, hover: hover && { id: hover.id, side: hover.side }, hoverMs: hoverTimes.slice(), miniMs: lastMiniMs, visible: visibleIds.length, firstCardId: firstFullId || visibleIds[0] || null };
      },
    };
  }

  root.StoryGraphCanvas = { create: create, wrapText: wrapText, fitOneLine: fitOneLine, edgeAt: edgeAt, plusCenter: plusCenter };
})(typeof self !== 'undefined' ? self : this);
