# Stage 36 follow-up: open and edit another star's solar system (FW-3)

Part of the World Wizard (see `stage-36-world-wizard.md`, "Space and cosmology").

## Problem

A neighbouring star got a system made on demand, but it could only be read as a short list on the
star's card. It could not be opened and edited like the home system, although it is already stored as
a full system record (made the same way as the home system, under `space.systems[<star id>]`).
Editing it puts no surface stage out of date: the surface stages do not read that part of the saved
world.

## Design

- The star's card in the Neighbourhood has "Open its system" (or "Make its system and open it" when it
  has none), above its planet list.
- That opens the System screen on that star (`?level=system&star=<id>`), titled "Solar system of
  <star name>". A strip says this is another star's system, that nothing there changes the home world
  or its checks, and that moons, rings and belts are shown but cannot be changed yet (said once).
- Changeable: the star and its planets, placing and removing planets, the time strip. (Review: no locks on this screen. Nothing can make an existing system of another star again, so a lock would do nothing.)
  Removing a planet that has moons or rings asks first. Moons, rings, belts and comets are shown
  (read only). The planet card, the sky and the calendar stay for the home world: their stages show
  "Home world only". The checks badge is left off the screen.
- Undo is the world's one list. Steps are named for the star and the planet: "Nadaae: planet d
  distance". The Undo button's tooltip names the step.
- The way back is the breadcrumb: "Space" returns to the Neighbourhood with the star still picked
  (`?level=space&stage=stars&star=<id>`). On a phone it is one "Space" button. (No moon-as-world
  navigation exists yet; the existing breadcrumbs and phone back buttons are followed.)
- A star whose system is gone (removed, or its making undone) says "This star has no system now",
  with "Make its system" and a way back.

## Decisions, as approved

1. One star: the system's star is the one source for a star's mass and age. The map reads them from
   the system; changing the mass on the map changes the system's star. Saved worlds are migrated once.
2. Back goes to the Neighbourhood with the star picked.
3. First release changes the star and the planets. Moons and belts are shown, not changed. The planet
   card, sky and calendar stay for the home world only.
4. The checks do not cover other stars yet, and their badge is left off that screen.

## What was built

- Model: `editStarSystem` (changes only that system: no planet card, no tides, no myth switch),
  `starStepLabel`, `patchNeighbour`/`forgetSystem`/`neighbourhoodOf` use the system's star as the
  source, `unifyStarSystems` (a `unified` flag on the space record; the map's copy was the newer one
  and moves into the system once), the stage stamps include the system stars, `orbitRangeAU(..., home)`
  and `removePlanet(..., anyPlanet)`.
- Screen: `SystemScreen` takes `starId`; `OtherBodies.tsx` (read-only moons and belts); the "no
  system" state; `session.state.undoLabel`.
- Home-world guards (about 15): the planet card write and tide write of `editSystem`; the `hostId`
  planet shown as "this world" and ringed in the orbit view; the key "This world"; the world's name
  used for the host planet; the title; the breadcrumb; the stale-surface banner; the checks badge;
  Generate system (it would drop moons and rewrite the star); the clock, sky view and calendar; the
  planet card stage and its simple-mode sliders; the surface light range on the host's distance; the
  rocky-or-ocean limit on the host's type; "Make this the world"; the host that cannot be removed;
  the myth-mode switch (it is the whole world's); the planet-card text in the temperature note; the
  stage lock checkboxes that say "Generate system"; belt-edge and moon dragging.
- Tests: model (guards, migration, undo naming), a session test (no surface stage goes out of date,
  card unchanged), render tests, and `apps/web/e2e/wizard-space-systems.spec.ts`.
- Size: about 4 KB a system (7 planets, 9 moons on average). 27 systems (every star within 20 light-years)
  make a saved world of 0.11 MB; the limit is 3 MB. A fully made 60 light-year neighbourhood
  (about 700 stars) would be near the limit.

## Later

Changing moons, rings, belts and comets there; the planet card, sky and calendar for other stars'
planets; surfaces on them; checks for other stars; "Generate system" for another star, and with it the locks.
