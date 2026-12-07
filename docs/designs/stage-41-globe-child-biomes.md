# Stage 41: Suggest biomes on a child of a globe

- **Status:** Approved by Elad on 2026-12-07, with every decision as recommended.
- **Board card:** F-26, "Maps: Suggest biomes on a child of a globe map". Latitude and span taken from
  the globe. Also: shared zone edges simplified once.
- **Source:** [Stage 21](stage-21-biome-zones.md), both items on its "Not built" list.

Mockup: `stage-41-globe-child-biomes.html` (desktop and phone; switch between a map placed by a zone, by
a marker, not placed, and a globe that can't be read; drag Ostmark on the little globe and the
suggestion follows). Screens of today's app are in `stage-41-shots/`.

This card is mostly behaviour. What you see change is one control in Suggest biomes' bar; the shared
edges change nothing on screen until you move a border.

## What's wrong today

- **Suggest biomes doesn't know where a map lies.** A continent drawn as its own flat map and linked
  from a zone on the globe ("Map of this place") still starts at latitude 40° with the span its scale
  gives (`today-child-desktop.png`). If Ostmark sits at 19° N on the globe, the author has to read that
  off the globe and type it in, and type it again whenever the zone is moved.
- **A flat map doesn't know it has a parent.** The link only goes one way: the globe's zone knows
  Ostmark, Ostmark knows nothing of the globe. Nothing on Ostmark says it is part of Sample world.
- **On the globe itself** the tool is disabled: "Suggest biomes works on flat maps for now"
  (`today-globe-desktop.png`). This card doesn't change that.
- **Shared borders aren't shared.** Stage 21 planned to trace the label grid as arcs between
  junctions and simplify each arc once. What got built traces each region by itself, so two accepted
  neighbours meet "to within a cell": two lines a few hundred metres apart, with thin slivers and gaps.
  Snapping can't fix it later, because the points don't line up.
- (Small, seen on the way) On a phone the bar's count is clipped: "9 sugg" (`today-child-phone.png`).

## The design

**Where the latitude comes from.** When Suggest biomes opens on a flat map, Frontier looks for a place
on a globe whose "Map of this place" is this map:

- **A zone (or a path):** the middle of its north–south extent is the latitude; its extent is the span.
  Ostmark's zone runs from 36° N to 46° N, so the latitude is 41° N and the span 10°.
- **A marker:** its latitude. A marker has no size, so the span comes from the map's own scale, as
  today (1,080 km at 111 km a degree; a globe with a radius gives its own km per degree).
- **A map placed on a flat map that is itself placed on a globe:** its place on that flat map gives its
  share of the parent's band (decision 3).
- **Several places link to this map:** the first globe by title, and the popover lists the others
  to pick from. This should be rare.

**The bar.** The Latitude slider and the N–S span box are replaced by one button, in the same place:

> [globe icon] Latitude **41° N** · span **10°** · Sample world ▾

The tiny globe on it shows where the place is. It opens a small popover, **Where Ostmark lies**:

- A small globe with the zone (or marker) marked and its band drawn as two dashed lines.
- "Middle 41° N", "N–S span 10° (36° N to 46° N)".
- One sentence on where it was read: "Read from the Ostmark zone on Sample world, from its north and south
  edges. Move or reshape the zone there and the next suggestion follows it." For a marker it says the span
  comes from the scale.
- **Open Sample world at Ostmark ↗**, which opens the globe turned to the place, so the place can be moved.
- **Follow the globe · Set by hand** (a two-way switch; Follow is the default).

**Set by hand** brings back today's Latitude slider and N–S span box, starting from the globe's values,
and puts a small link after them: "Follow Sample world (41° N)", with a small globe icon. That's how to try "what if it were
further north" without moving anything on the globe, or to correct a zone drawn loosely. The span's
lower limit is still what the map's scale gives.

**What's saved.** As today, nothing is saved until something is accepted. Then the map's `climate` keeps
`lat` and `span` as they were used, plus `"from": "globe"` when it followed the globe. Following is
read again every time the tool opens, so moving the zone on the globe moves the next suggestion. A
map whose climate was saved before this stage, without `from`, keeps its hand-set values and shows
"Follow Sample world" as a link, so nothing changes without the author asking.

**The result.** Exactly the ghosts of today, worked out for the real latitude. In the mockup, Ostmark at
41° N gives temperate forest on the windward west, alpine on the range, rock desert and steppe in its
rain shadow. At 60° N it is taiga and tundra; at 13° N, savanna and sand desert.

**Shared borders, simplified once.** This is what stage 21 planned. The regions are traced from the one
label grid as arcs between the points where three regions meet, and each arc is simplified once. Each
ghost's outline is made of those arcs, so two neighbours store exactly the same points along their
border. No new controls. What the author notices: no slivers, and moving a shared corner with snapping
on moves both zones. Decision 4 covers ghosts next to zones already accepted.

## Phone and desktop

- **Desktop:** the button sits in the bar's first row, where the slider was. The popover opens under
  it, 340 px wide, and closes with Escape or a click outside.
- **Phone:** in the Options sheet, the Latitude and N–S span rows become one 44 px row: the tiny globe,
  "Latitude 41° N · span 10°" and, below, "from Sample world". A tap opens the detail inline under the
  row (there's no room for a popover): the sentence, "Open Sample world at Ostmark" and the Follow · Set
  by hand switch. The small globe drawing is left out on a phone.
- **On the way:** the phone strip shows the count as "51" over "suggested", so it is no longer cut off.

## Empty states

- **Not placed on a globe** (no place links to this map, or the map links only from flat maps that
  aren't placed): the slider and span as today, then a quiet "Not placed on a globe" with a small globe icon. Its tooltip
  says: "A place on a globe whose 'Map of this place' is Ostmark gives the latitude and span." On a phone
  that sentence is written out under the span.
- **The globe can't be read** (offline, deleted, or the author can't open it): the button shows the
  values kept with the map, in amber: "Latitude 41° N · span 10° · Sample world, as last read". The
  popover says: "Sample world isn't on this device just now, so this is what was kept with Ostmark when
  a suggestion was last accepted." With nothing kept, it falls back to the slider, as if not placed.
- **The place crosses the equator:** the latitude can be south ("3° S"). The model already uses the
  distance from the equator, row by row, so a map across the equator is warm in the middle.
- **A zone near a pole:** the band is cut at 90°.

## Keyboard

- The button is in the bar's tab order where the slider was. Enter or Space opens the popover and puts
  focus on the Follow · Set by hand switch. Arrows move within the switch. Escape closes the popover and
  returns focus to the button.
- Choosing **Set by hand** closes the popover and moves focus to the Latitude slider; its arrows work
  as today.
- The button's accessible name reads in full: "Latitude 41 degrees north, span 10 degrees, from Sample
  world. Change". No new shortcuts.

## Decisions

1. **Can the author change the latitude on a child of a globe?**
   a) No: it comes from the globe and the controls are hidden (stage 21's words). b) It follows the
   globe by default, and **Set by hand** brings the slider back, with "Follow the globe" to return.
   c) Ask which on first opening.
   **Recommend b.** Following is what the card asks for. A zone on the globe is often drawn loosely,
   though, and "what if it were further north" is a fair question that shouldn't mean moving the zone.

2. **Where does the span come from when the place is a zone?**
   a) The zone's north–south extent on the globe. b) Always the map's own scale; the globe gives only
   the latitude. c) Whichever is larger.
   **Recommend a.** It is the world's own geometry and works when the globe has no radius (Sample world
   has none) or the flat map has no scale. When the scale and the zone disagree by more than a quarter,
   the popover says so in one line ("This map's scale gives 9.7°").

3. **A map placed inside another flat map (a city map inside Ostmark):**
   a) Follow the chain: its place on Ostmark gives its share of Ostmark's band, read from the globe.
   b) Only direct children of a globe; others show "Not placed on a globe".
   **Recommend a.** It costs only a few lines (the place's rows on the parent map), and region and
   city maps are exactly where the latitude matters and nobody wants to look it up.

4. **Ghosts next to zones already accepted.**
   a) Arcs are shared among the ghosts of one suggestion; against zones already on the map, borders
   meet to within a cell, as today. b) As a), and a ghost that touches an accepted biome zone takes
   that zone's own points along the stretch they share, so accepting one at a time, even after a change
   of settings, still gives one border.
   **Recommend b.** Accepting a few, changing the wind and accepting more is the normal way to use the
   tool. With a), every such border would have slivers again.

## Not in this stage

- Suggest biomes on the globe itself.
- The prevailing wind taken from the latitude (east winds in the tropics, west winds at mid
  latitudes). It would be a good default once the latitude is known; a card for later.
- A link from a flat map back up to its globe in the map's own bar (the popover's "Open Sample world"
  is the only way up for now).

## Build notes

- **Server** (`apps/server/src/routes/maps.ts`): `GET /api/maps/:id` gains `placedOn`: the maps whose
  features or groups have `child` equal to this map, each with the map's id, title, space kind, the
  feature's id and kind, and its latitude extent (south, north) on a globe, or its box on a flat map
  (for decision 3, one level up, then that map's own `placedOn`). The maps index already loads every
  map; keep a reverse `child → [map, feature]` table there, rebuilt with the index. Tests in
  `apps/server/test/maps.test.ts`.
- **Schema** (`packages/schema/src/biomes.ts`): `MapClimate` gains `from?: "globe"`. Older apps keep it
  (`passthrough`).
- **Geo** (`packages/geo`): a small `latBand(points, curved)` for a zone's or path's south and north on
  the sphere, using the same outline the globe draws (a curved zone's band comes from its curve, not
  its control points).
- **Web:** `components/map/SuggestBiomes.tsx` (the button, the popover, Set by hand, the phone row,
  the phone count), a new `components/map/WhereItLies.tsx` (popover body and the tiny globe, drawn with
  the existing `makeView` in an orthographic view), `Biomes.css`.
- **Shared arcs:** `map/findPaths/regions.ts` traces the label grid once into arcs between junctions
  (and along the map's edge and the coast), simplifies each arc once, and builds each ghost from its
  arcs. Accepted biome zones are rasterised into the grid as today; for decision 4b, an arc that runs
  along an accepted zone is replaced by that zone's own points between the two junctions. Tests in
  `regions.test.ts`: two neighbours have identical points along their border; a ghost next to an
  accepted zone reuses its points.
- **E2E** (`e2e/biomes.spec.ts`): a globe with a zone whose child is the Find paths fixture; Suggest
  biomes shows "41° N · span 10° · from <globe>"; moving the zone and opening again shows the new
  latitude; Set by hand and Follow; the not-placed tooltip; two accepted neighbours share their points.
- **Size:** about 3–4 days: server and schema 0.5, the button and popover with phone 1, the shared arcs
  1.5, tests 1.

## Built

As designed, with these differences:

- **The server sends shapes, not bands.** `placedOn` gives each place's points (with `curve` and
  whether it is closed; a group's pieces each), and the web works out the band with `latBand` from
  `packages/geo` and a place's rows on a flat map with `outline`. So the server needs no new
  dependency, and the band is exactly the line the globe draws. The reverse lookup reads the maps
  list on each `GET /api/maps/:id`, as `mapsFor` does, rather than keeping a table with the index.
- **Several places:** the popover has a "Placed on" list to choose from; the choice is not saved.
- **A followed zone's span is used as it is**, even when it is less than the map's scale gives
  (the popover's one line says what the scale gives). Set by hand keeps the scale's lower limit.
- **The tiny globe** draws the sea, the graticule, the place and its band; it has no lands, as the
  globe's picture is not read for it.
- **A globe that is gone** (deleted, or the link removed) with a climate kept "from the globe" shows
  the kept values in amber as "the globe, as last read", since its title is not kept.
- **Shared arcs:** a junction that touches a drawn biome zone is moved onto that zone's line, so the
  arcs meeting there and the zone share the point. Map corners are still rounded a little by the
  smoothing of the arc along the edge.
