import "./views.js"; // runs first
import { ACCEPTED_PLAN, nodeById, searchMatches, visible } from "./state.js";
import { deliveryNodes, rail, railGroupNodes, renderRail } from "./filters.js";
import {
  addBulkSelection, bulkSelection, pruneBulkSelection, startBulkPush, toggleBulkSelection,
} from "./planning.js";

// ---- left rail: priority, multi-select and right-click promote ----
//
// This file owns NO planning state. Ranks are the engine's (node.pr, from the
// planning overlay applied over the target-reach score); selection is the same
// `bulkSelection` the bulk bar uses; promote/defer go through the same
// /api/plan/bulk-analyze -> bulk-apply flow with the same revision check.
// It loads BEFORE filters.js, so at load time it only declares functions and
// constants; filters.js calls the hooks below while it builds the rail.
var railPrio = {sort: null, anchor: null, info: new Map(), hasRanks: null, ready: false, selectionKey: null};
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
function railCachedInfo(key, nodes) {
  if (!railPrio.info.has(key)) railPrio.info.set(key, railGroupRankInfo(nodes()));
  return railPrio.info.get(key);
}
function railGroupInfoFor(group) {
  return railCachedInfo('group:' + group.id, () => railGroupNodes(group.id));
}
function railCapabilityInfo(capability) {
  return railCachedInfo('capability:' + capability, () => deliveryNodes.filter(node => node.c === capability));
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
// Filters or search changed: drop hidden stories from the selection, then draw
// the plain model again. React owns the disabled and filtered presentation.
function railAfterViewState() {
  if (!railPrio.ready) return;
  // A menu for stories that just left the list would act on what is no longer shown.
  if (railMenu && !railMenu.targets.every(railStoryPasses)) closeRailMenu();
  const dropped = pruneBulkSelection(railStoryPasses);
  if (!dropped) renderRail();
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

function railCheckStory(id, checked, shift) {
  const index = nodeById.get(id);
  if (index === undefined) return;
  let redrawn=false;
  if (shift && railPrio.anchor && railPrio.anchor !== id) {
    addBulkSelection(railRangeIds(railVisibleRowIds(), railPrio.anchor, id).map(value => nodeById.get(value)));
    redrawn=true;
  } else if (checked !== bulkSelection.has(index)) {
    toggleBulkSelection(index);
    redrawn=true;
  }
  railPrio.anchor = id; railPrio.acted = id;
  if(!redrawn)renderRail();
}
function railSyncChecks() {
  if(!railPrio.ready)return;
  const key=[...bulkSelection].join(',');
  if(key===railPrio.selectionKey)return;
  railPrio.selectionKey=key;renderRail();
}

// ---- right click / context-menu key on a story row ----
// The stories a menu action covers: the whole selection when the row is in it.
function railMenuTargets(index) {
  return bulkSelection.has(index) && bulkSelection.size > 1 ? [...bulkSelection] : [index];
}
let railMenu = null;
const railMenuActions={push:()=>{
  if(!railMenu)return;
  const {index,targets}=railMenu,node=DATA.nodes[index];
  railPrio.acted=node.id;closeRailMenu();startBulkPush(targets);
}};
function railMenuModel(){
  if(!railMenu)return null;
  const node=DATA.nodes[railMenu.index];
  return{label:`Planning actions: ${node.t}`,
    text:railMenu.targets.length>1?`Push ${railMenu.targets.length} selected to top`:'Push to top',
    left:railMenu.left+'px',top:railMenu.top+'px'};
}
function drawRailMenu(){window.VizzerReact?.renderRegion('rail-menu',railMenuModel(),railMenuActions);}
function closeRailMenu(restoreFocus = false) {
  if (!railMenu) return false;
  const {openerId} = railMenu;
  railMenu = null; drawRailMenu();
  if (restoreFocus) [...rail.querySelectorAll('.railstory')].find(button=>button.dataset.storyId===openerId)?.focus?.({preventScroll:true});
  return true;
}
function openRailMenu(id, x, y) {
  closeRailMenu();
  const index=nodeById.get(id);
  if(index===undefined||DATA.nodes[index]?.foundation||!railCanPlan()||!railPrio.ready)return false;
  railMenu={index,targets:railMenuTargets(index),openerId:id,left:x,top:y};drawRailMenu();
  const host=document.getElementById('railmenu');
  const inset = 8;
  if(host){const width=Number(host.offsetWidth)||0,height=Number(host.offsetHeight)||0;
    railMenu.left=Math.max(inset,Math.min(x,innerWidth-width-inset));railMenu.top=Math.max(inset,Math.min(y,innerHeight-height-inset));drawRailMenu();document.querySelector('#railmenu [role="menuitem"]')?.focus?.();}
  return true;
}
addEventListener('pointerdown', event => {
  if (railMenu && !document.getElementById('railmenu')?.contains(event.target)) closeRailMenu();
}, true);
// Capture phase: Escape closes only the menu, not the selection or a panel too.
addEventListener('keydown', event => {
  if (!railMenu || !(event.key === 'Escape' || event.key === 'Tab')) return;
  event.preventDefault(); event.stopImmediatePropagation(); closeRailMenu(true);
}, true);

export {
  RAIL_EPIC_RANK_RULE, openRailMenu, railAfterViewState, railCanPlan, railCapabilityInfo,
  railCapabilityOrder, railCheckStory, railGroupCompare, railGroupInfoFor, railMenuTargets, railPrio,
  railPrioHasRanks, railPriorityBeforeRender, railRankInfo, railRerender, railSortMode, railSortStories,
  railStoryPasses, railSyncChecks, railVisibleRowIds, railWhyRank,
};
