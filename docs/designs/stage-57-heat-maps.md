# Stage 57 · F-52 Heat maps (value layers)

## What's wrong today

The world's numbers (how many people live where, how wet or hot it is, how high) live only in
prose, or hidden inside tools. Find paths reads the height map. Suggest biomes works out
temperature and rain, but only while that tool is open. None of it can be shown, painted or kept.

## The design

**A heat map item.** From Layers **Add ▾ → Heat map…**. A heat map is a grid of numbers over the
map, drawn through a **colour ramp**. It has:

- **Name and unit**, e.g. "Population density", "people / km²", or "Rain", "mm a year".
- **Range**: the lowest and highest value, e.g. 0–500.
- **Ramp**: Heat (dark → red → yellow), Cool–warm (blue → white → red), Rain (white → blues),
  Height (sea blues, then greens, browns and white), Greys, Viridis, or **Custom** with 2–7 stops.
  Ramps can be **smooth** or **stepped** (bands, e.g. 5 steps).
- Opacity, Blend and Mask, as in stage 56. For example, rain shown only *On land*.

**Where the numbers come from.** Each one is a choice in the "New heat map" sheet:

| Start from | What it is |
| --- | --- |
| **Blank** | All at the lowest value; paint it with the brushes |
| **The height map** | The terrain's heights, in its units |
| **Temperature** / **Rain** | The climate Suggest biomes already works out (latitude, height, wind, rain shadow), as a heat map to keep and edit |
| **From markers** | A number property of markers' entries (e.g. Population of Settlements) spread out round each marker by a radius, e.g. people per km² |
| **Distance** | Distance from a layer's paths or markers, e.g. how far from a road or a river |

What it started from is kept, and **Rebuild** remakes it, e.g. after adding towns. Rebuilding asks
first when the heat map has been painted on since.

**Brushes.** With the heat map selected, a **Paint values** tool shows in its bar:

- **Raise / Lower**: add or take away, softly.
- **Set**: paint an exact value.
- **Smooth**: blur.
- **Erase**: back to the lowest value.
- Size, Strength (flow) and Softness. Hold Alt to pick a value from the map, as a colour picker
  does.
- The cursor shows the value under it, e.g. "212 people / km²".

**Reading it.**

- A heat map shown on the map adds a ramp to the legend, with its name, unit and range.
- Readers can hover or tap to see the value at a point ("Rain here: about 900 mm a year").
- Explore and Ask can read a heat map's value at a place, so "the wet south" has a number behind it.

**Saved as** a greyscale 16-bit PNG in the library (next to the map, under `Map data/`), plus the
settings in the map file. 16 bits are fine enough for both population and height. The grid's size
follows the map. For a flat map it is about 1 cell per 2 picture pixels, at most 2048 a side. A
globe uses a 2048 × 1024 plate.

**Globes.** The grid is the globe laid flat (equirectangular) and is drawn through the projection,
as images are. Brushes are round on the globe, not on the plate.

## Phone

Brushes work with one finger, and two fingers pan and zoom. Size and strength are sliders in the
heat map's bar. Hold-to-pick replaces Alt.

## Keyboard

`[` and `]` change the brush size. Shift-`[` and Shift-`]` change the strength. 1–5 pick
Raise / Lower / Set / Smooth / Erase while painting. Esc leaves painting.

## Decisions

1. **How heat maps are saved.** (a) A 16-bit greyscale PNG in the library plus settings in the map
   file. (b) Numbers inside the map file. **Recommend (a).** It keeps the map file small, uses git
   well, and is the same way height maps are kept.
2. **From markers.** (a) Include "From markers" in this stage. It reads a number property from
   stage 35's types. (b) Leave it for later. **Recommend (a).** Population density is the card's
   first example, and the numbers are usually already in the entries.
3. **The height map as a heat map.** (a) A heat map can be made *from* the height map, but it is a
   copy. Painting it doesn't change the terrain. (b) The terrain itself becomes editable with the
   brushes. **Recommend (a) for now.** Editing the real terrain changes Find paths, rivers and
   relief, and needs its own stage.


Approved by Elad on 2026-12-09 with every recommended decision (16-bit PNG plus settings; From
markers in this stage; a heat map made from the height map is a copy).

## As built

- **Data.** A heat map is an entry of the map's `images` with `heat` set
  (`unit`, `range`, `ramp`, `stops` for a custom ramp, `steps` for bands, `source`, `painted`), so it
  lives in layers with its eye, frame, order, opacity, blend and mask from stages 48 and 56. Its
  `path` is a 16-bit grey PNG in the library (black the lowest value, white the highest), named
  `<map>-<name>-heat.png`, uploaded like any picture (it lands in the uploads folder as an
  unpublished file, not a `Map data/` folder). `picturesOf` leaves heat maps out of the tools that
  read pictures.
- **Grid.** `apps/web/src/map/heat.ts` (pure, unit-tested): ramps, bands, values ↔ greys, the grid
  size (half the picture's pixels up to 2048 a side; 1024 along the long side when the map is
  measured in a few large units; 2048 × 1024 on a globe), bilinear reading, the five brushes,
  markers spread as a density, and a chamfer distance transform. A 16-bit PNG reader sits beside
  the writer in `map/terrainHints/png.ts`, since a canvas reads only 8 bits.
- **On this device** (`map/heatStore.ts`) the grid is kept as values while the page is open, drawn
  through its ramp into a canvas the renderer keeps as a texture, so it goes through every
  projection like a picture.
- **Saving again.** A new `PUT /api/images?path=` (writer) replaces an unpublished heat map's bytes
  in its draft; once published, it is kept as a new upload beside it and the heat map points
  there. Painting saves 1.5 s after the last stroke, and on Done. Changing the range keeps the
  values (clamped) and saves them against the new range.
- **Sources** (`map/heatSources.ts`, `map/heatBuild.ts`): Blank; the height map (read at full depth,
  in the terrain's range and unit, flat maps only as terrains are); From markers (a type of the
  markers' entries and one of its number properties from the type table, spread over a radius
  typed in km on a map with a scale; the unit is "<property> / km²"); Distance from a layer's
  paths, zones and markers (km with a scale). Temperature and Rain are made in Suggest biomes,
  which now has **Keep as a heat map** on its Temperature and Rainfall views (°C, cm a year); New
  heat map opens it on that view. Rebuild remakes any source (Temperature and Rain open Suggest
  biomes again, whose Keep replaces the earlier one); it asks first when the heat map has been
  painted on.
- **Brushes.** Layers › the heat map's panel › **Paint values** puts a brush layer over the map and a
  bar: Raise, Lower, Set (with its value), Smooth, Erase; Size, Strength, Softness. Keys 1–5,
  `[`/`]` size, Shift-`[`/`]` strength, Esc ends. Alt-click picks the value under the pointer for
  Set; on a touch screen a long press does. The value under the brush shows beside it. The wheel
  still zooms; dragging paints, so panning while painting is by the view buttons (or after Done).
  On a globe laid flat a dab is widened east–west by its latitude, so it is round on the ball.
- **Reading.** The Layers legend has a "Heat maps" section: each shown heat map's ramp, name, unit
  and range. Hovering the map (a tap on a phone) shows "Rain here: about 900 mm a year" for the
  topmost heat map shown, when reading or with the Select tool.
- **Not built:** Explore and Ask reading heat maps' values; heat maps kept for offline use; two
  fingers panning while painting on a phone; a heat map made from the height map on a globe
  (globes have no height maps).
- Tests: `heat.test.ts` (PNG round trip at 16 bits, ramps and bands, grid sizes, reading,
  every brush, a dab round on a globe and wrapping, markers' density, distance, ranges, words),
  server `images.test.ts` (replacing an unpublished grid in place, a published one as a new
  upload), e2e `mapheat.spec.ts` (make, paint with Set, read back, change the range) and a step in
  `biomes.spec.ts` (Keep as a heat map).

### Follow-up (2026-12-10, Elad): painting the height map

- Terrain and "This map" moved from the Layers tab to a **Map** tab of their own.
- The terrain can be added from an image (the Terrain dialog, as before) or **painted**: "Paint a
  height map" makes a heat map item "Height map" (ramp Height, -2000 to 3000 m, the sea at 0 m,
  blank so all sea) and points the terrain at its picture; "Paint the heights" on a terrain from
  an image first copies it into such an item (no longer inverted, a guess or built from hints) and
  the terrain reads the copy. The heat map brushes then paint the heights (`map/heightPaint.ts`).
- The heat map item whose picture is the terrain's is the height map's: a new picture or range
  saved for it is carried to the terrain (`linkTerrain`). Hiding the item hides only its colours.
- Not built: relief and Find paths read the height picture when the map opens, so they show the
  painted heights after the map is opened again.
