# React view platform

> Status: shipped
> Deps: []
> Release: R2
> Tags: views, platform

## Owner intent

Ryder, 20 Dec 2026: "move to react 19. c. I need to fully test what's possible
with that stack for work, so might as well." Option C: every view, including
the constellation, moves to React 19 with Base UI, shadcn/ui and TanStack.
Same look and feel.

## Acceptance

- Views build with React 19, Base UI, shadcn/ui (restyled, never default
  styling), Tailwind and TanStack Table into one prebuilt bundle per view that
  opens from disk and from `vizzer serve`. Users never need Node; contributors
  do. Versions are pinned with a lockfile and licence notices.
- `tokens.css` stays the source of truth: Tailwind and shadcn variables map to
  it, and every named theme (including Slate) renders the same as today.
- CI fails when a committed bundle does not match its source.
- Screenshot parity per theme gates each migrated view.

## Named tests

- `tests/test_web_bundles.py::test_committed_bundles_match_source`
- `web/tests/theme-tokens.test.ts::every_theme_maps_every_token`
- `web/tests/parity.spec.ts::screenshots_match_per_theme`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).

## Test contract

### Contract

- `web/src/views/<view>/` owns one React entry and its view components. `vision`
  is first because it is the smallest existing standalone HTML renderer;
  constellation remains last. Shared copied shadcn components live in
  `web/src/components/ui/`, use Base UI primitives, and are restyled only with
  Vizzer variables—no shadcn package or default theme CSS is shipped.
- `web/src/theme-tokens.ts` exports `THEME_NAMES` and
  `SHADCN_TOKEN_MAP: Readonly<Record<string, string>>`. The names include
  `dark`, `light`, `cyper`, `orange`, `rez`, and `slate`; the map has exactly
  one Tailwind/shadcn custom-property target for every palette property defined
  by every theme in `src/vizzer/render/constellation/tokens.css`, and
  `web/src/styles/theme.css` must materialize every entry as
  `<target>: var(<source>)`.
- `npm --prefix web run build` builds deterministic `<view>.js` and
  `<view>.css` files into `web/dist/`; the release copy is committed under
  `src/vizzer/render/web/` with `THIRD_PARTY_NOTICES.txt`. Python exposes
  `verify_committed_bundles(*, source_dir: Path, committed_dir: Path) -> list[str]`;
  it invokes that build into a temporary directory and returns sorted differing
  relative paths, with `[]` meaning byte-for-byte current.
- Python's view renderer reads the committed `<view>.js` and `<view>.css`,
  serializes view props as escaped JSON, and inlines all three into the returned
  `<view>.html`; there are no runtime URLs, so the same document opens from
  disk and through `vizzer serve`. The rendered root carries
  `data-vizzer-view="<view>"` for parity selection.
- No new `vizzer.toml` key is introduced: the existing `render.output_dir`
  continues to choose where standalone HTML is written, while committed
  bundles remain package data at the fixed path above.
- `web/playwright.config.ts` starts a fixture server that serves `/legacy/vision.html`
  (today's Python renderer) and `/vision.html` (the React bundle) rendered from one
  deterministic fixture. Parity compares the two live in the same browser for every
  theme (at most 0.5% of pixels may differ, for anti-aliasing), so no OS-specific
  baselines are committed. The legacy renderer stays until the migration Story
  removes it after parity passes.
- CI runs `npm --prefix web ci`, the Python bundle test (which performs the
  isolated build), `npm --prefix web run test:theme`, and
  `npm --prefix web run test:parity`. Thus `web/node_modules` exists in CI; the
  Python test skips with a specific reason only for contributor checkouts
  without Node or that directory.

## Contributor setup

Run `npm --prefix web ci`, then `npm --prefix web run build` to compile the
views and refresh the committed bundles.

<!-- vizzer:evolution-answer:ecc4c8fcfba706e7fedcaff7cd98c365f4244d24435715a0fc66c312fc49c2a8:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:interface-broken`
- **Answer ledger revision:** `3`
- **Question fingerprint:** `ecc4c8fcfba706e7fedcaff7cd98c365f4244d24435715a0fc66c312fc49c2a8`
- **Accepted by:** owner at `2026-12-21T15:45:40Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You said the vizzer interface is "kind of broken" around promoting all 6 Stories. What did you see?

### Options considered

- **A view doesn't load or is blank** (`view-wont-load`) — I check served-view errors and bundle loading first.
- **Layout, statuses or counts look wrong** (`looks-or-data-wrong`) — I screenshot each view in Safari and diff the served graph against the Story files.
- **It's fine now** (`fixed-now`) — I close this and move on.

### Recommendation at decision time

**view-wont-load** — The React platform bundles landed today and are the likeliest break; served vizzer was updated after each merge. Default if no answer: I run a Safari pass over every view after the next served update and report what I find.

### Owner answer

**A view doesn't load or is blank (`view-wont-load`)** — I check served-view errors and bundle loading first.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If every view renders and matches the Story files in a Safari pass, the break was transient.

### Evidence available when asked

- `src/vizzer/render/web/`
- `product-spec/stories/react-view-platform.md:1`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:ecc4c8fcfba706e7fedcaff7cd98c365f4244d24435715a0fc66c312fc49c2a8:end -->
