# World Wizard: eighth UX review applied (space level)

The review (25 findings: 8 high, 11 medium, 6 low) was checked finding by finding. Status is done,
partly or skipped, with the reason.

| # | Status | Note |
|---|---|---|
| 1 | done | Background sky stars are given a longitude wrapped into -pi..pi (`wrapPi`, exported from `galaxy.ts`), and the chart is centred on the galaxy's centre (`band.centreL`), so the bright band is in the middle and both halves of the chart hold stars. The sky view was not affected: it reads each star's direction vector (cos and sin of the longitude, which do not care about a full turn), never the longitude itself, and a test checks that directions and wrapped longitudes agree. Tests: every longitude inside -pi..pi, at least 30% of the stars in each half of the chart, constellations spread over the chart |
| 2 | done | The galaxy and neighbourhood maps draw north up (`screenY`/`modelY` in `mapMath.ts`: every model y becomes `-y` on the screen and back in drag, place and move); a compass with "N" in the corner of both. Tests for the sign and for the home angle of a drag |
| 3 | partly | The timeline view is as tall as it needs; viewBox laid out from the font size (so names never overlap on a phone); the scale runs from the universe's start to ten billion years ahead with a gap for "now"; ticks written out in full every three powers of ten (phone: only a billion years ago, now and in a billion years); "the universe begins" at the edge; every event named in up to four rows with a stem; the selected one bold with an amber stem; the world's recorded history (10,000 years) bracketed; a hollow dot and dotted line where an event's light reaches home, with a key; events are buttons with arrow-key movement. Not done: the event list under the axis inside the view (the list stays in the right panel, as for every other view) |
| 4 | done | Pitch 14 to 28 degrees, tapered arm width, denser dots in the arms (arms about eleven times the gaps, drawn from a sharper density than the facts about home use: a neighbourhood is far smaller than an arm, so home's crowding is not made worse), 3,000 dots, young dots only in arms, blurred ribbons under the dots, the habitable band an outlined dashed ring with a label (filled only while the home-distance slider has focus). Test: dot density in arms against gaps is at least 4 to 1 between 0.5 and 0.8 of the radius. Not done: the golden picture of the default seed |
| 5 | done | Draw order (rings, stems, lanes, stars far to near, labels last), height stems from the star's place on the plane (blue above, orange dashed below), only for stars over 0.5 light-years off the plane and only with the new "Show heights" tick (the selected star always), a line from home to the picked star with its distance, the first ring shaded, ring labels at 45 degrees, new key and caption, "Nearest first" over the list |
| 6 | done | Portal lines bend away from a plane they would cross (quadratic curve, control point pushed `2 * (r + 6)`), two portals between the same planes are drawn apart, the dot slides to another point of the line when a name is close, names go on the side with fewer lines on a pill drawn after the lines, a new plane is put at the free point (of twelve on a ring) farthest from the others, and a selected portal lights its whole line and both end planes. Tests for the geometry and the free spot |
| 7 | done | Banner "Space is optional..." wraps on a phone; "Make all of space" with "Locked stages and your own changes stay" under it; tab titles name their stages and show "2 · 4"; a "Showing: 4 Special objects, on the galaxy map" line |
| 8 | done | `travelBetween` writes the distance, the trip by ship ("By ship: 4 days (one jump; jumps reach up to 8 light-years). No lane joins these two stars yet." / "along 3 lanes (Home → ...)" / "through 2 gates (...)") and the messages (a signal takes years; a message carried by ship takes the ship's time; for a ship slower than light, "faster than any ship"). "Days for one jump" or "Days to pass one gate"; number fields keep the unit beside the box. Magic says "carried by ritual". Tests |
| 9 | partly | Figures: 5 to 8 stars in a cap of 15 to 40 degrees, none closer than 3 degrees, a closing line (triangle or box, corners over 30 degrees), a spine of three lines, shape no more than 4:1, at least four stars; figures are placed far apart so they spread over the sky (a minimum separation of 0.8, then 0.45, then 0.2 radians). Selected figure bold and haloed, the others fainter; names at the figure's top, else below, left or right, left out when they fit nowhere (the selected one is always shown); "Whose constellations" and "+ Add a people". Not done: filling the chooser with the peoples of the History stage (they exist only after the civilisation simulation has run and the space panels have no access to it) |
| 10 | done | Key row for pocket worlds and time factors, a sentence and a button for a plane no portal reaches, "+ Add a portal to this plane" in the plane card, the portals above the plane card, the "Add a portal" button joins this universe to the plane that is selected (first other plane for this universe), drag from a plane's edge to another to join (with a dashed preview), "Where its mouth is" with a line for each option. Tests for the default ends |
| 11 | partly | Interactive maps are groups, one item tabbable, arrow keys move to the nearest item, Enter picks, Escape returns to the map; visible focus ring; the sky chart's bright stars, the galaxy's objects and "You are here" (Shift and the arrows move home), the planes and portal dots (Shift and arrows move a plane), events and neighbourhood stars all work; the live region says "Line drawn between...", "Home moved to 45% of the way out". Not done: a live message for a plane moved by keyboard |
| 12 | done | Under 48 rem a Stage select ("4 · Special objects · Generated") with the lock beside it, under the view tabs; after a press on a map the card is scrolled into view with a "Back to the map" link in each card (phone only). The browser spec picks stages through the select on a phone |
| 13 | done | Label size is set in CSS pixels (about 13) through `--sp-fs`, measured with a `ResizeObserver` in the galaxy, neighbourhood, sky chart, planes and timeline; the timeline lays itself out from it. Not done: naming minor ticks on press (they are hidden on a phone) |
| 14 | done | The universe card, sky chart, planes, timeline and the side view are as tall as they need; a 2-column fact grid; the footnote in a lighter ink and reworded; the empty timeline says so with "Make a few from the seed" and "+ Add an event"; the side view is 110 by 24 with its sentence in the hint |
| 15 | done | One "When" row (number, unit, ago or from now), the distance field in light-years, and the "light reaches home" sentence under it (with a line when the event is older than any people) |
| 16 | done | Light-years in full, planets as a multiple of Earth's distance, "Red dwarf, 2.2 light-years", the surface in degrees C, five plain star-type chips with colour dots, the habitable band explained in the hint, the radiation burst in plain words, "Make it for me" and "Update the 1 stage this changed", heavy metal for iron, "Each step to the left is ten times further back" once |
| 17 | done | "Open the solar system" in the home star card and the neighbourhood key row; another star's system says what can be done now; the System screen's constellation box has "Edit the constellations in Space" (opens `?level=space&stage=sky`) |
| 18 | done | The stale "constellations and the star map" is gone from the System screen's Coming later; the band's ends are butt caps and the galaxy's centre is one radial gradient; constellation names are clamped inside the frame and left out when less than half the figure is in view. The sticky sky's phone offset was raised to 3.5 rem (not measured against the header on a real phone) |
| 19 | done | The object list is grouped by kind with the map symbol, a key under the map for the kinds present, and the card starts with what it means for home (with the distance) |
| 20 | done | Lists are five whole rows with a fade and "N more, scroll the list" |
| 21 | done | `countOf` for portals, moons, belts, comets, stars, lines and planes ("4 planes, joined by 4 portals") |
| 22 | done | "...marking religions and the air as "Out of date"" |
| 23 | partly | The galaxy hint is shortened (the panel keeps the home sentence). The star colours are unchanged; the key words are "orange-red is cool and common" |
| 24 | done | Zones shade the core and the rim and outline the arm ribbons (dashed), with "core", "arms" and "rim" |
| 25 | done | An emptied stage's button reads "Make it for me" again (objects, constellations, events) |

Tests changed: the browser spec follows the new words ("Update the N stages this changed", "A radio or light signal takes", "2 stars, 1 line") and picks stages through the phone's select; the travel test in the unit suite is new. Nothing was skipped, deleted or weakened; the world with no space record keeps its old sky (existing test, untouched).

---

## World Wizard UX/UI review 8: the Space level (`?level=space`)

I changed no repository files and ran no tests, builds or the app. I looked at all 44 screenshots in
`/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/space/` (cited as
`desk-NN` and `phone-NN`; wip/ ignored). I read the screen (`apps/web/src/pages/wizard/space/`:
`SpaceScreen.tsx`, `GalaxyMap.tsx`, `NeighbourMap.tsx`, `SkyChart.tsx`, `PlanesDiagram.tsx`,
`Timeline.tsx`, `Panels.tsx`, `Panels2.tsx`, `space.css`) and the engine (`apps/web/src/wizard/space/`:
`galaxy.ts`, `sky.ts`, `neighbourhood.ts`, `derive.ts`, `generate.ts`). I checked them against the
design note ("Space and cosmology" in `docs/designs/stage-36-world-wizard.md`) and the owner's spec
(section 03, lines 283–455).

Tags: **[Shot]** seen in a screenshot; **[Code]** found in the code (file and line given);
**[Inferred]** worked out from both, not run.

Some captions do not match their pictures. `desk-02` ("the galaxy with home marked") shows the
universe card. `desk-03b` is the same picture as `desk-02`. `desk-04` ("zones shown") has the Zones box
unticked, so no zones are drawn. I judged what the pictures show.

### Your points, in short

| Your note | Verdict |
|---|---|
| Galaxy reads as a bright core and a ring, not arms | **Confirmed, with causes in the code.** The arms are a 2.4-unit stroke at 8% opacity. Star density falls so fast with radius that the outer arms have almost no dots. Tight winding packs four arms into a near-ring. The teal habitable band is filled on top of exactly that ring (finding 4) |
| Timeline: tall dark box, thin strip, small labels | **Confirmed, and worse.** The SVG is 4:1 inside a box sized for a square map. "The universe begins" line is clamped onto the left edge. The first and last tick labels are cut ("billion years ago"). Only the selected event has a label. The world's whole recorded history falls inside one 1 px slice around "now" (finding 3) |
| "This universe" label under a portal line | **Confirmed.** Portal lines are straight lines between plane centres, so the Quiet Sea–Summer Court line runs through This universe's label and its portal dot sits under the label (finding 6) |
| Neighbourhood height stems noisy | **Confirmed.** Every stem goes up from the dot whatever the sign of the height, with no end mark. The stems are the same colour as the distance rings (finding 5) |
| "not up to date" vs the "Out of date" chip | **Confirmed**, in the events stage's Coming-later box (finding 22) |
| Does a first-time author understand the level and "Make space"? | **No.** The banner explains the skeleton but not what the level is for. "Make space" is explained only in a tooltip. On a phone the banner is cut to one line (finding 7) |
| Eight stages at once; the empty skeleton | Too much at once, mostly because the six view tabs do not match the eight stages. The skeleton itself reads well on desktop. The empty universe and timeline views are large dark boxes with little in them (findings 7, 14) |
| 3-D neighbourhood shown flat | You cannot tell which stars are near: dot size shows brightness, not distance, and the stems are ambiguous. **North is drawn at the bottom** (finding 2) |
| Constellations | **Broken drawing first**: half of the sky is drawn off the right edge of the chart, so all eight constellations are piled into one corner with overlapping names (finding 1). The figures are shortest-line trees, which read as random sticks (finding 9) |
| Planes and portals for a newcomer; adding a portal | The intro sentence is good. "Pocket world", "×4" and the line styles are not explained on the diagram. "Add a portal" sits below the whole plane card, and it always joins the first two planes in the list, whatever plane is selected (finding 10) |
| Travel times and message delays | **Contradiction.** With jump lanes a ship arrives in 4 days, but the screen says a message takes 2.2 years "(nothing outruns light)", when a ship could carry it. The trip sentence is also hard to parse (finding 8) |
| Path down to the system and back | Galaxy to neighbourhood works ("You are here"). From the neighbourhood the home star card only says "Open it from the breadcrumb", with no button. Back up from the System screen works through the "Space" breadcrumb (finding 17) |
| Phone | Numbers-only stage chips with status shown by colour only, overlapping lock icons, labels on the maps from 5 to 8 px, and the picked thing's card several screens below the map (findings 12, 13) |
| Keyboard and screen reader | Each map is `role="img"` but contains focusable `role="button"` parts, which screen readers do not announce. Portal dots, sky stars, galaxy objects and timeline events cannot be reached by keyboard (finding 11) |
| Jargon | "ly", "AU", "K", "G2 / K4 / M1", the O B A F G K M chips, "gamma-ray", "Pocket world", "×4 / ÷2", "seed", "habitable band" and "Level: In the galaxy" all need plain words (finding 16) |

---

### High: the map shows something wrong, or the main idea does not come across

1. **High. The sky chart draws half the sky off its right edge, so all constellations pile into one corner.** [Shot][Code]
   - Where: Sky chart tab (`desk-11`, `desk-11b`). `wizard/space/sky.ts` line 112 (`l0 = rng.next() * Math.PI * 2`), line 114 (`lc = centreL ± 1.1`); `pages/wizard/space/SkyChart.tsx` line 12 (`x = ((l/π + 1)/2) × W`, which expects −π…π).
   - What the user sees:
     - The left 45% of the chart is empty black.
     - Stars run off the right edge.
     - All eight constellations sit in a 150 × 60 px patch, with "The Twin Sisters", "The Stag", "The Serpent" and "The Hunter" printed on top of each other.
     - The "whole sky" looks like a quarter of a sky.
   - Why: background stars get a longitude from 0 to 2π, but the chart maps −π…π onto its width, so everything from π to 2π lands at x = 360…720, outside the viewBox. The neighbour stars use `atan2` (−π…π), so they are drawn correctly. That is why a few stray stars are scattered on the left.
   - Fix:
     - In `sky.ts`, wrap every `l` into (−π, π]: `l = wrapPi(l0)` and `wrapPi(lc)`. Export `wrapPi` from `galaxy.ts`, or copy its four lines.
     - In `SkyChart.tsx`, centre the chart on the galaxy's centre: `x(l) = ((wrapPi(l − centreL)/π + 1)/2) × W`, with `centreL` passed in from the field. The bright bulge of the band is then always in the middle, as in real all-sky charts.
     - Keep the `Math.abs(sa.l − sb.l) > Math.PI` guard, but apply it to the shifted longitudes.
     - Test in `space.test.ts`: every sky star's `x(l)` is within 0…W, and at least 30% of the stars fall in each half of the chart.

2. **High. "North" is drawn at the bottom on the neighbourhood map and on the galaxy map.** [Shot][Code]
   - Where:
     - Neighbourhood (`desk-08`): Nadaae is "North of home 2.94 ly", but it is drawn below "You are here".
     - Galaxy objects (`desk-06b`): Ululis Nebula is "North of the centre 11445", but it is drawn below the centre.
     - Code: `NeighbourMap.tsx` lines 112, 125, 133 (`y = s.y * k`); `GalaxyMap.tsx` line 205 (`y = o.y * k`) and 81 (`hy = home.y * k`). In SVG, a larger y goes down.
   - What is wrong: authors who type a place get the mirror image, and a "north" written in a note is wrong on the map.
   - Fix:
     - Draw `cy = −y × k` everywhere a model y becomes a screen y: stars, lanes, trip, home, objects, labels, and the arm and dot paths in `GalaxyMap`.
     - Convert back with `y = −svgY / k` in `onPlace`, `onMove` and `onMoveHome`. In `onMoveHome`, the angle becomes `atan2(−py, px)`.
     - Add a small compass at the map's top-right, inside the SVG: an "N" over a 6-unit arrow pointing up, in `rgb(233 230 223 / 0.6)`, font 2.6.
     - Test: a star with y > 0 renders with `cy < 0`.

3. **High. The cosmic timeline is a thin strip in a tall empty box, its ends are cut, and it hides the events.** [Shot][Code]
   - Where: Timeline tab (`desk-17`, `desk-17b`, `desk-18`, `phone-17`). `Timeline.tsx` lines 7–17 (`MAX = 10` decades each way), 30–64, 86–95; `space.css` lines 23–25 and 40–45 (`aspect-ratio: 4/1` inside a `.ws-view` that keeps the square map's height).
   - What the user sees:
     - About 980 px of dark box with a 200 px drawing across its middle.
     - Labels are 11 px grey. "1 billion years ago" is cut to "billion years ago", and "in 1 billion years" runs off the right edge.
     - "The universe begins" points at the left edge, because 13.8 billion years is clamped to 10¹⁰.
     - Unselected events are bare dots at three heights, with no names.
     - Everything the world's own history holds (the last few thousand years) is squeezed into the few pixels around "now".
   - Fix (layout):
     - Give the timeline view `height: auto`: add `.sp .ws-view.sp-view-timeline { height: auto; min-height: 0; }`, and the same for the universe card and the planes view.
     - The SVG becomes viewBox `0 0 360 120`, displayed at full width (about 820 × 270 px on desktop).
     - Put the event list under the axis, in the view, not only in the right panel.
   - Fix (drawing rules):
     - **Axis range.** It runs from the universe's start to 10 billion years from now. It is not symmetric: `MAXPAST = log10(1 + ageYears)` and `MAXFUT = 10`. Map the past to 0…200 and the future to 210…350, with a 10-unit gap for "now".
     - **"Now" and the world's history.** Draw "now" as a 1-unit-wide amber bar (`#f5b544`) labelled "now". Bracket the range from 10,000 years ago to now with a thin amber line under the axis, labelled "the world's recorded history (on the History screen)".
     - **Ticks.** One every 3 powers of ten, with labels written out: "1 billion years ago", "1 million years ago", "1,000 years ago", "now", "in 1,000 years", "in 1 million years", "in 1 billion years". Font 6 units (about 13 CSS px on desktop), fill `rgb(233 230 223 / 0.75)`. Keep each label inside the viewBox by clamping its x to `[w/2 + 2, 360 − w/2 − 2]`.
     - **Universe start.** A 0.6-unit line at x = 0 drawn 2 units inside the edge, with the label "the universe begins, 13.8 billion years ago" anchored `start`.
     - **Events.** Label every event, not only the selected one. Put names in up to 4 rows above the axis (y = 40, 30, 20, 10). Take the lowest row whose label box (6 units per 10 characters, plus 4) does not overlap a label already placed. Draw a leader stem to the axis. The selected event's name is bold, its dot radius 3.2, and its stem 0.6 wide in amber.
     - **Seen from home.** Draw a second, hollow dot where the event's light reaches home ("seen" time from `derive.ts` line 271), joined to the event by a dotted line. Add a key: "● happens · ○ its light reaches home".
     - **Keyboard.** Events are reachable as buttons (finding 11).

4. **High. The galaxy has no readable arms: a bright core and a teal ring.** [Shot][Code]
   - Where: Galaxy tab (`desk-01`, `desk-04`, `desk-06`, `phone-01`). `galaxy.ts` lines 24 (pitch 10°–25°), 56 (arm half-width 0.055 R), 92 and 101 (density `exp(−rn/0.3)`, between-arm base 0.28), 273 (1,600 dots); `space.css` lines 96–100 (`.sp-arm` stroke `rgb(159 216 255 / 0.08)`), 107–111 (`.sp-band` filled teal at 16%).
   - What the user sees:
     - Blue "young" dots crowd into a near-circle at 0.25–0.35 R.
     - Beyond the habitable band there are a few hundred evenly spread grey dots and four ghostly bands that do not line up with any dots.
     - The filled teal annulus sits on the very radius where arms should show, and tints them away.
   - Why:
     - With a 10–12° pitch and 4 arms, neighbouring arms are only about 0.28 × r apart radially, while each arm is about 0.11 R wide, so at mid-radius they merge into a ring.
     - The density at 0.6 R is about 13% of that at 0.15 R, so the outer arms get almost no dots.
     - Arm-to-gap contrast is only about 4:1.
   - Fix (drawing rules):
     - **Pitch.** Use `pitchRad = (28 − 14 × tightness)°`, i.e. 14° to 28°. The default tightness gives about 20°.
     - **Density.** `disc = exp(−rn / 0.45) × (1 − exp(−rn × 14))`. In the sum, use `disc × (0.10 + 1.0 × arm)`, so the arms are about 11 times as dense as the gaps.
     - **Arm width.** Keep `0.055 R` but taper it: `w = 0.04 R + 0.04 R × rn`.
     - **Dots.** Use `n = 3000` (it is derived, not saved). Young dots go only where `arm > 0.35`, with `stroke-width: 0.8` in `#a9ccff`. Old dots use `stroke-width: 0.45` and `#e8d9b5` at 70% opacity.
     - **Arm glow.** Draw each arm as a ribbon, not a hairline: a stroke of `width = 7` units, `rgb(159 216 255 / 0.10)`, with `filter: blur(2px)`. Over it, a second stroke of `width = 2.5`, `rgb(190 215 255 / 0.18)`. Both are drawn under the dots.
     - **Habitable band.** Draw it as an outline only: two circles, stroke `rgb(80 200 170 / 0.75)`, width 0.35, `stroke-dasharray: 1.2 0.8`, with no fill. Put a label "habitable band" at the top of the outer circle (font 2.6, fill `#7fe0c4`). Show the fill (`rgb(80 200 170 / 0.10)`) only while the slider "Home's distance from the centre" has focus.
     - **Check.** In `space.test.ts`, for the default galaxy, count young dots in arm sectors versus gap sectors at 0.5–0.8 R: the ratio is at least 4. Add one golden picture of the default seed.

5. **High. The neighbourhood is flat: you cannot tell which stars are near, and the stems are noise.** [Shot][Code]
   - Where: Neighbourhood tab (`desk-07` to `desk-10`, `phone-07`). `NeighbourMap.tsx` lines 29–30 (dot size from brightness), 151–153 (stem always drawn upward, `y − z × k × 0.3`), 165–167 and 182–184 (labels drawn before later stars, so stars cover them: "You are here" is cut to "ou are here" in `desk-07`).
   - What is wrong:
     - Big dots are bright stars, not near ones, so the eye reads the six large blue A/F stars as "close".
     - A stem gives no sign of above or below, has no foot, and goes up for a star below the plane, so the caption "A short line above a star shows how far it lies above or below" cannot be checked.
     - Stems, rings and lanes are all thin pale lines on black.
   - Fix (drawing rules):
     - **Draw order.** Rings, then stems, then lanes, then stars from far to near (sort by `distLy` descending), then all labels last in one `<g>` so no star covers a label.
     - **Height.** Draw the stem from the star's place on the galaxy's plane (x, −y) to the star (x, −y − z × k × 0.5).
       - The foot is a small 0.6 × 0.3 ellipse, `rgb(233 230 223 / 0.35)`.
       - The stem is 0.3 wide: `#9fd0ff` at 50% opacity for above the plane, `#ffb08a` at 50% dashed `0.6 0.5` for below.
       - Draw stems only when "Show heights" is ticked (a new tick under the map, off by default), and then only for stars with `|z| > 0.5` light-years. The selected star's stem is always drawn.
     - **Nearness.** Colour the distance rings by band: the area inside the first ring gets a fill of `rgb(255 255 255 / 0.04)`. Make the ring labels "5 light-years", "10 light-years" larger (font 3) and place them at 45° (top right) so they do not sit on the north line.
     - **Selected star.** Draw a thin line from home to the selected star, `rgb(245 181 68 / 0.6)`, 0.3 wide, with its distance at the midpoint ("3.5 light-years"), font 2.6.
     - **Key.** Add the stem rules to the key: "┃ blue: above the galaxy's plane · ┆ orange: below".
     - Replace the caption "A short line above a star shows how far it lies above or below the galaxy's plane" with: "Dots are seen from above. A line from a dot shows how far the star lies above (blue) or below (orange, dashed) the galaxy's flat disc. Bigger dots are brighter stars, not nearer ones."
     - Add a "Nearest stars" sort to the list: the list is already nearest first, so give it the heading "Nearest first".

6. **High. In the planes diagram, lines run through other planes and their labels, and a portal dot sits under "This universe".** [Shot][Code]
   - Where: Planes tab (`desk-13` to `desk-16`, `phone-13`). `PlanesDiagram.tsx` lines 66–94 (straight line between centres, dot at the midpoint), 140–147 (label 8.4–9.6 units under the body).
   - What is wrong:
     - The Quiet Sea–Summer Court portal is drawn straight through the This universe disc's label, so it reads as two portals through this universe.
     - Its dot sits on the "This universe" label.
     - In `desk-16`, "A new plane" overlaps The Quiet Sea, and its label sits on a portal line.
     - "The Dreaming" label has a portal dot right under it.
   - Fix (drawing rules):
     - **Lines avoid planes.** For each portal, if the straight segment passes within `r + 4` of any other plane's centre, draw a quadratic curve instead. Its control point is the midpoint pushed away from that plane by `2 × (r + 6)`, along the segment's normal on the side away from the plane. Two portals between the same pair are offset by ±6 units.
     - **Dot placement.** The dot goes at the curve's midpoint (t = 0.5). If it falls within 5 units of a label box, slide it along the curve to t = 0.35 or 0.65.
     - **Labels.** Put each plane's label on the side with fewest lines: above if more lines leave below, else below. Give every label a backing pill, `rect` with `rx = 1.5`, fill `#11151c` at 85%, padding 1 unit, drawn after all lines.
     - **Overlap.** When a plane is added, place it in an empty spot: try 12 points on a ring of radius 30 around the diagram's centre and take the one farthest from all planes. Never put it at the default spot if a plane is within 12 units.
     - **Selection.** A selected portal highlights its whole line (stroke width ×2, colour `#d9c8ff`) and both end planes, not only its dot.

7. **High. A first-time author is not told what this level is for or what "Make space" will do.** [Shot][Code]
   - Where: header and banner (`desk-01`, `phone-01`); `SpaceScreen.tsx` lines 265–278 (purpose given in a `title` only) and 308–316 (banner); the stage rail and the six view tabs (`SpaceScreen.tsx` lines 329–339).
   - What is wrong:
     - The banner says the skeleton is automatic but not why anyone would build space, or that most worlds need none of it.
     - "Make space" gives no hint that it makes all eight stages at once, or that locked stages are kept.
     - On a phone the banner is cut to "Space is a skeleton made for you: a galaxy like ours wi…".
     - Eight stages but six tabs: picking stage 4 shows the Galaxy tab, and stage 6 shows the Neighbourhood tab. Nothing says so, so a new user wonders where "Special objects" and "Routes" are.
   - Fix:
     - Banner text (wraps on every width, no ellipsis): "**Space is optional.** It is the sky above your world: the galaxy it sits in, the stars nearby, the constellations its people see, and other planes reached by portals. Until you make something here, your world uses a plain starry sky. **Make space** makes all eight stages at once; you can also make one stage at a time with its own button."
     - Change the button label to "Make all of space". Under it, on desktop, show a 12 px grey line: "Locked stages and your own changes stay."
     - In each tab's title, name the stages it serves: "Galaxy (stages 2 and 4)", "Neighbourhood (stages 3 and 6)". On the tab itself add a 11 px subline of the stage numbers, "2 · 4".
     - Above the map, add one line naming the current stage, e.g. "Showing: 4 Special objects, on the galaxy map".
     - Phone: let `.ws-stale-text` wrap (`white-space: normal; overflow: visible`) on the space screen.

8. **High. Travel times: the message delay contradicts the travel mode, and the trip sentence is hard to read.** [Shot][Code]
   - Where: Routes and travel, Travel times box (`desk-10`). `wizard/space/derive.ts` lines 104–105 and 133–137.
   - What is wrong:
     - With jump lanes, a ship crosses 2.2 light-years in 4 days, yet the screen says "A message takes 2.2 years (nothing outruns light)". A message can ride the ship.
     - "1 jump of up to 8 light-years (no lane joins them yet), 4 days." packs three facts in one clause.
   - Fix (wording, in `travelBetween`):
     - Distance line (bold): "2.2 light-years apart."
     - Trip line, jump mode without a lane: "By ship: 4 days (one jump; jumps reach up to 8 light-years). No lane joins these two stars yet."
     - Trip line with a lane path: "By ship: 12 days, along 3 lanes (Home → Faraar → Nadaae → Ilox)." List the stars of the path.
     - Messages, for jump, gate and magic modes: "A radio or light signal takes 2.2 years. A message carried by ship takes 4 days." For sublight mode: "A radio or light signal takes 2.2 years, faster than any ship (which takes 4.4 years)."
     - Rename "Days one jump (or one gate) takes" to "Days for one jump" in jump mode and "Days to pass one gate" in gate mode, and show only the one that applies.
     - On phone, keep the unit beside the field: `.sp-pair` style, a 6rem input with "days" on the same row (`phone-10` shows "days" wrapped onto its own line).

### Medium: works, but confusing or hard to use

9. **Medium. Constellations look like random stick trees; names overlap; the selected one does not stand out.** [Shot][Code]
   - Where: Sky chart (`desk-11`), sky view (`desk-12`). `generate.ts` lines 298–326 (4–6 nearest bright stars within 17°, joined by a shortest-line tree); `SkyChart.tsx` lines 53–69 and 90–100; `space.css` lines 182–190 (`.sp-cline` 0.7 wide at 70%).
   - What is wrong:
     - A shortest-line tree never closes a shape, so every figure is a zigzag. Cultures draw boxes, triangles, belts and spines.
     - The 3-star figures (The Heron, The Mourner) are 2 short lines.
     - Names are 11 px, placed above the figure's centre with no collision handling.
     - With the selected figure among others, it is not visible which one is selected.
   - Fix (generation rules):
     - Pick 5–8 stars within a 15°–40° cap. Reject a group if two stars are closer than 3°.
     - Build the tree as now, then add one closing edge: the shortest non-tree edge whose triangle angles are all over 30°. This gives one box or triangle, the "body".
     - Order the tree so that its longest path is at least 3 edges (a "spine"). Reject figures whose bounding box is more than 4:1.
     - Minimum 4 stars.
   - Fix (drawing):
     - Lines 1.0 wide at 85% in `#ffd98a`. The selected figure's lines are 1.6 wide in `#fff1c4`, all others drop to 45%, and a soft halo (`stroke-width 4`, `rgb(255 217 138 / 0.15)`) goes under the selected lines.
     - Names at font 6 (chart), placed at the figure's centroid offset 6 units above its top star. Run a greedy collision pass in list order: if a name box overlaps a placed one, try below the lowest star, then left, then right; if all overlap, hide the name and show it on hover/selection only.
     - People chooser: rename "Constellations of" to "Whose constellations", and "Another people's sky" to "+ Add a people". Fill the select with the peoples from the History stage when there are any (marked "from History"), as the spec asks for each culture's figures.

10. **Medium. Planes and portals are not explained on the diagram, and adding a portal is buried and pre-filled wrongly.** [Shot][Code]
    - Where: Planes panel (`desk-13` to `desk-16`). `Panels2.tsx` lines 955–993 (the portal list and "Add a portal" come after the whole plane card), 1016–1043 (`PortalAdder` always joins `planes[0]` and `planes[1]`); `PlanesDiagram.tsx` lines 138–153 ("Pocket world" is a dark centre dot; time is "×4" or "÷2").
    - What is wrong:
      - Someone new to the terms sees coloured discs, a dark hole in some, and "×4" with no key.
      - After adding "A new plane", the amber warning "No portal leads to A new plane" offers no action.
      - "Add a portal" is two screens further down and joins This universe to The Dreaming, not to the new plane.
    - Fix:
      - The key under the diagram gets a second row: "● a universe · ◉ a pocket world (a small world someone made) · ◎ a plane beside this one · ×4 time runs 4 times faster there · ÷2 half as fast".
      - The warning becomes a sentence and a button: "No portal leads to A new plane, so nobody can reach it." with the button "Add a portal from this universe to A new plane".
      - In the plane card, directly under its title, add "+ Add a portal to this plane". It creates `addPortal(s, PRIME_PLANE, plane.id)`, or `(plane.id, first other plane)` when the plane is the prime one.
      - Move the "Portals" heading, list and "Add a portal" above the plane card.
      - On the diagram: dragging from a plane's outer ring (r + 1 to r + 3) to another plane makes a portal between them. Show a dashed preview line while dragging. Add the hint: "Drag from the edge of one plane to another to join them with a portal."
      - In the portal card, rename "Level: In the galaxy" to "Where its mouth is: In the galaxy (somewhere among the stars)", and explain each option in a grey line under the select.

11. **Medium. Maps are `role="img"` with buttons inside; several parts cannot be reached by keyboard.** [Code]
    - Where:
      - `SkyChart.tsx` lines 37–40 and 77–85 (star buttons with no `tabIndex`).
      - `GalaxyMap.tsx` lines 159–161 and 215–216 (objects `tabIndex={-1}`).
      - `PlanesDiagram.tsx` lines 41 and 79–87 (portal dots not focusable) and 103–110 (planes focusable inside an img).
      - `Timeline.tsx` line 74 (`tabIndex={-1}`).
      - `NeighbourMap.tsx` line 142 (`aria-hidden` stars).
    - What is wrong: inside `role="img"`, children are presentational, so a screen reader announces "image" and nothing else. Yet planes and "You are here" take focus, so focus lands on something unnamed. Keyboard users cannot open a portal, an object or an event from the picture, and must find the list.
    - Fix:
      - Change each interactive map to `role="group"` with the same `aria-label`. Keep `role="img"` only on the side view.
      - Make one item per map tabbable (roving `tabIndex` 0, the rest −1). Arrow keys move to the nearest item in that direction, Enter selects, and Escape returns focus to the map.
      - Planes: arrow keys move between planes and portals. Shift+arrows move the plane, which replaces the arrows-move behaviour; say so in the hint.
      - Sky chart: arrows move between bright stars (`mag < 3.6`), and Enter does the same as a press (join or remove a line).
      - Give the focused item a visible ring: `outline` is not drawn on SVG, so draw a circle of r + 2.5, stroke `#ffffff`, width 0.6, on `:focus-visible`.
      - "You are here": Shift+arrows move home by 1% of the radius or 5°, the same as the drag.
      - Announce changes in the existing `aria-live` region: "Line drawn between Faraar and Nadaae", "Home moved to 45% of the way out".

12. **Medium. Phone: stage chips are numbers only, status is colour only, and lock icons overlap the rings.** [Shot][Code]
    - Where: `phone-03` to `phone-17`; the shared `.ww-pipeline` small-screen rules used by `SpaceScreen.tsx` lines 175–210.
    - What is wrong:
      - Eight rings "1"…"8" wrap to two rows. The "8" sits alone.
      - Status is a green, purple or amber ring plus a 6 px dot.
      - The lock icon overlaps the lower right of every ring.
      - There is no stage name until you scroll to the panel, and the "Out of date" diamond is lost.
    - Fix:
      - On phones under 48rem, replace the chips with a single "Stage" select, full width, 44 px tall. Each option reads "4 · Special objects · Generated" (the status word is in the text).
      - Put the lock as an icon button to the right of the select, labelled "Lock this stage" and "Unlock this stage".
      - Put the select directly under the view tabs, above the map, so the stage and its picture are together.
      - After a press on a map item, scroll its card into view with `scrollIntoView({block: "start"})`, and show a "↑ Back to the map" link at the top of the card.

13. **Medium. Labels on the maps are far too small, worst on a phone.** [Shot][Code]
    - Where: `space.css` lines 47–59 (`.sp-label` 2.6 units in a 110-unit map, 5 units in the 360-unit chart and timeline).
    - What it means:
      - Desktop galaxy and neighbourhood labels are about 19 px, which is fine.
      - Chart and timeline labels are about 11 px.
      - On a 390 px phone they are 5–8 px ("the universe begins", tick labels, constellation names), which cannot be read.
    - Fix:
      - Set label size in CSS pixels, not viewBox units. Compute `fontSize = 12 / scale`, where `scale = svg.clientWidth / viewBoxWidth`, measured once with a `ResizeObserver` in each map. Clamp it so text is never under 12 CSS px nor over 16.
      - Ticks on the phone timeline: show only "1 billion years ago", "now" and "in 1 billion years", and name the others on press.

14. **Medium. Empty and thin states waste the view: the universe card and the empty timeline are big dark boxes.** [Shot]
    - Where: Universe tab (`desk-02`, `phone-02`), empty events (`desk-18`), side view (`desk-05`).
    - What is wrong:
      - The universe card puts 5 short facts in a 820 × 1050 px black panel, with the explaining line in `rgb(…/0.45)` grey on black (about 3:1 contrast).
      - The empty timeline shows an axis and nothing else in the same tall box.
      - The side view uses a 3 px strip of a square box.
    - Fix:
      - Universe view: `height: auto` (as in finding 3). Use a 2-column fact grid on desktop.
      - The footnote in `rgb(233 230 223 / 0.75)` (at least 4.5:1), reworded: "Everything below follows this card: no star can be older than the universe, and Mythological here turns on Myth mode for the whole world."
      - Empty timeline: draw the axis and put in its middle, in 14 px, "No cosmic events yet." with two buttons under it: "Make a few from the seed" and "+ Add an event".
      - Side view: viewBox `-55 -12 110 24` with `aspect-ratio: 110/24`, and the sentence moved out of the SVG into the hint line under the map.

15. **Medium. Entering when an event happens is error-prone.** [Shot][Code]
    - Where: event card (`desk-17b`): "Years ago 2320000", a tick "It happens in the future", and "Distance from home 8220 ly". `Panels.tsx` around lines 780–830.
    - What is wrong: a raw 7-digit number with no separators, and the sign is hidden in a tick box far below the field.
    - Fix:
      - Replace both with one row "When": a number field (2.32), a unit select (years / thousand years / million years / billion years), and a two-way switch "ago | from now".
      - Under it, a grey line from the derive function: "Its light reaches home 2.31 million years ago, so the people of Aldmere never saw it." (the existing sentence moves here).
      - Distance: a number field with the unit written out ("light-years").

16. **Medium. Jargon is left unexplained across the level.** [Shot][Code]
    - Where and the plain wording:

    | Where | Now | Write instead |
    |---|---|---|
    | Number fields (`Panels.tsx` 582, 593, 605, 806; `Panels2.tsx` 248, 258) | "ly" | "light-years" (write the unit out in full; the field can be 6rem) |
    | Planets of another star (`Panels2.tsx` 286) | "Rocky, 0.136 AU from its star" | "Rocky, 0.14 times Earth's distance from the Sun" |
    | Star list (`Panels2.tsx` 196) | "M1, 2.21 ly" | "Red dwarf, 2.2 light-years" (keep "M1" in the card only, after the type name) |
    | Star card (`Panels2.tsx` 219) | "Temperature 4,410 K" | "Surface 4,140 °C (the Sun: 5,500 °C)" |
    | Filter chips (`Panels2.tsx` 131–148) | "O B A F G K M" | Chips "Blue giants", "White", "Yellow (like the Sun)", "Orange dwarfs", "Red dwarfs" (O+B, A+F, G, K, M), each with its colour dot |
    | Galaxy and neighbourhood | "habitable band" | First use: "the habitable band (the ring where stars have enough heavy elements for planets and little deadly radiation)" |
    | Event kind (`EVENT_KINDS`) | "A gamma-ray burst sweeps across space." | "A beam of deadly radiation from a dying giant star sweeps across space." |
    | Planes | "×4", "÷2", "Pocket world" | See finding 10 |
    | Stage buttons (`Panels.tsx` 92–115) | "Make from the seed", "Run again what follows (1)" | "Make it for me", "Update the 1 stage this changed" |
    | Timeline hint | "on a scale of powers of ten" | "Each step to the left is ten times further back, so a billion years and a thousand years both fit." (keep only once, under the map) |
    | Galaxy panel (`Panels.tsx` 462–471) | "the home star's iron" | "how much heavy metal the home star has (from its place in the galaxy)" |

17. **Medium. Going down to the system and back is not one press.** [Shot][Code]
    - Where:
      - Home star card in the neighbourhood (`Panels2.tsx` lines 276–279: "This is the solar system you are building. Open it from the breadcrumb.").
      - Another star's system ("Opening it to edit comes later").
      - The System screen's breadcrumb "Space" (`desk-12`), which works.
    - Fix:
      - In the home star card, replace the sentence with a button "Open the solar system ›" that calls `onSystem`.
      - In the neighbourhood's key row, add a right-aligned link "Open home's solar system ›".
      - On the System screen, add to the sky view's "Constellations" box a link "Edit the constellations in Space ›" that opens `?level=space` on stage 5 with the Sky chart tab.
      - For another star's system, keep "comes later" but say what you can do now: "You can read its planets here. Editing it as a full solar system comes later, because a world holds one solar system for now."

18. **Medium. The sky view on the System screen: stale "Coming later" text, a bubbly band end, labels cut at the edges.** [Shot][Code]
    - Where: System, Time, calendar and sky (`desk-12`, `phone-12`). `pages/wizard/system/ClockPanel.tsx` line 164.
    - What is wrong:
      - The panel still says "Coming later: constellations and the star map behind the sky", which this work delivers.
      - The galaxy's centre near the horizon is drawn as three stacked flat discs that read as bubbles.
      - Constellation names are cut at the frame ("on" at top-left, "The H" at right).
      - On a phone the sticky sky covers the "Year 1, day 1" heading.
    - Fix:
      - Remove "constellations and the star map behind the sky" from line 164.
      - Draw the centre bulge as one radial gradient (`#ffe9b8` at 35% to 0), radius equal to twice the band's half-width, not as stacked circles.
      - Clamp constellation labels inside the frame: `x ∈ [w/2 + 4, W − w/2 − 4]`. Drop a label whose figure is less than half on screen.
      - Give the sticky sky a `top` offset equal to the header's height plus 8 px.

19. **Medium. Special objects: the list is all "Nebula", there is no key for the symbols, and what an object means for home is below the fold.** [Shot][Code]
    - Where: Special objects (`desk-06`, `desk-06b`, `phone-06b`). `GalaxyMap.tsx` lines 21–30 and 221–252 (8 kinds as pink, blue, yellow and white dots, rings and diamonds); `Panels.tsx` line 515 (a flat list) and 634 ("What it means for home").
    - What is wrong:
      - The 14 rem list shows five nebulae, then a half-cut row.
      - On the map, pink dots, orange rings, cyan dots and yellow dots have no key.
      - The sentences about home are under Name, Kind, coordinates, Size and Note, a full screen below.
    - Fix:
      - Group the list by kind with small headings ("Nebulae 6", "Star clusters 3", …), each heading with its map symbol.
      - Add a key row under the galaxy map when Objects is ticked, one entry per kind present, drawn with the same symbol.
      - In the object card, put "What it means for home" right under the title, then the fields.
      - Add a distance fact: "6,200 light-years from home".

### Low: polish

20. **Low. Lists cut a row in half with no sign they scroll.** [Shot][Code] `space.css` line 366 (`max-height: 14rem`). `desk-06`, `desk-11` and `phone-06b` show a sliced row. Fix: set `max-height` to a whole number of rows (`calc(5 × 2.4rem + 4 × 0.3rem)`), and add a bottom fade (`mask-image: linear-gradient(#000 85%, transparent)`) plus a line under the list: "6 more, scroll the list".

21. **Low. Grammar of counts.** [Shot][Code] "Pocket world, 1 portals" (`Panels2.tsx` 933–934, 1219), "9 moons, 1 belts, 4 comets" (`Panels2.tsx` 291), and "4 (4 portals)" on the universe card (`SpaceScreen.tsx` 368). Fix: use the app's plural helper (`n === 1 ? "portal" : "portals"`). Write the card fact as "4 planes, joined by 4 portals".

22. **Low. "not up to date" vs "Out of date".** [Shot][Code] The events stage's Coming-later box (`Panels.tsx`, the events `ComingLater`) says "religions and air as "not up to date"". Fix: write "…marking religions and the air as "Out of date"", the chip's own words.

23. **Low. The galaxy hint repeats the panel, and the star colours do not match the words.** [Shot]
    - The sentence "Home is 15,910 light-years from the centre … crowded and bright" is shown twice, under the map and in the panel (`desk-04`). Fix: under the map keep only "Press "You are here" to see the stars around home, or drag it to move home."
    - "Red dwarfs" and "red is cool" are drawn orange (`desk-07`). Fix: say "orange-red is cool and common", or shift the M-class colour to `#ff8a6a`.

24. **Low. Galaxy zones are only two circles.** [Code] `GalaxyMap.tsx` lines 193–201 draw `zones.slice(0, 2)` as plain circles. The spec asks for core, arms and rim as named areas. Fix: when Zones is ticked, shade the core (`rgb(255 217 138 / 0.10)`), outline the arm ribbons from finding 4 in `rgb(159 216 255 / 0.5)` dashed, and shade the rim beyond 0.85 R (`rgb(120 120 140 / 0.10)`). Label "core", "arms" and "rim" at font 3.

25. **Low. Make-again wording differs between the empty text and the button.** [Shot] The empty events text says "Make a few from the seed" while the button above it says "Make again" (`desk-18`). Fix: once a stage is empty (all its items deleted), show the button as "Make it for me" again, to match the empty text and finding 16.
