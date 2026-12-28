# Every app string is registered by kind, category and story

> Status: building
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
- Only decisions are stored, in `vizzer/interface-copy-register.jsonl` (tracked,
  path configurable). It is an append-only list: who, when, catalog, key, the
  hash of the text acted on, and the action. A decision about a wording also
  names its language and form; a kind, category, story or rule belongs to the
  whole entry. The latest event wins.
- Two branches' registers merge without losing an event. Writes are locked and
  atomic, and an invalid register is refused with the reason.
- Registered owners feed the existing Story and copy change flags.

- `vizzer copy set <file.json> --by NAME` sets fields for many strings at once,
  all or none.

## Not included

Setting values in the page, and wording or translation changes.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.

## Named tests

- `tests/test_copy_register.py` (every test in the file)
- `web/tests/copy-register.test.tsx` (every test in the file)

## Test contract

- `[[copy_rule]]` tables match with `note`, `text` and `key` (regular
  expressions; every one given must match) and set `kind`, `category` or both. The
  first matching rule that sets a field decides it.
- The register holds one JSON event per line. Git's built-in `union` merge keeps
  both sides, through a `vizzer/.gitattributes` line written with the first event,
  so no merge tool has to be installed. Events are ordered by time, then id, and a
  repeated line counts once.
- `set_copy_fields(root, changes, by=...)` in `vizzer.copy_register` takes changes
  with `catalog`, `key` and any of `kind`, `category`, `story`, `rule`. `null`
  clears a set value. One bad change refuses the batch.
- Entries gain `sources` (`kind`, `category`, `owner`, `rule`), each `set`,
  `comment`, `rule` or `default`.
- Rules and the register need `[[copy_catalog]]`.
