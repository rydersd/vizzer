# Epic: the garden as a line drawing

> Status: backlog
> Deps: [garden-line-islands](garden-line-islands.md), [garden-line-read](garden-line-read.md), [garden-line-large-projects](garden-line-large-projects.md)
> Release: R3
> Tags: epic, garden, views

This is the parent of the three Stories below. It is finished when they are, and Ryder has passed it on a real project.

## Owner intent

Ryder, 31 Dec 2026: "an overhead zen garden type view, i'll hold on other thoughts for now about how to visualize this", and
about its list: "all the items in the list (capabilities would be expandable yes?" Two sessions each drew a garden. Ryder kept
both (`question:which-garden-mockup`) and asked for Stories for this one (`question:line-garden-stories`).

## Outcome

Someone opens a project as a garden in ink and can go from the whole project to one Story through the list or the stones.

## How it differs from the sand garden

| | [Sand garden](garden-view.md) | This one |
|---|---|---|
| Look | lit sand and stone | ink lines on paper, as in the forest and the peaks |
| Around an island | rings for the share finished, more rings the more it is needed, rougher sand where work waits | rings for the share finished, and nothing else |
| Moss | an island whose Stories are all finished | an epic or a set of linked Stories |
| Rake | none | lies at the capability with the most left |
| List | names and counts | opens to epics and Stories |

## Rules for every Story here

- It is an entry in [the submenu under Constellation](constellation-submenu.md): "Garden: line drawing", at `#garden-line`.
- **It shares the sand garden's groundwork:** which Story lies on which island, new arrangements, and remembered places. Those are
  built once, in the sand garden's Stories, and a change there reaches both.
- It is seen from straight above. It turns, and does not tilt. Whether it should tilt is not ruled.
- Dotted outline means not finished. The sort of a stone means nothing. Its size shows how big its Story is.
- The garden changes no Story, status or order. Every interaction answers within 60 ms.

## Value and risk

- **Who and when:** Ryder, looking at how a project stands. How often is not known.
- **Neighbour:** the sand garden, which shows the same project from the same place.
- **Simpler way to the same end:** the ink finish of the sand garden ([garden-look](garden-look.md)), with the opening list added.
- **Risk in one line:** two gardens to keep, and one of them is never opened.
- **Verdict:** build, on Ryder's ruling below.

## Not included

New arrangements, remembered places and the sand finish: the sand garden's Stories.

## Approval

- 2026-12-31: Ryder asked for these Stories (`question:line-garden-stories`).
- 2026-12-31: Ryder approved building them "after the sand garden's base", and putting them in a pull request
  (`question:line-garden-build`). They stay `backlog` until an independent assessment.

<!-- vizzer:evolution-answer:3b8a3d84e6cafc3ee50ed4d02b01c34cbba551f70833cfcb0509695f98ad36e3:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:line-garden-build`
- **Answer ledger revision:** `44`
- **Question fingerprint:** `3b8a3d84e6cafc3ee50ed4d02b01c34cbba551f70833cfcb0509695f98ad36e3`
- **Accepted by:** owner at `2026-12-31T20:18:30Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You asked for stories for the line-drawn garden. There is now an epic with three: islands of stones in ink, going from the opening list to a stone and back, and speed on large projects. New arrangements and remembered places come from the sand garden's stories. Should it be built?

### Options considered

- **Yes, after the sand garden's base** (`after-sand`) — Both gardens end up in the menu. The parts they share are built once, but it is still a second view to keep working. The stories also go to the public repository in a pull request.
- **Put its opening list into the sand garden instead** (`list-into-sand`) — One garden to keep. It has an ink finish planned already, so you lose mainly the moss for epics and the rake. The line drawing stays a mockup.
- **Decide after using the sand garden** (`wait`) — Nothing is built now, and the stories stay as drafts on this Mac.

### Recommendation at decision time

**wait** — Both gardens show the same project from the same place. Once the sand garden is in use, you will know whether the second one adds anything.

### Owner answer

**Yes, after the sand garden's base (`after-sand`)** — Both gardens end up in the menu. The parts they share are built once, but it is still a second view to keep working. The stories also go to the public repository in a pull request.

### Deviation from recommendation

Owner selected `after-sand` instead of the recorded recommendation `wait`.

### Falsifier retained for later review

You already prefer the line drawing, in which case it should come first and not second.

### Evidence available when asked

- `product-spec/stories/garden-line-view.md`
- `product-spec/stories/garden-view.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:3b8a3d84e6cafc3ee50ed4d02b01c34cbba551f70833cfcb0509695f98ad36e3:end -->
