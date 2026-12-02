# FW-2: Marker sets in the World Wizard

Status: **approved and built** (first release). The owner approved the proposal with the UX
review's rulings; where the two differed, the rulings won. This page describes what was built and
what is left for later.

## What was wrong

**The editor** keeps pictures as marker sets. A set is a folder of images under the library's icon
folder (the author's: Skyrim 60, ESO 53, KingdomCome 71). Each map lists the sets it uses, and each
marker picks one icon.

**The wizard** drew only its own shapes on a canvas (a star for a capital, squares for towns, the
same dot for ore, coal and a quarry).

**At "Make maps…"** the wizard picked an icon by looking for words in icon names (`castle`,
`town`, `village`…), only for settlements and holy sites. With the real library, hamlets got a
Lighthouse. The map you got did not match the map you saw.

## The decisions (final)

1. Existing worlds stay on Shapes. A new world starts with the set the author chose last (kept in
   the browser), else Shapes.
2. One set per world. It is used on the globe, the flat map, the region map and in Make maps….
3. Shapes stay, permanently.
4. A kind the set has no icon for keeps its old shape. A set is offered only when it has an icon
   for capital, city, town, village and hamlet.
5. Skyrim: a village is the Wheat Mill, a hamlet the Shack.

## What was built

### The choice: "Markers: Skyrim ▾"

- A button in the map toolbar, right after the group of overlay switches that holds Places (on
  the surface Routes is the last switch of that group, so it sits between). It is greyed, and does
  not open, while Places are off.
- The list has Shapes, then the marker sets that can be chosen (each with four of its pictures),
  then the sets the wizard cannot draw yet, greyed, with "Not ready yet". (So a folder of loose
  pictures never sits right under Shapes like a broken choice.)
- Under the list, one line: "Used on every map of this world and in Make maps…".
- **Phone:** the surface has a row "Markers: Skyrim ›" inside the Overlays menu. It opens a sheet
  at the foot of the screen with the same list and a Done button. A tap on a row shows the set on
  the map above the sheet; Done (or a tap beside the sheet) keeps it.
- **Keyboard:** `K` opens the list (registered as `world.markers` in `keys.ts`; no other wizard
  key uses K). The arrow keys move and show each choice on the map at once. Enter keeps it.
  Escape puts back the choice that was there and returns the focus to the button (on a phone, to
  the Overlays button). Tab also closes without keeping.
- **Screen readers:** the list is a listbox; the pictures in it are decoration and the set's name
  is what is read. On the map, the hover text (a status region) says the place and its kind
  ("Whitecut, village"), never a picture's file name.
- **Empty states:** with no marker set in the library the button still says "Markers: Shapes" and
  the list adds "No marker sets in your library yet" with an "Open Library" link. If a world's
  saved set is gone from the library (or no longer has the five settlement pictures), the maps draw
  shapes and the button says "Skyrim (missing)".

### One table from kind to icon

`apps/web/src/wizard/markers/sets.ts` holds one table per known set. The wizard's maps and Make
maps… both read it. There is no guessing by words. An icon is named as the library names it: the
file's name without its last ending (so `SR-mapicon-Castle_3.png.png` is `SR-mapicon-Castle_3.png`).

| Kind | Skyrim | ESO |
|---|---|---|
| Capital | Palace of the Kings | Imperial City |
| City | Castle 3 | City |
| Town | Town | AvA Town |
| Village | Wheat Mill | Town |
| Hamlet | Shack | Farm |
| Port (a harbour town or smaller) | Docks | Dock |
| Ruin | Nordic Ruin | Ruin |
| Holy site | Shrine | Wayshrine |
| Fort | Fort | Keep |
| Watchtower | Nordic Tower | Outpost |
| Ore deposit | Mine | Mine |
| Coal field | Smelter | no icon: shape stays |
| Natural wonder | Standing Stones | Mundus Stone |
| Landmark | Landmark | Locale |
| Quarry, volcano | no icon: shape stays | no icon: shape stays |

A port city or capital keeps its city or capital icon. A settlement the author placed without a
size counts as a town. Peaks, lakes, springs and the like are not places of a set and are drawn as
before.

A set's backing (what is drawn behind each icon) is a fixed property of the set, not of the ground
under the icon. Skyrim and ESO are white with a black outline and have none.

### Icon or dot

There are two states only: an icon at its one size (22 px with a mouse, 26 px on a phone), or a
dot.

- Places are taken in a fixed order: the author's own places first, then capital, city, town,
  port, then the rest; a tie is broken by the place's id.
- A place gets its icon unless it would overlap an icon already placed (2 px are kept between
  icons). Then it is a dot in its kind's colour (a ruin is grey).
- The order never depends on how the list was handed in or on the camera. On the flat map and the
  region map every place is weighed, also one off the screen, and only the distances between places
  count, so sliding the map changes nothing. On the globe, turning it changes the distances, so
  the choice would change under the finger: while the map is dragged or zoomed the choice of the
  last full drawing is kept, and it is made again when the map is let go. (A place that comes into
  view meanwhile is a dot until then.)
- **The globe's edge.** A place more than about 60° from the middle of the view is a dot, and one
  past about 84° is not drawn, so an icon never hangs over space. This goes for the author's own
  places too (the picked place is never left out). The flat map has no such edge.
- Names are written only beside icons, and beside the picked place. A name is not written over an
  icon.
- Dots are drawn under icons and shapes.
- On the region map the tens of thousands of unnamed villages and hamlets stay small dots; the
  named places follow the rule above.

### The author's own places (Given and Inferred)

With a set, a place the author brought is its icon at the usual size inside a thin ring: a whole
ring for Given, a dashed ring for Inferred. They are placed first and never become dots for want of
room (only at the globe's edge, as above). With Shapes they are the diamonds they were.

A locked place keeps a white edge: a white glow round its icon, as its shape has a white outline.

### The key

The on-map key has a "Places" part when a set is in use: the kinds that are drawn as icons in the
view, Given and Inferred when present, and, when there are dots, one line: "Dots are places that
don't fit yet. Zoom in." The key keeps the width it has
with shapes: the kinds are in one column and the line about dots wraps. A key taller than the map
scrolls inside itself, with the line about dots kept in sight at its foot; the layer's own colour
list is shorter while the Places part is there. It is folded with the rest of the key on a phone.
On the region map the key starts folded and is narrow, and its row for the unnamed places says
"small dot", so "dot" means one thing. Nothing was added to the
right-hand panel, and there is no chip with counts. (The line above the map about diamonds is
hidden while a set is in use, since the key says it.)

### Saving

The choice is saved with the world beside the inputs, as `wizard.markers = { set: "Skyrim" }` in
the world's record (nothing for Shapes). It is not an input: choosing a set runs nothing, marks no
stage out of date and is not a step of undo. A world saved before this has no such field and loads
as Shapes. The set chosen last is kept in the browser (`localStorage`). A new world, made or
adopted, starts with it only when this project's library has that set and it is ready; otherwise it
starts with Shapes. "(missing)" is only ever shown for a choice saved with a world.

### Make maps…

The map that is made gets, for each marker, the icon the wizard shows for that kind of place, and
lists the set in its `markerSets`. With Shapes (or a missing set) the markers are plain: no icon is
guessed any more. The dialog says which: "Icons: Skyrim, from this world's Markers choice" or
"Icons: none (Shapes)". The map cannot be made before the library's sets have been read; if they
cannot be read it says "Icons unavailable: the markers will be plain." Dots exist only in the
wizard; the editor shows every marker with its icon.

### Pictures

A picture is fetched once and kept for the page (by its whole address, which names the project, so
another project's pictures are never reused), with a copy at the size it is drawn, so hundreds
of icons in a frame are plain copies. A picture that fails to load makes only the places of that
kind keep their shape; it is asked for again after about 30 seconds.

## Where it is in the code

- `apps/web/src/wizard/markers/sets.ts`: the kinds, the tables, which sets are ready, the kind of
  a feature. `place.ts`: icon or dot. `realSets.fixture.ts`: the real file names, for the tests.
- `apps/web/src/pages/wizard/features/markerIcons.ts` (pictures), `MarkersControl.tsx` (button,
  list, sheet, the key's Places part), `mapPins.ts` (surface drawing).
- `apps/web/src/pages/wizard/region/RegionMap.tsx` (region drawing), `session.ts` (saving),
  `apps/web/src/wizard/export/build.ts` (`markerIcon`, in place of `ICON_WORDS`).
- The sample library has a small stand-in "Skyrim" set (`apps/server/sample-assets/markers`, drawn by `make-markers.py` beside it:
  Skyrim's file names, plain pictures drawn for the sample), so the browser test can choose a set.

## Tests

- Every entry of every table names a file of that set (lists copied from the author's folders).
- Icon or dot: only two states, the author's places always win, the same answer in any order and
  after sliding the map.
- An old world loads as Shapes; the choice is saved and read back; it marks no stage out of date.
- Make maps… gives each marker the icon the wizard draws; none with Shapes.
- The globe's edge (icon, dot, hidden); a new world takes the last set only when the library has
  it ready; pictures are kept by project and a failed one is tried again.
- Browser (`wizard-markers.spec.ts`, phone and desktop): choose a set on a built world, see it
  saved and still chosen after a reload, Escape puts the old choice back, greyed with Places off.

## Left for later

- "Choose an icon for each kind…" (the author's own table, per world), and with it sets the wizard
  does not know, the author's own sets and KingdomCome (it has no city, town, village or hamlet
  icon, so it is listed as not ready).
- A dark backing for sets whose pictures are not white with an outline.
- The dialog of Make maps… shows the set but does not let it be changed there.
- The site (town plan) map does not draw places and is out of scope.
- Licence: these are game icons, fine for the author's own use. The note in
  `docs/designs/stage-4-maps.md` still applies to anything published.
