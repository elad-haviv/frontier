# World Wizard: seventh UX review applied (site level)

The review (24 findings: 6 high, 11 medium, 7 low) was checked finding by finding. Status is done,
partly or skipped, with the reason.

| # | Status | Note |
|---|---|---|
| 1 | done | Sea water is the region's own sea or lake and what joins it (flood fill); the shore bend is weighted by distance to that shore (full within 0.15 of the map's width, none beyond 0.3); closed hollows are raised (0.4% of the map or less), a backwater of the river (when it runs through them) or marsh (`water` 3: dashes, tint, Key row, buildings and fields keep out, at most 8% of the map, lowest first); the river line is made first and is never cut by anything but the sea. Tests: sea connectivity, marsh cap and backwater (`settleHollows`), unbroken river (no segment over 3 cells). The review's test "waterShare minus sea under 8%" holds by construction (marsh share is tested) |
| 2 | done | Coast only from water the flood fill reached, or a real sea within two region cells of the map's edge (the review's 1.5 cells from the sea cell's centre plus half a cell). "Sea" in the region means three cells of water thick: the region's own sea cells include river valleys that dip below sea level (Dihald's valley made a "sea" 4.6 km away; the real coast is 98 km off). The synthetic sea covers at most a quarter of the map: the review's `reach = half * 0.25` would give a larger sea (37%), so the shore is pushed out until it is at most 25%. A river counts only within 3 cells. Harbour only with that sea and a port or sea reason; a river town gets "The landing" (a 20 m stage on the bank), not piers. The intake Water row says how far the coast is |
| 3 | done | `.si-time .si-track` has the row to itself, the bar keeps `min-width: 0` and clips sideways, a reserved height of 8 rem (the review's 6.5 rem leaves out the key hint), three ticks with "ya" explained, the map is capped at `100dvh - 19rem` so the bar is in the first screen at 1440 by 900 |
| 4 | done | Districts are shaded only inside the town of the shown year (a disc of `1.1 * rPeak * sqrt(size) + 40 m`; the polygons themselves are not cut, the sea and the disc cut them when painted); names sit at the point of each district farthest from its edge and from the water (`props.label`), try 8 places 18 px round, shrink to 11 px, else are left out; 12 px on a phone; the phone sheet only shows when something is picked |
| 5 | done | Size row "about N people now, M at its largest (you set it; the world says X)", People row without duplicates, a capital under 2,000 people has "The headman's hall" instead of a keep and barracks |
| 6 | done | At least `max(3, pop / 5)` homes stand in the founding year (lowest ranks first); the stage cards count the shown year and the rail says "as of ..." (and "no wall yet (raised ...)"); a gate for every road that enters, in every pattern (by the carrying street, else the road's own line, else the line to the middle). Tests for all three |
| 7 | done | Five flat colours (homes, trades, faith, rule, market), landmarks at least 6 px with a 2 px edge and a white disc from far off, a Key of 17 rows. The style's colour is kept for the edge |
| 8 | done | Street widths at least 3, 2 and 1 px with a darker casing; from far off (under 0.35 px per metre, 150 buildings or more) the buildings are soft blocks (their flat colours blurred) cut by the streets, which approximates "the dominant colour of the block"; a street that is not a main one is drawn only where a building stands within about 60 m; a line sketch of each pattern under the buttons |
| 9 | done | Strips of 20 to 40 m by 100 to 250 m along the roads, long side at right angles, sharing edges, never overlapping (tested), stopping at a road, water, marsh or steep ground; one colour, meadow near a river or on slopes; "Meadow" in the Key. "Starts 20 m beyond the last building" is done by the years each strip is covered (25 m margin), not by a drawing rule |
| 10 | done | Fallen buildings are dashed outlines, overgrown ones only with the new "Ruins" overlay (landmarks that fell always show), "ruins of the lesser temple" in italic 10 px, the card line "Given up ... when the town shrank from ... to ... people", and the ground panel's "Smaller than at its height" line |
| 11 | done | One way in ("Add an event here" opens the add row in "Time and events" and focuses its select; it adds nothing), the add row has a visible label, the default is Growth, a hint under it for each kind, "Snapshot" is "Set the size", the intro is two sentences |
| 12 | done | Every year field is "years ago" (stored as before, negative), the export year follows the slider until typed in, with a "Use the year on the map" link; the list says "years ago" in full and "ya" on a phone; "Move this event to ..." (title when disabled), "Show on the map", the Hide title |
| 13 | done | Marks closer than 1.4 rem are one mark with a count and a menu (`role="menu"`, arrow keys), the map tag names up to two events. Test for the grouping |
| 14 | done | Pressed speed button in the accent colour, a "Speed" label, "Town size" on the shape, in a quiet grey |
| 15 | done | Phone: play, back, the year, forward; then the slider; then speed and "+ Event". The map is framed on the town when more than 35% of it is sea. A picked object is a sheet of at most 55% of the map over the map (swipe down or Escape closes it); picking from the list brings the map into view |
| 16 | done | The card is at the top of the panel with a close button, the pick has a 2 px outline with a halo (a 10 px ring for a point), "Its years" is open for 3 rows or fewer, "as the town grows" and "still standing" placeholders |
| 17 | done | The tag is not live (a hidden status says the year once, when play has stopped), a visible key hint, Page Up and Page Down move 10% and Space plays, the marks come after the slider and are one tab stop with arrow keys |
| 18 | done | "Your settings" (the generated colour) for a pattern, a width, a people count, walls or a roll; "Edited by hand" for edits made on the map or in a card that add or pin something. Test. Not done: a move or a delete does not mark the stage (the edit does not know its stage) |
| 19 | done | Plan, Ground, Districts, Farmland; "Districts and farmland"; "Time and events"; "event" everywhere in the screen (code and the design note keep "keyframe"); "ya" has a tooltip; the Districts layer of a hamlet says so on the map |
| 20 | done | "‹ Sarsoel region" next to undo and redo, and Escape (nothing picked, not playing, no dialog or text field) |
| 21 | partly | The river is carried into the sea and drawn with a flat end, then the sea is cut over it, so its mouth opens into the sea. Not done: the estuary that widens to 1.8 times |
| 22 | done | "1 event", "1 district", "1 landmark", "1 building", "1 street" |
| 23 | done | The pattern buttons are two by two (always, not only in a narrow panel) |
| 24 | done | "Open the town plan" first in the place card, in the accent style (the Features list has the same words) |

Tests changed: "gives a port a harbour" now builds a port village of a region (the surface's ports are 40 km or more from any sea in the test world, so by the new rule they have no harbour); everything else is new or untouched, and the old-record test is untouched. The end-to-end spec follows the new words (event, "Add an event here", years ago) and checks that the bar's button adds nothing by itself.

---

## World Wizard UX/UI review 7: the site level (town plan)

I changed no repository files and ran no tests, builds or the app. I looked at all 36 screenshots in
`/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/site/` (cited as
`desk-NN` and `phone-NN`; wip/ ignored). I read the screen (`apps/web/src/pages/wizard/site/SiteScreen.tsx`,
`SiteMap.tsx`, `TimeBar.tsx`, `site.css`, and the shared bar rules in `pages/wizard/wizard.css`) and the
engine (`apps/web/src/wizard/site/ground.ts`, `layout.ts`, `draw.ts`, `kinds.ts`, `time.ts`,
`intake.ts`). I checked them against the design note ("Site level" in
`docs/designs/stage-36-world-wizard.md`) and the owner's spec (section 07, lines 963–1107).

Not reported, as asked (already fixed): the site name from a region village, the soft sea edge, and the
map tag showing a keyframe label only near its year. Where a screenshot shows one of those, I ignored it.

Tags: **[Shot]** seen in a screenshot; **[Code]** found in the code (file and line given);
**[Inferred]** worked out from both, not run.

On the points you asked me to check:

| Your note | Verdict |
|---|---|
| Ground is a patchwork of ponds, the river a straight band through them | **Confirmed, and it has a clear cause in the code.** On low ground the "shore bend" noise is applied over the whole map, so every dip below 0 m becomes water. The river is then cut where it crosses those ponds and joined up with straight lines (finding 1) |
| "Port" village has its pier on a pond | **Confirmed.** Any water over 1.5% of the map counts as "the sea", so the ponds made the coast and the harbour was put on one. Separately, Dihald, which sits inland on a river in the region, gets half its map turned into sea (finding 2) |
| Site time slider tiny, squeezed, labels overlap, below the fold | **Confirmed. It is a CSS bug.** The shared `.ww-month-track { flex: 1 }` overrides `.si-track { flex: 1 1 100% }`, so the track only gets its own row when the rest of the bar happens not to fit. In `desk-06` to `desk-08` it overlaps the "Bridge 3 / Bridge 4" rows of the right panel (finding 3) |
| "Now · 960 people · Ciawyn is founded" | Already fixed, not reported |
| Buildings are small uniform squares, no key for them | **Confirmed.** Homes take the building style's roof colour and the eight trade kinds are all browns within a few shades. The Key lists fields, streets, temple, market, ruin, burnt and water, but no homes, workshops, civic buildings or harbour (finding 7) |
| Growth patterns not clearly different | **Confirmed at town scale.** At 200 m per bar the streets are hidden under the buildings. Organic (`desk-06`) and Fortified (`desk-08`) look almost the same. Grid (`desk-07`) differs mainly by faint grid lines in the fields *outside* the wall (finding 8) |
| A first-time author and events, keyframes, the year | **Weak.** There are two ways to add a keyframe that do different things, the kind select has no visible label, years are shown as "1,358 ya" in one place and "-1358" in the field below, and the export year does not follow the slider (findings 11, 12, 13) |
| Phone layout | The map fills the width, but half of it is sea for Dihald. The time bar takes two rows with the slider at half width. There is no year readout, the "+" button has no label, and a picked object's card is many screens below the map (finding 15) |
| Hamlet empty states | **Good copy** ("A hamlet of 120 people is too small to have districts. They begin at about 1,500 people"). However, the same hamlet has Barracks, and its Size row says "about 38,941 people" (finding 5) |
| Jargon | "Keyframe", "ya", "Land use", "Town plan" (as a layer name) and "Snapshot" are not explained to a first-time author (finding 19) |
| Back to the region | Works ("‹ Back to the region" in the stage rail, and "Sarsoel" in the breadcrumb). It is easy to miss, and on a phone it is at the very bottom of the page (finding 20) |
| "(ruin)" labels in a shrunken town | **Confirmed confusing.** "The lesser temple (ruin)" appears beside standing landmarks, and the shrunken suburbs are drawn as green "overgrown" buildings that look like fields (finding 10) |

---

### High: the map shows something wrong, or a control does not work

1. **High. Low ground turns into a patchwork of ponds, and the river is cut into straight pieces.** [Shot][Code]
   - Where: Ground and water, Town plan layer (`desk-02`, `phone-02`; Ciawyn, "Ground from 0 to 7 m above the sea"). Engine: `wizard/site/ground.ts` lines 222–242 (relief), 315–316 (`dropPuddles`), and 396–401 (the river's `dry` filter).
   - What the user sees:
     - About 40% of a 700 m village map is blue blobs of every size, with no shore, no outflow and no link to the sea.
     - The river is a ruler-straight diagonal band that runs through the blobs and ignores them.
     - The town does not read as a real place: no one builds a village of 960 on a marsh, and the river would drain those ponds.
   - Why it happens:
     - `h += bend * exp(-(base/(2*shoreAmp))^2)` adds about ±8 m of noise **wherever the region's height is near sea level**, not only near the shore. On a coastal flat (base 0–7 m) that is the whole map, so every dip goes below 0 and `water[k] = 1`.
     - `dropPuddles` only removes bodies under 0.4% of the map that do not touch the edge, so the big ones stay.
     - The river keeps only the points that are not on "water 1". Each pond removes a run of points, and the line is drawn straight across the gap.
   - Fix (drawing rules):
     - **Sea water must be connected to the region's sea.** After computing `rel`, flood-fill from the map-edge cells on the side where the region's sea or lake cells lie (the `coast.dir` side). Only cells reached by the fill **and** with `rel <= 0` are `water = 1`. Every other cell with `rel <= 0` becomes land.
     - **Marsh, not ponds.** A closed hollow larger than 0.4% of the map becomes **marsh**: a new `water = 3` that is drawn as land with short horizontal blue dashes (`#5f9cc0`, 1 px, 6 px long, 8 px spacing, 50% opacity), and that buildings avoid. Hollows of 0.4% or less are raised to 0.4 m as today. Add "Marsh" to the Key. Cap marsh at 8% of the map: keep the lowest hollows first.
     - **Apply the shore bend only near the real shore.** Weight the bend by distance to the connected sea (full strength within `0.15 × widthM` of it, zero beyond `0.3 × widthM`), not by height.
     - **River.** Build the river line before the ponds and never filter it by ponds: filter only by the connected sea. Where the river passes a hollow, the hollow joins the river (same colour, `water = 2`) as a backwater.
     - **Test** (in `site.test.ts`): for a coastal site with base height 0–7 m and no region lake, `waterShare` minus the connected sea is under 8%, and the river polyline has no segment longer than `3 × cell`.

2. **High. The sea is put where the region has none, and the harbour is built on a pond.** [Shot][Code]
   - Where:
     - Dihald (`desk-06` to `desk-14`, `phone-06`, `phone-09`, `phone-11`): the lower half of the 4 km map is open sea. In the region (`desk-01`), Dihald sits on the river well inland. By the 20 km scale bar, the coast is roughly 90 km south.
     - Ciawyn (`desk-02`): "The pier" sits on a pond in the middle of the village, 150 m from any sea.
     - Engine: `ground.ts` lines 256–268 (any water over 1.5% of the map becomes `coast`) and 269–314 (a "synthetic" coast from the nearest sea cell within `R0 = 48` region cells); `layout.ts` 1157–1195 (the harbour follows `g.coast`).
   - What is wrong for the user:
     - The town plan contradicts the region it was opened from.
     - A harbour, quay, piers and boats appear on a pond.
   - Fix:
     - **Coast from water.** Set `coast` only from water cells that the flood-fill of finding 1 reached from the map edge, never from relief noise.
     - **Synthetic coast distance.** Bring the sea in only when the nearest region sea or lake cell lies within `half + 1.5 × regionCellM` of the place, that is, just off the edge of the map. Do the same for a river: `reachCells` 14 is about 28 km on a province, so use 3 cells.
     - **Reach.** Make the synthetic coast cover at most a quarter of the map (`reach = half * 0.25`, not `0.5`), so the town keeps the land.
     - **Harbour.** Build the harbour only when `coast` is set by these rules **and** the intake says port or sea. A river town with no sea gets "a landing" instead: a 20 m timber stage on the river bank (kind `quay`, name "The landing"), not piers.
     - **Intake row.** When the region's "why here" says "river mouth" or "sheltered coast" but no sea is close enough, the Water row reads: `a river about 14 m wide (the region puts the coast about 90 km away, off this map)`.

3. **High. The Site time slider is squeezed into the corner, overlaps the right panel, and its labels collide.** [Shot][Code]
   - Where: the bar under the map on desktop (`desk-02`, `desk-03`, `desk-05`, `desk-06`–`desk-08`, `desk-11`, `desk-15b`, `desk-15c`). Code: `site.css` `.si-track { order: 5; flex: 1 1 100% }`; `wizard.css` line 1507 `.ww-month-track { flex: 1; min-width: 0 }` (and the same rule in `civ/civ.css`), which wins the cascade because both selectors have equal weight and the shared sheet loads later.
   - What the user sees:
     - When the year readout is short ("Now, 960 people"), the whole bar fits on one row, and the track gets about 60 px at the far right.
     - The "680 ya" and "Now" ticks overlap ("680Now ya").
     - In `desk-06` to `desk-08` the slider runs over the right panel and covers "Bridge 3" and "Bridge 4".
     - In `desk-11` it sits on top of the "Export a year" text.
     - When the readout is long ("1,358 years ago, 45,171 people"), the track wraps to a full row (`desk-09`, `desk-10`). So the bar's layout jumps as the year changes.
   - Fix:
     - Raise the specificity: `.si-time .si-track { flex: 0 0 100%; min-width: 0; order: 5; }`. The track then always has its own full-width row under the buttons.
     - Give the bar `min-width: 0; max-width: 100%; overflow: hidden` (the `.si-time` element), so nothing can spill into the right column.
     - Reserve the bar's height: `.si-time { min-height: 6.5rem }` (two rows), so the map never jumps.
     - Ticks: add a middle tick, so they read `2,154 ya · 1,077 ya · Now`, and give each tick `white-space: nowrap`.
     - **Above the fold.** On desktop at 1440×900 the bar starts at y≈1140 of 1250 (CSS 790 of 868) and its ticks are cut. Cap the map height at `min(100%, 100vh − 18rem)` in the site layout, so the map and both rows of the bar fit in the first screen.

4. **High. Districts are drawn and named out in the sea.** [Shot][Code]
   - Where: Districts layer (`desk-14`, `phone-14`). Code: `draw.ts` `drawLabels`, district branch (label at `v.o.at`, then pushed down by 15 px per clash); district polygons from `layout.ts`.
   - What the user sees:
     - "Low Town", "Millers' quarter", "Temple quarter" and "North Ward" are written over open water, 50–200 m off the shore.
     - The shaded district areas run into the sea and far out into the fields, beyond the wall.
     - On a phone, the labels are stacked into a column, and the bottom sheet covers "Low Town" and the scale bar.
   - Fix (drawing rules):
     - **Clip each district polygon** to land (`water === 0`) and to the town's extent at the shown year (`extentAt(year) × rPeak + 40 m`). Do not shade it outside that.
     - **Place the label** at the pole of inaccessibility of the clipped polygon (the inside point farthest from its edge), not at its centroid.
     - **Collisions.** If two labels collide, try 8 positions around the point at 18 px; if none is free, shrink the label to 11 px. Never push a label into water. If it still clashes, show it only from the next zoom step.
     - **Phone.** The district label size is 13 px on desktop: use 12 px on a phone, and hide the bottom sheet while the Districts layer is on and nothing is picked.

5. **High. A hamlet of 120 says it has 38,941 people and gets Barracks; the People row repeats itself.** [Shot][Code]
   - Where: Ground and water panel and the map of the hamlet (`desk-05`, `desk-15a`–`desk-15c`, `phone-05`). Code: `SiteScreen.tsx` line 1322 (Size row uses `i.pop`, the world's count); line 1325 (`[i.race, i.peopleName, i.cultureName]`); `layout.ts` lines 1033–1044 (keep and barracks whenever `intake.capital`).
   - What the user sees:
     - "Size: Hamlet: about 38,941 people, 120 at its largest". The current number is larger than the largest.
     - "People: human, Steiborg, Steiborg".
     - A grey 14 × 36 m "Barracks" block next to a green with 22 cottages, because Dihald is the region's capital.
   - Fix:
     - Size row: `${cls.title}: about ${timeline.popAt(0)} people now, ${peak} at its largest`. When the author set the size, add ` (you set it; the world says ${i.pop})`. For the hamlet:
       `Hamlet: about 120 people now, 120 at its largest (you set it; the world says 38,941)`.
     - People row: remove duplicates before joining (`[...new Set([...])]`) → "human, Steiborg".
     - Landmarks: the capital's keep and barracks need `sz.pop >= 2000` (the people at the shown year's peak). Below that, a capital that was shrunk gets "The headman's hall" (kind `town-hall`) instead.

6. **High. The founding year shows an empty map, and the stage cards mix years.** [Shot][Code]
   - Where: `desk-09`, `phone-09` (2,154 years ago, 32 people); the stage rail. Code: the stage summaries in `SiteScreen.tsx` around line 320–330.
   - What the user sees:
     - The caption promises "a square, a few homes and the roads". The map shows a dot and two roads, and the rail says "Buildings: 0 buildings".
     - At the same year, the rail says "Walls and gates: 2 gates" and "Districts: 1 districts", although no wall exists until 1,358 ya.
     - In `desk-07` (Planned grid, Now) the wall is drawn, but the rail says "0 gates". The roads cross the wall with no gate.
   - Fix:
     - **Founding.** At the founding year, the town has at least `max(3, round(pop / 5))` homes standing, around the square (32 people → 6 cottages). Rule in `time.ts`: the objects with the lowest `rank` near the core are given `built = founded`.
     - **Stage cards.** Either all counts are for the shown year or none are. Use the shown year, and say so once at the top of the rail: `SITE STAGES · as of 2,154 years ago` (only when the year is not Now). Walls at a year before the wall keyframe: `no wall yet (raised 1,358 years ago)`.
     - **Grid gates.** When a wall stands, every street that crosses it gets a gate, in every pattern. Add a test: for each pattern, the number of gates is at least the number of region roads entering the site.

### Medium: the map is hard to read or the flow is unclear

7. **Medium. You cannot tell homes from workshops from public buildings, and the Key does not say.** [Shot][Code]
   - Where: every Town plan view; the Key (`SiteScreen.tsx` lines 914–926); colours in `draw.ts` lines 185–208 (`KIND_ROOF`) and 224–249.
   - What is wrong:
     - Homes take the building style's roof colour (slate blue-grey for "Stone and slate").
     - Workshop, smithy, inn, stable, barn and warehouse are eight browns within about 15% lightness of each other, and each gets a further random ±10% shade.
     - Landmarks only get a 1.5 px edge instead of 0.9 px.
     - The Key has no row for homes, trades, civic buildings, the harbour, bridges or fords. At town zoom, a landmark is the same size of square as a house.
   - Fix (drawing rule): five building colour groups, each one flat colour with no random shading. Keep the style colour only for the edge line.
     - **Homes** (cottage, house, town house, manor): `#b98a5e`, warm tan.
     - **Trades** (workshop, smithy, mill, inn, stable, barn, granary, warehouse): `#7a5a44`, dark brown.
     - **Faith** (temple, chapel, shrine): `#8f6fc0`.
     - **Rule and defence** (keep, palace, barracks, town hall, guildhall, watchtower): `#5f6672`.
     - **Market** (market hall): `#d9a441`.
     - Draw landmarks at least 6 px on screen, with a 2 px `#2d2a24` edge, at every zoom. At `ppm < 0.5`, draw a 4 px white disc with a 1 px dark ring on top of each landmark, so it stands out from the mass.
     - Key rows, in this order: Homes, Trades and stores, Temple or chapel, Keep, hall or barracks, Market, Street, Wall with towers and gates, Bridge, Ford, Quay and pier, Fields, Meadow, Trees, Marsh, Water, Ruin, Burnt.
     - The building card already names the kind, so this only changes colours and the Key.

8. **Medium. The three growth patterns look the same at town scale.** [Shot][Code]
   - Where: Streets and paths, pattern switch (`desk-06`, `desk-07`, `desk-08`, all at 200 m per bar). Drawing: `draw.ts` streets (line ~401) and buildings.
   - What the user sees:
     - At this zoom the streets are pale 1 px lines under 2,300 dark squares, so the street network, which is what the pattern changes, is invisible.
     - Organic and Fortified differ only in the citadel ring near the shore.
     - Grid shows mostly as a faint grid of lines in the fields beyond the wall.
   - Fix (drawing rules):
     - **Minimum street widths on screen**, whatever the zoom: main streets 3 px, other streets 2 px, lanes 1 px. Colour `#eadfc2` with a `#9c8f73` casing 1 px wider on each side.
     - **Blocks at low zoom.** When `ppm < 0.35`, do not draw single buildings. Fill each street block (the land between streets, clipped to the built area) with the dominant building colour of its plots at 85% opacity. The pattern is then read from the street network.
     - **Grid outside the wall.** Do not draw grid streets in the fields where no plot stands at the shown year. Only streets with a standing building within 30 m are drawn.
     - **Pattern preview.** Under the pattern buttons, add a 120 × 60 px line sketch of each pattern (radial-winding / orthogonal / rings and spokes), drawn as three inline SVGs in `--ink-faint`, so the author sees the difference before choosing.

9. **Medium. Fields are a cloud of rotated squares that overlap each other and the suburbs.** [Shot][Code]
   - Where: Town plan, all sites (`desk-03`, `desk-05`, `desk-06`–`desk-14`).
   - What the user sees: hundreds of 40–80 m squares at random angles, overlapping each other and the roads, in two colours (yellow and green) that are not explained. At city zoom they look like confetti, not farmland.
   - Fix (drawing rule):
     - Fields are **strips**: long narrow plots 20–40 m wide and 100–250 m long.
     - Their long side is at right angles to the nearest road. They are laid side by side along that road, sharing edges, with no overlap. Start 20 m beyond the last building at the shown year, and fill out to `2.5 × rPeak`.
     - Use one field colour `#e2d28a` with 1 px furrow lines along the long side. Meadows `#b7cf8f` go only within 60 m of a river or on slopes over 8%.
     - Add "Meadow" to the Key.
     - Fields never cross a road, water or a building.

10. **Medium. Ruins and shrunken suburbs confuse more than they tell.** [Shot][Code]
    - Where: `desk-06`–`desk-08`, `desk-11`, `phone-11` ("The lesser temple (ruin)"; the green speckled areas outside the wall). Code: `draw.ts` line 246 (`overgrown` fill `#92a77c`) and the label rule in `drawLabels` (`${nm} (ruin)`).
    - What the user sees:
      - Today the town is at 87% of its largest, and the suburbs it lost are drawn as thousands of small **green** buildings that read as fields or trees.
      - A ruin label sits among the standing landmarks with the same weight, so it reads as a live building with an odd name.
      - Nothing on the map or in the panel says that the town shrank, or when.
    - Fix:
      - Draw abandoned, ruined and overgrown buildings as **outlines only**: no fill, 1 px dashed `#8a7f6c` at 70% opacity. Overgrown ones (state `overgrown`) are hidden unless the new overlay **"Ruins"** is on (default on for landmarks, off for ordinary buildings).
      - Ruin labels: italic, `#6e675b`, 10 px, worded **"ruins of the lesser temple"**, not "The lesser temple (ruin)".
      - The ruin's card gets a line: `Given up 1,120 years ago, when the town shrank from 45,171 to 38,941 people.`
      - The Ground and water panel gets the line `Smaller than at its height: 38,941 people now, 45,171 about 1,358 years ago.` when the population now is under 90% of the largest.

11. **Medium. Adding an event is confusing: two buttons do different things, and one makes a "Snapshot" nobody asked for.** [Shot][Code]
    - Where: "+ Keyframe here" in the bar (`TimeBar.tsx`, `onAdd` in `SiteScreen.tsx` line 950: kind `snapshot`), and the select "Fire" plus "Add at 1,358 ya" in stage 7 (`SiteScreen.tsx` lines 1727–1760; the select's label is screen-reader only).
    - What the user sees:
      - A box reading "Fire" with no visible label, next to a button that does not say what it adds.
      - A second button under the map that adds something different, a "Snapshot".
      - Nothing says what a keyframe does to the map. The intro paragraph is 9 lines long.
    - Fix:
      - **One way in.** The bar's button reads **"+ Add an event here"**. It selects stage 7, scrolls to the add row and focuses the kind select. It no longer adds anything by itself.
      - **Add row**, label visible above the controls: **"Add an event at 1,358 years ago"**. Then the select (default **Growth**) and the button **"Add"**.
      - Under it, one hint line that changes with the select:
        - Growth: "Sets how big the town is that year. The town grows or shrinks to it."
        - Fire: "Burns part of the town that year. Wooden buildings burn first."
        - Wall: "Raises a wall round the town that year."
        - Siege, Plague, Abandoned, Resettled, Snapshot: one line each in the same style.
      - Rename the **Snapshot** kind to **"Set the size"**.
      - Shorten the stage 7 intro to: "The town's story: when it was founded and what happened to it. Drag the bar under the map to see any year. Add an event to change the town in a year."

12. **Medium. Years are written three ways, and the export year does not follow the slider.** [Shot][Code]
    - Where:
      - The keyframe card "Year −1358" next to "1,358 ya" in the list (`desk-12`, `desk-15c`).
      - "Export a year": "Year (0 is now, the past is negative) −800" while the map shows 1,358 years ago (`desk-16`, `phone-16`). Code: `SiteScreen.tsx` line 1639 (`useState(String(year))` is set once, at mount).
      - "Move to Now" / "Move to 1,358 ya" (line 2005), which is disabled with no reason given.
    - Fix:
      - **One format** for every year field: a number input of years ago, labelled **"Years ago"**, with 0 = now, positive numbers and `min 0, max 2154`. The list shows "1,358 years ago" in full on desktop and "1,358 ya" only on a phone. Store it as negative as today; convert only in the field.
      - **Export:** the year field follows the slider until the author types in it. Add a link-style button **"Use the year on the map (1,358 years ago)"** next to it when they differ.
      - Keyframe card buttons:
        - **"Move this event to 1,358 years ago"**. When it is disabled, its title says "Drag the bar to another year first".
        - **"Show on the map"** instead of "Jump here".
        - Keep "Delete" / "Hide". For "Hide", use the title "Hide this event from the world's history on this site; you can show it again".

13. **Medium. Two events in the same year overlap on the bar and cannot both be clicked.** [Shot][Code]
    - Where: marks over the slider (`desk-12`: Fire and New wall at 1,358 ya; `phone-11`: Growth and New wall 120 years apart overlap). Code: `TimeBar.tsx` `.si-mark` positioned only by `left: pct%`, 1.7 rem wide.
    - Fix:
      - Group marks closer than 1.4 rem on screen into one mark showing a count badge ("2"), coloured by the first.
      - Clicking the group opens a small menu (`role="menu"`) with one row per event: "1,358 ya · Fire", "1,358 ya · A wall is raised round the town".
      - The map tag lists up to two labels at a year: `1,358 years ago · 45,171 people · Fire; a wall is raised`.

14. **Medium. The speed buttons show no state, and the shape behind the slider is unexplained.** [Shot][Code]
    - Where: `TimeBar.tsx` `.si-speed` (uses `aria-pressed`, but `site.css` has no `[aria-pressed="true"]` style for `.si-speed button`); `.si-spark`.
    - Fix:
      - `.si-speed button[aria-pressed="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }`. Put the three in a segmented group with the visible label "Speed".
      - Spark: add a title and visible caption at its right end, 0.7 rem `--ink-faint`: **"Town size"**.
      - The spark fill is the accent colour at 35% (it reads as pink on paper). Use `--ink-faint` at 25%, so it reads as a background shape, not a control.

15. **Medium. Phone: the time bar is cramped, there is no year readout, and a picked object is far from its card.** [Shot][Code]
    - Where: `phone-02`, `phone-05`, `phone-06`, `phone-09`, `phone-11`, `phone-12`, `phone-14`. Code: `site.css` container query (`.si-now { display: none }`, `.si-add span { display: none }`); `SiteScreen.tsx` bottom sheet "Open" scrolls to `#si-card`.
    - What the user sees:
      - Row 1 is play, ‹, "Site time", ›. Row 2 is 1×, 2×, 4×, "+" and a slider about 145 px wide, which is 15 years per pixel for Dihald.
      - The year is only in the map tag. The "+" has no words.
      - Dihald's map is half sea.
      - "Open" in the sheet jumps the author far down the page, away from the map.
    - Fix (phone layout, under 40 rem):
      - Row 1: play (2.75 rem), ‹, the year readout ("1,358 ya · 45,171") in place of the "Site time" label, ›.
      - Row 2: the slider at full width.
      - Row 3: speed as a 3-way segmented control at the left, and **"+ Event"** (with the word) at the right.
      - Make the map frame fit the land: on any site where the connected sea covers more than 35% of the map, centre the first view on the town's extent at its largest plus 25%, instead of the map's middle.
      - **Picked object on phone:** "Open" expands the sheet in place, to a bottom sheet of at most 55% of the screen height with the card's content (kind, years, Lock / Move / Delete), over the map. No page jump. Swiping down or Escape closes it.

16. **Medium. On desktop the picked object's card is below the fold, and the map hardly marks the pick.** [Shot][Code]
    - Where: `desk-13`, `desk-14` (the card starts at y≈840 of 1250; "Lock", "Move" and "Delete" are cut off at the bottom). On the map, the fountain is marked only by a small orange dot.
    - Fix:
      - When an object is picked, put its card at the **top** of the right panel, above the stage text, with a close button "×" ("Close the card"). Scroll the panel to the top.
      - On the map, draw the picked object with a 2 px `#c2551c` outline plus a 6 px `rgba(194,85,28,0.25)` halo. For a point the size of a well, use a 10 px ring.
      - In the card, show "Its years" open when it has 3 or fewer rows. The "Built (year)" / "Given up (year)" fields use the "Years ago" format of finding 12, with placeholders **"as the town grows"** and **"still standing"**.

17. **Medium. The keyboard and screen-reader paths have gaps.** [Code][Inferred]
    - Where: `TimeBar.tsx`, `SiteScreen.tsx` (map tag `aria-live="polite"`), `SiteMap.tsx`.
    - Problems:
      - During Play, the tag is updated every step and is `aria-live`, so a screen reader reads out a stream of years.
      - The keyframe jump keys (`[` and `]`) are only in a `title`, which keyboard and touch users never see.
      - The marks are buttons, but they come before the slider in tab order. Tabbing through 4–10 marks is needed to reach the slider.
    - Fix:
      - Set `aria-live="off"` on the tag while playing, and announce the year once when Play stops.
      - Add a visible hint under the bar on desktop, 0.75 rem `--ink-faint`: `← → a year · Page Up/Down 10% · [ ] previous and next event · Space play`. Add Page Up/Page Down (10% of the span) and Space (play/pause when the slider has focus).
      - Put the marks after the slider in DOM order, and give the group `role="toolbar"` with arrow-key roving focus, so it is one tab stop.

### Low: wording, polish and small fixes

18. **Low. Choosing a growth pattern marks Streets as "Edited by hand".** [Shot]
    - Where: stage 2 in the rail (`desk-06`–`desk-08`). Choosing a setting is not a hand edit.
    - Fix: settings chosen in the panel give the status **"Your settings"** (the existing green "Generated" dot with the word changed). "Edited by hand" is used only for edits on the map or in a card.

19. **Low. Jargon and inconsistent names.** [Shot]
    - What is wrong:
      - The layer buttons "Town plan / Ground / Districts / Land use" and the stage "Districts and land use" do not match.
      - "Land use" means nothing to most authors.
      - "Keyframe" is film jargon.
      - "ya" is unexplained.
    - Fix:
      - Layer buttons: **"Plan · Ground · Districts · Farmland"**.
      - Stage 3: **"Districts and farmland"**.
      - Stage 7: **"Time and events"**. In the UI, "keyframe" becomes **"event"** everywhere (the bar, the cards, "3 events"). Keep "keyframe" in the code and the design note.
      - First use of "ya" in the bar's ticks: give it `title="years ago"`, and write "years ago" in full wherever there is room (desktop panel, tag, cards).
      - When a site has no districts, the "Districts" layer button stays enabled but shows the same empty text as the panel, centred on the map in a `.rg-note`: "Too small for districts (they begin at about 1,500 people)."

20. **Low. The way back to the region is easy to miss, and buried on a phone.** [Shot]
    - Where: "‹ Back to the region" is the last thing in the left rail under "Across the world". On a phone it is at the very end of the page.
    - Fix: add a ghost button **"‹ Sarsoel region"** to the left of the undo/redo group in the page header, on desktop and phone (on a phone, under the title). The Escape key, when nothing is picked and the slider is not playing, does the same. Keep the rail link.

21. **Low. The river stops short of the sea with a rounded end.** [Shot][Code]
    - Where: the hamlet (`desk-05`, `phone-05`): the river ends in a round blob about 10 m above the beach. Code: `ground.ts` line 397 (`dry` keeps only the points on land) and the river stroke (round cap).
    - Fix (drawing rule): extend the river line to the first point that is at least `1 × width` inside the connected sea. Draw it with a butt cap, then fill the sea over it, so the mouth opens into the sea. Widen the last `3 × width` metres linearly to `1.8 × width`, as a small estuary.

22. **Low. Counts read "1 keyframes", "1 districts", "1 landmarks".** [Shot]
    - Where: stage rail summaries (`desk-02`, `desk-03`, `desk-09`).
    - Fix: use the plural helper already used elsewhere: "1 event", "1 district", "1 landmark", "1 building", "1 street".

23. **Low. The four-way pattern buttons wrap "Fortified" onto a second line.** [Shot]
    - Where: Streets and paths panel (`desk-06`–`desk-08`).
    - Fix: lay `.ww-seg` out as a 2 × 2 grid when it has 4 options and the panel is under 24 rem wide (`grid-template-columns: 1fr 1fr`). Order: "By place" and "Organic" on the first row, "Planned grid" and "Fortified" on the second.

24. **Low. "Open as a site" is one button among Lock, Move and Delete.** [Shot]
    - Where: the region place card (`desk-01`, `phone-01`).
    - Fix: make it the card's first button, in the accent (filled) style, labelled **"Open the town plan"** for settlements ("Open the site" for other kinds). Put Lock / Move / Delete on the row under it.

---

### What works well

- The empty states for a hamlet (districts, walls) explain why and say how to get one ("Choose Walled, or add a New wall keyframe").
- The fire is clearly visible on the map: burnt buildings are dark with ember dots and a red edge (`desk-12b`).
- "Input from the region" gives the author a clear reason for what they see. It just needs the corrections in findings 2 and 5.
- The fortified pattern's citadel and ring wall, with named gates where the roads come in, read well (`desk-08`).
