# Doubtful texts are discussed, not every text reviewed

> Status: shipped
> Deps: [interface-copy-review-table](interface-copy-review-table.md), [interface-text-view](interface-text-view.md)
> Release: R2
> Tags: copy, localization, discussion, navigation

## Owner intent

Ryder, 28 Dec 2026:

> for the strings, rather than reviewing all of them, seems like it would be more efficient to review the ones which you think are questionable or ambiguous.

> i should also be able to flag for discussion each of them. For the localized versions we should probably have each in an accordion.

> there is also no way back to the app (or hub) from the interface text. and at that point just call it user interface text (interface text)

> also, for translations, identicy questionable cultural translations for further discussion and eval.

## Behavior

A text, or one language of it, can be flagged for discussion with a note. Agents
flag what they doubt; the owner flags anything. Answers are added below the note
until someone closes the discussion. A discussion never approves, changes or
reopens a text.

## Acceptance

1. In an open row, the text itself and each translated language have **Flag for
   discussion**. The source language is the text itself, so they share one.
   It asks for a note. Any name may flag, answer and close; no reviewer role is
   needed.
2. A flag has one topic: `meaning`, `culture`, `length` or `other`. The page calls
   them Meaning, Cultural, Length and Other.
3. An open discussion shows its topic, and each note with who wrote it and when.
   It can be answered, or closed with an optional last note. A closed one can be
   flagged again; its earlier notes stay readable.
4. A **Discussion** filter offers All, Open, and Open by topic and by language,
   each with its count. A row with an open discussion says so in the table.
5. The source language is always open in the editor. Every other language is its
   own accordion section. Closed, it shows the language, its state, the start of
   its text and whether it is flagged. A section starts open when it has an open
   discussion, unsaved text, or is the language the filters name. Several can be
   open at once. It works from the keyboard and with a screen reader.
6. `vizzer copy discuss --by NAME FILE` files flags, answers and closings from a
   JSON array, in one batch or none. `vizzer copy list --discussion` prints the
   open ones with their notes, so an agent can answer them.
7. Discussions are events in the same append-only register. Adding one does not
   make an open edit or another person's page stale. Merging two branches that
   closed the same discussion, or removing a language, never stops the page.
8. The page is called **User interface text** in the Views menu, its title and its
   heading. Its address, the `vizzer copy` commands and config names stay.
9. A breadcrumb leads back: the project's name opens its map, and before it
   **Projects** opens the hub when the hub started this server. Without a hub the
   first part is left out.
10. A percent sign in prose is not read as a value: "4% to 1600%" can be
    translated as "4 % bis 1600 %".

## Not included

Bulk approval, and moving existing Story discussions here.

## Named tests

- `tests/test_copy_discussion.py`
- `web/tests/copy-discussion.spec.ts`
