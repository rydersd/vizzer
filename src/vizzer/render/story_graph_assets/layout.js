'use strict';
// Story graph timeline layout. Pure: no DOM, no I/O, never mutates its input.
//
// Coordinates: x grows left to right (one column per step of the timeline),
// lane 0 (the main line) has its top edge at y = 0 and lanes 1..n are stacked
// below it, y growing downward. A card occupies [x, x+w) x [y, y+h); `lane`
// is its lane number, `scale` is 2 for the chosen member of an alternate group
// and 1 otherwise. A frame is one box per segment: [seg.x, seg.x+seg.w) wide,
// spanning lanes laneMin..laneMax (the canvas derives its y extent from the
// cards' lane rows).
//
// Ordering: band-level nodes start in hierarchy order (depth-first by `order`, then id). Links
// of the active kind (and `cut` between angles of one shot at the angle band) become
// constraints, applied by Kahn's algorithm with the lowest hierarchy index first. When a cycle
// leaves nothing ready, the lowest-index node left goes next and its remaining incoming links
// are ignored for ordering; they are still returned as wires. Alternate members' stored lanes
// are ignored (the chosen member, else the first, takes the main line); a group's column sits
// at its earliest member. Descendants of unplaced nodes are hidden along with the nodes.
//
// Loaded as a browser <script> it defines the global `StoryGraphLayout`; in
// Node it is `module.exports`.
(function (root) {
  var BANDS = ['movement', 'scene', 'beat', 'shot', 'angle'];
  // lowest zoom that maps to each band: bandForZoom(ZOOM_AT[i]) === i (band 0 starts at 0).
  var ZOOM_AT = [0, 1, 2, 3, 4].map(function (i) { return i === 0 ? 0 : Math.pow(2, i - 0.5); });
  var COL_GAP = 40;
  var LANE_GAP = 24;
  var PAD = 8;
  var TEXT_H0 = 64;
  var IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|svg|heic)$/i;

  function bandIndex(band) {
    if (typeof band === 'number' && band >= 0 && band < BANDS.length) return Math.floor(band);
    var i = BANDS.indexOf(band);
    return i < 0 ? 0 : i;
  }

  function bandForZoom(zoom) {
    var b = 0;
    if (!(zoom > 0)) return 0;
    for (var i = 1; i < ZOOM_AT.length; i++) if (zoom >= ZOOM_AT[i]) b = i;
    return b;
  }

  // ---- small binary min-heap of [key, id] ----
  function heapPush(h, key, id) {
    h.push([key, id]);
    var i = h.length - 1;
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (less(h[i], h[p])) { var t = h[i]; h[i] = h[p]; h[p] = t; i = p; } else break;
    }
  }
  function less(a, b) { return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]); }
  function heapPop(h) {
    var top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      var i = 0, n = h.length;
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < n && less(h[l], h[m])) m = l;
        if (r < n && less(h[r], h[m])) m = r;
        if (m === i) break;
        var t = h[i]; h[i] = h[m]; h[m] = t; i = m;
      }
    }
    return top;
  }

  function cmpSiblings(nodes) {
    return function (a, b) {
      var oa = nodes[a].order || 0, ob = nodes[b].order || 0;
      if (oa !== ob) return oa - ob;
      return a < b ? -1 : a > b ? 1 : 0;
    };
  }

  function layoutTimeline(graph, opts) {
    opts = opts || {};
    var orderKind = opts.order === 'audience' ? 'audience' : 'causal';
    var bi = bandIndex(opts.band);
    var thumbPx = opts.thumbPx > 0 ? opts.thumbPx : 64;
    var TEXT_H = opts.textH > 0 ? opts.textH : TEXT_H0; // room under the picture for the title, summary and counts
    var nodes = (graph && graph.nodes) || {};
    var links = (graph && graph.links) || [];
    var alternates = (graph && graph.alternates) || [];
    var levelIdx = {};
    BANDS.forEach(function (b, i) { levelIdx[b] = i; });
    var ids = Object.keys(nodes);
    var cmp = cmpSiblings(nodes);

    var unplacedSet = {};
    ((graph && graph.unplaced) || []).forEach(function (id) { unplacedSet[id] = true; });

    // parent chain with a visited set (cyclic parents terminate)
    function chainOf(id) {
      var out = [], seen = {};
      seen[id] = true;
      var p = nodes[id] && nodes[id].parent;
      while (p != null && nodes[p] && !seen[p]) { out.push(p); seen[p] = true; p = nodes[p].parent; }
      return out;
    }
    function isUnplaced(id) {
      if (unplacedSet[id]) return true;
      var c = chainOf(id);
      for (var i = 0; i < c.length; i++) if (unplacedSet[c[i]]) return true;
      return false;
    }

    // children map (placed nodes only), sorted by order then id
    var children = {};
    var placed = ids.filter(function (id) { return !isUnplaced(id); });
    placed.forEach(function (id) {
      var p = nodes[id].parent;
      if (p != null && nodes[p] && p !== id) (children[p] = children[p] || []).push(id);
    });
    Object.keys(children).forEach(function (k) { children[k].sort(cmp); });

    // hierarchy order: depth-first from movements, then any unreached nodes (cyclic parents)
    var visited = {}, hIndex = {}, cardList = [];
    function dfs(start) {
      var stack = [start];
      while (stack.length) {
        var id = stack.pop();
        if (visited[id]) continue;
        visited[id] = true;
        if (levelIdx[nodes[id].level] === bi) { hIndex[id] = cardList.length; cardList.push(id); }
        var ch = children[id];
        if (ch) for (var i = ch.length - 1; i >= 0; i--) if (!visited[ch[i]]) stack.push(ch[i]);
      }
    }
    var rootIds = placed.filter(function (id) {
      var p = nodes[id].parent;
      return p == null || !nodes[p];
    }).sort(function (a, b) {
      var la = levelIdx[nodes[a].level] || 0, lb = levelIdx[nodes[b].level] || 0;
      return la !== lb ? la - lb : cmp(a, b);
    });
    rootIds.forEach(dfs);
    placed.slice().sort(function (a, b) {
      var la = levelIdx[nodes[a].level] || 0, lb = levelIdx[nodes[b].level] || 0;
      return la !== lb ? la - lb : cmp(a, b);
    }).forEach(function (id) { if (!visited[id]) dfs(id); });

    var isCard = {};
    cardList.forEach(function (id) { isCard[id] = true; });

    // ancestors above the band, and descendants by ancestor, for each card
    var ancestors = {}, descendantsOf = {};
    cardList.forEach(function (id) {
      var anc = chainOf(id).filter(function (a) { return levelIdx[nodes[a].level] < bi; });
      ancestors[id] = anc;
      anc.forEach(function (a) { (descendantsOf[a] = descendantsOf[a] || []).push(id); });
    });
    function bandAncestor(id) {
      if (isCard[id]) return id;
      var c = chainOf(id);
      for (var i = 0; i < c.length; i++) if (isCard[c[i]]) return c[i];
      return null;
    }

    // alternate groups: first group wins per node; need >= 2 card members
    var groupById = {}, groupOfCard = {}, groups = [];
    alternates.forEach(function (g) {
      groupById[g.id] = g;
      var members = (g.members || []).filter(function (m) { return isCard[m] && !groupOfCard[m]; });
      if (members.length < 2) return;
      var chosen = members.indexOf(g.chosen) >= 0 ? g.chosen : null;
      var ordered = [chosen || members[0]].concat(members.filter(function (m) { return m !== (chosen || members[0]); }));
      var rec = { id: g.id, members: ordered, chosen: chosen };
      members.forEach(function (m) { groupOfCard[m] = rec; });
      groups.push(rec);
    });

    // units: one per group (placed at its earliest member) or per ungrouped card
    var unitOf = {}, unitList = [];
    cardList.forEach(function (id) {
      var g = groupOfCard[id];
      if (g) {
        if (g.unit === undefined) {
          g.unit = unitList.length;
          unitList.push({ group: g, cards: g.members, key: Infinity });
        }
        unitOf[id] = g.unit;
        unitList[g.unit].key = Math.min(unitList[g.unit].key, hIndex[id]);
      } else {
        unitOf[id] = unitList.length;
        unitList.push({ group: null, cards: [id], key: hIndex[id] });
      }
    });

    // resolve a link end: every band-level card it covers, and the single card a wire attaches to
    function allCards(id) {
      if (groupById[id]) {
        var out = [];
        (groupById[id].members || []).forEach(function (m) { out = out.concat(allCards(m)); });
        return out;
      }
      if (!nodes[id]) return [];
      if (isCard[id]) return [id];
      var a = bandAncestor(id);
      if (a) return [a];
      return descendantsOf[id] ? descendantsOf[id].slice() : [];
    }

    // Links that order the timeline: the active kind, plus `cut` between angles of one
    // shot at the angle band. Everything else is still returned as a wire.
    function orders(k) { return k === orderKind || (bi === BANDS.length - 1 && k === 'cut'); }
    var orderLinks = links.filter(function (lk) {
      if (lk.kind === orderKind) return true;
      if (!orders(lk.kind)) return false;
      var f = allCards(lk.source), t = allCards(lk.target);
      return f.length === 1 && t.length === 1 && nodes[f[0]].parent === nodes[t[0]].parent;
    });

    // ordering graph over units plus one virtual join node per link
    var adj = [], indeg = [], key = [];
    unitList.forEach(function (u, i) { adj[i] = []; indeg[i] = 0; key[i] = u.key; });
    orderLinks.forEach(function (lk) {
      var S = {}, T = {}, sU = [], tU = [];
      allCards(lk.source).forEach(function (c) { var u = unitOf[c]; if (!S[u]) { S[u] = true; sU.push(u); } });
      allCards(lk.target).forEach(function (c) { var u = unitOf[c]; if (!T[u]) { T[u] = true; tU.push(u); } });
      if (!sU.length || !tU.length) return;
      for (var i = 0; i < sU.length; i++) if (T[sU[i]]) return;
      var v = adj.length;
      adj.push([]); indeg.push(0); key.push(-1);
      sU.forEach(function (u) { adj[u].push(v); indeg[v] += 1; });
      tU.forEach(function (u) { adj[v].push(u); indeg[u] += 1; });
    });
    // Kahn's algorithm, lowest hierarchy index first. On a cycle (nothing ready) the
    // lowest-index unit left goes next and its remaining incoming edges are ignored.
    var heap = [], sequence = [], done = [], ptr = 0;
    for (var n = 0; n < adj.length; n++) if (indeg[n] === 0) heapPush(heap, key[n], n);
    while (sequence.length < unitList.length) {
      var cur;
      if (heap.length) {
        cur = heapPop(heap)[1];
        if (done[cur]) continue;
      } else {
        while (done[ptr]) ptr++;
        cur = ptr;
      }
      done[cur] = true;
      if (cur < unitList.length) sequence.push(cur);
      for (var e = 0; e < adj[cur].length; e++) {
        var nx = adj[cur][e];
        if (!done[nx] && --indeg[nx] === 0) heapPush(heap, key[nx], nx);
      }
    }

    // card geometry
    function hasImage(id) {
      var s = nodes[id].selected || [];
      for (var i = 0; i < s.length; i++) if (typeof s[i] === 'string' && IMAGE_RE.test(s[i])) return true;
      return false;
    }
    var colOfUnit = {};
    sequence.forEach(function (u, i) { colOfUnit[u] = i; });
    var colLane = []; // per column: {lane: true}
    var laneOf = {}, scaleOf = {};
    sequence.forEach(function (u, c) {
      var unit = unitList[u], occ = {};
      if (unit.group) {
        unit.cards.forEach(function (id, i) {
          laneOf[id] = i;
          scaleOf[id] = id === unit.group.chosen ? 2 : 1;
          occ[i] = true;
        });
      } else {
        var id = unit.cards[0], stored = nodes[id].lanes && nodes[id].lanes[orderKind];
        laneOf[id] = (typeof stored === 'number' && stored >= 0) ? Math.floor(stored) : 0;
        scaleOf[id] = 1;
        occ[laneOf[id]] = true;
        unit.fixed = typeof stored === 'number' && stored >= 0;
      }
      colLane[c] = occ;
    });
    // a node with several outgoing links forks one lane per extra target
    var outTargets = {}; // unit -> distinct target units in link order
    orderLinks.forEach(function (lk) {
      var from = allCards(lk.source);
      var to = allCards(lk.target);
      if (!from.length || !to.length) return;
      var fu = unitOf[from[from.length - 1]], list = (outTargets[fu] = outTargets[fu] || []);
      var tu = unitOf[to[0]];
      if (tu !== fu && list.indexOf(tu) < 0) list.push(tu);
    });
    sequence.forEach(function (u) {
      var list = outTargets[u];
      if (!list || list.length < 2) return;
      var ca = colOfUnit[u];
      for (var i = 1; i < list.length; i++) {
        var tu = list[i], unit = unitList[tu];
        if (unit.group || unit.fixed || unit.forked) continue;
        var ct = colOfUnit[tu];
        if (ct <= ca) continue;
        var lane = 1;
        for (;; lane++) {
          var free = true;
          for (var c = ca + 1; c <= ct && free; c++) if (colLane[c][lane]) free = false;
          if (free) break;
        }
        var id = unit.cards[0];
        delete colLane[ct][laneOf[id]];
        laneOf[id] = lane;
        colLane[ct][lane] = true;
        unit.forked = true;
      }
    });

    var dims = {};
    var laneH = [], maxLane = -1;
    cardList.forEach(function (id) {
      var thumb = hasImage(id) ? 2 * thumbPx : thumbPx;
      var s = scaleOf[id];
      dims[id] = { w: (Math.max(thumb, 2 * thumbPx) + 2 * PAD) * s, h: thumb * s + TEXT_H };
      var l = laneOf[id];
      if (l > maxLane) maxLane = l;
      laneH[l] = Math.max(laneH[l] || 0, dims[id].h);
    });
    var emptyH = thumbPx + TEXT_H, laneY = [], y = 0;
    for (var l = 0; l <= maxLane; l++) {
      laneY[l] = y;
      y += (laneH[l] || emptyH) + LANE_GAP;
    }

    var cards = [], colX = [], colW = [], colCards = [], x = 0;
    sequence.forEach(function (u, c) {
      var unit = unitList[u], w = 0;
      unit.cards.forEach(function (id) { w = Math.max(w, dims[id].w); });
      colX[c] = x; colW[c] = w; colCards[c] = unit.cards;
      unit.cards.forEach(function (id) {
        var ch = (children[id] || []).slice();
        cards.push({ id: id, x: x, y: laneY[laneOf[id]], lane: laneOf[id], w: dims[id].w, h: dims[id].h, scale: scaleOf[id], childIds: ch });
      });
      x += w + COL_GAP;
    });
    var width = sequence.length ? x - COL_GAP : 0;
    var colOfCard = {};
    sequence.forEach(function (u, c) { unitList[u].cards.forEach(function (id) { colOfCard[id] = c; }); });

    // frames: one segment per contiguous run of columns holding a descendant
    var frames = [];
    Object.keys(descendantsOf).forEach(function (a) {
      var cols = {}, laneMin = Infinity, laneMax = -Infinity;
      descendantsOf[a].forEach(function (id) {
        cols[colOfCard[id]] = true;
        laneMin = Math.min(laneMin, laneOf[id]);
        laneMax = Math.max(laneMax, laneOf[id]);
      });
      var list = Object.keys(cols).map(Number).sort(function (p, q) { return p - q; });
      var segments = [], s = list[0], prev = list[0];
      function close() { segments.push({ x: colX[s], w: colX[prev] + colW[prev] - colX[s] }); }
      for (var i = 1; i < list.length; i++) {
        if (list[i] === prev + 1) { prev = list[i]; continue; }
        close(); s = prev = list[i];
      }
      close();
      frames.push({ id: a, segments: segments, laneMin: laneMin, laneMax: laneMax });
    });
    frames.sort(function (p, q) { return p.segments[0].x - q.segments[0].x || (levelIdx[nodes[p.id].level] - levelIdx[nodes[q.id].level]) || (p.id < q.id ? -1 : 1); });

    // wires: every link whose ends resolve to cards, plus group fork/rejoin wires
    var wires = [], outCount = {}, hasIn = {}, hasOut = {};
    function endCard(id, asSource) {
      if (groupById[id]) {
        var out = [];
        (groupById[id].members || []).forEach(function (m) { out = out.concat(endCard(m, asSource)); });
        return out;
      }
      var all = allCards(id);
      if (!all.length) return [];
      if (all.length === 1) return all;
      all.sort(function (p, q) { return colOfCard[p] - colOfCard[q] || hIndex[p] - hIndex[q]; });
      return [asSource ? all[all.length - 1] : all[0]];
    }
    var linkWires = [];
    links.forEach(function (lk) {
      var from = endCard(lk.source, true), to = endCard(lk.target, false);
      var grp = !!(groupById[lk.source] || groupById[lk.target]);
      from.forEach(function (f) {
        to.forEach(function (t) {
          if (f === t) return;
          linkWires.push({ from: f, to: t, kind: lk.kind, grp: grp });
          if (orders(lk.kind)) {
            hasOut[f] = true; hasIn[t] = true;
            (outCount[f] = outCount[f] || {})[t] = true;
          }
        });
      });
    });
    linkWires.forEach(function (w) {
      var fan = outCount[w.from] && Object.keys(outCount[w.from]).length > 1;
      wires.push({ from: w.from, to: w.to, kind: w.kind,
        branch: w.grp || laneOf[w.from] !== laneOf[w.to] || (orders(w.kind) && !!fan) });
    });
    groups.forEach(function (g) {
      var c = colOfUnit[g.unit];
      if (c === undefined) return;
      function mainOf(col) {
        var list = colCards[col], pick = null;
        for (var i = 0; i < list.length; i++) if (laneOf[list[i]] === 0) pick = list[i];
        return pick || list[0];
      }
      g.members.forEach(function (m) {
        if (c > 0 && !hasIn[m]) wires.push({ from: mainOf(c - 1), to: m, kind: orderKind, branch: true });
        if (c < sequence.length - 1 && !hasOut[m]) wires.push({ from: m, to: mainOf(c + 1), kind: orderKind, branch: true });
      });
    });

    return { cards: cards, frames: frames, wires: wires, width: width, lanes: maxLane + 1 };
  }

  function hitTest(layout, x, y) {
    var cards = layout && layout.cards;
    if (!cards) return null;
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c.id;
    }
    return null;
  }

  var api = { BANDS: BANDS, ZOOM_AT: ZOOM_AT, layoutTimeline: layoutTimeline, hitTest: hitTest, bandForZoom: bandForZoom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoryGraphLayout = api;
})(typeof self !== 'undefined' ? self : this);
