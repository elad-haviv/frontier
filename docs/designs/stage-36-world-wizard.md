# Stage 36: the World Wizard

The owner's design is `stage-36-world-wizard-spec-v2.html` (Hebrew, seven mockups). This note records
what has been built from it so far and what has not. The spec is the approved design; where the build
differs from it, that is listed under "Differences".

## What it is

A place to build a planet through a **pipeline of stages**, not a linear wizard. Each stage reads the
ones before it; changing something marks what depends on it out of date, and nothing is run again
until the author says so. The result becomes ordinary Frontier maps and entries.

Reached from New project → Start with → The World Wizard, from Maps → New world…, and from the Worlds
card on Home. A project can hold several worlds (`/worlds`); each is saved on the server as its inputs
only (parameters, seed, edits, locks, names), and everything else is recomputed.

## Built (the spec's surface-level MVP)

- **Stages**: 1 Land and sea, 3 Heights, 4 Climate (monthly temperature, rainfall, wind, snow and
  ice), 5 Water (rivers, lakes), 6 Erosion, 7 Biomes (Whittaker or Köppen), 8 Resources,
  9 Landmarks, 11 Civilisations (settlement sites only): nine built. Stages 2 Tectonic plates and
  10 Life are listed as coming later.
- **Seasons and ice (stage 4)**: twelve months. The hemispheres are opposite; tilt and an eccentric
  orbit (perihelion in early January) set the swing; rain belts and winds follow the sun; monsoons
  reverse the wind between land and sea through the year; a tidally locked world has no seasons.
  Snow cover per month on land, sea ice per month, and permanent land ice (ice sheets and
  glaciers, with a thickness in metres) from the warmest month and the snowfall. An **ice age**
  setting (0 to 1) makes the world up to 6 °C colder so the sheets grow; it never moves the sea by
  itself: the controls say how much sea the ice holds back, how far an ice age would lower it
  (about 120 m at full strength), and offer a button that sets the sea level on the planet card
  (one undoable step). Equatorial sea rainfall, which was far too high, is now in a believable
  range (global mean about 970 mm, land 740, sea 1,070; wettest land 3,600, wettest sea 3,200),
  with tests that guard the global mean, the land and sea means and both extremes.
- **Erosion (stage 6)**: stream-power incision along the rivers the water stage already routed
  (the square root of the discharge times the slope, solved implicitly so a long run cannot
  overshoot), deposition on gentle ground, in hollows and as a shelf of delta under the sea at
  river mouths (never new land), and crumbling of over-steep slopes. Outputs: eroded heights
  (`erosion.height`) and the rock removed and silt laid down (`erosion.removed`, `erosion.deposited`).
  Settings: strength, how long, deposition, crumbling slopes. Biomes, resources, landmarks and
  civilisations read the eroded heights once erosion has run and the first heights before; running
  erosion later makes them out of date, and water is not run again (the rivers keep to the valleys
  erosion deepens). About 0.15 s at full size, fewer sweeps at the preview.
- **Resources (stage 8)**: ten maps (metal ores, coal, oil and gas, salt, building stone, fertile
  soil, timber, fish, fresh water, game) from the ground, climate, rivers and (when it has run)
  erosion, and point features for the notable deposits (ore deposits, coal fields, oil fields, salt
  flats, quarries, fishing grounds) with stable ids. The biosphere limits what exists (no coal or
  soil without land plants, no oil without life); myth mode lifts the limit. Abundance: scarce,
  normal, rich. Settlement sites read the soil, fresh water and nearby deposits and say so in
  their reasons.
- **Landmarks (stage 9)**, in addition to the earlier kinds: glaciers, canyons, badlands,
  floodplains and oases (from the ice, the erosion and the water), and in myth mode natural wonders
  (the world's highest summit, deepest canyon, greatest falls and ice cap).
- **Pipeline panel** with the five statuses (empty, generated, edited by hand, out of date, locked),
  Run, Run what's out of date, Run everything, and a lock per stage. Running a stage whose upstream is out of date offers the chain ("Run Climate → Erosion (3)") as one before/after, with "Run Erosion only" as the second choice. Picking a stage shows the layer it made.
- **Three ways per stage**: generate (presets, Random, an Advanced noise stack), draw (brushes for
  land and sea, heights and biomes, kept as an override layer that survives re-runs, with locked
  areas), and upload (a land mask or height map, with an audit of what it implies).
- **Before and after** with Confirm or Cancel whenever results that already exist are made again.
- **Map**: globe or flat; layers Satellite, Land and sea, Heights, Temperature, Rainfall, Wind, Water,
  Biomes, Ice (per month), Erosion (rock removed and silt laid down) and Resources (with a chooser
  for which one) with legends; month control (the satellite picture and the Ice layer follow it);
  a sea-level handle; overlays for rivers, wind arrows, grid and places. The layers are in three groups (Ground, Air and water, Life and use), or one "Layer: …" list where the map is narrow; keys 1 to 9 and 0, and Shift+1 for Resources.
- **Layout**: three columns from 70rem wide (a 1440 laptop with the library closed); at a middle width (a laptop with the library
  open) the pipeline stays on the left and the stage's controls sit under the map in a panel that
  folds away; the toolbar is at most two rows (the layers scroll sideways in one row when the map
  is narrow).
- **Quick start**: a kind of world and a gallery of eight seeds drawn by the real stages.
- **Planet card**: radius, gravity, tilt, day, spin, stellar flux, eccentricity, year length and
  tidal locking come from the solar system and are shown on the card with an "Edit in System"
  link; greenhouse offset, biosphere and myth mode are edited on the card itself.
- **Solar-system level** (`?level=system`, from the breadcrumb): stages 1 The star, 3 Planets and
  4 Planet card, with the five statuses and a lock per stage; 2, 5, 6 and 7 listed as coming later.
  Star from mass on a log slider with named points (red dwarf to blue giant) and everything derived
  (type, colour, luminosity, radius, lifetime, age, habitable zone, frost line, a small H-R
  diagram); advanced age, metals, activity, colour; an optional second star (planets circle both
  when close, the main star when far, with stability limits). Planets with distance, shape of the
  orbit, mass, radius, type, colour, tilt, day, spin and tidal locking (automatic estimate, or set
  by hand), a readout of what each gets (light, year, temperature, habitable zone, Hill sphere), and
  warnings for unstable orbits. Orbit view: true ellipses, habitable-zone band, frost line, play and
  pause, readable or to-scale distances, drag a planet to change its distance, place a planet by
  clicking. Simple mode, Generate system (from the seed), add and remove planets, and a choice of
  which rocky or ocean planet this world is. Changing the system marks the surface stages that read
  it out of date ("The star changed", "The orbit changed"); nothing re-runs by itself.
- **Places**: every feature can be named (by hand or by the name generator), noted, locked, hidden,
  and linked to an entry (none, a skeleton entry, or an AI draft). Authors can add their own.
- **Make maps…**: a globe map with the satellite picture, terrain (the eroded heights when erosion
  has run), biome zones (ice caps are the ice biome), rivers, lakes and markers linked to entries
  (resource deposits on a layer of their own), arriving as unsaved changes; plus PNG and GeoJSON
  files.
- One undo history per world; a coarse preview in about a second and full resolution in the
  background.

## Not built yet (the spec's later steps)

- The levels above and below the surface: space, region and site. The breadcrumb shows space as
  not built. In the solar system: the formation disc, moons and rings, small bodies (belts, comets),
  the celestial clock and sky view, a third star, orbital inclination, atmosphere and magnetic
  field on the card, and one world record per planet (one record holds one surface for now).
- Stages 2 Tectonic plates and 10 Life, and the rest of 11 (cultures, borders, routes, history).
  Without plates: volcanoes, mountain passes and ranges by age are not derived, and metals follow
  the ranges and the crust rather than plate boundaries.
- Of the surface stages: the ice-albedo and sea-level feedback loops (an ice age is an explicit
  setting instead; the cold extra over the poles stands in for the albedo), ocean currents, storms
  and hurricanes, fantasy precipitation, glacial erosion (U-shaped valleys, fjords), wind erosion
  (sand seas, dunes), erosion snapshots over time, fantasy resources and anomalies as sources,
  caves from rock types, and a "glacial maximum" picture for land bridges.
- The timeline with its three eras, events, the world-wide version selector and "split here".
- Anomalies, the story-constraint layer, travel times.
- Advanced import and audit (fixing what the audit finds), SVG export.

## Differences from the spec

- Frontier's own look (paper and ink) and English, not the spec's dark-blue Hebrew mockups.
- A tidally locked world is now an explicit flag written by the solar system (estimate or set by
  hand); worlds saved before it still fall back to the old sign, a day of 50000 hours or more.
- Erosion keeps the rivers the water stage drew (the spec loops erosion and water a fixed number of
  times); the ice age is a setting and a button, not a loop.
- Cancelling a run takes effect between stages, not inside one.
- Making maps twice makes a second map; it does not update the first.

## Where the code is

`apps/web/src/wizard/` (core, stages, render, engine, features, export; see its README),
`apps/web/src/pages/wizard/` (the screen), `apps/server/src/worlds/` and `routes/worlds.ts` (storage),
`apps/server/src/ai/placeEntry.ts` (AI drafts).
