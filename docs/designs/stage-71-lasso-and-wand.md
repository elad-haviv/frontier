# Stage 71: magnetic lasso, freehand paths and the magic wand

- **Status:** Approved by Elad 2026-12-12 with all recommended decisions (1a, 2a, 3a, 4a). Built; see "As built" at the end.
- **Asked for:** "another polygon+path tool that is 'magnetic lasso'… it should snap to underlying
  images", "maybe also a 'magic wand' polygon creator tool", "lasso and magnetic lasso for paths
  as well".
- **Mockup:** `stage-71-lasso-and-wand.html` (Proposed desktop, Proposed phone, Today), shots in
  `stage-71-shots/`, artifact https://claude.ai/artifact/2Kb2A6UMndij6Us2Zjqywn. The mockup really runs the edge-finding, freehand and wand on a sample map, so
  it can be tried, not only looked at.

## What's wrong today

- **Tracing a coast is slow.** To follow a coastline, forest edge or river in a map picture you
  click every corner (Points) or trace it by hand (Freehand, zones only). Neither looks at the
  picture: a shaky hand gives a shaky border.
- **Paths have one way to draw.** Zone has Points and Freehand (held Zone button, stage 58). Path
  has only Points, so a river or road is clicked out corner by corner.
- **The wand is hidden and narrow.** *Find areas* already is a magic wand (its icon is a wand): hover
  lights an area of like colour, click picks it, *Make zone*. But it sits inside *Find &
  suggest*, it only looks at **the map picture** (not other images placed in layers), and its bar
  is two rows of settings.

## The design

One menu, the same on both buttons. Hold (or right-click, or ArrowDown on) **Path** or **Zone**
and it lists how to draw:

| Draw by          | Path | Zone | What it does                                                   |
| ---------------- | ---- | ---- | -------------------------------------------------------------- |
| Points           | ✓    | ✓    | As today: click each corner.                                   |
| Freehand (lasso) | ✓    | ✓    | Hold and trace; fewer points kept (as stage 58 zones).         |
| Magnetic         | ✓    | ✓    | Move along an edge in the images; the line sticks to it.       |
| Magic wand       |      | ✓    | Click an area of like colour; it becomes a zone.               |

The button shows the icon of the way chosen (as Zone shows the pencil for Freehand today), each
button keeps its own choice, and the choice is remembered on the device.

### 1. Magnetic (path and zone)

Like Photoshop's magnetic lasso, on what the map's **images** show (not the zones and paths drawn
over them).

- **Desktop.** Click to start on an edge. Move the mouse (no button held) roughly along it: the line
  follows the strongest edge within **Reach** of the pointer, and points are laid down by
  themselves as it goes (shown as small squares). **Click** to put a point down yourself where the
  edge is weak. **Backspace** takes back the last point. **Alt held** draws straight lines from
  the last point, for a stretch with no edge (a bridge, a gap in the coast). **Esc** stops.
- **Finishing.** Zone: click the first point, or double-click / **Enter** (closed back to the
  start along the edge). Path: double-click or **Enter**. Then back to Select, as now.
- **Points kept:** the traced line is simplified (Douglas–Peucker, as Freehand) so a coast is not
  thousands of points; the stage 61 *fewer/more points* slider still works afterwards.
- **Options bar** (one compact row): `Reach ━●━━ 12 px` · `Curve` · status ("Click to start on an
  edge", then "34 points · Enter to finish").
- **What it sees:** every image shown on the map (map picture, images in layers, paint, heat maps)
  as drawn on screen. So it works on the globe and every projection, and zooming in makes it more
  exact. Hidden layers and hidden images are not seen. When no image is shown the menu item is
  greyed: "Needs an image on the map".
- **Snapping to paths** (the existing snap) still applies to the first and last point, so a
  magnetic river can still start on a coast path and join it.
- **The technique:** "intelligent scissors" / live-wire. Edge strength from the image's colour
  gradient (Lab), cheapest way from the last point to the pointer by Dijkstra over a window round
  them, in a worker. A point is fixed when the line behind the pointer has stayed the same for a
  while (Photoshop's "frequency"), so no setting is needed for it.

### 2. Freehand (now for paths too)

- Zone: as today (hold and trace round the area, let go to close).
- Path: hold and trace the line, let go to end it. Same simplifying as zones.
- Shift held while starting a freehand path from the end of a path joins it (the join rule paths
  already have).

### 3. Magic wand (zones) = Find areas, moved and made general

- **Where:** Zone ▸ Draw by ▸ **Magic wand**. It leaves *Find & suggest* (which keeps Find paths,
  Place with AI, Suggest biomes). Shortcut stays **F**.
- **Click** an area: it lights up (like colour, joined to the click). **Shift-click** adds another,
  **Alt-click** takes one away (as Find areas). **Enter** or **Make zone** makes the zone; with a
  zone selected, **Add to selected zone** merges.
- **What it sees:** every image shown, as the lasso does, not just the map picture.
- **One compact row:** `How alike ━●━━` · `Stop at lines` · `More ▾` (Ignore text & marks, Points
  detail, New zone in layer, look, biome) · `Clear` · **Make zone**. Today's two-row bar folds into
  that.

### Phone

- The **Path** and **Zone** buttons already open the "Draw by" list when held; the list is the
  same as on desktop.
- **Magnetic on touch:** there is no hover, so you **drag a finger along the edge**: the line
  sticks to the edge near your finger and points drop as you go. A **loupe** above your finger
  shows the line under it (the finger hides it otherwise). Lift to pause; drag again from the last
  point to go on; **tap** adds a point and the stretch between taps also follows the edge. Tap the
  first point (or **Finish** on the bar) to close a zone; **Finish** ends a path. Two fingers pan
  and zoom while drawing.
- **Freehand on touch:** drag to trace, lift to end (as zones today).
- **Wand on touch:** tap an area to pick it, tap again to drop it, **Make zone** on the bar.
- Phone bars stay one short row (they cover the map centre otherwise): Reach goes under a `⋯`.

### Empty states and errors

- No image shown: Magnetic and Magic wand are greyed in the list with "Needs an image on the map",
  and a link "Add an image in Layers" (as Find & suggest has today).
- Image still loading: the bar says "Reading the images…" and the first click waits for it.
- Image from another site that can't be read: same as no image, with "Can't read this image's
  colours".
- No edge near the pointer: the line runs straight (it costs the same everywhere).

### Keyboard

| Key                | Does                                                          |
| ------------------ | ------------------------------------------------------------- |
| P / Z              | Path / Zone, in the way last chosen                           |
| Shift-P / Shift-Z  | Cycles that button's ways (Points → Freehand → Magnetic …)    |
| F                  | Zone ▸ Magic wand (as Find areas today)                       |
| Enter / dbl-click  | Finish                                                        |
| Backspace          | Take back the last point                                      |
| Alt (held)         | Magnetic: straight line instead of following the edge         |
| [ / ]              | Magnetic: Reach smaller / larger                              |
| Esc                | Stop drawing                                                  |

## Decisions (recommended first)

1. **Where the new ways live.**
   **(a) Recommended: in the Path and Zone buttons' "Draw by" lists**, same list on both. No new
   rail buttons; the shape you make is the button you pressed. (b) One new rail button "Lasso"
   that makes a path or a zone depending on how you finish (click the first point = zone, Enter =
   path).
2. **What the magnetic lasso and wand see.**
   **(a) Recommended: every image shown, as drawn on screen** (all layers' images, paint, heat
   maps; works on globes; hide a layer to stop seeing it). (b) Only the map picture, as Find areas
   does today. (c) Only images in the layer you are drawing in.
3. **The magic wand and Find areas.**
   **(a) Recommended: Find areas becomes the Magic wand** in the Zone list (moved out of Find &
   suggest, looks at every image, one compact row). (b) Keep Find areas as is and add a separate
   simple wand (click = zone at once, no picking several).
4. **Magnetic settings.**
   **(a) Recommended: Reach only**, points laid down by themselves. (b) Photoshop's three: Width,
   Contrast, Frequency.

## Not in this stage

- Magnetic snapping while dragging the points of an existing shape.
- A wand for paths (click a road and get the path): that is Find paths ▸ Trace, which stays.
- Feathering, anti-aliasing and other Photoshop selection options: the result is a zone, not a
  pixel selection.

## As built

- **Draw by** is one shared button (`DrawButton` in `components/map/MapTools.tsx`) for Path and
  Zone; each keeps its own way, remembered on the device (`map/drawBy.ts`, key
  `frontier:map-draw-by`). The Zone list's fourth item, **Magic wand**, is the `find` tool, so the
  Zone button shows the wand and is pressed while it is on. Find & suggest keeps Find paths, Place
  with AI and Suggest biomes. The options bar's Draw by switch is three icon buttons (named
  Points, Freehand, Magnetic) so the desktop bar stays one row.
- **Magnetic icon:** lucide `LassoSelect`, since the magnet already means snapping.
- **What it reads:** the same as the wand: every *picture* shown (map picture and images in
  layers; those in hidden layers are left out), each in its own pixels, through Find
  areas' worker. Paint and heat maps are not read (they are not pictures). A line whose pointer
  leaves the picture under its last point runs straight. Turned images are turned back on flat
  maps; on a globe a picture is a plate, as for the wand.
- **The engine** (`map/magnetic.ts`, pure, unit-tested): Sobel gradient in Lab on a 3×3 blur,
  scaled at the 98th percentile; cost `0.04 + 0.8(1−e)² + 0.16·lightness`; strongest edge within
  Reach (nearer wins); Dijkstra over the box round both ends plus 32 px (straight past 600k
  pixels); Douglas–Peucker 0.6 px. A point settles by itself three fifths along once the live line
  is longer than 72 screen pixels. Page side: `map/magneticTrace.ts` (one request in flight, the
  newest pointer wins); pointer side in `map/usePointer.ts`.
- **Finishing:** a double-click, a click on the last point, a click on a zone's first point, or
  Enter / Finish. A magnetic zone closes back to its first point along the edges.
- **Touch:** a drag traces (the gesture's lasso state), a lift settles, a tap lays a point down
  with the stretch from the last point following the edges; the loupe draws the picture itself
  under the finger (`live.ts`, `loupe`). On a phone, Freehand and Magnetic hide the look, layer
  and snapping from the bar so it stays short.
- **Reach** is a slider on the desktop bar and `[` / `]` (which turn a picked shape when not
  drawing magnetically); not on the phone bar, where it stays at 12 px.
- **Keys:** Shift-P and Shift-Z pick the tool in its next way.
- **Not built:** snapping a magnetic line's ends to other paths (the existing snap still applies
  to Points); the wand reading paint and heat maps.
- Tests: `map/magnetic.test.ts`; e2e `maplasso.spec.ts` (freehand path, magnetic zone on a drawn
  ring on desktop, finger drag on phone); `findareas.spec.ts` now reaches the tool as Zone ▸ Magic
  wand.
