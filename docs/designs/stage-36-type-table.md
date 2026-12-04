# Stage 36: a table of a type's entries

- **Status:** Approved by Elad on 2026-12-04, with decisions A, B, C and D as recommended.
- **Board card:** F-1

- **Parents:** [Stage 35, types and properties](stage-35-types-and-properties.md) ("Not built": a table of a
  type's entries), [stage 23, the Maps page](stage-23-maps-page.md) (its list view), [stage 15, offline](stage-15-offline.md)
- **Mockup:** the mockup reviewed on 2026-12-04 (desktop and phone; with entries, offline, a type with no properties, no entries,
  no types; writer and reader)

## What's missing today

Stage 35 gave types properties, but they can only be seen one entry at a time. To learn who has no house
yet, or which places have no ruler, you open every entry. Settings › Types says "person · 1 entry" and no
more; the count is not even a link. An entry's page says "Type person" in plain text that goes nowhere.
Filling the same property across thirty entries means thirty trips into the editor.

## The design

**A page per type**, at `/p/<project>/type/<name>`. Its heading is the type's name, which is also the way
to switch type: click "person ▾" and pick another (each with its count and number of properties). Beside
it, "12 people". A short line says where the rows come from ("Every person: entries in **02 People** and
entries that say they are one") with "Change the type" for an owner. "+ New person" makes an entry in the
type's first folder (or, with no folder, at the top with `type: person` written).

**One row per entry, one column per property.** First the name (serif, a link, kept in view when the table
scrolls sideways), then the type's properties in the type's order, the type's usual dates (born, died) as
columns too, and last the folder. Cells:

- **Empty** is a faint dash, so gaps are easy to see.
- **A value the type gives** (species: human) is grey italic, as "from the type" is in Properties.
- **Links to an entry** are small chips; a chip for an entry not yet written is dashed. A heading for a
  link column says what it points at ("house → group"). Maps, chronicles and trees show their name.
- **Numbers** right-aligned; checkboxes "yes"/"no"; a list of text joined with commas.
- **Where the type comes from:** entries that write the type themselves, outside the type's folders, carry
  "says person" beside their folder. Both kinds are rows; no filter needed for it.
- **An unpublished change** is the usual dot after the name.

**Sort** by clicking a heading: up, down, then back to name. Numbers sort as numbers; dates sort by the
library's calendar where Frontier can read them, else as text. Empty cells always go last.

**Find** filters rows by any word in any cell. **Columns** opens a list to show or hide the type's
properties, add properties only some entries have their own ("title · 2 entries"), and "Show only: no house
yet" for each column, which is the filter that matters most for filling gaps. The choice of columns is kept
on this device, per type.

**Editing in place (writers).** Click a cell, or Enter on it: the field the Properties panel uses for that
kind opens in the cell (text box, choice list, "type part of a name" for a link, offering entries of the
linked type first, as today). Enter keeps, Esc leaves, leaving the cell keeps. The change goes through the
save queue like any edit to the entry: it becomes the entry's draft, gets the dot, and a short notice says
"Kept with your unsaved changes". Setting a cell back to empty removes the key, so a type's value applies
again. Readers see the same table, without editing. A row whose properties block cannot be read is shown
greyed with "Fix it in the text"; it is not edited from here.

**Many rows.** The rows are drawn as they scroll into view, so a type with 2,000 entries stays quick. The
heading row and the name column stay put.

**Ways in:**
1. An entry's "Type person" becomes a link to the table.
2. In Settings › Types, each type's "12 entries" is a link, and its page gets "See them as a table".
3. The quick switcher: typing "person" offers "person · table of 12" below entries.
4. The library pane: a folder that gives a type gets "Show as a table" in its menu.

No new place in the sidebar (decision A).

## Phone vs desktop

- **Desktop:** the table as above. When it is wider than the room (the library pane open, a narrow window),
  it scrolls sideways under the fixed name column.
- **Phone:** a card per entry, the name and the first three shown columns that have a value. Above, sticky:
  Find, and a sideways row of chips: "Sort: name ↑" (tap to step through columns and order) and "No house",
  "No born"… Tapping a card opens a sheet with every property as a field, editable, and "Open entry".
  "+" is the round button, as on the Maps page. Columns are chosen on the desktop and shared through the
  device setting only (decision C).

## Empty states

- **No types:** a small drawing, "No types yet", one line on what a type is, "Make a type in Settings".
- **A type with no entries:** "No people yet. An entry is a person when it is in 02 People or says so in its
  properties." and "+ New person" for writers.
- **A type with no properties:** the table still lists names and folders, with a notice: "deity has no
  properties yet… Properties added in Settings › Types and dates become columns."
- **Nothing matches:** "No people match." and "Show all".
- **A type that no longer exists** (renamed or deleted, an old link): "There is no type 'persons'", with
  the list of types.

## Keyboard

The table is a grid: one tab stop; arrow keys move between cells; Enter or F2 edits; Enter keeps; Esc leaves
the edit, a second Esc leaves the grid. Enter on a name opens the entry. `/` goes to Find, ArrowDown from
Find goes to the first cell. A heading is a button (Enter sorts) with `aria-sort`. These go in the "?" sheet
under "Table".

## Offline

The table's answer is kept as a device answer (stage 15), so a table opened before reads offline, with a
notice: "Offline. This is the table as it was at 10:42. You can change the 8 entries on this device; the rest
wait for a connection." Rows not on the device are marked and their cells are not editable, since the queue
needs the entry's text to change it. A table never opened online says so, like other pages without a copy.

## Decisions

**A. Where it lives.**
1. A page per type, reached from the entry's type, Settings, the switcher and the library pane. *(recommended)*
2. The same, plus a "Tables" place in the sidebar listing the types.
3. Only inside Settings › Types.

Recommend 1: the table is about entries, not settings, and the four ways in sit where people already are. A
sidebar place can come later if it is missed; the sidebar was just made shorter (stage 28).

**B. Edit in place or read only.**
1. Read only; a click opens the entry.
2. Edit in place for every kind, through the save queue, one draft per changed entry. *(recommended)*
3. Edit in place for simple kinds (text, number, choice, checkbox) only.

Recommend 2: filling gaps across many entries is the main reason to want the table, and the fields already
exist for every kind. Each change is an ordinary draft, so publishing and comparing work as they do.

**C. The phone.**
1. Cards with a sheet to edit. *(recommended)*
2. The same table, scrolling sideways under a fixed name column.

Recommend 1: on 390 px a table shows the name and one column. Cards show three values and every row can
still be reached.

**D. Who chooses the columns.**
1. Each person on their device, per type. *(recommended)*
2. The owner, for everyone, saved with the type in `types.json`.

Recommend 1: it is a way of looking, not part of the type, and it keeps the types file to what entries are.
The default is every property of the type in its order, which the owner already controls.

## Build notes

- **Server (≈1 day):** `GET /api/types/:name/entries` (reader): the type's columns (its props, its usual
  dates, then the keys only some entries carry, with counts) and for each entry of the type, as the author
  sees it (published plus drafts, minus deletes, as `TypeStore.entries()` does): path, title, folder,
  whether the type is written or from the folder (`fields.type ?? typeFromFolder`), each value as written,
  `unreadable` when the frontmatter cannot be read, and `draft`. Reads frontmatter from the index's note
  text; no new storage. `roles.ts`: reader. `GET /switcher` gains type results ("person · table").
- **Web (≈3 days):** `pages/TypeTable.tsx` and `TypeTable.css` (new; route in `App.tsx`), a virtualised
  grid with sort, find, the Columns popover and "Show only", and the phone cards and sheet. Cell editors
  reuse the field parts of `CustomProperties.tsx` / `Fields.tsx` and `ThingCombobox.tsx`; a save loads the
  entry's text, sets the key with `setFrontmatterKey` / `removeFrontmatterKey` (as `Properties.tsx` does)
  and puts it in the queue with the entry's draft id and base. Links in: `Entry.tsx` (type), 
  `settings/Types.tsx` (counts, "See them as a table"), `Switcher.tsx`, the tree's folder menu.
  Column choice in the device prefs. Keys in the keys registry.
- **Offline (≈0.5 day):** register the route's answer as a device answer; mark rows not on the device.
- **Tests and docs (≈1 day).** About **5–6 days** in all.
- **Not in this card:** editing many cells at once (paste a column, fill down), grouping rows, totals, a
  board or gallery view, saved views shared with others.

## As built

- `packages/schema/src/typeTable.ts`: the answer's shape (columns, rows). `SwitcherResponse` gains
  `types` (name and count).
- Server: `types/table.ts` (the pure table: the type's properties in order, its dates, then the keys
  only some entries carry, with counts), `routes/typeTable.ts` (`GET /api/types/:name/entries`, reader,
  entries as the author sees them; a reader gets the saved view), `roles.ts`, `app.ts`, and type
  results in `GET /switcher` (`routes/search.ts`). Tests in `test/typeTable.test.ts`.
- Web: `pages/TypeTable.tsx` and `TypeTable.css`, with `pages/typeTable/` (`model.ts` for what a cell
  shows, sort, find, the columns kept on the device and writing a cell; `save.ts` for the save queue;
  `Cells.tsx`, `Columns.tsx`, `Phone.tsx`). The route `/type/:name` in `App.tsx`. Ways in:
  `Fields.tsx` (the type is a link), `settings/Types.tsx` (count link, "See them as a table"),
  `Switcher.tsx` ("Tables", "table of 12"), `Tree.tsx` ("Show as a table" in a typed folder's menu).
  `offline/device.ts` keeps the answer as a device answer; `keys.ts` has the Table scope. Browser
  tests in `e2e/typetable.spec.ts`.
- **The count link in Settings is on the wide list only.** On a phone the row opens the type as before,
  and its detail has "See them as a table".
- **Frontier's own properties (`chattable`) are hidden by default** and can be shown from Columns. They
  are about how Frontier treats an entry, not what it is, and would take a column on every person.
- **A checkbox cell changes on Enter or a click**, without an editor in between.
- **A value equal to the type's own is not written**: the entry already reads it from the type, so
  writing it would only add noise to the file. Emptying a cell takes the key away.
- **A row filled while "Show only: no X" is on leaves the list** at once, since it no longer matches.
- **Offline, changes made from the table are kept on the device**, but a table read again from the
  device's copy shows the values as they were when it was kept until the connection comes back.
- **The switcher's counts are of saved entries**, like Settings; offline it offers no tables.
- **"Show as a table" is in the folder menu of writers**, since readers have no folder menu.
- **A new entry from the table** opens the editor in the type's first folder, with the type written.

### Not built in this stage

Editing many cells at once (paste a column, fill down), grouping rows, totals, a board or gallery view,
and saved views shared with others.
