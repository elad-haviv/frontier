# Stage 55: zone shapes (Merge, Cut away, Keep the overlap, Split)

- **Status:** Approved by Elad on 2026-12-09 with all recommended decisions (1a holes and parts,
  2a the first picked keeps its identity, 3a cut-away zones stay).
- **Board card:** F-50 (Maps: boolean tools for polygons)
- **Proposal and mockup:** reviewed together with stages 54, 56 and 57
  (`stage-54-57-map-editor.md` and its HTML mockup in the project files).

## The approved design

### What's wrong today

Two zones that should be one country can only be redrawn by hand. A lake can't be cut out of a
forest, a coastline can't be trimmed where two regions overlap, and a realm can't be split along a
river.

### The design

These tools show in the panel when 2 or more zones are picked (stage 54). They are also in the
right-click menu under **Zone shapes ▸**:

| Tool | What it does | Which zone keeps its name, entry, style and layer |
| --- | --- | --- |
| **Merge** | One zone covering all of them | The first one picked |
| **Cut away** | Takes the later picks out of the first one; the later ones stay as they are | The first one |
| **Keep the overlap** | Only where they all overlap | The first one |
| **Split with a line** | Draw a line across one zone, and it becomes two zones | Both pieces keep everything; the second is named "Thornwood 2" |

- Holding the pointer over a tool button previews the result on the map: the new outline is drawn
  and what goes away is greyed. Nothing changes until the click.
- If the result falls into separate pieces (merging two zones that don't touch, or cutting a
  zone in two), Frontier asks: **Keep as one zone with 2 parts** or **Make 2 zones**. Today a
  zone is one outline, so "one zone with 2 parts" needs decision 1.
- Curved zones are flattened to points first, and the result is a zone with straight sides.
  Smooth stays on if it was on, so the corners are rounded the same way.
- **Paths:** with a zone and paths picked, **Cut away** clips the paths to outside the zone and
  **Keep the overlap** clips them to inside it. Use it to trim a road at a coast.
- Path joins are kept where the corner a path is joined to survives, and dropped with a
  notice where it doesn't.
- **Globes:** zones are worked on in longitude and latitude, as they are drawn. A zone that crosses
  the 180° line is moved to one side first. This is done for zones smaller than a hemisphere;
  bigger ones say "Too large to work on as a shape on a globe".

### Phone

The same buttons are in the sheet. For Split, a line is drawn with one finger, and lifting the
finger cuts.

### Keyboard

Ctrl/⌘-Shift-M merges, Ctrl/⌘-Shift-X cuts away and Ctrl/⌘-Shift-O keeps the overlap. K starts
"Split with a line" with one zone selected.

### Decisions

1. **Holes and parts.** Cutting a lake out of a forest leaves a hole, and merging distant zones
   leaves parts. (a) Zones may have **holes and several parts** from now on. That needs a schema
   change, drawing with even-odd fill, picking, names, Find paths and biomes. (b) Keep zones as
   one outline: a cut that would leave a hole is refused with a reason, and parts become separate
   zones. **Recommend (a).** "A lake in a forest" is the most common reason to want these tools,
   and stage 52's SVG import can keep its holes at last.
2. **Which zone wins.** (a) The first picked keeps its name, entry and style. (b) The largest one.
   **Recommend (a).** The author controls it and can see it, because the panel lists the first
   picked on top.
3. **The cut-away zones.** (a) They stay. (b) They are deleted. **Recommend (a).** The lake is
   still a zone of its own; Delete is one key away.

## As built

- **Holes and parts.** A zone has an optional `rings` list next to `points` (schema
  `packages/schema/src/maps.ts`): further rings filled with `points` by the even-odd rule, so a
  ring inside is a hole and one outside is another part. Only `points` has corners and "+"
  handles; the rings move with the zone (drag, group drag, nudge). The overlay fills by the
  even-odd rule on every kind of view (flat, globe, globe laid flat, projections), and a press in
  a hole does not pick the zone. A zone's name keeps clear of its holes. Later shapes (time) have
  no rings: the tools refuse a zone or path that changes shape over time.
- **The work** is in `apps/web/src/map/zoneShapes.ts`, on top of the
  [polygon-clipping](https://github.com/mfogel/polygon-clipping) package (MIT). A globe's zones
  are worked on in longitude and latitude round the first zone's longitude; a zone wider than
  170° or reaching past 85° of latitude is refused as too large.
- **Parts:** rather than asking first, a result in several parts is one zone with parts (decision
  1a), and the toast offers **Make N zones**, which makes one zone per part ("… 2", "… 3").
- **Merge** takes the other zones away; **Cut away** and **Keep the overlap** keep them. Paths
  picked with zones are clipped to outside all the picked zones (Cut away) or inside their
  overlap (Keep the overlap). The first piece keeps the path, the others are copies; a clipped
  path loses its curve and its stretches, since it is cut along its drawn line. Joins are kept
  where the corner survives and dropped otherwise, counted in the toast.
- **Where:** the panel for many has a "Zone shapes" row (a hover or focus previews the result on
  the live canvas: the new outline dashed, what goes away greyed). The right-click menu has
  **Zone shapes ▸** while zones are picked, and **Split with a line** on any zone.
- **Split with a line** is a tool of its own (`split`, not on the rail): **K** with a zone
  selected, or the menu. Each click or tap adds a point; a double-click, Enter or the bar's
  **Split** button cuts. The line must cross the zone; its ends are carried on to cut it through.
  The larger piece keeps the zone, the other is a copy named "… 2" (unnamed when the zone has no
  name).
- **Follow-up (2026-12-10, Elad):** the Zone shapes buttons carry icons (lucide SquaresUnite,
  SquaresSubtract, SquaresIntersect; the same in the right-click menu), and the row has a
  **Split** button. **Split with a line** (scissors, K) is now on the rail (in More tools on a phone)
  and works with nothing selected: the line cuts every zone it crosses that is drawn now and not
  in a locked layer. With zones picked or one selected, it cuts only those (`splitZones`).
- **SVG import** (stage 52) now keeps a shape's holes as the zone's rings.
- **Not built:** Find areas still fills holes; Find paths, biomes and stacked maps read a zone's
  own outline only.
- **Tests:** `zoneShapes.test.ts` (12), `svgShapes.test.ts`, and `e2e/mapshapes.spec.ts`.
