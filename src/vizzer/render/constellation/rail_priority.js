// ---- left rail: priority, multi-select and right-click promote ----
//
// This file owns NO planning state. Ranks are the engine's (node.pr, from the
// planning overlay applied over the target-reach score); selection is the same
// `bulkSelection` the bulk bar uses; promote/defer go through the same
// /api/plan/bulk-analyze -> bulk-apply flow with the same revision check.
// It loads BEFORE filters.js, so at load time it only declares functions and
// constants; filters.js calls the hooks below while it builds the rail.
var railPrio = {sort: null, anchor: null, info: new Map(), hasRanks: null, ready: false};
const RAIL_EPIC_RANK_RULE = 'Epic and capability rank = the best (lowest) rank among its '
  + 'not-yet-shipped stories; the count is how many of them are ranked. A group whose '
  + 'stories are all shipped has no rank.';

// Checkboxes and the menu need a served page, an enabled planning overlay and
// the priority engine: without ranks a push has no order to change.
function railCanPlan() {
  return SERVED && ACCEPTED_PLAN.enabled === true && ACCEPTED_PLAN.ranked === true;
}
function railPrioHasRanks() {
  if (railPrio.hasRanks === null) railPrio.hasRanks = DATA.nodes.some(node => Number.isInteger(node.pr));
  return railPrio.hasRanks;
}
// Only an explicit choice is kept, so ranks that arrive later still sort the rail.
function railSortMode() { return railPrio.sort || (railPrioHasRanks() ? 'priority' : 'default'); }
function railPrioActive() { return railSortMode() === 'priority'; }

// kind: ranked | shipped | deferred | unranked. Shipped wins over a stale rank.
function railRankInfo(node) {
  const deferred = (ACCEPTED_PLAN.defer || []).includes(node.id);
  if (node.g === 'shipped') return {kind: 'shipped', rank: null, label: 'shipped'};
  if (Number.isInteger(node.pr)) return {kind: 'ranked', rank: node.pr, label: '#' + node.pr};
  return {kind: deferred ? 'deferred' : 'unranked', rank: null, label: deferred ? 'deferred' : 'unranked'};
}
// One line: where the overlay put it versus what the engine score says.
function railWhyRank(node) {
  const info = railRankInfo(node);
  if (info.kind === 'shipped') return 'Shipped: not in the planning order.';
  if (info.kind !== 'ranked') return node.pw ? `Not ranked: ${node.pw}` : 'Not ranked by the planning engine.';
  const order = (ACCEPTED_PLAN.order || []).indexOf(node.id);
  const course = order >= 0 ? `owner order position ${order + 1}`
    : (ACCEPTED_PLAN.promote || []).includes(node.id) ? 'promoted by the owner without an order position'
      : 'no owner order position';
  const score = node.ps == null ? 'no engine score' : `engine score ${node.ps}`;
  return `Rank #${node.pr}: ${course}; ${score}. Owner order is applied first, then score.`;
}
// Epic/capability rank by the stated rule (RAIL_EPIC_RANK_RULE).
function railGroupRankInfo(nodes) {
  const open = nodes.filter(node => node.g !== 'shipped');
  if (!open.length) return {kind: 'shipped', best: null, ranked: 0, open: 0, label: 'shipped'};
  const ranks = open.filter(node => Number.isInteger(node.pr)).map(node => node.pr);
  if (!ranks.length) return {kind: 'unranked', best: null, ranked: 0, open: open.length, label: 'unranked'};
  const best = Math.min(...ranks);
  return {kind: 'ranked', best, ranked: ranks.length, open: open.length,
    label: `#${best} · ${ranks.length} ${ranks.length === 1 ? 'story' : 'stories'} ranked`};
}
function railCompareStories(a, b) {
  const order = node => node.g === 'shipped' ? 2 : Number.isInteger(node.pr) ? 0 : 1;
  return order(a) - order(b)
    || (Number.isInteger(a.pr) && Number.isInteger(b.pr) ? a.pr - b.pr : 0)
    || a.t.localeCompare(b.t);
}
function railSortStories(nodes) {
  return railPrioActive() ? nodes.slice().sort(railCompareStories) : nodes;
}
// Ranked groups by best rank, then unranked, then fully shipped.
function railCompareGroupInfo(a, b) {
  const order = info => info.kind === 'ranked' ? 0 : info.kind === 'unranked' ? 1 : 2;
  return order(a) - order(b) || (a.best ?? 0) - (b.best ?? 0);
}
// Computed once per rail render (railPriorityBeforeRender clears the Map), so
// sort comparators and chips never re-scan the stories.
function railCachedInfo(key, matches) {
  if (!railPrio.info.has(key)) railPrio.info.set(key, railGroupRankInfo(deliveryNodes.filter(matches)));
  return railPrio.info.get(key);
}
function railGroupInfoFor(group) {
  return railCachedInfo('group:' + group.id, node => nodeBelongsToGroup(node, group.id));
}
function railCapabilityInfo(capability) {
  return railCachedInfo('capability:' + capability, node => node.c === capability);
}
function railPriorityBeforeRender() { railPrio.info.clear(); railPrio.hasRanks = null; }
// Sibling groups: priority order, the rail's own order on ties.
function railGroupCompare(fallback) {
  if (!railPrioActive()) return fallback;
  return (a, b) => railCompareGroupInfo(railGroupInfoFor(a), railGroupInfoFor(b)) || fallback(a, b);
}
function railCapabilityOrder(capabilities, fallback) {
  if (!railPrioActive()) return capabilities;
  return capabilities.slice().sort((a, b) =>
    railCompareGroupInfo(railCapabilityInfo(a), railCapabilityInfo(b)) || fallback(a, b));
}
// Inclusive slice between two ids in row order (shift-click range select).
function railRangeIds(ids, anchorId, targetId) {
  const from = ids.indexOf(anchorId), to = ids.indexOf(targetId);
  if (to < 0) return [];
  if (from < 0) return [targetId];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}
// Does this story pass the shared lifecycle/release/field filters and the search?
function railStoryPasses(index) {
  const node = DATA.nodes[index];
  return Boolean(node) && !node.foundation && visible(node) && Boolean(searchMatches[index]);
}
// THE definition of a visible rail row, used by Select all visible AND by
// shift-click range: the row is displayed (its accordions are open) and its
// story passes the filters and the search. `rows` is [{id, shown}] in rail order.
function railVisibleIds(rows, passes) {
  return rows.filter(row => row.shown && passes(nodeById.get(row.id))).map(row => row.id);
}
function railVisibleRowIds() {
  return railVisibleIds([...rail.querySelectorAll('.railrow')]
    .map(row => ({id: row.dataset.storyId, shown: row.offsetParent !== null})), railStoryPasses);
}
// Filters or search changed (or the rail was rebuilt): mark rows that no longer
// pass, and drop them from the selection so a hidden story is never promoted.
function railAfterViewState() {
  // Filters report their state while the page is still loading; planning.js
  // calls this once when the rail and the selection both exist.
  if (!railPrio.ready) return;
  rail.querySelectorAll('.railrow').forEach(row => {
    const passes = railStoryPasses(nodeById.get(row.dataset.storyId));
    row.classList.toggle('filtered', !passes);
    const box = row.querySelector('.railcheck');
    if (box) box.disabled = !passes;
  });
  pruneBulkSelection(railStoryPasses);
}
// Re-render the rail without losing the person's place: scroll position and
// the focused row survive (accordions are restored by the saved disclosure).
function railRerender(focusId = null) {
  const top = rail.scrollTop;
  const focused = document.activeElement?.closest?.('.railrow')?.dataset.storyId || focusId;
  const wasBox = Boolean(document.activeElement?.classList?.contains('railcheck'));
  renderRail();
  rail.scrollTop = top;
  if (!focused) return;
  const row = [...rail.querySelectorAll('.railrow')].find(value => value.dataset.storyId === focused);
  (wasBox ? row?.querySelector('.railcheck') : row?.querySelector('.railstory'))?.focus?.({preventScroll: true});
}

// Called by filters.js instead of appending the story button directly.
function railMountStory(container, button, node) {
  if (!railPrioHasRanks() && !railCanPlan()) { container.appendChild(button); return; }
  const row = document.createElement('div');
  row.className = 'railrow'; row.dataset.storyId = node.id;
  const info = railRankInfo(node);
  if (railCanPlan() && !node.foundation) {
    const box = document.createElement('input');
    box.type = 'checkbox'; box.className = 'railcheck';
    box.setAttribute('aria-label', `Select story: ${node.t}`);
    box.addEventListener('click', event => railCheckClick(event, node.id));
    row.appendChild(box);
  }
  if (railPrioHasRanks()) {
    const badge = document.createElement('span');
    badge.className = 'railrank ' + info.kind; badge.textContent = info.label;
    badge.title = railWhyRank(node);
    badge.setAttribute('aria-label', info.kind === 'ranked' ? `priority rank ${info.rank}` : info.label);
    row.appendChild(badge);
  }
  row.appendChild(button);
  container.appendChild(row);
}
function railCheckClick(event, id) {
  const index = nodeById.get(id);
  if (index === undefined) return;
  if (event.shiftKey && railPrio.anchor && railPrio.anchor !== id) {
    addBulkSelection(railRangeIds(railVisibleRowIds(), railPrio.anchor, id).map(value => nodeById.get(value)));
  } else if (event.currentTarget.checked !== bulkSelection.has(index)) {
    toggleBulkSelection(index);
  }
  railPrio.anchor = id; railPrio.acted = id;
}
function railSyncChecks() {
  if (!railPrio.ready) return;
  rail.querySelectorAll('.railcheck').forEach(box => {
    const id = box.closest('.railrow')?.dataset.storyId;
    box.checked = bulkSelection.has(nodeById.get(id));
  });
}

// Rank chip on every capability / epic summary or leaf, after the rail is built.
function railDecorateGroups() {
  const chip = (target, info) => {
    const label = target?.querySelector('.caplabel');
    if (!label) return;
    const span = document.createElement('span');
    span.className = 'railgrouprank ' + info.kind; span.textContent = info.label;
    span.title = RAIL_EPIC_RANK_RULE;
    label.appendChild(span);
  };
  railCapabilityDetails.forEach((details, capability) =>
    chip(details.querySelector('summary'), railCapabilityInfo(capability)));
  railGroupRows.forEach((button, id) => {
    const group = (DATA.groups || []).find(value => value.id === id);
    if (group) chip(button, railGroupInfoFor(group));
  });
}
function railControls() {
  const bar = document.createElement('div');
  bar.className = 'railprio';
  const mode = railSortMode();
  bar.innerHTML = (railPrioHasRanks() ? `<label>Sort <select class="railsort" aria-label="Sort the story list" title="${esc(RAIL_EPIC_RANK_RULE)}">`
    + `<option value="priority"${mode === 'priority' ? ' selected' : ''}>Priority</option>`
    + `<option value="default"${mode === 'default' ? ' selected' : ''}>Default order</option></select></label>` : '')
    + (railCanPlan() ? '<button type="button" class="railselectall">Select all visible</button>' : '');
  bar.querySelector('.railsort')?.addEventListener('change', event => {
    railPrio.sort = event.currentTarget.value; railRerender();
    rail.querySelector('.railsort')?.focus?.();
  });
  bar.querySelector('.railselectall')?.addEventListener('click', () =>
    addBulkSelection(railVisibleRowIds().map(id => nodeById.get(id))));
  return bar;
}
// Called by renderRail() once the capability tree exists.
function railPriorityAfterRender() {
  if (railPrioHasRanks()) railDecorateGroups();
  if (railPrioHasRanks() || railCanPlan()) rail.insertBefore(railControls(), rail.firstChild);
  railSyncChecks();
  railAfterViewState();
}

// ---- right click / context-menu key on a story row ----
function railRowFromEvent(event) {
  const row = event.target?.closest?.('.railrow');
  const index = row ? nodeById.get(row.dataset.storyId) : undefined;
  if (index === undefined || DATA.nodes[index]?.foundation || !railCanPlan() || !railPrio.ready) return null;
  return {row, index};
}
// The stories a menu action covers: the whole selection when the row is in it.
function railMenuTargets(index) {
  return bulkSelection.has(index) && bulkSelection.size > 1 ? [...bulkSelection] : [index];
}
let railMenu = null;
function closeRailMenu(restoreFocus = false) {
  if (!railMenu) return false;
  const {host, opener} = railMenu;
  railMenu = null; host.remove();
  if (restoreFocus) opener?.focus?.({preventScroll: true});
  return true;
}
function openRailMenu({row, index}, x, y) {
  closeRailMenu();
  const targets = railMenuTargets(index), node = DATA.nodes[index];
  const host = document.createElement('div');
  host.id = 'railmenu'; host.className = 'railmenu';
  host.setAttribute('role', 'menu'); host.setAttribute('aria-label', `Planning actions: ${node.t}`);
  const push = document.createElement('button');
  push.type = 'button'; push.setAttribute('role', 'menuitem');
  push.textContent = targets.length > 1 ? `Push ${targets.length} selected to top` : 'Push to top';
  push.addEventListener('click', () => {
    railPrio.acted = node.id; closeRailMenu(); startBulkPush(targets);
  });
  host.appendChild(push); document.body.appendChild(host);
  railMenu = {host, opener: row.querySelector('.railstory')};
  const inset = 8;
  host.style.left = Math.max(inset, Math.min(x, innerWidth - host.offsetWidth - inset)) + 'px';
  host.style.top = Math.max(inset, Math.min(y, innerHeight - host.offsetHeight - inset)) + 'px';
  push.focus();
}
document.getElementById('rail').addEventListener('contextmenu', event => {
  const hit = railRowFromEvent(event);
  if (!hit) return;
  event.preventDefault();
  openRailMenu(hit, event.clientX, event.clientY);
});
document.getElementById('rail').addEventListener('keydown', event => {
  if (!(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) return;
  const hit = railRowFromEvent(event);
  if (!hit) return;
  event.preventDefault();
  const box = hit.row.getBoundingClientRect();
  openRailMenu(hit, box.left + 24, box.bottom);
});
addEventListener('pointerdown', event => {
  if (railMenu && !railMenu.host.contains(event.target)) closeRailMenu();
}, true);
// Capture phase: Escape closes only the menu, not the selection or a panel too.
addEventListener('keydown', event => {
  if (!railMenu || !(event.key === 'Escape' || event.key === 'Tab')) return;
  event.preventDefault(); event.stopImmediatePropagation(); closeRailMenu(true);
}, true);
