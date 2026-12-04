# Stage 37: colour and filter the graph by type or property

- **Status:** Approved by Elad on 2026-12-04, with decisions 1b, 2b, 3a and 4a as recommended.
- **Board card:** F-3

Mockup: the mockup reviewed on 2026-12-04 (desktop and phone, light and dark, the graph screen and Mira's Graph tab).
Screens of today's app and of the mockup are in `shots/`.

## What's missing today

- **The graph only knows folders.** Each dot has its folder's colour. The Filters tab is one list,
  "Folders shown". Stage 14c (types, "Hide orphans", "Show top-level notes", remembered) was never
  built: there is no `graph/filters.ts`, and the ticks last only for the visit.
- **Types now mean something, but the graph can't show them.** Since stage 35 a person, a place or
  a faction has properties, such as an allegiance (one of a few choices) or a region (a link to a
  place). You can't ask the graph "show me only people and factions" or "who is with the Crown".
- **A type has no colour.** Folders have one (8 named colours). Types don't. "Colours or icons per
  type" is on stage 35's "Not built" list.
- **The server already sends each node's type** (`type`: its own field, else its folder's). It
  sends no property values.

## The design

**One "Colour by" choice, at the top of the Filters tab:** Folder (today, the default), Type, or a
property. The properties offered are those a graph can colour: a choice, a checkbox, or a link to
an entry. Each says which types have it: "allegiance (person, faction)". Text, numbers and dates
are left out.

**Under it, the legend is the filter.** For the chosen colouring, one row per value: a tick, the
colour, the name and how many entries have it ("person · 9"). Untick to hide. Hover or focus a row
and its entries light up on the canvas, and "Only" appears, which hides every other value. The
last row holds what has no value: "No type", or "No allegiance". It is drawn as a hollow ring, not
a colour, so it never looks like one more value.

**The other filters stay, folded.** Below the legend, "Types · all shown" and "Folders · 2 hidden"
open into plain tick lists, without colours. All filters always apply together: an entry is shown
when none of them hides it. When anything is hidden, a line at the top says what: "Hidden: event ×
· 02 People × · Show all". The Filters button gets a dot. At the bottom, "Hide entries left without
links" (14c's orphans).

**A small legend on the canvas**, bottom left (desktop): the colours and their names, so the
picture can be read with the side bar shut. A click on a row hides or shows it.

**Links to hidden entries go with them**, as with folders today. The selection card adds the type
("person · 02 People"), and the value when colouring by a property ("allegiance: Tide Pact").

**Where a type's colour comes from.** Settings › Types and dates: a type's page gets "Colour", the
same 8 swatches and "Automatic" that folders have. It is kept in `types.json` (`"color": "sea"`).
A type without one takes, in list order, the first colours no type has chosen ("item · auto"); past
eight, the rest are neutral. For an owner, the dot in the graph's legend opens the same picker as a
shortcut. Values of a property are not chosen: a choice's options take the palette in their order,
links take it by how often each is used, the 8th and later share "Other".

**An entry's Graph tab** uses the screen's colouring, with a one-line legend under the drawing. It
does not use the screen's hiding: the tab is about that entry's neighbours, and it should not look
as if a link is missing.

**Remembered** on the device, per project (`frontier.graph.filters`): the colouring, what is hidden,
and the orphans tick. Values that no longer exist are ignored; new ones start shown.

## Phone and desktop

- **Desktop:** as above, in the right side bar's Filters tab, with the legend on the canvas.
- **Phone:** no legend on the canvas: it would cover too much. Instead a chip under the find field
  shows the colours and "By type · 2 hidden". A tap opens the bottom sheet at Filters, as the
  Filters button in the slim line does. Rows are 42 px tall. "Only" is always visible, since there
  is no hover. The selection card replaces the sheet when a node is tapped, as today.

## Empty states

- **No types yet** (no entry has a type): "Colour by Type" still works, with one row, "No type",
  and the line "No entry has a type yet, so every entry is 'No type'. Give a folder a type in the
  library, or add types in Settings › Types and dates." Property choices are absent.
- **A property few entries have:** "Only person, faction entries have allegiance. The rest are
  'No allegiance'."
- **The filters hide everything:** "Nothing to show. The filters hide every entry." with "Show all".
  This replaces today's "Every folder is unticked in Filters".

## Keyboard

- The tab's controls are ordinary: the select, then each row's tick, "Only" and colour button in tab
  order. Space ticks. Focusing a row lights its entries, as hovering does.
- New key in the `graph` scope: `c` cycles Folder → Type → each property, announced in the live
  region ("Coloured by type"). Optional; the select is enough.
- The canvas legend's rows are buttons (Enter or Space hides or shows).
- Screen readers: the Entries tab, which follows the filters, gains the type after each name; a
  row's label reads "person, 9 entries, shown".

## Colour and contrast

- The 8 folder colours are reused. Each meets 5.4:1 against the page in both themes. Dark mode uses
  their dark values, as folders do (checked in the mockup).
- They aren't all distinct for colour-blind readers (ember, rose and moss are close in
  deuteranopia). Colour is never the only cue: hovering a row lights its entries, the card and the
  Entries list name the type, and "no value" is a ring, not a colour. Slate is not used for property
  values, because it is too close to the neutral ring.

## Decisions

1. **What can colour the graph?**
   a) Folder and type only. b) Folder, type, and properties that are a choice, a checkbox or a link
   to an entry. c) Any property, with text bucketed by value.
   **Recommend b.** Allegiance and region are what a worldbuilder asks about; free text makes
   dozens of one-entry colours.
2. **Where is a type's colour chosen?**
   a) Settings › Types and dates only, in `types.json`. b) a), plus the legend's dot in the graph
   as a shortcut for owners. c) Only in the graph, kept on the device.
   **Recommend b.** One home, shared by everyone and every device, and later usable on the tree,
   search results and entry pages. The shortcut saves a trip while looking at the picture.
3. **How do filters combine, and what happens to links to hidden entries?**
   a) All filters (folders, types, the property values) apply together; links to hidden entries
   vanish. b) Only the shown legend filters; switching the colouring clears its hiding. c) As a),
   but hidden neighbours of shown entries stay as faint dots.
   **Recommend a**, with the "Hidden: …" line so nothing is hidden out of sight. c) is busier and
   makes "hide" mean two things.
4. **Does the entry's Graph tab follow the screen?**
   a) Colouring yes, hiding no. b) Both. c) Neither; the tab has its own Colour by.
   **Recommend a.** The colours help read the neighbours; hiding them in the tab would look like
   missing links.

## Build notes

- **Server** (`apps/server/src/index/graph.ts`, `packages/schema/src/graph.ts`): each node gains
  `props?: Record<string, string | boolean>` holding only colourable properties (choice, checkbox,
  link to an entry), with the type's value applied when the entry sets none (`givenProps`). A link
  is sent as the target's path. The note's text is already in the index, so its frontmatter is read
  there. The response gains `types: { name, color | null }[]` (with the automatic colours worked out
  like folders') and `props: { key, kind, types, options? }[]`, so stage 15's offline copy has it
  all. Adds a few KB for ~430 entries. Tests in `apps/server/test/graph.test.ts`.
- **Schema:** `TypeLine` gains `color?: FolderColor` in `packages/schema/src/entryTypes.ts`; merging
  stays per type.
- **Settings:** `apps/web/src/pages/settings/Types.tsx` gets the Colour row, reusing the swatches
  from `components/FolderSettings.tsx` (split them into a small `ColourSwatches` component).
- **Web graph:** `graph/filters.ts` (new: state, storage, the combined filter, tests), `model.ts`
  (`filterGraph` takes the filters), `colours.ts` (colour by type or value, the "no value" ring),
  `draw.ts` (hollow ring), `FiltersPanel.tsx` (rewritten), a new `GraphLegend.tsx`,
  `SelectionCard.tsx`, `EntriesPanel.tsx`, `LocalGraphPanel.tsx`, `pages/Graph.tsx` (the chip, the
  empty state), `keys.ts` (`graph.colour`). E2E: `e2e/graph.spec.ts` (hide a type, reload keeps it,
  colour by a property, the empty state).
- **Size:** about 4–5 days: server and schema 1, Settings colour 0.5, filters and legend 2, the tab
  and phone 0.5, tests 1.

## As built

- **Schema:** `packages/schema/src/entryTypes.ts`: `TypeLine.color` (one of the folder colours),
  written after the name (`{"name":"person","color":"sea",…}`); the types file still merges by type.
  `packages/schema/src/graph.ts`: a node's `props`, the response's `types` (with `auto: true` for a
  colour the type did not choose) and `props`, `COLOURABLE_KINDS`, `typeColours` (shared by the
  server and Settings) and `withTypeColour`.
- **Server:** `apps/server/src/index/graph.ts` reads each note's frontmatter once per index build
  and applies `givenProps`; a link the entry writes is resolved from its own links, one the type
  gives is resolved once. A key several types share is one line when its kind agrees; a choice's
  options are the types' options in turn. `routes/graph.ts` passes the types file.
- **Web:** `graph/filters.ts` (new: the state, `frontier.graph.filters` per project, the combined
  filter, the Hidden line's items, Only, Show all), `graph/colours.ts` (`colouring`: rows, colours
  and rings for folder, type or a property; `VALUE_COLOURS` without slate), `graph/model.ts`
  (`filterGraph` takes a hide test and the orphans tick; `emptyReason` says `"filtered"`),
  `graph/draw.ts` (rings, the legend's highlight), `graph/GraphCanvas.tsx` (`colours`, `hollow`,
  `highlight`), `graph/FiltersPanel.tsx` (rewritten), `graph/GraphLegend.tsx` (new, with the phone's
  chip styles), `graph/SelectionCard.tsx`, `graph/EntriesPanel.tsx`, `graph/LocalGraphPanel.tsx`,
  `pages/Graph.tsx` (the chip, the dot, the empty state, the `c` key), `keys.ts` (`graph.colour`).
  `components/ColourSwatches.tsx` is split out of `FolderSettings.tsx`, with its CSS;
  `pages/settings/Types.tsx` adds the Colour row.
- **Tests:** `graph/filters.test.ts` (colourings, the combined filters, storage),
  `apps/server/test/graph.test.ts` (types' colours, node values), `packages/schema/test/entryTypes.test.ts`
  (colour kept, refused when unknown, merged), `e2e/graph.spec.ts` CUJ 7–9.

### Differs from the design

- **The appendices are not named in the "Hidden:" line** nor counted for the Filters dot or the
  folded Folders' "· n hidden": they are hidden until ticked, as before, so naming them would show
  the line on every visit. Show all leaves them hidden, unless nothing else would show.
- **The selection card names the type only when there is one** (no "No type · …"), so a library
  without types reads as before.
- **The folded Types and Folders lists have no counts**, and no colours, as the design says (the
  mockup had colours).
- **A checkbox's values are "yes" and "no"**; values past the seventh colour share "Other", drawn
  neutral (filled), unlike "No …", which is the ring.
- **An owner's colour from the graph is shown at once**, then the types file is sent and the graph
  fetched again. Settings › Types says what Automatic gives now ("Automatic: ember now, …").
- **Tab order in a row** is tick, Only, colour button, as the design says; the colour is drawn before
  the name with CSS `order`.

### Not built in this stage

- The type's colour elsewhere (the tree, search results, entry pages).
- 14c's "Show top-level notes" tick; top-level notes show as before (not README or AGENTS).
- A browser test of the "No types yet" hint: the sample library has an entry typed `thing`, so it
  always has a type; the hint is covered by reading the code and the unit test of the "No type" row.
