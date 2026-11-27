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
  var MIN_ZOOM = 0.35, MAX_ZOOM = ZOOM_AT[4] * 2 - 0.01, MARGIN = 40, TEXT_H = 64, HALO = 7, MAX_DOTS = 16;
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
    return s + '…';
  }
  function fitOneLine(ctx, s, maxW) { return ctx.measureText(s).width <= maxW ? s : ellipsize(ctx, s, maxW); }

  function create(canvas, opts) {
    opts = opts || {};
    var api = opts.api || '/api/story-graph';
    var ctx = canvas.getContext('2d');
    var dpr = 1, vw = 0, vh = 0;
    var st = {
      graph: null, summaries: {}, changed: {}, thumbPx: 96, order: 'causal',
      zoom: 1, band: 0, cx: -MARGIN, cy: 0, selected: [], cameraSet: false,
    };
    var tok = null, fontFamily = 'sans-serif';
    var cache = null;      // layout + indexes for (band, order, data version)
    var dataVersion = 0;
    var rollups = {}, parentOf = {};
    var wrapCache = {};
    var dirty = false, raf = 0, lastDrawMs = 0, visibleIds = [], firstFullId = null, placeholders = 0, thumbsLoaded = 0;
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
      invalidate();
    }

    // ------------------------------------------------------------ data
    function levelOf(id) { return BANDS.indexOf(st.graph.nodes[id].level); }
    function buildIndexes() {
      var nodes = st.graph.nodes, ids = Object.keys(nodes);
      parentOf = {}; rollups = {};
      ids.forEach(function (id) { var p = nodes[id].parent; if (p != null && nodes[p] && p !== id) parentOf[id] = p; });
      // roll-ups: descendants by level and by state, accumulated child -> ancestors (cycle-safe walk)
      ids.forEach(function (id) { rollups[id] = { level: {}, state: {}, total: 0 }; });
      ids.forEach(function (id) {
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
      if (payload.thumb_px > 0) st.thumbPx = payload.thumb_px;
      st.selected = st.selected.filter(function (id) { return g.nodes[id]; });
      dataVersion += 1; cache = null; wrapCache = {};
      buildIndexes();
      if (!st.cameraSet) { st.cameraSet = true; st.cx = -MARGIN; st.cy = -topPad(st.band); }
      invalidate();
    }

    function topPad(band) { return 18 * band + 30; }

    // ------------------------------------------------------------ layout cache
    function getCache() {
      if (cache && cache.band === st.band) return cache;
      var layout = st.graph ? L.layoutTimeline(st.graph, { order: st.order, band: st.band, thumbPx: st.thumbPx })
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
      });
      var mk = function (name) { return name; };
      cache = { band: st.band, layout: layout, byId: byId, frames: frames, wiresByKind: wiresByKind, mk: mk };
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
      var c = getCache(), wx0 = st.cx + ax / sc, wy0 = st.cy + ay / sc;
      var anchor = L.hitTest(c.layout, wx0, wy0), fx = 0.5, fy = 0.5;
      if (anchor) { var k = c.byId[anchor]; fx = (wx0 - k.x) / k.w; fy = (wy0 - k.y) / k.h; }
      else if (c.layout.cards.length) { // nearest card by x
        var best = null, bd = Infinity;
        c.layout.cards.forEach(function (k2) { var d = Math.abs(k2.x + k2.w / 2 - wx0); if (d < bd) { bd = d; best = k2; } });
        anchor = best.id;
      }
      st.band = newBand; st.zoom = newZoom; cache = null;
      var c2 = getCache(), target = anchor ? nodeAtBand(anchor, newBand, c2.byId) : null, ns2 = scale();
      if (target) { st.cx = target.x + fx * target.w - ax / ns2; st.cy = target.y + fy * target.h - ay / ns2; }
      else { st.cx = -MARGIN; st.cy = -topPad(newBand); }
      if (hooks.band) hooks.band(BANDS[newBand], newBand);
    }

    // ------------------------------------------------------------ thumbnails
    var bitmaps = {}, bitmapOrder = [];  // key -> {state, bmp, tries}
    var detail = {};                     // node id -> {state, candidate}
    var queue = [], inflight = 0, MAX_INFLIGHT = 4, retryTimers = 0;
    function thumbUrl(id, name) { return api + '/thumb?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name); }
    function pump() {
      while (inflight < MAX_INFLIGHT && queue.length) { var job = queue.shift(); inflight += 1; job(); }
    }
    function done() { inflight -= 1; pump(); }
    function wantThumb(id, name) {
      var key = id + '\u0000' + name, rec = bitmaps[key];
      if (rec) return rec;
      rec = bitmaps[key] = { state: 'queued', bmp: null, tries: 0 };
      var attempt = function () {
        fetch(thumbUrl(id, name)).then(function (res) {
          if (res.status === 202) { rec.state = 'pending'; rec.tries += 1; done();
            if (rec.tries > 12) { rec.state = 'failed'; invalidate(); return; }
            retryTimers += 1;
            setTimeout(function () { retryTimers -= 1; queue.push(attempt); pump(); }, Math.min(4000, 250 * Math.pow(1.6, rec.tries - 1)));
            invalidate(); return null; }
          if (!res.ok) { rec.state = 'failed'; done(); invalidate(); return null; }
          return res.blob().then(function (b) { return createImageBitmap(b); }).then(function (bmp) {
            rec.bmp = bmp; rec.state = 'ready'; thumbsLoaded += 1; bitmapOrder.push(key); evict(); done(); invalidate();
          });
        }).catch(function () { if (rec.state !== 'pending') { rec.state = 'failed'; done(); invalidate(); } });
      };
      queue.push(attempt); pump();
      return rec;
    }
    function evict() {
      while (bitmapOrder.length > 400) {
        var k = bitmapOrder.shift(), r = bitmaps[k];
        if (r && r.bmp) { try { r.bmp.close(); } catch (_) { /* already closed */ } }
        delete bitmaps[k];
      }
    }
    function wantDetail(id) { // newest candidate image of a node with no selected image
      var d = detail[id];
      if (d) return d;
      d = detail[id] = { state: 'queued', candidate: null };
      queue.push(function () {
        fetch(api + '/node?id=' + encodeURIComponent(id)).then(function (res) { return res.ok ? res.json() : null; }).then(function (body) {
          var imgs = body && body.folders && body.folders.images || [];
          var names = imgs.filter(function (e) { return e && e.kind === 'image' && typeof e.name === 'string'; }).map(function (e) { return e.name; });
          names.sort();
          d.candidate = names.length ? names[names.length - 1] : null;
          d.state = 'ready'; done(); invalidate();
        }).catch(function () { d.state = 'failed'; done(); });
      });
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
      var n = st.graph.nodes[id], r = rollups[id], parts = [n.state];
      if (r && r.total) {
        for (var i = levelOf(id) + 1; i < BANDS.length; i++) {
          var c = r.level[BANDS[i]];
          if (c) parts.push(c + ' ' + BANDS[i] + (c === 1 ? '' : 's'));
        }
      }
      return parts.join(' · ');
    }
    function drawCard(c, sc, px, selected) {
      var n = st.graph.nodes[c.id], k = c.scale, x = c.x, y = c.y, w = c.w, h = c.h;
      var inset = 8 * k, thumbH = h - TEXT_H * k, textX = x + inset, textW = w - 2 * inset;
      roundRect(x, y, w, h, 6 * k); ctx.fillStyle = tok.card; ctx.fill();
      ctx.lineWidth = (selected ? 2.5 : 1) / px; ctx.strokeStyle = selected ? tok.select : tok['card-line']; ctx.stroke();
      ctx.save(); roundRect(x, y, w, h, 6 * k); ctx.clip();
      ctx.fillStyle = stateColor(n.state); ctx.fillRect(x, y, 4 * k, h);
      var small = px * sc * k < 0.34; // too small to read: blocks only
      // thumbnail box
      var tx = textX, ty = y + 4 * k, tw = textW, th = thumbH - 4 * k;
      ctx.fillStyle = tok.placeholder; ctx.globalAlpha = 0.55; ctx.fillRect(tx, ty, tw, th); ctx.globalAlpha = 1;
      var label = null, candidate = false;
      if (!small) {
        var t = thumbFor(c.id);
        if (t) {
          candidate = t.candidate;
          var rec = wantThumb(c.id, t.name);
          if (rec.state === 'ready' && rec.bmp) {
            var ar = rec.bmp.width / rec.bmp.height, bw = tw, bh = tw / ar;
            if (bh > th) { bh = th; bw = th * ar; }
            ctx.drawImage(rec.bmp, tx + (tw - bw) / 2, ty + (th - bh) / 2, bw, bh);
          } else { label = (rec.state === 'failed' ? 'no preview · ' : 'loading · ') + t.name; placeholders += 1; }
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
        if (candidate) marks.push('candidate');
        if (s && s.stale) marks.push('stale');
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
        ctx.save(); ctx.beginPath(); ctx.rect(x, ly, w, TEXT_H * k); ctx.clip();
        ctx.textBaseline = 'alphabetic'; ctx.fillStyle = tok.ink;
        var tl = wrapped(c.id + ':t', 12 * k, 600, n.title || c.id, textW, 1);
        ctx.font = font(12 * k, 600); if (tl[0]) ctx.fillText(tl[0], textX, ly + 14 * k);
        var sum = s && s.text ? s.text : '';
        if (sum) {
          ctx.fillStyle = tok.muted;
          var sl = wrapped(c.id + ':s', 10.5 * k, 400, sum, textW, 2);
          ctx.font = font(10.5 * k, 400);
          for (var j = 0; j < sl.length; j++) ctx.fillText(sl[j], textX, ly + (27 + 11.5 * j) * k);
        }
        ctx.fillStyle = tok.muted;
        var ct = wrapped(c.id + ':c', 9.5 * k, 400, countsText(c.id), textW, 1);
        ctx.font = font(9.5 * k, 400); if (ct[0]) ctx.fillText(ct[0], textX, ly + 56 * k);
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
      visibleIds = []; firstFullId = null; placeholders = 0;
      if (st.graph) {
        var c = getCache();
        ctx.setTransform(px, 0, 0, px, -st.cx * px, -st.cy * px);
        var vx0 = st.cx, vy0 = st.cy, vx1 = st.cx + vw / sc, vy1 = st.cy + vh / sc;
        var textOk = sc * 11 >= 4.5;
        // frames, outermost first
        for (var f = c.frames.length - 1; f >= 0; f--) {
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
              if (lab[0]) ctx.fillText(lab[0], fx + 6, fr.top + 14); ctx.restore();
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
          drawCard(k, sc, dpr, !!sel[k.id]);
        });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      lastDrawMs = performance.now() - t0;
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
      applyZoom(b === 0 ? 1 : ZOOM_AT[b], vw / 2, vh / 2); drawNow();
    }
    function toWorld(x, y) { var sc = scale(); return { x: st.cx + x / sc, y: st.cy + y / sc }; }
    function hitAt(x, y) { var w = toWorld(x, y); return L.hitTest(getCache().layout, w.x, w.y); }
    function setSelection(ids) {
      st.selected = (ids || []).filter(function (id) { return st.graph && st.graph.nodes[id]; });
      if (hooks.select) hooks.select(st.selected.slice());
      drawNow();
    }
    function selectAt(x, y) { var id = hitAt(x, y); setSelection(id ? [id] : []); return id; }
    function cardRect(id) {
      var k = getCache().byId[id], sc = scale();
      return k ? { x: (k.x - st.cx) * sc, y: (k.y - st.cy) * sc, w: k.w * sc, h: k.h * sc } : null;
    }
    function cardInfo(id) { var k = getCache().byId[id]; return k ? { x: k.x, y: k.y, w: k.w, h: k.h, lane: k.lane, scale: k.scale } : null; }
    function reveal(id) {
      var k = getCache().byId[id], sc = scale(); if (!k) return;
      if (k.x < st.cx) st.cx = k.x - 24 / sc; else if (k.x + k.w > st.cx + vw / sc) st.cx = k.x + k.w - vw / sc + 24 / sc;
      if (k.y < st.cy) st.cy = k.y - 24 / sc; else if (k.y + k.h > st.cy + vh / sc) st.cy = k.y + k.h - vh / sc + 24 / sc;
      drawNow();
    }
    function setOrder(order) { st.order = order === 'audience' ? 'audience' : 'causal'; cache = null; drawNow(); }

    var drag = null;
    canvas.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      var r = canvas.getBoundingClientRect(), dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY;
      zoomBy(Math.exp(-Math.max(-400, Math.min(400, dy)) * 0.0047), ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
    canvas.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return;
      var r = canvas.getBoundingClientRect();
      drag = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, sx: ev.clientX - r.left, sy: ev.clientY - r.top, moved: false };
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic pointer */ }
      canvas.focus({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.abs(ev.clientX - drag.x0) + Math.abs(ev.clientY - drag.y0) < 4) return; // a click, not a drag
        drag.moved = true;
      }
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      drag.x = ev.clientX; drag.y = ev.clientY;
      panBy(dx, dy);
    });
    function end(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var d = drag; drag = null;
      try { canvas.releasePointerCapture(ev.pointerId); } catch (_) { /* not captured */ }
      if (!d.moved && ev.type === 'pointerup') selectAt(d.sx, d.sy);
    }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    root.addEventListener('resize', function () { resize(); });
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
      cardRect: cardRect, cardInfo: cardInfo, hitAt: hitAt, toWorld: toWorld,
      getLayout: function () { return getCache().layout; }, getGraph: function () { return st.graph; },
      onSelect: function (fn) { hooks.select = fn; }, onBand: function (fn) { hooks.band = fn; },
      stats: function () {
        var c = getCache();
        return { band: st.band, bandName: BANDS[st.band], zoom: st.zoom, scale: scale(), cam: { x: st.cx, y: st.cy },
          cards: c.layout.cards.length, frames: c.layout.frames.length, wires: c.layout.wires.length, wiresByKind: c.wiresByKind,
          lanes: c.layout.lanes, selected: st.selected.slice(), drawMs: lastDrawMs, thumbsLoaded: thumbsLoaded,
          placeholders: placeholders, thumbPx: st.thumbPx, order: st.order, visible: visibleIds.length, firstCardId: firstFullId || visibleIds[0] || null };
      },
    };
  }

  root.StoryGraphCanvas = { create: create, wrapText: wrapText, fitOneLine: fitOneLine };
})(typeof self !== 'undefined' ? self : this);
