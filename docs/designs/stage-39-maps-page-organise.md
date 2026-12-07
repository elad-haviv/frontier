# Stage 39: organise the Maps page (pins, tags, Duplicate, bulk actions)

- **Status:** Approved by Elad on 2026-12-07, with every decision as recommended.
- **Board card:** F-29 (left over from [stage 23, the Maps page](stage-23-maps-page.md))

Mockup: `stage-39-maps-page-organise.html` (desktop and phone, light and dark, a library of 20
maps and the "nothing organised yet" case). Screens of today's page are in `stage-39-shots/`.

## What's wrong today

- **Every map weighs the same.** The two or three maps you use every session sit among the others,
  in the order of the last edit. "Recently opened" only appears at 30 maps, and it is what you
  opened, not what matters.
- **There is no way to group maps.** A campaign's handouts, an era's maps, a set of battle maps:
  the only grouping is the kind and a globe's layers. Search finds titles, so the author has to put
  "Session 12" into every title to find them together.
- **No Duplicate.** To make "Old Empire, year 610" from "year 300", you make a new map, pick the
  image again and redraw every border. A copy of a map is the commonest way to start a new one.
- **One at a time.** Deleting six old session maps is six menus and six confirms. There is nothing
  to select.

## The design

**Pinned maps lead.** Pin a map from its ⋯ menu, with `p`, or from a selection. Pinned maps come
first, under a small "Pinned" heading, as ordinary cards with a pin on the picture; the rest follow
under "All maps". Pins are yours (per person, per project, the same pins as "Working on"), so a
pinned map also appears in the left bar's Working on list with a map icon. While searching or
filtering there are no headings: pinned maps that match simply come first.

**Tags group maps.** A map can have any number of tags ("Saltmarsh", "Sessions", "Old Empire").
They are part of the map, like its title: saved in the map's file, shared with everyone, published
with the next version. A card shows up to two tags under its facts, then "+1". Tags are given from
the ⋯ menu (Tags…) or from a selection: a small panel with the tags already used, a tick each, and
a field to type a new one. Tags already used on entries are offered too, so "Saltmarsh" means the
same on a map and on the Saltmarsh entry.

**A tag row filters.** As soon as one map has a tag, a row of tag chips appears under the search,
whatever the number of maps: "All", each tag with its count, and "No tag". One tag at a time, and it
combines with the search, the kind chips and Needs publishing. Search also matches tags, so typing
"sessions" finds the tagged maps. Past 8 tags the row shows the 8 most used and "More tags", a
combobox.

**Duplicate…** in the ⋯ menu opens a small dialog: the title ("Ezob (copy)", selected so you can
type over it), and, for a map with maps lying under it, "Also copy the 2 maps lying under it"
(off). The copy keeps everything in the map: features, layers, styles, links to entries, tags,
terrain, and where it lies. Images are shared, not copied. It is a new, unpublished map. The new
card appears right after the original, highlighted for a moment, and the toast says "Made "Ezob
(copy)". Open it".

**Selecting.** On a desktop, a tick appears at the top left of a card on hover; click it to select.
Once one map is selected, every card shows its tick and a click anywhere on a card selects it,
Shift-click selects a run. A "Select" button in the header starts the same mode without a mouse
hover. A bar floats at the foot of the page: "3 maps selected · Select all 20 · Pin · Tags… ·
Duplicate · Delete… · ✕". Duplicate is there only for one map. Delete… names how many maps and
features go, and that maps lying under them stay. Esc or ✕ ends the selection.

## Phone and desktop

- **Desktop:** as above. In the list view the tick is a column of its own, at the left, and Tags
  is a column after the name; to make room, the kind moves under the name ("Flat map · 64
  features · edited today") and the Kind column goes.
- **Phone:** a long press on a card selects it and starts selecting; "Select" is also in each
  card's ⋯ sheet. While selecting, the top bar becomes "✕ 3 selected · All", taps select instead of
  opening, and the actions sit in a bar at the bottom, above the home indicator: Pin, Tags,
  Duplicate, Delete, each with an icon and a word. Tags… is a bottom sheet with 44 px rows. The tag
  chips scroll sideways in their own row under the search (and the kind chips, from 30 maps). Two
  cards across, as today; a card's tags line shows one tag and "+n".

## Empty states

- **Nothing pinned:** no Pinned heading; the page is as today. The first time the ⋯ menu is
  opened, Pin carries a small hint "Keeps it at the top".
- **No tags yet:** no tag row. Tags… says "No map has a tag yet. Type one to make it: a campaign,
  an era, a region." with the field focused, and lists the tags entries already use.
- **A tag with no maps left** (its last map deleted or untagged) disappears from the row; if it was
  the chosen one, the row goes back to All.
- **No result:** "No map tagged Saltmarsh is called "x"." with Clear search and Show all tags.
- **Nothing selected** (after unticking the last): selecting ends, the bar goes.
- **Offline:** tags are saved like a rename (kept on the device until sent). Pin, Duplicate and
  Delete wait for a connection, with the reason shown, as Rename and Delete do today.
- **A reader** (no write access) can pin (pins are their own) but sees no Tags…, Duplicate or
  Delete, and the selection bar has only Pin.

## Keyboard

- New keys in the `maps` scope, shown in the "?" sheet under "List of maps":
  `x` selects or unselects the focused map, Shift+arrows extend the selection, Ctrl/⌘+A selects
  every map shown (only while focus is on a card), `p` pins or unpins the focused map (or the
  selection), `t` opens Tags… for the focused map or the selection, Esc ends the selection.
- The tick is a real checkbox ("Select Ezob"), a second tab stop after the card's link and before
  ⋯. The selection bar is a toolbar (arrows move inside it) and its count is a live region
  ("3 maps selected").
- In Tags… the field takes the focus; ArrowDown moves into the list, Space ticks, Enter on the
  field adds the typed tag, Esc closes.

## Decisions

1. **Tags or folders?**
   a) Tags, any number per map, kept in the map's file and shared. b) Folders: one folder per map,
   shown as sections or a side tree. c) Tags, but kept per person on the device.
   **Recommend a.** A map often belongs to two groups at once (a campaign and an era). Maps already
   have one hierarchy, a globe's layers (the deck), and a second one in folders would fight it.
   Tags are also what entries already have, so the words can be shared. Per device would mean a
   co-author sees none of it.
2. **Where do pins live and show?**
   a) Per person, the same pins as entries: first on the Maps page and in Working on. b) Per
   person, on the Maps page only. c) Shared by the project, in the map's file.
   **Recommend a.** "What am I working on" is personal, and a pinned map is one click away from
   any page. It needs the pins list to accept a map as well as an entry (the 30-pin limit is
   shared). c) would let one person's pins reorder everyone's page.
3. **How does selecting start?**
   a) Desktop: a tick on hover plus a Select button; phone: long press, plus Select in the ⋯
   sheet. b) Only a Select button that turns the page into a selecting mode, on both. c) Ticks
   always visible on every card.
   **Recommend a.** It is what people know from photo and mail apps, and it costs nothing until
   used. b) hides the feature behind one more step; c) clutters every card for something done
   rarely.
4. **What does Duplicate copy?**
   a) Everything in the map, the images shared, with "Also copy the maps lying under it" offered
   (off). b) Everything, and always the maps under it. c) Only the map's settings and image, no
   features.
   **Recommend a.** The usual reason is "same place, another time or another state", which needs
   the features. Layers under a globe are often many and large, so copying them is a choice. An
   empty copy is just New map with the same image.

## Build notes

- **Schema** (`packages/schema/src/maps.ts`): `MapFile.tags?: string[]` (trimmed, unique without
  regard to case, at most 20), merged as one item like the title. Pins (`keepGoing.ts`): a
  `PinLine` is `{ path }` or `{ map: id }`; a deleted map's pin is dropped.
- **Server** (`routes/maps.ts`): `GET /api/maps` adds `tags` and `pinned`. `POST
  /api/maps/:id/duplicate` `{ title, withUnder }` gives the new ids (the maps under are copied with
  new ids and pointed at the copy). `POST /api/maps/delete` `{ ids }` deletes several in one change.
  Tags and the tag panel's suggestions from entries come from the index.
- **Web:** `map/mapsList.ts` (tag filter, pinned first, search over tags, tag counts; tests),
  `pages/Maps.tsx` (tag row, Pinned/All headings, Select button, the selection and its bar),
  `components/maps/MapItems.tsx` (tick, pin mark, tags line, new menu items), new
  `components/maps/MapTags.tsx` (the panel, also as a bottom sheet) and
  `components/maps/DuplicateMapDialog.tsx`, `components/shell/LeftBar.tsx` (a map in Working on),
  `keys.ts` (`maps.select`, `maps.pin`, `maps.tags`, `maps.selectAll`). E2E in `mapslist.spec.ts`:
  pin and reload, tag two maps and filter, duplicate with and without layers, select three and
  delete, long press on a phone.
- **Size:** about 4 days: schema and server 1, page and selection 1.5, tags panel and duplicate
  0.5, phone 0.5, tests 0.5.

## Built

Built as designed, with these differences:

- **Pins.** A pinned map is kept in the person's pin list by its file's path
  (`.frontier/maps/<id>.json`), so entries and maps share one order and the 30-pin limit.
  `POST /api/pins` and `DELETE /api/pins` take `{ map: id }` as well as `{ path }`; `GET /api/pins`
  gives a pinned map with its id in `map`. The old library pins file (from before projects) is
  still read for entries only.
- **Duplicate… with the maps under it** copies every map below, at any depth, each pointed at its
  parent's copy (`under`, a place's `child` and a globe's passages); the dialog counts them all.
- **The tags entries use** come from `GET /api/maps/tags` (writers only, as only writers tag),
  read from the published entries' `tags` when the Tags panel opens.
- **The phone's ⋯** is still the menu it was (now with Pin, Duplicate…, Tags… and Select), not a
  sheet; Tags… is the bottom sheet.
- **The "Keeps it at the top" hint** shows beside Pin until the first map is pinned on this device.
- **Offline**, Tags… saves through the save queue like a rename, but it reads the map first, so a
  map not kept on the device says it cannot be saved.
