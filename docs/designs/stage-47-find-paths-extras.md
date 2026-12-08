# Stage 47: Find paths extras: a kept note, the road's ink, globes and this world's speeds

- **For:** Elad Haviv. **Status:** approved 2026-12-08 with the recommended decisions; built.
- **Board card:** F-28 "Find paths: notes on a made path, snap to a road's ink, globes, per-world
  speeds". The four things stage 20 left out ("Not built, from the proposal itself").
- **Mockup:** stage-47-find-paths-extras.html (tabs at the top; try Today / Stage 47 on the road,
  Move a corner on the note, Globe / Flat on the globe, and the hours or day's name in Travel).
- **Today:** stage-47-shots/today-route.png, today-made.png.

## What's wrong today

1. **The note is lost.** Make path says "Fastest way by cart: about 16 days at 8 hours a day
   (1 bridge)…" once over the map, then it's gone (today-made.png): nothing on the path says how
   long the trip takes or how it was found.
2. **Routes run beside the road.** A route along a painted road is found on the coarse grid, so it
   lies a few pixels off the road's dashes (today-route.png, the stretch down x = 260).
3. **Globes are off:** "Find paths works on flat maps for now".
4. **The speeds are Frontier's**, fixed at 4 km/h on foot, 8 hours a day, "days". A world with
   kelpies, 10-hour marches or "turns" can't say so.

## The design

**1. On the road's ink** (no new controls). After a route is found, each run of its points that lies
on a painted road (as the search already knows, "uses 82 km of the painted road") is moved to the
middle of the road's ink, read across the line on the full-size picture (the strip reader trace
already uses). Points are moved at most 8 px, and only where ink of the road's colour is found;
elsewhere they stay. The status adds "laid on its ink". Lengths and times are measured on the moved
line. Only with *Follow drawn lines* on.

**2. A note kept on the path.** Make path stores a short record on the new path (`found`): the
kind, the way and the variant, the ends' names, length, hours, bridges/fords/ship, km on painted
roads, whether the terrain was a guess, and the date. The Edit feature tab shows it under
**Found with Find paths**, as a sentence, with:
- **Find again**: opens Find paths with the same ends, stops, way and variant (with today's speeds).
- **Remove note**.
- Once the path's corners are changed by hand, a **changed since** mark: "the time may be off".

Rivers keep "River of 184 km, falling about 300 m"; traced lines keep "Traced from the picture's
own line". Add to "‹path›" and Group keep the note of the path made. On a phone it's in the path's
bottom sheet.

**3. Globes.** River, Route and Trace on a globe, in both the Globe and the Flat view. The picture is
analysed as the plate it is stored as (as Find areas does); steps east–west are cos φ as long, the
search heuristic is the great-circle distance, the two edges of a picture that goes all the way
round are neighbours, and the rows at the poles meet. Lengths come from the sphere, as Measure's.
A path crossing the 180th meridian is stored as globe paths are today. The terrain is the guess
from the picture (globes have no height maps yet; that would be its own card), and the tool says so.

*As built:* the rows at the poles do not meet: a route goes round near a pole, not over it, and
a line drawn on the map that crosses the edge of a picture that goes round is only partly seen by
the terrain there. Both are rare on a world map and are left for later.

**4. Settings › Travel** (a new project section after Types and dates, stored in
`.frontier/travel.json`, saved with the unsaved changes like types): hours travelled in a day, what
a day is called (and its plural), and the four ways' speeds over open land, forest, marsh, road,
ford and sea, with their steepest grade and what each is called ("on a kelpie"). Changed values are
marked; **Back to Frontier's speeds** resets. Find paths uses these everywhere: the tooltip on each
way shows them with "Change in Settings › Travel", the status and notes read "about 16 days by cart
at 8 hours a day" in the world's words. Biome factors still apply on top. A made path's note keeps
the time it was made with; Find again uses the new speeds. On a phone each way is a card, one open
at a time.

**Keyboard and access.** No new keys. Find again and Remove note are buttons in the tab order; the
Travel table is inputs with labels ("Horse, forest, km an hour"). Find paths' status stays a live
region.

**Empty and edge states.** No scale: no time, as today, and the note says so. Travel with nothing
changed has no file in the vault. A globe with no picture: "Find paths needs a map image". A
schematic map: Trace only, as today. Viewing mode: no tool; readers see the note's one line
(decision 1).

## Decisions to make

1. **Who sees the kept note?** *Recommended: editors see it all; readers see one line* in the place
   panel, "About 16 days by cart, Harbor to Ostmere" (mockup 2b). The alternative is editors only.
2. **Globes: which kinds?** *Recommended: all three* (River on the guessed terrain, as flat maps
   without a height map do today). The alternative is Route and Trace only until globes get height
   maps.
3. **Where the speeds live.** *Recommended: one set per project, in Settings › Travel.* The
   alternative is per map (in Find paths' Options), which allows a different continent to differ,
   but most worlds have one set and it would be a second place to look.
4. **New ways of travelling?** *Recommended: not now*: the four ways can be renamed and re-timed
   (a horse becomes a kelpie), but no fifth way (a flying mount ignoring ground) in this stage; that
   needs its own rules for water and slopes.
