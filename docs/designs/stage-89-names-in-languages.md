# Stage 89: names in other languages

Asked by Elad on 2026-12-29: translations on every entry, beside its properties, mainly to say what
an entry is called in different languages. Approved the same day, with every
recommendation.
Mockup: https://claude.ai/artifact/YSV2qC4aAKSJXJ8ADJnT92

## What's wrong today

- "Other names" is one comma-separated line. It cannot say which language a name belongs to.
- A property of your own, such as "Common Nirani: Iskerath", can hold a name, but nothing else uses
  it: the quick switcher and search do not match it, the AI does not treat it as a name, and the
  language's entry does not list it.

## The design

**Editing.** The Properties panel gets a group, "In other languages", under Other names. A row is a
language, the name, and one optional line for its meaning or how it is said. A language can have more
than one row. "+ Add a name" adds a row and puts the cursor in Language.

**Choosing a language.** Type part of a name. Languages already used in the world come first, then
entries. A word with no entry, such as "Hebrew", can be used as it is.

**Reading.** Each name is a row under the title, beside the type and dates. A language that is an
entry links to it. An entry with no names shows nothing.

**The language's page.** "Names in this language" lists every entry with a name in that language,
in alphabetical order. It is not shown when there are none.

**Everywhere else.** Search and the quick switcher find the entry by any of these names and say which
one matched. The AI and the unlinked mentions card read them as names of the entry. Writing
`[[Iskerath]]` does not link to Frostglent, as other names do not today.

**Phone.** The same rows in the bottom pane, with taller fields. **Keyboard.** Arrows and Enter choose
a language and move on to the name; Escape closes the list. Names in Hebrew run right to left.

**In the file.** Plain YAML in the entry, so renaming a language's entry updates it:

    translations:
      - in: "[[Common Nirani]]"
        name: Iskerath
        means: where breath stops
      - in: Hebrew
        name: קרחון הדממה

## Decisions

- **A. What a language is.** Recommended: an entry or a plain word. Entries only would be tidier, but
  would need an entry for Hebrew.
- **B. What a row holds.** Recommended: the name and one optional line. Separate fields for meaning
  and pronunciation make every row longer.
- **C. Where a reader sees them.** Recommended: rows under the title. Chips are shorter but hide which
  language a name is in.
- **D. The list on the language's page.** Recommended: in this stage.

Not in this stage: translating the entry's text, names suggested by the AI from a language sheet, and
map labels in another language.

## As built

- `packages/vault/src/translations.ts` reads and writes the list. An item that cannot be read is
  listed on the entry's page, and the panel then refuses to write rather than lose it.
- In the server's index an entry's `aliases` include its names in other languages, so search, the
  quick switcher, unlinked mentions, Studio's margin and the graph's find field all use them. JSON
  exports keep the two apart.
- A language's link counts as a link in the graph and when the language's entry is renamed. It is not
  in "Linked from" on the language's page, which has its own list, and the AI does not follow it to
  the language's entry.
- Added at Elad's request on 2026-12-29: a type `language`, one of the usual types. Once an entry has
  it, by itself or from its folder, only such entries are offered as languages, or a plain word.
  Until then every entry is offered by typing. A choice made before stays as it is.
- `GET /entries/names-in` and `GET /languages` read saved entries with the person's own unsaved
  changes on top. Offline, names are still found, without saying their language, and the language's
  list is not shown.

## In AI apps

The connector (stage 62) has three tools for these names: `list_languages`, `names_in_language`
(a language's entry, or a plain word) and `edit_names`, which adds, corrects or removes names one
by one and leaves the rest of the list as it is. `edit_names` writes an unsaved change like every
other tool, and changes nothing while the entry has a name that cannot be read.
