# Stage 36 follow-up: a moon as a world of its own (FW-11)

Part of the World Wizard (see `stage-36-world-wizard.md`, "Solar system level"). Approved by the
owner ("Make the suggested stuff and implement"), all four decisions as recommended.

## Problem

A moon was only a body in orbit: a size, a distance, a period. It could not be opened and shaped
the way the home planet's surface can.

## Design

- A round moon's editor (System, Moons) has a block "Its surface" with the button "Open as a world".
  It opens the normal Surface level for the moon (`?moon=<id>`): its own globe and flat map,
  cratered ground, heights, heat and cold, landmarks.
- The moon stays a moon of its planet, in the same solar system and the same saved world.
- A read-only **Moon card** shows what the surface is built from, read from the solar system every
  time and never stored: size, gravity, air (none), day, year, starlight, the planet's width in
  its sky (said in words; the drawn sky view is not part of this round), heat from the planet's pull.
  Size, distance and orbit are changed in the System; the surface follows.
- The breadcrumb's name is a switcher between the planet and its moons. On a phone the "System"
  button stays and the switcher sits on the second header row.
- A moon too small to be round says so in its editor and cannot be opened (round from 300 km
  radius for rock and volcanic, 200 km for ice). Its work comes back if it is made bigger again.
- First round, airless moons only. Four stages run: **Ground**, **Heights**, **Heat and cold**,
  **Landmarks**. The other seven are listed dashed, "Not for this world", each with a plain reason
  (for example "With no air there is no rain, so no rivers or seas."). Regions, sites, travel,
  story, checks, Make maps, brushes, import, the sea-level handle and myth mode are hidden on a moon.
- Map layers on a moon: Satellite, Ground (highlands and plains), Height, Heat and cold. No sea,
  snow or plants are ever drawn.

## Decisions

1. **Where it lives.** A moon's surface is stored inside its planet's saved world
   (`moonWorlds[<moon id>]`), so it shares undo, save and the 3 MB limit. Undo steps are named for
   the moon ("Selene: Craters").
2. **Which moons.** Any round moon of any planet of the **home system** can be opened. Another
   star's planets are left for later: FW-3 limits the home world's stages to the home system, and a
   moon of another star's planet would need its own planet record on the surface level, which this
   round does not add. The System editor offers "Open as a world" only for the home system.
3. **Air.** Airless only.
4. **Cratering.** In this round: a seeded list of craters (power-law sizes, resolution independent),
   drawn as bowls, rims and central peaks. The amount is Few, Normal or Many.

## How it is built

- `WorldInputs.moonWorlds` holds only what the author did on a moon's surface (settings of the four
  stages, edits, locks, places, a seed offset). `WorldInputs.body` is a working-view marker and is
  never saved.
- A **working view** (`wizard/moon/surface.ts`, `moonViewOf`) is an ordinary `WorldInputs` whose
  planet card, seed and stage settings are the moon's. Every edit made on the view is carried back
  into the planet's record by `foldMoonView`, which writes `moonWorlds[<id>]` and nothing else, so
  editing a moon never changes the planet's surface (tested).
- A moon runs its own pipeline (`stages/moon.ts`): the four stages above, plus seven stubs with
  `unavailable` reasons. A worker named `moon` builds it (`engine/worker.ts`).
- The session (`pages/wizard/session.ts`) has one engine and one slice per body visited. `setBody`
  switches; the undo history and the save are the planet's. The saved record keeps what each moon
  had built (`wizard.moons`). Opening a moon marks it "keep when moons are made again".
- Airless drawing is `render/airless.ts`.

## Readers of a saved world

The server stores `inputs` opaquely (whole-document replace with a revision check), so it keeps the
new fields untouched. In the page: save and reopen (taught), undo and redo (shared), the size guard
(see below), the audit (switched off on a moon, unchanged on the planet), Make maps, export,
markers and regions (planet only), the System screen (reads the planet's record only).

## Size

A world with two moon surfaces saved at 4,070 bytes in total (the two moon surfaces 796 bytes):
the surface itself is rebuilt from the seed, and only the author's work is kept. The session refuses
to save a record over 3 MB and says so in words, instead of letting the server refuse.

## Later

Air and water on a moon, regions, sites and maps on a moon, the planet drawn in the moon's sky, free
spin, checks for moons, and moons of other stars' planets.
