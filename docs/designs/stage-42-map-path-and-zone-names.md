# Stage 42: path and zone names on the map

- **Status:** Approved by Elad on 2026-12-07, with every decision as recommended.
- **Board card:** F-23
- **Sources:** [Stage 13](stage-13-maps.md#non-goals) ("Labels drawn for paths and zones … deferred to a
  later stage, with the saved picture"), [stage 21](stage-21-biome-zones.md) ("a named biome zone's name
  written in italics at its deepest point", listed under Not built), [stage 19](stage-19-feature-groups.md#the-groups-name-on-the-map)
  (group names, whose rules this stage reuses).

Mockup: `stage-42-map-path-and-zone-names.html` (desktop and phone; zoom, pan, the Names toggle, `N`,
the side-bar switch and the saved picture all work). Screens of today's app are in `stage-42-shots/`.

## What's wrong today

- **Only points are named on the map.** A marker's name is written under it. A path or a zone shows
  its name only in the hover tooltip and the side bar. On the sample world, "The Long Crossing",
  "The Western Realm" and "Tharn Desert" are drawn but not named. On a phone, with no hover, you have
  to tap each shape to find out what it is.
- **The saved picture has the same gap.** It draws the map as on screen, so a PNG of a realm map has
  no realm names. Today the only fix is the Label tool (W) or a group, and those words don't follow
  the shape.
- **Stage 21 promised more.** A named biome zone was meant to be written in italics at its deepest
  point. That was not built.
- **The pieces already exist.** Group names (stage 19) are drawn at a zone's visual centre with a paper
  halo, hide when the group is too small on screen, and appear in the saved picture. Paths have no
  equivalent.

## The design

**Every named path and zone writes its name on the map.** The name is the feature's own name, or else
its entry's title, as in the tooltip. A feature with neither writes nothing. That covers most biome
zones, whose meaning is in the legend.

**Paths: along the line, bending with it.** The name runs along the path, just beside it (above it, in
reading direction), with the paper halo every map name has. It is placed at the gentlest stretch near
the middle of the part of the path that is on screen. "Gentle" means the line turns by less than about
55° under the name and is no steeper than 60°. If the middle won't do, the name slides along the line
in small steps, either way, until it finds room. The words always read left to right; a path drawn
east to west is not written upside down. A long river followed while zoomed in is named again
roughly every screen width, at places measured from its middle, so the names don't move as you pan.

**Zones: at their visual centre.** Each zone is named at the point inside it farthest from every edge.
This is the `polylabel` that group names use, so a crescent or an L-shaped realm is named inside
itself, not in its bounding box. For a biome zone that point is its "deepest point", as stage 21
described. The name is moved up or down a line to clear a marker, as group names are. A zone in a
group that writes its own name does not write the zone's name as well.

**Lettering comes from the style.** Each path and zone style gets one new field, **Lettering**:
Upright, Italic, or Spaced capitals. The starter styles get the cartographer's usual choices:

| Style | Lettering | Size |
| --- | --- | --- |
| River, Water, Marsh, every biome style | Italic | 13 px for paths, 14 px for zones |
| Road, Border, a style made by the author | Upright | 12 px |
| Realm | Spaced capitals | 15 px (as group names) |

A feature with no style writes upright (paths) or in spaced capitals (zones). The colour is a darker
shade of the style's colour (`darker()`, as group names use), on the paper halo. The font is the map's
label font, Georgia 600, as for labels and group names. Marker names keep their system font.

**When names show (zoom).** There are no fixed zoom levels. Sizes are in screen pixels, so whether a
name fits depends on how big the shape is on screen:

- A zone is named while it is at least 60% as wide on screen as its name. This is the group rule
  (`nameFits`). Zoomed out, the realms stay named and the small marshes drop their names.
- A path is named while it has a gentle stretch on screen as long as its name plus a little room.
- A zone whose centre is off screen is not named. Its name never runs off the edge.

**When names collide.** Names are placed in this order, and a name that would overlap one already
placed is left out:

1. the selected feature's name (always written),
2. labels and group names (the author's own words),
3. markers' names (as today),
4. zone names, larger zones first,
5. path names, longer paths first; these slide along their line before giving up.

**A switch on each feature.** The Edit feature tab, and the Selected card when reading, gain **Write
the name on the map** (on by default). Under it, a line says what is happening now: "Written at this
zoom", "Hidden at this zoom: zoom in", "Hidden here: other names are in the way", or "Names of paths
and zones are off in Layers". It is the same switch and note that groups have. It is kept in the map
file as an optional field (`nameOnMap: false` when off), so the map file stays at version 1.

**A Names section in Layers.** Under Biomes: **Names**, with "Places" (markers' names, always on today,
shown ticked and disabled so the section is complete) and **Paths and zones** (key `N`). It is a view
setting on this device, like Patterns and Soft edges, and is not saved in the map.

**The saved picture.** It draws the names exactly as on screen (stage 13's rule): the same names in the
same places. At twice or four times the size, the names grow with everything else, so the picture
looks like the screen, only larger. With Paths and zones off, the picture has none. Selection and hover
are never drawn.

**While editing.** Names are drawn as in reading. While a point or a zone is being dragged, its name
follows. A path or zone just drawn with the Path or Zone tool is named as soon as it has a name.

**In time.** A name fades with its feature (faint when _perhaps_) and follows the shape on screen.
_Not yet_ and _gone_ features write nothing.

**On a globe.** The name is placed on the projected line, as on a flat map. A name whose shape is on
the back of the globe is not written.

## Phone and desktop

- **Desktop:** as above. Hovering a named path still shows the tooltip.
- **Phone:** the same rules and the same sizes, so fewer names fit at the whole-world view. In the
  mockup that is the realm, the river and the marsh on the western island. Pinch in for more. The
  Names row is in the Layers sheet, with rows 40 px tall. Tapping a shape opens its card in the sheet
  with the same switch and note. There is no `N` key.
- Names are placed again on every frame, during a pinch too. That means a few hundred features, each
  with a short search along its line, which is cheap enough. If a large map proves slow, the fallback
  is to keep the last placement during a gesture and place again when it ends.

## Empty states

- **No named path or zone on the map:** the Names row still shows, with the note "No path or zone has
  a name yet. Name one in its side bar."
- **A biome zone without a name:** its card says "This zone has no name, so nothing is written. The
  legend explains its biome." The switch is shown but disabled.
- **A name that never fits** (a short ferry on a world map): the note says "Hidden at this zoom: zoom
  in". There is no other warning.

## Keyboard

- `N` (map scope, new, free today) shows or hides the names of paths and zones. The live region says
  "Names of paths and zones shown" or "hidden". The key is listed in the key sheet and in the Layers
  row's tooltip.
- The new switch and the Lettering choice are ordinary controls in tab order. Space toggles the switch.
- Screen readers: the names are pictures on a canvas, as markers' names are today. The Layers tree
  already lists every feature by name, and the card's note says whether the name is written.

## Not in this stage

- **Dragging a path's or zone's name by hand.** Groups and the Label tool already allow it; for a name
  placed by hand, use a group or a label.
- **Names inside the hover card or the legend.** No change there.
- **Curved names for zones** (a long realm written along its spine). It's possible later, using the
  same text-along-a-line drawing as paths.

## Decisions

1. **Which paths and zones write their name?**
   a) Every named one, on by default, with a switch on each feature to turn it off. b) None until the
   author turns it on per feature. c) Decided by the style only (rivers and realms yes, roads no).
   **Recommend a.** The card is about maps that name their places without extra work. A switch per
   feature, as groups have, handles the exceptions. Unnamed biome zones write nothing anyway.
2. **How is the lettering chosen?**
   a) A Lettering field on each style (Upright, Italic, Spaced capitals), with the starters set as in
   the table. b) One look for every path and zone name. c) A lettering choice on each feature.
   **Recommend a.** Italic water and spaced-capital realms are what make a map read as a map. Choosing
   per style means one change restyles every river, and it keeps the feature card short.
3. **Which name gives way when two collide?**
   a) Markers' names win; zone names, then path names, give way, and a path's name slides first.
   b) Path and zone names win over markers' names. c) Draw both and let them overlap.
   **Recommend a.** A point's name is the most precise thing on the map and is already there today.
   A path can usually find room further along its line. The selected feature is always named, so
   nothing is hidden when you ask for it.
4. **Where does the "Paths and zones" switch live?**
   a) In Layers › Names, per device, not saved, with `N`. It is drawn in the saved picture when on.
   b) Saved in the map file, so every reader sees the same.
   **Recommend a.** It matches Patterns and Soft edges. The author decides once per feature (decision
   1), and readers can declutter for themselves.

## Built

Built as designed, with these small differences and choices the design left open:

- **Sizes not in the table.** A zone in an upright style is 12 px, as a path; a path in spaced
  capitals is 13 px. The starter Forest and Mountains styles (not in the table) are italic, as
  their biome counterparts are.
- **A starter style added before the field existed** letters as its usual style, known by its id (as
  "Counts as" does), so an old River is italic without a change to the styles file.
- **Collision order.** Markers' names keep today's rule among themselves; zone and path names give
  way to labels, group names, markers and their names, and to each other in the designed order.
- **Notes beyond the four.** The card also says "Off screen.", "Not written on the map." (switch
  off), "Its group's name is written instead." and, for a path or zone with no name that is not a
  biome zone, "Give it a name or an entry to write it."
- **The saved picture** writes the names placed on the screen at the last draw, at their places
  and sizes times the picture's scale, rather than placing them again, so they are exactly those
  on screen. Labels, group names and markers' names are drawn as before.
- **Not yet and gone** features drawn faint while editing write no name.
- The code is in `apps/web/src/map/featureNames.ts` (placement, lettering, drawing),
  `namesSetting.ts` (the view on this device) and `components/map/NameOnMap.tsx`,
  `NamesSection.tsx`.
