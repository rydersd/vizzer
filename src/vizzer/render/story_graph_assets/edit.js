'use strict';
// Story graph editing, pure part: each gesture becomes the `ops` to POST to /api/story-graph/apply.
// No DOM, no network, never mutates its input. The server decides; nothing here is applied locally.
//
// Browser global `StoryGraphEdit`; in Node it is `module.exports`.
(function (root) {
  var LEVELS = ['movement', 'scene', 'beat', 'shot', 'angle'];
  var KINDS = ['causal', 'audience', 'cut', 'related'];
  var LANE_SLACK = 12; // world units: half the gap between lanes

  function levelIdx(node) { return LEVELS.indexOf(node && node.level); }
  function childrenOf(graph, parent) {
    return Object.keys(graph.nodes).map(function (id) { return graph.nodes[id]; })
      .filter(function (n) { return n.parent === parent; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
  }
  function groupOf(graph, id) {
    var list = graph.alternates || [];
    for (var i = 0; i < list.length; i++) if ((list[i].members || []).indexOf(id) >= 0) return list[i];
    return null;
  }
  function byId(layout) { var m = {}; layout.cards.forEach(function (c) { m[c.id] = c; }); return m; }
  function inside(c, x, y) { return x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h; }
  function frameHasX(layout, id, x) {
    for (var i = 0; i < layout.frames.length; i++) {
      var f = layout.frames[i];
      if (f.id !== id) continue;
      for (var s = 0; s < f.segments.length; s++) if (x >= f.segments[s].x && x < f.segments[s].x + f.segments[s].w) return true;
    }
    return false;
  }
  function laneAt(layout, y) { // lane the pointer is over; one past the last opens a new lane
    var top = {}, bot = {}, best = null, last = -1;
    layout.cards.forEach(function (c) {
      top[c.lane] = top[c.lane] === undefined ? c.y : Math.min(top[c.lane], c.y);
      bot[c.lane] = Math.max(bot[c.lane] === undefined ? -Infinity : bot[c.lane], c.y + c.h);
      if (c.lane > last) last = c.lane;
    });
    Object.keys(top).map(Number).sort(function (a, b) { return a - b; }).forEach(function (l) {
      if (y >= top[l] - LANE_SLACK) best = l;
    });
    if (best === null) return 0;
    if (best === last && y > bot[last] + LANE_SLACK) return layout.lanes;
    return best;
  }

  // Where among `sibs` (graph siblings, in order, self excluded) the drop lands: before the first
  // sibling whose card sits right of the pointer, else at the end.
  function slotAmong(sibs, cardsById, x, skip) {
    var target = null;
    sibs.forEach(function (s) {
      var c = cardsById[s.id];
      if (skip && skip.indexOf(s.id) >= 0) return;
      if (c && c.x + c.w / 2 > x && (!target || cardsById[target.id].x + cardsById[target.id].w / 2 > c.x + c.w / 2)) target = s;
    });
    return target ? sibs.indexOf(target) : sibs.length;
  }

  // d = {id, x, y, order}: x, y in layout (world) coordinates; order is the active order kind.
  function dropOps(graph, layout, d) {
    var node = graph && graph.nodes && graph.nodes[d.id];
    if (!node || !layout) return [];
    var cards = byId(layout), self = cards[d.id], x = d.x, y = d.y, ops = [];
    var kind = d.order === 'audience' ? 'audience' : 'causal';
    if (self && inside(self, x, y)) return [];
    var sameParent = self && (node.parent == null ? node.level === 'movement' : frameHasX(layout, node.parent, x));
    if (sameParent) {
      var sibs = childrenOf(graph, node.parent).filter(function (n) { return n.id !== node.id; });
      var mates = (groupOf(graph, node.id) || { members: [] }).members; // group mates share this column
      var at = slotAmong(sibs, cards, x, mates);
      var cur = childrenOf(graph, node.parent).filter(function (n) {
        return (n.order || 0) < (node.order || 0) || ((n.order || 0) === (node.order || 0) && n.id < node.id);
      }).length;
      if (at !== cur) ops.push({ op: 'move_node', id: node.id, parent: node.parent, order: at });
      var lane = laneAt(layout, y);
      if (lane !== self.lane && !groupOf(graph, node.id)) ops.push({ op: 'set_lane', id: node.id, order_kind: kind, lane: lane });
      return ops;
    }
    // another parent: a frame under the pointer whose level is exactly one above the node's
    var want = levelIdx(node) - 1;
    if (want < 0) return [];
    var frame = null;
    layout.frames.forEach(function (f) {
      if (!frame && graph.nodes[f.id] && levelIdx(graph.nodes[f.id]) === want && frameHasX(layout, f.id, x) && f.id !== node.id) frame = f;
    });
    if (!frame) return [];
    var kids = childrenOf(graph, frame.id).filter(function (n) { return n.id !== node.id; });
    return [{ op: 'move_node', id: node.id, parent: frame.id, order: slotAmong(kids, cards, x) }];
  }

  function layoutLib() {
    if (typeof module !== 'undefined' && module.exports) return require('./layout.js');
    return root.StoryGraphLayout;
  }
  function drawnSequence(layout) {
    return layout.cards.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1); })
      .map(function (c) { return c.id; }).join('\u0001');
  }
  // The graph as it would be after one move_node, renumbering siblings the way the store does.
  function afterMove(graph, op) {
    var g = { nodes: {} };
    Object.keys(graph).forEach(function (k) { if (k !== 'nodes') g[k] = graph[k]; });
    Object.keys(graph.nodes).forEach(function (id) { g.nodes[id] = Object.assign({}, graph.nodes[id]); });
    var sibs = childrenOf(graph, op.parent).filter(function (n) { return n.id !== op.id; }).map(function (n) { return n.id; });
    sibs.splice(Math.min(op.order, sibs.length), 0, op.id);
    sibs.forEach(function (id, i) { g.nodes[id].order = i; });
    return g;
  }
  // dropOps plus the check that a reorder is visible: the layout orders linked nodes by their links, so a
  // structural reorder among them would change nothing on screen. ctx = {order, band, thumbPx}.
  function dropPlan(graph, layout, d, ctx) {
    var ops = dropOps(graph, layout, d), node = graph && graph.nodes && graph.nodes[d.id];
    if (!node) return { ops: ops, message: null };
    var kind = d.order === 'audience' ? 'audience' : 'causal', hidden = false;
    var kept = ops.filter(function (op) {
      if (op.op !== 'move_node' || op.parent !== node.parent) return true;
      var lib = layoutLib(), o = { order: (ctx && ctx.order) || kind, band: ctx && ctx.band, thumbPx: ctx && ctx.thumbPx };
      var before = drawnSequence(lib.layoutTimeline(graph, o)), after = drawnSequence(lib.layoutTimeline(afterMove(graph, op), o));
      if (before !== after) return true;
      hidden = true;
      return false;
    });
    var message = null;
    if (hidden) message = kept.length ? 'The lane changes; the order stays as set by its ' + kind + ' links.'
      : 'This order is set by its ' + kind + ' links; rewire to change it.';
    return { ops: kept, message: message };
  }

  function wireOps(graph, w) {
    var nodes = graph.nodes || {}, groups = graph.alternates || [];
    if (KINDS.indexOf(w.kind) < 0 || !nodes[w.from] || !nodes[w.to] || w.from === w.to) return [];
    var gf = groupOf(graph, w.from), gt = groupOf(graph, w.to);
    if (gf && gt && gf.id === gt.id) return [];
    var source = gf ? gf.id : w.from, target = gt ? gt.id : w.to;
    if (source === target) return [];
    var dup = (graph.links || []).some(function (l) {
      if (l.kind !== w.kind) return false;
      if (l.source === source && l.target === target) return true;
      return w.kind === 'related' && l.source === target && l.target === source;
    });
    if (dup) return [];
    var op = { op: 'add_link', source: source, target: target, kind: w.kind };
    if (typeof w.label === 'string' && w.label) op.label = w.label;
    void groups;
    return [op];
  }

  function groupOps(graph, ids) {
    var nodes = graph.nodes || {}, list = (ids || []).filter(function (v, i, a) { return a.indexOf(v) === i; });
    if (list.length < 2) return { error: 'Select at least two nodes to group as alternates.' };
    for (var i = 0; i < list.length; i++) if (!nodes[list[i]]) return { error: 'A selected node no longer exists.' };
    var first = nodes[list[0]];
    if (list.some(function (id) { return nodes[id].level !== first.level; })) return { error: 'Alternates must all be at one level.' };
    if (list.some(function (id) { return nodes[id].parent !== first.parent; })) return { error: 'Alternates must share one parent.' };
    if (list.some(function (id) { return groupOf(graph, id); })) return { error: 'A selected node is already in an alternate group.' };
    list.sort(function (a, b) { return (nodes[a].order || 0) - (nodes[b].order || 0) || (a < b ? -1 : 1); });
    return [{ op: 'group_alternates', members: list }];
  }

  function chooseOps(graph, id) {
    var g = groupOf(graph, id);
    if (!g || g.chosen === id) return [];
    return [{ op: 'choose_alternate', id: g.id, chosen: id }];
  }

  function addChildOps(graph, parentId, title) {
    var nodes = graph.nodes || {}, level;
    if (parentId == null) level = 'movement';
    else {
      var p = nodes[parentId];
      if (!p) return { error: 'That node no longer exists.' };
      var i = levelIdx(p);
      if (i < 0 || i >= LEVELS.length - 1) return { error: 'An angle cannot hold sub-nodes.' };
      level = LEVELS[i + 1];
    }
    var t = typeof title === 'string' ? title.trim() : '';
    return [{ op: 'add_node', level: level, title: t || 'New ' + level, parent: parentId == null ? null : parentId }];
  }

  // Add a card from one edge of a hovered card. side: 'left' | 'right' (next in line) or 'top' | 'bottom' (a branch lane).
  // ctx = {order: active order kind, lane: the hovered card's lane as drawn}. One batch, so one undo: {ops} or {error}.
  var SIDES = ['left', 'right', 'top', 'bottom'], NEW_REF = 'edge-new';
  function edgeAddOps(graph, id, side, ctx) {
    var nodes = (graph && graph.nodes) || {}, node = nodes[id];
    if (!node) return { error: 'That node no longer exists.' };
    if (SIDES.indexOf(side) < 0) return { error: 'Unknown edge.' };
    var kind = ctx && ctx.order === 'audience' ? 'audience' : 'causal', lane = ctx && ctx.lane > 0 ? Math.floor(ctx.lane) : 0;
    var group = groupOf(graph, id), branch = side === 'top' || side === 'bottom';
    if (branch && group) return { error: 'Alternates already stack in lanes; add beside the group instead.' };
    var sibs = childrenOf(graph, node.parent).filter(function (n) { return n.level === node.level; });
    var ids = sibs.map(function (n) { return n.id; });
    var span = group ? group.members.map(function (m) { return ids.indexOf(m); }).filter(function (i) { return i >= 0; }) : [ids.indexOf(id)];
    var lo = Math.min.apply(null, span), hi = Math.max.apply(null, span);
    var links = (graph.links || []).filter(function (l) { return l.kind === kind; });
    // The cards drawn directly before and after the hovered unit, from the layout of the active order (link-list order
    // means nothing). A group's cards share a column; a link into or out of a group names the group.
    var layout = layoutLib().layoutTimeline(graph, { order: kind, band: levelIdx(node), thumbPx: (ctx && ctx.thumbPx) || 64 });
    var cols = {}, xs = [];
    layout.cards.forEach(function (c) { if (!cols[c.x]) { cols[c.x] = []; xs.push(c.x); } cols[c.x].push(c.id); });
    xs.sort(function (p, q) { return p - q; });
    function ends(cid) { var g = groupOf(graph, cid); return g ? [cid, g.id] : [cid]; }
    var at = -1;
    xs.forEach(function (x, i) { if (cols[x].indexOf(id) >= 0) at = i; });
    function drawn(i) { // the card in column i (every card of the band is one level; a neighbour may sit under another parent)
      var col = cols[xs[i]];
      return col && col[0] && graph.nodes[col[0]] ? col[0] : null;
    }
    var prevCard = at > 0 ? drawn(at - 1) : null, nextCard = at >= 0 && at < xs.length - 1 ? drawn(at + 1) : null;
    function between(from, to) { // the link joining two drawn cards, with its own endpoints
      if (!from || !to) return null;
      var f = ends(from), t = ends(to);
      for (var i = 0; i < links.length; i++) if (f.indexOf(links[i].source) >= 0 && t.indexOf(links[i].target) >= 0) return links[i];
      return null;
    }
    function endOf(cid) { var g = groupOf(graph, cid); return g ? g.id : cid; }
    var before = between(prevCard, id), after = between(id, nextCard);
    var ops = [{ op: 'add_node', level: node.level, title: 'New ' + node.level, parent: node.parent == null ? null : node.parent, ref: NEW_REF }];
    var me = '@' + NEW_REF;
    function link(source, target, label) {
      var op = { op: 'add_link', source: source, target: target, kind: kind };
      if (label) op.label = label;
      return op;
    }
    function splice(l) { // A->B becomes A->new->B, keeping the link's own endpoints (a group id stays the group id)
      ops.push({ op: 'remove_link', id: l.id }, link(l.source, me, l.label), link(me, l.target));
    }
    function placeBefore() { // directly before the hovered card (or its group)
      if (lo > 0) ops[0].after = ids[lo - 1]; else ops.push({ op: 'move_node', id: me, parent: node.parent == null ? null : node.parent, order: 0 });
    }
    if (side === 'right') {
      ops[0].after = ids[hi];
      if (after) splice(after);
    } else if (side === 'left') {
      placeBefore();
      if (before) splice(before);
    } else {
      var prev = prevCard ? (before ? before.source : endOf(prevCard)) : null;
      var next = nextCard ? (after ? after.target : endOf(nextCard)) : null;
      if (side === 'bottom') ops[0].after = id; else placeBefore();
      if (prev) ops.push(link(prev, me));
      if (next) ops.push(link(me, next));
      if (side === 'bottom') ops.push({ op: 'set_lane', id: me, order_kind: kind, lane: lane + 1 });
      else if (lane > 0) ops.push({ op: 'set_lane', id: me, order_kind: kind, lane: lane - 1 });
      else ops.push({ op: 'set_lane', id: me, order_kind: kind, lane: 0 }, { op: 'set_lane', id: id, order_kind: kind, lane: 1 }); // pinned, or the fork rule would push the new card down
      return { ops: ops };
    }
    if (lane > 0 && !group) ops.push({ op: 'set_lane', id: me, order_kind: kind, lane: lane });
    return { ops: ops };
  }

  function deleteOps(graph, id) {
    if (!graph.nodes || !graph.nodes[id]) return { ops: [], needsConfirm: false, childCount: 0 };
    var n = childrenOf(graph, id).length;
    return { ops: [{ op: 'delete_node', id: id }], needsConfirm: n > 0, childCount: n };
  }

  function renameOps(graph, id, title) {
    var n = graph.nodes && graph.nodes[id];
    var t = typeof title === 'string' ? title.trim() : '';
    if (!n || !t || t === String(n.title == null ? '' : n.title).trim()) return [];
    return [{ op: 'rename_node', id: id, title: t }];
  }

  function cardsInRect(layout, r) {
    var x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
    return layout.cards.filter(function (c) { return c.x < x1 && c.x + c.w > x0 && c.y < y1 && c.y + c.h > y0; })
      .map(function (c) { return c.id; });
  }
  function toggleSelection(sel, id) {
    return sel.indexOf(id) >= 0 ? sel.filter(function (s) { return s !== id; }) : sel.concat([id]);
  }
  function unionSelection(a, b) { return a.concat(b.filter(function (id) { return a.indexOf(id) < 0; })); }

  var api = { LEVELS: LEVELS, KINDS: KINDS, dropOps: dropOps, dropPlan: dropPlan, wireOps: wireOps, groupOps: groupOps, chooseOps: chooseOps,
    addChildOps: addChildOps, edgeAddOps: edgeAddOps, deleteOps: deleteOps, renameOps: renameOps, cardsInRect: cardsInRect,
    toggleSelection: toggleSelection, unionSelection: unionSelection, groupOf: groupOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoryGraphEdit = api;
})(typeof self !== 'undefined' ? self : this);
