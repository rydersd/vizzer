# Values the app fills in are shown in words

> Status: shipped
> Deps: [interface-copy-many-catalogs](interface-copy-many-catalogs.md), [user-interface-text-discussion](user-interface-text-discussion.md)
> Release: R2
> Tags: copy, localization, table

## Owner intent

Ryder, 28 Dec 2026, about a first row that read "#%@, %@" in every language:

> what's with all the odd #%@ text, looks like we are missing characters. can you show the localized text in the proper language?

## Behavior

App texts hold format codes such as `%@` and `%lld` where the app fills in a
value. The page shows them as marked words, and texts without any words no longer
come first.

## Acceptance

1. In the table and in the editor's read-only texts, a code is shown as **text** or
   **number**. When a text holds several, each has its position, and a
   translation that reorders them keeps the numbers: "#[text 1], [text 2]".
2. In a text with codes, `%%` is shown as "%". In a text without codes nothing
   changes, so "4% to 1600%" and "50 % der Breite" stay as they are.
3. The boxes to type in keep the codes, because they are saved. The open row names
   each code and says to keep it in every language.
4. A text with no words, such as "16:9" or "#[text 1], [text 2]", comes last in its
   category and says "No words to translate."
5. Search still finds the codes. Every shown and typed translation carries its
   language, so Japanese is drawn with Japanese letterforms and read in the right
   voice.

## Named tests

- `web/tests/copy-slots.test.tsx`
- `web/tests/copy-discussion.spec.ts`: `an_open_row_explains_its_codes_and_keeps_them_in_the_boxes`
