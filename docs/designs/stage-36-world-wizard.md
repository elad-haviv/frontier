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

- **Stages**: 1 Land and sea, 3 Heights, 4 Climate (monthly temperature, rainfall, wind), 5 Water
  (rivers, lakes), 7 Biomes (Whittaker or Köppen), 9 Landmarks, 11 Civilisations (settlement sites
  only). Stages 2, 6, 8 and 10 are listed as coming later.
- **Pipeline panel** with the five statuses (empty, generated, edited by hand, out of date, locked),
  Run, Re-run what's downstream, Run everything, and a lock per stage.
- **Three ways per stage**: generate (presets, Random, an Advanced noise stack), draw (brushes for
  land and sea, heights and biomes, kept as an override layer that survives re-runs, with locked
  areas), and upload (a land mask or height map, with an audit of what it implies).
- **Before and after** with Confirm or Cancel whenever results that already exist are made again.
- **Map**: globe or flat; layers Satellite, Land and sea, Heights, Temperature, Rainfall, Wind, Water,
  Biomes with legends; month control; a sea-level handle; overlays for rivers, wind arrows, grid and
  places.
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
- **Make maps…**: a globe map with the satellite picture, terrain, biome zones, rivers, lakes and
  markers linked to entries, arriving as unsaved changes; plus PNG and GeoJSON files.
- One undo history per world; a coarse preview in about a second and full resolution in the
  background.

## Not built yet (the spec's later steps)

- The levels above and below the surface: space, region and site. The breadcrumb shows space as
  not built. In the solar system: the formation disc, moons and rings, small bodies (belts, comets),
  the celestial clock and sky view, a third star, orbital inclination, atmosphere and magnetic
  field on the card, and one world record per planet (one record holds one surface for now).
- Stages 2 Tectonic plates, 6 Erosion, 8 Resources, 10 Life, and the rest of 11 (cultures, borders,
  routes, history).
- The timeline with its three eras, events, the world-wide version selector and "split here".
- Anomalies, the story-constraint layer, travel times.
- Advanced import and audit (fixing what the audit finds), SVG export.

## Differences from the spec

- Frontier's own look (paper and ink) and English, not the spec's dark-blue Hebrew mockups.
- A tidally locked world is now an explicit flag written by the solar system (estimate or set by
  hand); worlds saved before it still fall back to the old sign, a day of 50000 hours or more.
- Cancelling a run takes effect between stages, not inside one.
- Making maps twice makes a second map; it does not update the first.

## Where the code is

`apps/web/src/wizard/` (core, stages, render, engine, features, export; see its README),
`apps/web/src/pages/wizard/` (the screen), `apps/server/src/worlds/` and `routes/worlds.ts` (storage),
`apps/server/src/ai/placeEntry.ts` (AI drafts).
