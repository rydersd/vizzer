# Every app string is registered by kind, category and story

> Status: specced
> Deps: [interface-copy-many-catalogs](interface-copy-many-catalogs.md)
> Release: R2
> Tags: product-loop, copy

## Owner intent

Ryder, 28 Dec 2026: "vizzer should register and allow the user to manage them in
a data table."

## Acceptance

- Kind and category can come from match rules in `vizzer.toml`, tested against
  an entry's note, key and text. They are worked out on every read, so a new
  string is registered without anyone filing it.
- A value set by a person overrides the catalog comment, which overrides a rule.
  The page says when a kind or category came from a rule.
- The owning story is never guessed. Without a comment or a set value, the entry
  is unowned.
- Only decisions are stored, in `vizzer/interface-copy-register.json` (tracked,
  path configurable). It is an append-only list: who, when, catalog, key,
  language, form, the hash of the text acted on, and the action. The latest
  event wins.
- Two branches' registers merge without losing an event. Writes are locked and
  atomic, and an invalid register is refused with the reason.
- Registered owners feed the existing Story and copy change flags.

## Not included

Setting values in the page, and wording or translation changes.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.
