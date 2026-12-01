# World Wizard: sixth UX review applied (tectonic plates)

The review (23 findings: 5 high, 10 medium, 8 low) was checked finding by finding. Status is done,
partly or skipped, with the reason.

| # | Status | Note |
|---|---|---|
| 1 | done | Forward mode seeds its plates like fitted mode (continents keep plate hearts of their own and ride whole); default history 100 million years; "Land: x% at the start, y% today. Your n landmasses became m." line; warning with "Shorten to 100 million years" and "Switch to Fit to my land" (shown when land falls by more than a sixth or the landmasses more than double). Only continent meeting continent raises ranges along the way |
| 2 | done | Ranges 500 km (collision) and 380 km (arc) wide, at most 6% of the land keeps what the history raised, at most 9% of the land above about 3,000 m, peaks at most 5,400 m with Mountain scale 1. Engine test on the share above 3,000 and 4,000 m and on the highest peak, three seeds, both modes. Not done: extending the key's top (peaks now stay under the key's 5,500) |
| 3 | done | Places, rivers and routes are not drawn while the slider looks back, their buttons say why; at today, before the rebuild, they are drawn at 35% and the tag says to run what is out of date |
| 4 | done | Pipeline status "Off (optional)" (dashed hollow dot, grey text; phone: dashed grey circle, accessible name "off, optional"), the layer says "Tectonic plates are off. Turn them on in stage 2.", new off panel with "Turning plates on" and two Turn on buttons, "Turn plates off" at the foot of the panel. The status is shown by the row; the engine's own status is unchanged |
| 5 | done | One split swatch for plate colours, only the boundary kinds in the frame with their length, hot spot chain and drift arrow rows, line samples drawn in the map's patterns, every key capped to the map height and scrolling inside it. Not done: two columns |
| 6 | partly | Places and rivers start off on the Plates layer and the layer keeps its own choice; places and rivers are drawn at 50%. Not done: dropping place labels on this layer |
| 7 | done | Patterns: teeth on the overriding side, ticks, double line, dashes, dots; twelve muted fills by greedy colouring (neighbours differ), ocean at 30% lightness, one function for map, key, list and brush |
| 8 | done | Stretches vote over 600 km, lines simplified at 0.6 cell widths, the panel gives lengths in plain words |
| 9 | done | On a phone the bar sits under the map, 44 px play button, the moment only in the map's tag |
| 10 | done | "Geological time", a tick per step, end labels, grey fill, tooltip with the real keys, Escape pauses; fitted mode keeps the bar's room with a line and a "Move my land" link |
| 11 | done | Wording table applied (key, tag, hints, panel, "Today", million years). The duplicate sentence is gone from the stage text |
| 12 | partly | Volcano pins are red triangles with a white dot, drawn over the other pins; the list says "over a hot spot" or "where a plate dives under". Not done: names (names are made by the author's Name button for every landmark) and a "Volcano" row in a Places key (there is no Places key) |
| 13 | partly | Swatch, names by the places on each plate, the direction and speed sliders make the plates again when let go. Not done: outlining the open plate on the map and opening a plate's row by clicking the map (needs a plate hit test on the map) |
| 14 | done | "Reshape a plate" line with a Brush button; while the brush is on in forward mode the map shows the start (tag says so), the bar is locked and Play is off |
| 15 | done | Arrows 28 to 60 px long on the screen, with the speed written beside plates of over 5% of the planet |
| 16 | done | No sea-level handle or button on the Plates layer |
| 17 | done | The tag wraps within the map |
| 18 | done | The stage heading is visually hidden on a phone for this stage (kept for screen readers and focus) |
| 19 | done | The picked stage's Run button is primary when the stage itself is out of date (every stage) |
| 20 | done | Eight compass buttons above the direction slider |
| 21 | done | "Undo my changes to Plate n" only when there is a change |
| 22 | done | The map is described by the first line of what the plates made, the tag is a polite live region, Escape on the focused time slider pauses |
| 23 | done | "Shift+4" at the right of the Plates row in the layer list |

---

## World Wizard UX/UI review 6: stage 2, Tectonic plates

I changed no repository files and ran no tests or builds. I looked at every screenshot in
/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/tectonics/ (cited as `desk-NN` and
`phone-NN`; the wip/ folder was ignored). I read the screen in `apps/web/src/pages/wizard/tectonics/`
(`Controls.tsx`, `TimeBar.tsx`, `draw.ts`, `model.ts`), its wiring in `WizardPage.tsx` (lines 576–606,
1314–1336, 1486–1515), `viewModel.ts`, `render/palettes.ts` (`plateRgb`, `BOUNDARY_RGB`, the Plates key),
`tools/brushModel.ts`, and the engine's `stages/landmarks.ts` (volcanoes). I checked them against the
design note ("Tectonics" in `docs/designs/stage-36-world-wizard.md`) and the owner's spec (stage 2,
lines 666–690).

Tags: **[Shot]** seen in a screenshot; **[Code]** found in the code (file and line given);
**[Inferred]** worked out from both, not run.

Gaps in the material: `phone-03` is the same picture as `phone-02` (the key is still folded), and
`phone-05` is the same as `phone-04` (no plate list, no Coming later box). I could not check the open
key or the plate rows on a phone. No shot shows the stage while it is **off** (the "Use tectonics"
panel), so I reviewed that state from the code alone.

On the points you asked me to check:

| Your note | Verdict |
|---|---|
| Forward mode breaks the land into small islands, continents shrink | **Confirmed, and worse than the land count suggests.** The two continents in `desk-01` become about 15 scattered islands in `desk-09`/`desk-10`, and most of what is left is above 4,000 m. This is not a believable result for the default settings (findings 1, 2) |
| Plates view is busy | **Confirmed.** The main causes are the place dots and rivers on top, plate colours that match the line colours, and lines that change kind every few cells (findings 6, 7, 8) |
| Key taller than the map, last row clipped | **Confirmed** on desktop ("Hotspot" is cut off in `desk-02`, `desk-03` and `desk-06`). The Satellite key has the same problem (`desk-11`). The key also misleads (finding 5) |
| Volcano pins not distinct | **Confirmed.** In `desk-11` I could not find the 4 volcanoes on the map at all. In the list they are "Unnamed" (finding 12) |
| Discovering and turning on the optional stage | **Weak.** It shows as "Empty" like an unfinished stage, and the warning about what turning it on changes is missing (findings 3, 4) |
| Time slider vs season slider | It replaces the season bar in the same place and style. Inferred mode has no bar, so the map changes height. On a phone the bar sits away from the map (findings 9, 10) |
| Wording | The mode names are good. "Subduction", "transform", "plume", "Myr" and "inferred" are used without explanation (finding 11) |

---

### High: the map shows something wrong or the result is not usable

1. **High. "Move my land" with default settings destroys the world the author drew.** [Shot][Code][Inferred]
   - Where: the result of stage 2 in forward mode, seen in Heights (`desk-09`, `desk-10`, `phone-09`). Engine: `stages/tectonics/history.ts` (`frameAt`, overlap) and `generate.ts` (plate seeds).
   - What the user sees:
     - Before (`desk-01`): a large northern continent, a southern landmass and a few islands, 30% land.
     - After 200 million years (`desk-09`, `desk-10`): about 15 islands of similar size and no continent the author would recognise. Tovik, Hreifjord and Dogoborg no longer exist. Dihald and Hudal are rebuilt on a thin strip at the edge of the globe.
     - The panel says nothing about this. The author learns that their continent is gone only after "Run what's out of date" rebuilds everything.
   - Why it happens:
     - In forward mode the plates are Voronoi cells that ignore the continents (inferred mode protects continents, forward does not; see the design note under "Inferred").
     - So almost every continent sits across 2 to 4 plates and is torn apart as they move.
     - The pieces that are pushed together are lost to the overlap (about a fifth of the land).
   - Fix:
     - **Engine.** In forward mode, seed the plates at the start the same way inferred mode does. Give each big continent one to three plate hearts inside it, and let its cells belong only to those plates. A continent then rides as a whole and splits only where the author or the roll put a boundary through it. This is the rule that already exists in `generate.ts` for inferred mode, applied to the start map.
     - **Engine.** Lower the default history length from 200 to **100 million years** (`platesSettingsSchema` `spanMyr` default). Keep 50–600 as the range.
     - **Screen.** Add a line to "What the plates made" in forward mode, computed from the start crust and `plates.crust`. Count landmasses of 20 cells or more:
       `Land: 30% of the planet at the start, 24% today. Your 3 landmasses became 14.`
     - **Screen.** When land falls by more than 15% (relative) or the landmass count more than doubles, show a warning box (`.ww-warn`, the amber box used elsewhere) under that line:
       **"Your continents broke up."** "The plates tore them apart and pushed some of the land under other land. For a world closer to what you drew, use fewer plates, a shorter history, or Fit to my land."
       Add two buttons in the box: **"Shorten to 100 million years"** and **"Switch to Fit to my land"**. Each does one undoable edit and runs the stage.

2. **High. After tectonics, most of the land is high mountain.** [Shot]
   - Where: Heights and Satellite after the plates (`desk-09`, `desk-10`, `desk-11`, `phone-09`). Engine: `stages/tectonics/present.ts` (`spreadMax` of `uplift`, line 94) and the Heights stage that reads `plates.uplift`.
   - What the user sees:
     - In `desk-09`, nearly the whole southern landmass is white (over 4,000 m on the height scale).
     - In `desk-11` (Satellite), the same land shows as ice and snow in the mid-latitudes.
     - Without plates (`desk-01`) the land was mostly green lowland with one brown range.
     - A volcano is listed at 6,777 m (`phone-11`), above the height key's top stop of +5,500.
   - Why: the uplift seems to spread across whole small landmasses. Once the land is broken into islands (finding 1), every island is near a boundary.
   - Fix:
     - Limit the width of a range. Uplift should fall to zero within about 300 km of a collision boundary and 250 km behind a subduction boundary. Reduce the `spreadMax` reach in `present.ts`.
     - Add an engine check: after Heights, the share of land above 3,000 m should be at most 12% with Mountain scale 1.00. Earth's is about 5%.
     - Extend the height key to the real maximum of the frame, so 6,777 m has a colour stop (`+6,800`).

3. **High. In forward mode, places and rivers stay put while the land moves under them.** [Shot][Code]
   - Where: Plates layer, time slider (`desk-06`, `desk-07`, `desk-08`). Overlays come from `WizardPage.tsx`. Only the plate raster changes with `tectAt`.
   - What the user sees:
     - At "100 Myr ago" (`desk-07`), Tovik, Dihald, Hudal and Hreifjord, and the blue river lines, float over open ocean.
     - At "Present" (`desk-08`) they sit on the wrong plate, in a sea.
     - They are the places of the world *before* tectonics. After the rebuild they move somewhere else entirely (`desk-09`).
     - The map is showing two worlds at once, and the author will read it as "my towns end up in the sea".
   - Fix:
     - On the Plates layer, when the time step is not the last one, do not draw the Rivers, Places and Routes overlays. Leave their buttons pressed, but draw them at 35% opacity and disable them (`aria-disabled="true"`) with the tooltip: "Places and rivers are from today's world, so they are hidden while you look back in time."
     - At the last step, while Heights or anything after it is out of date, draw Places and Rivers at 35% opacity. Change the map tag to: **"Today: run what's out of date to rebuild places and rivers on the moved land"**.

4. **High. An author cannot tell that stage 2 is optional and off, or what turning it on will change.** [Shot][Code]
   - Where: pipeline (`desk-01`, `phone-01`), the panel while the stage is off (`Controls.tsx:71–97`), the Layer menu (`viewModel.ts:140–146`).
   - What the user sees:
     - In the pipeline, the row says **"Tectonic plates · Empty"** with the hollow dot, between ten green "Generated" stages. It reads as a stage that failed or was forgotten.
     - On the phone it is a dashed "2" among solid circles.
     - "Run everything" passes it by silently.
     - The "Optional: leave it out…" line appears only after the author opens the stage.
     - The Plates layer, when the stage is off, is disabled with "Run Tectonic plates first." That is wrong: running it does nothing while it is off.
     - "Use tectonics" turns the stage on and runs it at once. Nothing says that Heights and the 8 stages after it will then be out of date.
   - Fix:
     - Add a status **`off`** to `StageStatus` and the pipeline key (`PipelinePanel.tsx:25`): label **"Off (optional)"**, a hollow dot drawn with a 1.5 px dashed border in `--ink-3`, and the row text in `--ink-3`.
       - Desktop row: "Tectonic plates", second line "Off · optional".
       - Phone dot: dashed grey "2" with no status marker. Its accessible name: "2, Tectonic plates, off, optional".
     - Change the disabled reason for the Plates layer when `enabled` is false to: "Tectonic plates are off. Turn them on in stage 2."
     - Rewrite the off panel (`Controls.tsx:74–93`):
       - Heading: **"Plates are off in this world"**.
       - Text: "Your heights are built straight from the land and sea you drew. With plates, mountains rise where plates push together, trenches and volcanoes form where one dives under another, and lines of volcanic islands appear over hot spots."
       - Then a short box (`.ww-reads`): **"Turning plates on"**, with three items:
         - "Heights and the 8 stages after it will be out of date. Nothing changes until you run them."
         - "Fit to my land keeps your coastlines. Move my land drifts them and can change them a lot."
         - "Undo, or Turn plates off, puts everything back."
       - Two buttons side by side: **"Turn on: fit to my land"** (primary) and **"Turn on: move my land"** (ghost). Each sets `enabled` and `mode`, then runs the stage.
     - Move "Stop using tectonics" out of Advanced (`Controls.tsx:246–261`) to the bottom of the panel, always visible, as a ghost button: **"Turn plates off"**. Put the existing hint under it.

5. **High. The Plates key is clipped, and it tells the author the wrong thing.** [Shot][Code]
   - Where: Plates key (`palettes.ts:424–436`), shown in `desk-02`, `desk-03`, `desk-06`.
   - What the user sees:
     - Seven rows, about 220 px. The last row, "Hotspot", is cut off at the map's bottom edge on desktop.
     - The first two rows show *plate 0's* pink as "Continental crust (light)" and *plate 0's* maroon as "Oceanic crust (dark)". An author reasonably thinks pink means continent everywhere, but each plate has its own colour.
     - "Collision" is listed while the panel says there are none ("32 subduction, 35 rift, 49 sliding", `desk-04`).
     - Hotspot chains (orange dashes) and the white drift arrows have no row.
   - Fix:
     - Replace the two crust rows with a single row: a 28×14 px swatch split diagonally, light half `#d9d4cc`, dark half `#3a3631`. Label: **"Each colour is one plate: light over land crust, dark over ocean crust"**.
     - List only the boundary kinds that are in the frame, each with its length: "Plates crush together · 2,400 km". Compute the length from the `boundary` features (sum of great-circle segment lengths × 6,371 km).
     - Add **"Hotspot chain"** (a 20 px line sample in the chain's dash) and **"Plate's drift (longer is faster)"** (a 20 px arrow sample).
     - Draw line samples as 20×4 px strokes in the same pattern as on the map (see finding 7), not as squares.
     - Lay out the boundary rows in two columns when the key is more than 200 px wide. Cap the key at `max-height: calc(100% - 24px)` of the map box with `overflow-y: auto`, so it never runs past the map. Apply the cap to every layer key (the Satellite key is clipped at "Jungle" in `desk-11`).

### Medium: hard to read or to use

6. **Medium. Place dots and rivers drown the plates.** [Shot]
   - Where: Plates layer with the default overlays (`desk-03` flat, `phone-02`).
   - What the user sees: about 300 coloured place dots, river lines and labels sit on top of plate fills, boundary lines and arrows. On the flat map (`desk-03`), the northern plate is more dots than plate.
   - Fix: on the Plates layer, turn Places and Rivers off by default the first time the layer is opened in a session. Remember the author's choice per layer after that, as the other layers do if they do. When they are on, draw places at 50% opacity and without labels on this layer.

7. **Medium. Boundary kinds can't be told apart by colour, and plate colours clash with the lines.** [Shot][Code]
   - Where: `draw.ts:27–37`, `palettes.ts:174–190` (`plateRgb`) and `194–199` (`BOUNDARY_RGB`).
   - What the user sees:
     - Three kinds are solid lines of the same width. Only "sliding" is dashed, and hotspot chains are dashed too.
     - The plate hues come from the golden angle, so plates land on the line colours: a yellow line on the olive plate (`desk-02`, south), a purple line on the violet plate (`desk-08`), a cyan dashed line on the teal plate (`desk-03`).
     - Two neighbouring plates are both green in `desk-06`.
     - For red–green colour-blind authors, subduction red, hotspot orange and the salmon plates merge.
     - The lines also don't show *which* plate dives, which the author needs to know where volcanoes will be.
   - Fix:
     - **Patterns** (all with the existing dark under-stroke):
       - **Ocean plate dives under (subduction):** solid red line, 2.4 u, with filled triangles 5 u high every 14 u on the side of the plate that stays on top.
       - **Plates crush together (collision):** solid violet line, 3.4 u, with short perpendicular ticks (4 u) every 10 u on both sides.
       - **Plates pull apart (rift):** two parallel yellow lines 1.2 u wide, 3 u apart.
       - **Plates slide past (sliding):** cyan line, dash `[6u, 4u]`.
       - **Hotspot chain:** orange dotted line, dash `[0.1u, 4u]` with `lineCap: round` and width 2.4 u, so it draws as dots, never as dashes.
     - **Plate fills:** use a fixed set of 12 muted fills that avoid the four line hues. Assign them by greedy graph colouring on plate adjacency, so neighbours never share a colour.
       - Land crust: `#c9b79c #a9c3a0 #b5b0cf #d1a9a0 #9fbcc4 #cdbf8e #b7a5b8 #a7b59a #c4a68b #9fb1c9 #c3c0a6 #b2a39a`.
       - Ocean crust: the same hues at 30% lightness.
     - Everywhere the plate colour appears (map, key, brush swatch in `BrushUi.tsx:234`, plate list, see finding 13), read it from one function so they always agree.

8. **Medium. There are too many short boundary pieces, and "116 stretches" means nothing to an author.** [Shot][Code]
   - Where: map lines (`desk-02` around the pink continent's south coast: red, yellow and cyan alternate within a few hundred km). Panel line from `model.ts:185–189`.
   - What the user sees:
     - Along one pair of plates the kind changes several times, and the line hugs every bend of the coast.
     - The panel counts "stretches", an artefact of how lines are chained.
   - Fix:
     - **Engine** (`classify.ts`): after classifying, merge runs between the same two plates. A run shorter than 600 km takes the kind of the longer neighbouring run. Then simplify each line with Douglas–Peucker at 0.6 cell widths.
     - **Panel:** replace the first line with lengths and plain words:
       "10 plates. Where they meet: 9,800 km pull apart, 7,100 km dive under, 0 km crush together, 6,300 km slide past."
     - Drop the word "stretches".

9. **Medium. On the phone, the time slider is far from the map, so the author can't watch and scrub at once.** [Shot][Code]
   - Where: `phone-06`, `phone-08`; `WizardPage.tsx:1486–1501` (the bar renders after the pipeline dots and stage card).
   - What the user sees: the map, then the step dots, "What the dots mean", "Planet card", three tool buttons and the stage card, then the Time bar. When the bar is on screen, only the bottom 290 px of the map is visible.
   - Fix:
     - On phone, render `TectonicsBar` directly under the map card, before the step dots, the way a map-bound control should sit.
     - Make it 48 px high, with the play button 44×44 px.
     - Show the "Start" and "Today" tick labels at the track's two ends, not under it (they are mis-spaced in `phone-06`: "Present" stops at 60% of the track).
     - Put the current moment in the map tag only. Drop the duplicate readout at the right of the bar on phone.

10. **Medium. The time bar looks like the season bar, and the map changes height between modes.** [Shot][Code]
    - Where: `TimeBar.tsx` (uses the `ww-months` classes), `WizardPage.tsx:1502` (`view === "plates" ? null`). Compare `desk-02` (no bar, taller map) with `desk-06` (bar, shorter map).
    - What the user sees:
      - The same play button and track as "Season", labelled only "Time".
      - The Season keys step it (good, but not said anywhere).
      - In Fit to my land there is no bar at all, so the map jumps 60 px when the mode changes, and the author does not learn that history is a Move-my-land thing.
    - Fix:
      - Label the bar **"Geological time"**.
      - Give the track 11 tick marks (one per snapshot), with labels at the ends: "200 million years ago" and "Today".
      - Give the filled part of the track `--ink-3` instead of the accent rust, so it doesn't read as the season control.
      - Add `title="Step with , and . (the season keys)"` to the slider. Use the actual key names from `useShortcut("world.prevMonth")`.
      - In Fit to my land, keep the bar's space and show a single line of text in it (`--ink-3`, 14 px): **"No history: the plates are fitted to your land as it is today. Choose Move my land to watch it drift."** Make "Move my land" a link-button that switches the mode.

11. **Medium. Wording: jargon on the map, in the key and in the panel.** [Shot][Code]
    - Where: key (`palettes.ts:429–435`), map tag and time readout (`model.ts:76–81`, `WizardPage.tsx:1334`), panel (`Controls.tsx`), "What the plates made" (`model.ts:179–204`).
    - Replace:

| Now | Replace with |
|---|---|
| Subduction zone | Ocean plate dives under (trench and volcanoes) |
| Collision | Plates crush together (high mountains) |
| Rift or spreading ridge | Plates pull apart (rift valley, or a ridge under the sea) |
| Sliding (transform) | Plates slide past each other (earthquakes) |
| Hotspot | Hot spot (a fixed plume of heat deep below) |
| Start, 200 Myr ago / 100 Myr ago | Start, 200 million years ago / 100 million years ago |
| Present (tag, ticks, readout) | Today |
| Inferred: fitted to your land, nothing moved | Fitted to your land: nothing moved |
| How the plates are made | What happens to the land you drew |
| Hint "Inferred: the land and sea you made is today's. The plates and their boundaries are proposed to fit it, and nothing is moved. They are marked “inferred” on the map." | "Your land and sea stay exactly as drawn. Plates are fitted under them to explain where mountains and trenches go." |
| Hint "Forward: the land and sea you made is where the history starts. …" | "Your land and sea are the start. The plates carry them for the time below, and the world is built from where they end up. Coastlines can change a lot." |
| Plumes under the plates. Each leaves a chain of volcanic islands behind the plate's drift. | Hot spots deep under the crust punch up volcanoes. As a plate drifts over one, it leaves a line of volcanic islands, oldest farthest away. |
| The way the plate's heart moves, as a compass bearing. | Which way this plate drifts, measured at its middle. |
| 10 ancient basins, where coal and oil may lie. | 10 old low basins where coal and oil may have formed. |

    - Also remove the duplicate "It is optional: a world without it is built from the land and sea as they are." from `PLATES_ABOUT` (`Controls.tsx:39–40`). The subtitle right above it already says so (`desk-02`, `phone-04`).

12. **Medium. Volcanoes are invisible on the map and unnamed in the list.** [Shot][Code]
    - Where: Landmarks / Satellite with Places on (`desk-11`, `phone-11`); `stages/landmarks.ts:233–260`.
    - What the user sees:
      - Volcano pins use the same small coloured circle as springs, lakes and the rest, so the 4 volcanoes can't be found among about 300 dots.
      - The list shows "Unnamed · 4,936 m" and "Unnamed · 6,777 m", and nothing says why a volcano is there.
    - Fix:
      - Draw volcano pins as a filled triangle 11 px wide and 10 px high, fill `#d2452b`, 1.5 px `#11161e` outline, with a 3 px white dot at the apex. Draw them above the other landmark pins. Add "▲ Volcano" to the Places key.
      - Give volcanoes names from the same namer as other landmarks ("Mount …" / the culture's word). Until a name exists, show **"Volcano · 6,777 m · over a hot spot"** or **"· where a plate dives under"**, from `props.origin`.
      - Clicking a volcano row flies to it, as other rows do.

13. **Medium. The plate list can't be matched to the map.** [Shot][Code]
    - Where: "Each plate" (`desk-05`; `Controls.tsx:220–239`, `PlateRow` at 268–375).
    - What the user sees:
      - "Plate 1 … 8.4 cm a year, S" with no colour. Ten rows named Plate 1 to Plate 10.
      - The author has to guess which coloured area is plate 1.
      - Changing direction or speed doesn't move the arrow until the stage is run again (`Controls.tsx:280`, "the map shows it after a run"). The stage goes out of date with no feedback on the map.
    - Fix:
      - Add a 14×14 px swatch (land-crust colour of the plate, 1 px `#00000033` border, 3 px radius) before the name in the summary row.
      - Name rows by what is on them: "Plate 1, under Tovik and Hudal" (the two biggest places on its land), or "Plate 4, ocean" when it carries no land.
      - While a row is open or hovered, draw that plate's outline on the map 2 px brighter (white 0.8) and dim the other plates' fills by 40%.
      - Clicking a plate on the map with Move on opens its row and scrolls it into view.
      - On releasing a direction or speed slider, re-run the stage at once, as the "Draw a plate" brush already does (it takes a fraction of a second at preview size). The arrow then turns as the author drags.

14. **Medium. "Draw a plate" is hidden, and in Move my land it paints on a different moment from the one shown.** [Code][Inferred]
    - Where: `Controls.tsx:241–245` (the only mention, under Advanced); `brushModel.ts:65` (paints `plates.start`).
    - What the user sees: nothing on the panel says plates can be drawn. In forward mode the map shows **Today** by default, but strokes go on the **start** map, so a stroke lands on a plate other than the one under the cursor.
    - Fix:
      - Put a visible line under "Each plate": "**Reshape a plate:** pick Brush above the map (B), choose Draw a plate and the plate, and paint." Make "Brush" a button that turns the brush on.
      - In forward mode, when the brush turns on, move the time slider to step 0. Set the map tag to **"Start: you are drawing the plates as they begin"**. Disable Play while the brush is on.

15. **Medium. The drift arrows are too small to read.** [Shot][Code]
    - Where: `draw.ts:38–55`. Arrow length is `0.05 × (0.35 + speed/6)` of the sphere radius, about 12–20 px in `desk-02`.
    - Fix: give the arrow a minimum shaft of 28 px and a maximum of 60 px (screen space, after projection), with a head of 9 px. Show the speed next to arrows of plates over 5% of the planet, in 11 px white with a dark halo: "8 cm/yr".

### Low: polish

16. **Low. The Sea level slider shows on the Plates layer.** [Shot] (`desk-02`; the "Sea 0 m" chip in `phone-02`). The plates don't depend on sea level. Hide the slider and the chip on the Plates layer.

17. **Low. The "Inferred" tag nearly collides with the sea chip on the phone.** [Shot] (`phone-02`). With the chip gone (finding 16) this resolves. Otherwise cap the tag at `max-width: calc(100% - 140px)` with ellipsis.

18. **Low. The stage title appears twice on the phone.** [Shot] (`phone-04`, `phone-06`): the card "2. Tectonic plates · Generated", then the heading "2. Tectonic plates". Drop the heading on phone. The card already names the stage.

19. **Low. "Run Tectonic plates" is grey while "Run what's out of date (9)" is the primary button.** [Shot] (`desk-02`). That is correct once the plates have run. While the stage itself is selected and out of date, make "Run Tectonic plates" the primary button, as with every other stage (`desk-09` "Run Heights").

20. **Low. The direction slider is a 0–359 line for a circular value.** [Shot] (`desk-05`). Add eight compass buttons (N, NE … NW, 32×32 px, in a row above the slider) that set the direction to 0, 45 … 315. Keep the slider for fine values.

21. **Low. "Put it back" is a disabled ghost button that looks broken.** [Shot] (`desk-05`). Hide it until the plate has a change, then show it as "Undo my changes to Plate 1".

22. **Low. Keyboard and screen reader.** [Code]
    - The map lines are canvas-only. Give the map's `aria-describedby` the first line of "What the plates made", so a screen reader gets the summary.
    - Announce the time step in a polite live region when it changes by keyboard: reuse the tag's text with `aria-live="polite"` on `.ww-tag-plates`.
    - The plate rows (`details`/`summary`) and the time slider (`aria-valuetext`, `TimeBar.tsx:41`) are fine. Make sure the Play button pauses on Escape, like the season Play.

23. **Low. The Plates layer's key number is out of order in the menu.** [Code] It sits third in "Ground" but its key is Shift+4 (design note), after every other layer. Add a 12 px `--ink-3` "Shift+4" at the right of its menu row, so it can be found.

---

### Order to fix

Findings 1–3 decide whether forward mode can be shown to authors at all. Until 1 and 2 are fixed,
make "Fit to my land" the only mode that "Turn on" offers, and label "Move my land" "(experimental)".
Then fix 4 and 5 (discovery and the key), then 6–8 (a readable map). The rest can go in one pass.
