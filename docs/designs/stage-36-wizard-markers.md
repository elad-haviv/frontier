# FW-2: Marker sets in the World Wizard

## What is wrong today

**The editor** keeps pictures as marker sets. A set is a folder of images under `99 Appendices/07 Icons` (today: Skyrim 60, ESO 53, KingdomCome 71). Each map lists the sets it uses, and each marker picks one icon. An icon is drawn 28 px wide on the point; a marker with no icon is a 6 px dot. Screenshot: `editor-markers.png`.

**The wizard** draws its own shapes on a canvas, in code. They are not pictures:

| What | Shape today |
|---|---|
| Capital | star |
| City | square with a dot |
| Town / village | square |
| Hamlet | dot |
| Ruin | dashed grey square with a cross |
| Holy site | purple diamond |
| Ore, coal, quarry | the same purple dot (they cannot be told apart) |
| Landmark, wonder | the same yellow dot |
| Volcano | red triangle |
| Fort / tower (region) | dark square |
| Your own place | diamond: solid (Given) or hollow (Inferred) |

The site map (town plan) draws buildings and streets, not places. It is out of scope for this card and does not change. Screenshot: `wizard-today.png`.

**At "Make maps…"** the wizard already puts icons on the exported map, but only a few and badly. It picks an icon by looking for words in icon names (`castle`, `town`, `village`…). It does this only for settlements (by size, and ruins) and holy sites. With the real library, hamlets get a Lighthouse and towns get "AvA Town". Landmarks, ore, coal and ports get no icon. So the map you get does not match the map you saw in the wizard.

Two things in the code limit the design:
- A region has about 100 named places and about 35,000 unnamed hamlet dots, so icons for everything are not possible.
- The editor's icons already crowd and overlap names at a busy spot (see `editor-markers.png`). The wizard must handle this better, because it shows whole worlds.

## Proposed design

**One choice: "Markers: Shapes / Skyrim / ESO / KingdomCome".**
- It is a button in the map toolbar, after Places/Routes, and opens a small panel (a bottom sheet on a phone).
- The panel lists Shapes and each set in the library, with a strip of sample icons and "14 of 16 kinds have an icon".
- The choice is saved with the world and applies to all map levels: surface (globe and flat) and region.
- `K` opens it; Esc closes it. (`M` is the editor's Marker tool and `I` its points of interest, and the wizard map already uses V, R, B, comma, period, brackets and the digits. `K` is free in the shortcut list; checked in `keys.ts`.)

**One table from kind to icon, per set.** It is the same table for the wizard and for Make maps…, so the exported map shows what you saw. It replaces the word guessing. The real table for Skyrim:

| Kind | Icon | | Kind | Icon |
|---|---|---|---|---|
| Capital | Palace of the Kings | | Fort | Fort |
| City | Castle 3 | | Watchtower | Nordic Tower |
| Town | Town | | Ore deposit | Mine |
| Village | Wheat Mill | | Coal field | Smelter |
| Hamlet | Shack | | Natural wonder | Standing Stones |
| Port (town or smaller) | Docks | | Landmark | Landmark |
| Ruin | Nordic Ruin | | **Quarry, volcano** | **no icon: shape stays** |
| Holy site | Shrine | | | |

ESO and KingdomCome have tables too (14 of 16 and 8 of 16 kinds). These are in the mockup.

**Sets we do not know** (ones you make yourself) get no word search, because a silent wrong guess (a Lighthouse for a hamlet) is worse than none. Every kind starts as a shape. The panel says "0 of 16 kinds have an icon" and offers **"Choose an icon for each kind…"**: a list of the 16 kinds, each with a "Change" button that opens the set's pictures. The same list edits the shipped sets too ("Reset to the usual icons" undoes it). Your choices belong to the world, not to the set. See `mock-desk-ownset.png`, `mock-desk-kinds.png`, `mock-desk-kinds-pick.png`.

**Town, village and hamlet.** I checked the Skyrim icons at 22 px. "Town" and "Settlement" are both small peaked houses and look alike, so Settlement is not used. Town is the house, Village is the Wheat Mill (a windmill), Hamlet is the Shack (a lean-to). They are distinct at 22 px, though the windmill for a village is a stretch of meaning. ESO is clearer: AvA Town (houses and a church), Town, Farm.

**Low zoom (the collision rule).**
- Icons are 22 px on desktop and 26 px on a phone (tappable).
- Places are tried in order of importance. An icon is drawn only if it does not touch one already drawn. If it would not fit, a smaller icon is tried (16 px on desktop, 18 px on a phone). Only if that does not fit either does the place become a dot. At 1× the surface now shows 26 icons (16 of them small) instead of 10.
- A dot keeps its kind: its colour is the kind's colour (settlement orange, holy site purple, deposit lilac, volcano red, ruin grey) and its size follows the settlement size. Hover (or long press on a phone) names the place and its kind. The status line says "56 places shown as dots — zoom in".
- Capitals, cities, holy sites, wonders and volcanoes try an icon at every zoom. Towns, ports, ruins, deposits and landmarks try a full icon from 2×, and a small one from 1×. Villages, hamlets and forts try a full icon from 4× and a small one from 2× (on a region: from 2×, small from 1×). Unnamed hamlets on a region always stay dots.
- A line on the map says "22 icons, 40 dots · zoom in or click a dot". Clicking a dot still picks the place.
- Names follow today's rule; icons count as obstacles for names.
- On the globe, a place more than 60° away from the middle of the view (towards the edge) turns into a dot, and one past about 84° is hidden. An icon cannot be squashed there without looking wrong. See `mock-desk-globe.png`.

**Your own places and Given places.**
- Today: a diamond. With icons: the icon sits on a disc in the accent colour, only the icon size plus 4 px across so it does not cover neighbours on a phone. Given = solid disc with a white edge. Inferred = pale disc with a dashed accent edge.
- They never turn into dots: they win collisions, and others step aside. Their names stay bold.
- The two are told apart by fill and edge style, not by colour alone. The icon shapes themselves carry the kind, which is better for colour-blind users than today's shapes, where ore, coal and quarry are the same dot.
- The picked place keeps today's ring (accent with a white halo).
- Locked places keep the white edge.

**Kinds with no icon in the set** (quarry, volcano in Skyrim) keep today's shape at today's size, next to the icons. The panel says which kinds those are.

**Make maps…** uses the chosen set and the same table. It lists the set in the map's `markerSets`. The dialog shows "Icons: Skyrim (from the wizard's Markers choice)" and lets you change it. With Shapes chosen, behavior is as today (the current word guessing is replaced by the table, so hamlets stop getting Lighthouses). Collision dots exist only in the wizard; the editor shows every marker as you made it.

## Does it read on bright ground? (checked in the mockup)

- **Skyrim and ESO icons** are white with a black outline. They read on dark ground, on pale grass, sand and snow without any change (`mock-desk-bright-skyrim.png`).
- **KingdomCome icons** are brown and coloured. On pale ground they are weak (`mock-desk-bright-kcd-nobacking.png`).
- **Design:** an icon whose picture is mostly not near-white gets a dark round backing, the icon size plus 2 px, at 72% black (`mock-desk-bright-kcd.png`). The app would decide this when the set loads, by measuring each icon's average colour, so a user-made set is handled too. It is on automatically and has no setting in the first version. The mock bar has an "On / Off" switch so you can compare.
- Colour-blind safety does not rely on colour: the kind is the icon's shape. Given and Inferred differ by solid or dashed edge.

## Desktop and phone

- **Desktop:** button next to Places/Routes. The panel is a popover under it, 340 px wide. See `mock-desk-markers.png` (open), `mock-desk-zoomed-out.png`, `mock-desk-region-markers.png`.
- **Phone:** the button is inside the existing "Overlays" menu, as "Markers: Skyrim ›". It opens a bottom sheet with a "Done" button. Rows are 44 px tall. The map has a line under it with the icon and dot count and a "Change…" button. See `mock-phone-markers.png`, `mock-phone-sheet.png`.
- On a phone, icons are 26 px, so they collide sooner and more places are dots. Zoom buttons are 44 px.

## Empty states and keyboard

- **No marker set in the library:** the panel shows only Shapes and says: "No marker sets in the library yet. A marker set is a folder of pictures under 99 Appendices/07 Icons. Add one and it appears here." Nothing else changes. See `mock-desk-empty.png`.
- **A set loses its pictures later:** the wizard falls back to shapes for that world and says so in the panel. Make maps… leaves the icon empty.
- **Keyboard:** `K` opens the panel. It is a radio group (arrow keys change the set, Tab leaves). The button has `aria-expanded`. Esc closes and returns focus to the button. The map keeps today's keys for places.
- **Screen readers:** the map is a canvas, as today, and that does not change. The Places list on the right stays the way in without the map (not re-tested for this card).

## Cost and risk

- **Canvas:** the wizard draws on canvas. Icons are loaded once as images and drawn with `drawImage`, as the editor does (`map/overlay.ts`). Hundreds of icons are cheap. The collision check is a pass over the places sorted by rank. A grid of 22 px cells keeps it fast even for thousands of places.
- **Style:** Skyrim and ESO icons are white with black outlines and read on any ground. KingdomCome icons are coloured pictures with different outlines, so they look less alike when mixed with the Given disc. They need a check on dark ground.
- **Licence:** these are game icons, fine for the author's own use. The existing note in `docs/designs/stage-4-maps.md` still applies to anything published.

## Decisions for you

1. **Default: Shapes or a marker set?**
   Recommend: existing worlds load as Shapes. A new world starts with the set this author used last (remembered per person, from their last world or last map), and with Shapes if they have no history. The first set in the library is an arbitrary pick and is not used. The panel is always one click away.

2. **One set for the whole world, or one per level?**
   Recommend: one set for the whole world. It matches how a map has a list of sets. It keeps the globe, the region and the exported maps looking alike. If someone later wants a different set per level, it can be added without changing saved worlds.

3. **Do Shapes stay as an option?**
   Recommend: yes, permanently. Shapes show well at full world scale, and they are what a library with no set gets. They also keep working for kinds a set lacks.

4. **What happens to kinds the set has no icon for?**
   Recommend: keep the old shape for those (quarry and volcano in Skyrim). We do not borrow an unrelated icon. The panel names them. If you want an icon for one of them, "Choose an icon for each kind…" lets you pick one yourself.

## How it would be built (rough size: medium)

- **Storage:** a display setting kept on the world as one optional field, outside the stage inputs, so changing it never makes a stage "out of date" and never reruns anything. Shape: `markers: { set: string | "shapes", icons?: { [kind]: iconName | "" } }`. An old world has no field and loads as Shapes. The new-world default is set when the world is made, not in the schema.
- **Table:** one file with a table per known set (checked against the vault listing), used by the wizard and by `wizard/export/build.ts`. It replaces `ICON_WORDS`. The world's own choices are laid over it.
- **Drawing:** one icon cache and one draw-and-collide helper, used by the surface (`mapPins.ts`) and the region map (`RegionMap.tsx`). Icons are placed before names, so names step around them. If one icon fails to load, only that place falls back to its shape. The map is not blanked.
- **Export:** the dialog reads the same setting and writes the set into the map's `markerSets`.
- **Tests:** every entry of every shipped table names an icon that exists in that set; an old world loads as Shapes; the collision rule (full icon, then small, then dot; Given places always win; limb rule on the globe); a missing image; an unknown set starts with no icons and the override is saved and read back; the export uses the same icon as the wizard.

## Not decided here, but noted

- A port: shown as Docks for towns and smaller, while a port city or capital keeps its city icon. Tell us if you would rather every port show Docks.
- Whether "Given" should add a small lock. We left it out; the disc and white edge are enough.
- The site (town plan) map is out of scope.

## If approved, the work

1. A table of icons per set, in one shared file used by the wizard and by `wizard/export/build.ts` (replaces `ICON_WORDS`).
2. A `markers` field on the world, set from the toolbar button, plus tests.
3. `drawPins` and the region map draw icons, with the collision rule and the globe limb rule.
4. The Make maps… dialog reads the same choice.
5. Save this design as `docs/designs/stage-36-world-wizard-markers.md`.
