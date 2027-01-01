# The garden view

> Status: idea
> Deps: [garden-islands-and-pebbles](garden-islands-and-pebbles.md), [garden-raked-sand](garden-raked-sand.md), [garden-reading](garden-reading.md), [garden-turning](garden-turning.md), [garden-look](garden-look.md), [garden-new-arrangement](garden-new-arrangement.md), [garden-remembered-places](garden-remembered-places.md), [garden-speed](garden-speed.md)
> Release: R3
> Tags: epic, garden, views

This is the parent of the eight Stories below. It is finished when they are.

## Owner intent

Ryder, 31 Dec 2026: "an overhead zen garden type view, do some research and think about how we could randomize this and
have organized pebble formations within the zen garden depicting the project", then "get creative, be awesome".

After the first mockup: "good, more sand particles", and "the stones are too perfect, add a little bit of noise to them and
variety, otherwise it's good". Then: "create the epic and stories".

Later that day, for every view, passed on by another session: "all the new views need to orbit around selected when user clicks a
story"; "when i click on a story, keep the relationships visible"; and "scale objects by the complexity / risk / effort, things
that are ginormous probably need to be broken down further".

## Outcome

Someone opens a project's garden and sees, before reading a word, which capabilities are finished, which have the most
left, which many others lean on, and where work is stuck. The page is calm enough to leave open.

The reference is the [mockup](../../wiki/themes/garden-demo.html) and its [write-up](../../wiki/themes/garden-view.md), which holds the meaning of
every mark, the research and the measurements. The mockup is not product code.

## Rules for every Story here

- **Chance decides only what means nothing:** the shape of a formation, the look of a stone, the place of an island.
  Never the size of a pebble.
- **Nothing is only a picture.** Whatever a mark says can also be read as text.
- **The garden shows; it never decides.** It changes no Story, status or order.
- Every interaction answers within 60 ms.
- **It is one way of drawing the constellation.** It opens from the submenu under Constellation as "Garden: sand", at `#garden`.
  The submenu is its own Story, `constellation-submenu`, and is not built here.

## Stories

| Story | What a person gets | Needs |
|---|---|---|
| [Islands and pebbles](garden-islands-and-pebbles.md) | the project as a garden, every Story a pebble or an empty place | nothing here |
| [Raked sand](garden-raked-sand.md) | how far, how needed and how stuck each capability is | islands |
| [Reading the garden](garden-reading.md) | any pebble or island explained, and the way to its Story | islands |
| [Turning the garden](garden-turning.md) | the garden seen from any side, about the chosen pebble | reading |
| [Sand, stone and ink](garden-look.md) | the approved look, in light and dark | raked sand |
| [A new arrangement](garden-new-arrangement.md) | another garden at will, and the way back | islands |
| [Places are remembered](garden-remembered-places.md) | a garden that stays put as work gets done | a new arrangement |
| [The garden is quick](garden-speed.md) | no waiting, even with 1,327 Stories | raked sand, look |

The first three make a useful view by themselves.

## Not included

The forest and cairn drawings; the line-drawn garden, which Ryder keeps as a second drawing at `#garden-line`; replacing the
constellation; playing back how a garden grew; tilting the view, which Ryder has not asked for: the garden is
seen from straight above.

## Value and risk

- **Who and when:** Ryder, looking at how a whole project stands. How often is not known. The constellation, the hub's project
  pages and the Story list answer parts of this today.
- **Neighbour:** the constellation shows the same Stories and links. The garden gives up exact links for a quicker overall read.
- **Simpler way to the same end:** a sorted table of capabilities with finished, unfinished and waiting counts.
- **Risk in one line:** it is lovely for a week, and then nobody opens it.
- **Verdict:** asked the owner, who approved all seven. See `question:garden-view-first-build`.

## Approval

- 2026-12-31: Ryder asked for this epic and its Stories.
- 2026-12-31: approved by Ryder in vizzer (`question:garden-view-first-build`, "All seven"). The Stories stay at `idea` until
  each has passed its assessment.
- 2026-12-31: Ryder keeps both gardens (`question:which-garden-mockup`, "Keep both"). This epic is the sand one.
- 2026-12-31: scope amended after Ryder's words, "constellation gets a submenu i htink": the garden has no entry of its own in
  the main list of views.
- 2026-12-31: scope amended after Ryder's rules for every view, quoted under Owner intent. Turning was "not included" and is now
  [its own Story](garden-turning.md); a chosen Story's links stay drawn; and a pebble's size shows how big its Story is, no longer how
  many Stories need it. The eighth Story was drafted after the "All seven" approval, so its wording has not been approved.
- 2026-12-31: Ryder wants Stories for the line-drawn garden as well (`question:line-garden-stories`). They are not part of this epic.
- 2026-12-31: Ryder decided that a missing size shows once a project has its first size (`question:unknown-size-look`, "Once a project
  has its first size"). Sizes themselves come from [story-sizes](story-sizes.md).

<!-- vizzer:evolution-answer:71764074a7e5d176d4cbda999b8337a2c7820e28b008574de225d5f16ae3761f:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:garden-view-first-build`
- **Answer ledger revision:** `31`
- **Question fingerprint:** `71764074a7e5d176d4cbda999b8337a2c7820e28b008574de225d5f16ae3761f`
- **Accepted by:** owner at `2026-12-31T17:00:53Z`
- **Application state:** accepted; normative story/test integration pending

### Question

The zen garden view now has an epic and seven draft Stories. How much of it should be approved for building? It has no known daily or weekly use yet, so the risk is a view that is lovely for a week and then never opened.

### Options considered

- **The first three** (`first-three`) — Islands and pebbles, raked sand, and reading. That is a working view of the whole project. You live with it, then decide on the other four. Until then it has the plainer ink look, one arrangement, and large projects can be slow to open.
- **All seven** (`all-seven`) — The full garden from the mockup, with the sand look, new arrangements, remembered places and the speed work. The most work, committed before knowing whether you open it.
- **Keep it as a mockup** (`keep-mockup`) — Nothing is built and the Stories are parked. The mockup still opens with your real projects, but only as they were when it was last built.

### Recommendation at decision time

**first-three** — They answer whether the garden is useful, at the least cost, and nothing in them is thrown away if the rest follows.

### Owner answer

**All seven (`all-seven`)** — The full garden from the mockup, with the sand look, new arrangements, remembered places and the speed work. The most work, committed before knowing whether you open it.

### Deviation from recommendation

Owner selected `all-seven` instead of the recorded recommendation `first-three`.

### Falsifier retained for later review

The sand look is the reason you would open it at all, so a plainer first version would prove nothing.

### Evidence available when asked

- `product-spec/stories/garden-view.md`
- `wiki/themes/garden-view.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:71764074a7e5d176d4cbda999b8337a2c7820e28b008574de225d5f16ae3761f:end -->

<!-- vizzer:evolution-answer:1197c16dea2ec00fe5cd9d8e7d161ffe4e468a3143f474b959b69d8daf9ad542:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:which-garden-mockup`
- **Answer ledger revision:** `35`
- **Question fingerprint:** `1197c16dea2ec00fe5cd9d8e7d161ffe4e468a3143f474b959b69d8daf9ad542`
- **Accepted by:** owner at `2026-12-31T18:31:02Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Two sessions each drew a garden seen from above. Which one should be carried on?

### Options considered

- **The sand garden, plus the opening list** (`merge`) — Keeps the garden with light, shadow and pebble formations you already reviewed three times, and adds the list where a capability opens to its epics and stories. The line-drawn garden stops.
- **The line-drawn garden** (`line`) — Matches the cairn and forest drawings, and its list already opens. The sand finish and the shaped formations are left behind, and the draft stories need rewording.
- **Keep both** (`both`) — You can go on comparing them. Every later change has to be made twice.

### Recommendation at decision time

**merge** — The sand garden has had your feedback and already has the epic and its stories. The opening list is the main thing it lacks.

### Owner answer

**Keep both (`both`)** — You can go on comparing them. Every later change has to be made twice.

### Deviation from recommendation

Owner selected `both` instead of the recorded recommendation `merge`.

### Falsifier retained for later review

You find the line-drawn garden easier to read at a glance than the sand one.

### Evidence available when asked

- `wiki/themes/garden-view.md`
- `product-spec/stories/garden-view.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:1197c16dea2ec00fe5cd9d8e7d161ffe4e468a3143f474b959b69d8daf9ad542:end -->

<!-- vizzer:evolution-answer:a48a2c59a9a8a8fdbce08928003fd85f8b679284a3ac6d0ad7062628cb919fef:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:line-garden-stories`
- **Answer ledger revision:** `42`
- **Question fingerprint:** `a48a2c59a9a8a8fdbce08928003fd85f8b679284a3ac6d0ad7062628cb919fef`
- **Accepted by:** owner at `2026-12-31T18:55:56Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You chose to keep both gardens, but the seven garden stories describe only the sand one. The line-drawn garden, whose list opens to epics and stories, has none. What should happen to it?

### Options considered

- **Draft stories for it** (`draft-stories`) — It can then be approved, built and listed in the menu as a second garden. You review another set of stories, and later garden changes may have to be made twice.
- **Leave it as a mockup** (`stay-mockup`) — You can still open and compare it. It stays out of the menu, and shows your projects as they were when it was last made.

### Recommendation at decision time

**stay-mockup** — The sand garden will be a real view first. After using it you will know whether a second garden adds anything.

### Owner answer

**Draft stories for it (`draft-stories`)** — It can then be approved, built and listed in the menu as a second garden. You review another set of stories, and later garden changes may have to be made twice.

### Deviation from recommendation

Owner selected `draft-stories` instead of the recorded recommendation `stay-mockup`.

### Falsifier retained for later review

By keeping both you meant that both should be built.

### Evidence available when asked

- `product-spec/stories/garden-view.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:a48a2c59a9a8a8fdbce08928003fd85f8b679284a3ac6d0ad7062628cb919fef:end -->

<!-- vizzer:evolution-answer:8013aa22ecda6447198cea5ca47ff9c1606a20b46e3c7f00621b83b914e2fa31:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:unknown-size-look`
- **Answer ledger revision:** `45`
- **Question fingerprint:** `8013aa22ecda6447198cea5ca47ff9c1606a20b46e3c7f00621b83b914e2fa31`
- **Accepted by:** owner at `2026-12-31T20:18:34Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You want every view to draw big stories bigger, but almost no story has a recorded size. When should a view show that a size is missing? The proposed mark partly covers the stone, so you cannot see how big it is: drifted sand or two raked lines in the gardens, snow in the peaks, and later a folded leaf in the forest (not drawn yet). It takes the room of a size 3, and pointing at it says "size not recorded". Two sheets show the mark, one for the gardens and one for the peaks. This depends on your open question about where sizes come from: if every story gets an estimate, few will be missing.

### Options considered

- **Once a project has its first size** (`once-some-exist`) — Until then every stone is whole and the same size, and the key says "sizes not recorded". The views stay calm. Recording the first size covers all the other stones in that project at once.
- **From the start** (`from-the-start`) — A missing size always looks the same. Today nearly every stone would be covered, so the mark stops standing out and the views you liked look different.
- **Never draw it, only say it** (`words-only`) — Stones are never covered. A missing size looks like a 3 until you point at the stone, so it can mislead you.

### Recommendation at decision time

**once-some-exist** — It keeps the views you liked and only marks missing sizes where there are others to compare them with. Weak point: with about 1,300 stories the mark cannot be seen from afar in any view, and in the peaks a size 5 does not stand out either until you go closer.

### Owner answer

**Once a project has its first size (`once-some-exist`)** — Until then every stone is whole and the same size, and the key says "sizes not recorded". The views stay calm. Recording the first size covers all the other stones in that project at once.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

You take a covered stone for a small, broken or unfinished one, or are surprised when a project's stones all become covered.

### Evidence available when asked

- `product-spec/stories/garden-view.md`
- `product-spec/stories/peaks-stones.md`
- `~/.vizzer/mockups/2026-12-31-garden/sizes-sheet.html`
- `~/.vizzer/mockups/2026-12-31-garden/sizes.html`
- `~/.vizzer/mockups/2026-12-31-cairns/sizes-sheet.html`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:8013aa22ecda6447198cea5ca47ff9c1606a20b46e3c7f00621b83b914e2fa31:end -->
