# Stages 50–53: map editor (focus mode, turn by dragging, shapes from SVG, Styles pane)

Work board cards F-43, F-45, F-42 and F-48. Mockup: `stage-50-53-map-editor.html` (tabs per card, Desktop/Phone, states). Screenshots of today and of the mockup: `stage-50-53-shots/`.

F-44 (rail scrollbar) and F-46 (pan limits on flat maps) change no screens and are in PR 32.

---

## Stage 50 · F-43 Focus mode

**Today.** While editing, the app rail (48 px), the library pane when open, and the top bar (52 px) frame the map all the time. On a laptop that is a sixth of the screen spent on things you don't touch while drawing.

**Design.**
- A **Focus** button in the top bar beside Time, and the key `\`.
- In focus the app rail, library pane and top bar go. The map runs to every edge.
- The top bar's controls float in one small bar at the top right: the map's name and save state, Time, Layers, Done, ⋯ and **Leave focus**. The tool rail, view corner, legends and cards stay where they are.
- The right pane (Layers / Styles) still docks on the right when opened, and the map gives it room.
- `\` again, Leave focus, or `Esc` with nothing selected and no tool busy, leaves focus. Done also leaves it.
- **Phone:** no Focus button. The phone map is already edge to edge under one short bar.
- **Empty states:** none new.

**Decisions**
1. *Where the top bar's controls go in focus.* (a) one floating bar top right; (b) hidden, shown when the pointer nears the top edge. **Recommend (a):** nothing to find, nothing jumps.
2. *Does focus stick?* (a) remembered on this device until you leave it; (b) every visit starts out of focus. **Recommend (a).**
3. *Reading as well as editing?* (a) editing and reading; (b) editing only, as the card says. **Recommend (a):** same code, and a reader gets the bigger map too.

---

## Stage 51 · F-45 Turn by dragging

**Today.** The compass opens a panel of three sliders (λ, φ, γ) whose labels wrap into four lines. Turning a projection to where you want it means nudging sliders. On a globe or the globe laid flat, the panel only repeats what dragging the map already does.

**Design.**
- **Drag round the compass** to turn the drawing about its middle (γ), at any time. The needle follows.
- **Click the compass** to turn Turn on. A small bar at the top says "Drag to turn the globe · Shift: about the middle" and holds the cog, **Upright** and **Done**. While it is on, **dragging the map turns the globe beneath the projection**: across turns it about the poles (λ), up and down tilts it (φ). **Shift-drag** turns about the middle (γ).
- **Alt-drag** turns at any time without Turn being on.
- **Double-click the compass**, or the cog in the bar, opens today's exact numbers (sliders and boxes, labels above so they no longer wrap) with Upright and Focus on a region.
- `Esc` ends Turn. Turning is part of the view, not the map, so it is not in Undo (as today).
- **Globe and globe laid flat:** dragging already turns them. The compass click there does **Face north**, and double-click opens the longitude/latitude numbers.
- **Phone:** the same bar across the top. Drag turns, a two-finger twist spins about the middle, and the cog opens the numbers as a sheet.

**Decisions**
1. *How plain drag behaves.* (a) it turns only while Turn is on, and pans otherwise (Alt-drag turns at any time); (b) on a projection, plain drag always turns, so there's no Turn mode. **Recommend (a):** panning a zoomed-in projection stays as it is.
2. *What a click on the compass does.* (a) toggles Turn, with double-click or the cog for numbers; (b) resets north, like web maps, with Turn moved to the cog. **Recommend (a).**
3. *Phone twist.* (a) a two-finger twist spins about the middle on projections; (b) no twist. **Recommend (a).**

---

## Stage 52 · F-42 Shapes from an SVG file

**Today.** Zones and paths can only be drawn by hand or found by Find areas / Find paths. Borders drawn in Inkscape, Illustrator or another mapping tool can't be brought in.

**Design.**
- Layers pane **Add ▾ → Shapes from an SVG file…** (also in the map's ⋯ menu), or drop an `.svg` on the map.
- The file is read in the browser. Curves are flattened to points (about one point per 2 screen pixels, then simplified). Transforms, groups, `<path>`, `<polygon>`, `<polyline>`, `<rect>`, `<circle>`, `<ellipse>` and `<line>` are understood. Closed shapes become **zones**, open lines become **paths**, and a path with holes keeps its holes.
- **Names** come from each shape's `inkscape:label`, `<title>` or `id`, when it reads as words (not `path1234`).
- **Placing** works like placing an image (stage 48). A dashed box over the map shows the shapes, at first fitted to the whole map. Drag inside to move it, or a corner to size it (proportions kept, Shift frees them). On a globe the box is laid on longitude and latitude, as on the globe laid flat.
- The bar on top says what was found ("7 shapes: 5 zones, 2 paths") and holds **Into** (a new layer named after the file, or an existing layer), the **zone style** and **path style** to use, **Cancel** and **Import 7 shapes**.
- After import they are ordinary zones and paths in their layer. One Undo takes the whole import back.
- **Empty or bad files:** "This file has no shapes Frontier can use (pictures and text are left out)". The bar also counts shapes it skipped.
- **Phone:** Add opens a sheet, placing works by dragging and pinching the box, and a short sheet holds Into, Cancel and Import.
- **Keyboard:** Enter imports and Esc cancels while placing. Arrows nudge the box and Shift+arrows nudge it further.

**Decisions**
1. *What comes in.* (a) closed shapes as zones and open lines as paths; (b) zones only, as the card says. **Recommend (a).**
2. *Placing.* (a) a box to move and size before importing, starting at the whole map; (b) always stretch over the whole map. **Recommend (a).**
3. *Layers.* (a) one new layer named after the file, or a chosen existing layer; (b) the file's own groups or Inkscape layers become separate map layers. **Recommend (a)** for this stage. (b) can follow.
4. *Colours in the file.* (a) ignored, so the chosen styles apply; (b) a new style made per colour. **Recommend (a):** styles stay few and shared.

---

## Stage 53 · F-48 Styles pane

**Today.**
- Editing a style takes ⋯ then Edit, and opens a tall form inside the list, so the other styles slide away.
- The Add buttons put their + on a line of their own.
- "in its layer's colour" crowds rows.
- The Biomes help is a long paragraph.
- Counts as is an unstyled select.
- Nothing says whether a style is used on this map.

**Design.**
- **List:** short rows, each with a sample, the name and how many of this map's paths or zones use it. **Click a row to edit.** ⋯ (on hover) keeps Rename, Duplicate and Delete.
- **Pointing at a row** lights up what uses the style on the map.
- Each kind (Paths, Zones) has a count and its own **+** in the header. Biomes is one closed section, with its help in a ⓘ tip.
- **Editing** opens on its own page in the pane: ‹ Styles › Road and ⋯ on top, then a large sample drawn over a strip of this map, then "Used by 2 paths on this map · kept for the whole library". Below that come three groups:
  - **Look:** colour (the first swatch is "the layer's own colour"), width, and line (or fill for zones).
  - **Names on the map:** upright, italic, spaced capitals.
  - **What it means:** what Find paths reads it as.
- Changes show at once on the map, as today. Back or Esc returns to the list.
- **Empty state:** "No path styles yet" with + Add a path style, and **Add the usual styles** when the library has none (as today).
- **Phone:** the same list and editor in the Styles sheet.
- **Keyboard:** arrows move through the rows, Enter edits, and Esc goes back.

**Decisions**
1. *Where editing happens.* (a) its own page in the pane; (b) inline under the row, made shorter; (c) a card floating beside the pane. **Recommend (a):** the list doesn't jump, and there's room for a real sample.
2. *Row click.* (a) a click edits, and ⋯ has the rest; (b) as today, ⋯ then Edit. **Recommend (a).**
3. *Highlight on the map when pointing at a style.* (a) yes; (b) no. **Recommend (a).**
4. *Biomes section.* (a) closed by default, help in a tip; (b) as today. **Recommend (a).**

The F-48 card has no notes, so this is a guess at what bothers you about the pane. Say if it's something else.

## Approved

Elad approved all four designs with every recommended decision on 2026-12-09.

## As built: where it differs from the proposal

- **Stage 50, the right pane (changed 2026-12-10, Elad).** In focus mode the Layers / Styles
  pane floats over the map's right side, under the floating bar, instead of docking and
  narrowing the map. It keeps the width set for it, and the view corner (zoom, compass) moves
  left of it.

- **Stage 52, holes.** Zones have no holes in Frontier, so a shape's holes are left out and the
  import bar counts them ("left out: 1 hole"). The outer ring is kept.
- **Stage 52, where to start.** The Layers pane has "Add shapes from an SVG file…" beside "Add an
  image…" rather than an "Add ▾" menu; it is also in the map's ⋯ menu, and an `.svg` can be
  dropped on the map. The box starts over most of what is on screen (kept on the map), not the
  whole map, so on a zoomed-in globe it is not larger than the screen.
- **Stage 52, flattening.** Curves are cut into short straight runs and then thinned
  (Douglas–Peucker) in the file's own 0–1 box, not in screen pixels.
- **Stage 51.** On a globe or a globe laid flat, the compass click faces north (as before); Turn
  by dragging is for projections, where a click turns it on and off. A double-click on the compass,
  or the ⚙ on the Turn bar, opens the exact numbers. Alt-drag turns a projection without Turn on;
  a two-finger twist spins it.
- **Stage 53.** The large sample is drawn on paper, not over a strip of the map. Pointing at a row
  (or focusing it) lights up the features that use the style with the map's hover halo.
