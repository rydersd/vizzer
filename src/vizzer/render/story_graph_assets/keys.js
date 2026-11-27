'use strict';
// Story graph keyboard navigation, pure part: which card a key lands on. No DOM beyond the element handed to
// typingTarget, no network. Arrows: Left/Right along the timeline (same lane first, else the nearest card on any
// lane), Up/Down to the next/previous lane at the nearest x. Enter goes one band in to the first child, Escape one
// band out to the parent (the layout knows children, the graph knows parents: enterTarget/exitTarget).
//
// Browser global `StoryGraphKeys`; in Node it is `module.exports`.
(function (root) {
  var LEVELS = ['movement', 'scene', 'beat', 'shot', 'angle'];
  var ARROWS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'];

  function mid(c) { return c.x + c.w / 2; }
  function firstOnMainLine(cards) {
    var best = null;
    cards.forEach(function (c) { if (!best || c.lane < best.lane || (c.lane === best.lane && c.x < best.x)) best = c; });
    return best ? best.id : null;
  }
  function nearest(list, score) {
    var best = null, bs = Infinity;
    list.forEach(function (c) { var s = score(c); if (s < bs) { bs = s; best = c; } });
    return best;
  }

  // key: an arrow or Enter. Escape needs parents, which a layout does not have: it returns the same id here.
  function nextSelection(layout, currentId, key) {
    var cards = (layout && layout.cards) || [], cur = null;
    cards.forEach(function (c) { if (c.id === currentId) cur = c; });
    if (ARROWS.indexOf(key) >= 0 && !cur) return firstOnMainLine(cards);
    if (!cur) return null;
    if (key === 'Enter') return cur.childIds && cur.childIds.length ? cur.childIds[0] : cur.id;
    var pick = null;
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      var dir = key === 'ArrowRight' ? 1 : -1;
      var ahead = cards.filter(function (c) { return c !== cur && (c.x - cur.x) * dir > 0; });
      pick = nearest(ahead.filter(function (c) { return c.lane === cur.lane; }), function (c) { return Math.abs(c.x - cur.x); })
        || nearest(ahead, function (c) { return Math.abs(c.x - cur.x) * 1000 + Math.abs(c.lane - cur.lane); });
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      var step = key === 'ArrowDown' ? 1 : -1, lane = null;
      cards.forEach(function (c) { if ((c.lane - cur.lane) * step > 0 && (lane === null || Math.abs(c.lane - cur.lane) < Math.abs(lane - cur.lane))) lane = c.lane; });
      if (lane !== null) pick = nearest(cards.filter(function (c) { return c.lane === lane; }), function (c) { return Math.abs(mid(c) - mid(cur)); });
    }
    return pick ? pick.id : cur.id;
  }

  function levelIdx(node) { return LEVELS.indexOf(node && node.level); }
  // {id, band}: the first child (by order, then id) one level down, or null at the angle level / without children.
  function enterTarget(graph, id) {
    var nodes = (graph && graph.nodes) || {}, n = nodes[id];
    if (!n || levelIdx(n) < 0 || levelIdx(n) >= LEVELS.length - 1) return null;
    var kids = Object.keys(nodes).map(function (k) { return nodes[k]; }).filter(function (k) { return k.parent === id; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return kids.length ? { id: kids[0].id, band: levelIdx(kids[0]) } : null;
  }
  // {id, band}: the parent, or null for a top-level node.
  function exitTarget(graph, id) {
    var nodes = (graph && graph.nodes) || {}, n = nodes[id], p = n && n.parent != null ? nodes[n.parent] : null;
    return p ? { id: p.id, band: levelIdx(p) } : null;
  }

  // Text controls, menus and the help popover keep their own keys.
  function typingTarget(el) {
    if (!el) return false;
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
    return !!(el.closest && el.closest('#sg-help-wrap'));
  }

  var api = { nextSelection: nextSelection, enterTarget: enterTarget, exitTarget: exitTarget, typingTarget: typingTarget, ARROWS: ARROWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StoryGraphKeys = api;
})(typeof self !== 'undefined' ? self : this);
