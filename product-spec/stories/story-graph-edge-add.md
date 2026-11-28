# Story graph: add a card from its edge

> Status: specced
> Deps: [story-graph-editing-add-delete](story-graph-editing-add-delete.md), [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

The owner asked for it on 2026-11-28: "when i hover over a cards edge t r b l there should be a plus and a line. if i click a new card should be added." When asked what top and bottom mean, the owner chose a branch lane (answer "a").

## Acceptance

- **Hover.** When the pointer is near one of a card's four edges, a line is drawn along that edge with a + at its middle. Only one edge shows at a time, on the card under the pointer, and it disappears when the pointer leaves.
- **Click adds one card** at the same level and under the same parent as the hovered card. It is selected, its title opens for editing, and one undo removes it. A failed change shows the store's message and adds nothing.
- **Right / left: next in line.** The new card is placed directly after (right) or before (left) the hovered card among its siblings.
  - Designer call: if the hovered card and that neighbour are joined by a link in the active order (causal or audience), the new card is spliced into that link (A→B becomes A→new→B) in the same change. Otherwise the layout, which orders linked cards by their links, would draw it somewhere else.
- **Bottom / top: a branch.** The new card opens a parallel lane below (bottom) or above (top) the hovered card. It forks from the card before the hovered one and rejoins at the card after it, using links in the active order.
  - If the hovered card has no card before it, the branch starts in its column; if none after, the branch does not rejoin.
  - Designer call: on a main-line card the top + puts the new card on the main line and moves the hovered card into the branch below it, because the main line is the top lane. This is flagged for the owner's review.
  - Designer call: on a member of an alternate group, the top and bottom + are not shown; alternates already stack in lanes.
- **Ordinary work.** Showing the + and handling the click each finish within the 60 ms interaction budget; the network round trip is reported separately, as edits already are. Colours come from tokens only.

## Named tests

- (planned) `tests/story_graph_edit.cjs` `edge add right inserts after the card and splices its link`
- (planned) `tests/story_graph_edit.cjs` `edge add left inserts before the card`
- (planned) `tests/story_graph_edit.cjs` `edge add bottom forks from the previous card and rejoins at the next`
- (planned) `tests/story_graph_edit.cjs` `edge add top on a main-line card swaps the lanes`
- (planned) `tests/story_graph_edit.cjs` `edge add at a sequence end does not invent links`
- (planned) `tests/story_graph_layout.cjs` `edge add results draw where the edge said`
- (planned) `tests/story_graph_canvas.cjs` `edge hit test picks the nearest edge of the card under the pointer`
- (planned) `tests/browser_story_graph_edit_smoke.js` hover shows the +, click adds one card, one undo removes it, each within 60 ms

## Open contract questions

- None. The change uses existing store operations (`add_node` with `after` and `ref`, `add_link`, `remove_link`, `set_lane`).
