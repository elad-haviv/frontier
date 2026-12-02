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
  9 Landmarks, 10 Life, 11 Civilisations: all eleven are built; stage 2 Tectonic plates is optional
  and off until the author turns it on (see "Tectonics").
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
  erosion deepens). About 0.15 s at full size, fewer sweeps at the preview. At default settings the
  deepest cut is a few hundred metres and the most silt a few hundred, at both sizes (a test guards
  seed 982908, which once read 2,795 m and 1,406 m: the crumbling of steep slopes was working on
  cells 100 km wide, and has a small rate and a cap of 250 m a cell a run now, and the river's
  cutting is two thirds of what it was).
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
- **Life (stage 10)**: from the biomes, the climate, the water, the heights (eroded when erosion
  has run), the planet card's biosphere and gravity. Four maps of the whole world, each 0 to 1:
  plant and algae cover (`life.vegetation`, by the Miami productivity model times what each biome
  can carry, algae in the sea by depth and cold), and the three the people of stage 11 read:
  `life.habitability` (water, a mild year, food, level and low ground), `life.crops` (a long
  enough warm season, rain or a river, soil and silt, level ground, not too high) and
  `life.pasture` (grass or low plants, a warm enough season, some rain). Species: a table of 40
  kinds of creature (grasses, trees, kelp, grazers, stalkers, reef hunters...) from which the
  wizard picks the ones the world has room for, makes several species of each with ranges of their
  own (a species spreads from where it began, through ground it can live on, so two continents with
  one climate hold different species), and places them in a food chain: plants where plants grow,
  grazers where there is something to graze, predators only where there are grazers, on land and in
  the sea. Each species is a point feature (`flora`, `grazer` or `predator`) with an id of its own
  from the seed and its kind, so it can be named (the name generator adds what it is: "Selva grass"),
  noted, locked, hidden and linked to an entry in Places, and has a range layer
  (`life.range.<id>`). A species says its build: gravity makes animals and trees shorter and stouter
  (lengths as g^-0.33 and g^-0.5, a quarter of that in the sea) and lighter pull the reverse; what it
  eats (from the ranges that lie under its own); whether people could keep it; its range area.
  Settings: how rich the life is (sparse, normal, lush: cover, farmland and how far a species
  spreads), how many species (0 to 60), roll again. A world with no life, or only microbes, has no
  complex species and no farmland or people; microbes leave a thin film in the shallow sea. Myth
  mode lifts the limit. By hand, the author adds species with conditions (the yearly temperature
  and rain they live in, their biomes, land or sea, where they come from: this world, elsewhere or
  made by someone, with a note) and the wizard places them wherever the conditions hold, or paints
  any species' range with the brush (Add to its range, Take from its range); painting is an
  override layer kept through every re-run. The Life layer shows the vegetation, the three maps for
  people, or one species' range, with a chooser, a legend and Shift+2. Picking a species in Places
  shows its range.
- **Civilisations (stage 11)**: one simulation that runs forward in time from the first settlement
  to now (`stages/civ/`, entered through `stages/civilisations.ts`): peoples grow and spread by what
  the land can feed (the Life maps when Life has run, else soil, fresh water and climate), found
  settlements that grow from hamlet to town to city, raise states whose territory spreads by cost
  distance, and fight, conquer and fall; cultures split in a tree, religions spread and split, roads,
  sea lanes and gates join the places that trade, and every founding, war, battle, fall, plague,
  voyage and split is a dated event. It makes rasters (`civilisations.population`, `.capacity`,
  `.habitability`, `.state`, `.culture`, `.religion`, `.people`, `.road`, and the state, culture,
  religion and population maps again at twelve moments before the present, `.kf1` to `.kf12`, the
  first about 3% into the history) and the
  features `settlement`, `state`, `people`, `culture`, `religion`, `holy-site`, `road`, `sea-lane`,
  `portal`, `event`, `battle` and `campaign`, each with the span it existed in. The screen:
  - **The Civilisations layer** (Shift+3, in the Life and use group) with four maps: States (a
    political map: borders, the names of states, capitals, towns and hamlets by size), Population
    (a ramp in people per km²), Cultures and Religions (with the holy sites). Owners are coloured
    from a palette of fourteen by the hash of the feature's id, moved to the nearest colour no
    neighbour has, over all thirteen moments together (with fourteen owners or fewer, each has a colour
    of its own), so a state keeps its colour through the history
    and on every run, and two that touch never share one. The key lists the owners standing at the
    moment shown, by name. **Routes** are an overlay of their own (roads by class, sea lanes dashed
    blue, gates dotted violet), drawn on any layer.
  - **The time control**: the twelve moments before the present and the present, with play, and
    the bracket keys. It switches the four maps to that moment and shows only the settlements (at
    the size they had then, from their growth), states and routes that existed then; at the present
    a ruin is kept and drawn as a ruin. A state's name is written only where the state is big
    enough on the screen to carry it.
  - **History**: the events in date order (year, title), filtered to all, notable and major, or
    major only; picking one turns the map to it, moves the time control to the nearest moment,
    marks it on the map and says what happened. Events, battles and voyages are history, not
    places: they are not in Places and are never map markers. This is the first, simple form of the
    spec's timeline: no eras, no versions, no "split here", and no calendar of its own for each
    culture.
  - **Controls**: Peoples, Settlements (the most places standing at once; a ruin gives its room back),
    Years of history and how far technology gets (the era), with Aggressiveness, Magic and Trade
    under Advanced, each with a sentence saying what it does, and a summary of what the run made
    (states, peoples, cultures, religions, settlements and cities, people, wars, events).
  - **Places**: sections for States, Peoples and cultures, Religions (with the holy sites),
    Settlements and Routes. Each place has the stage's name (a state's, a culture's, a road's) until
    the author gives it one, and can be named, noted, locked, hidden and linked to an entry as any
    place can. Picking a state, culture, religion or people shows its map and its territory, and
    outlines it; picking a settlement shows its size, people, founding, state, culture, religion,
    goods and why it was sited, and a line of its growth.
  - **Make maps…**: the states as zones (one style, so one colour, per state colour, traced from the
    state raster so neighbours share their border exactly) labelled with their names, roads and sea
    lanes in use now as paths in styles of their own (main road, road, track, sea lane, gate route),
    settlements as markers (with an icon of the project's marker sets by size where a set has one
    named like the place: castle, village, ruins), and holy sites as markers on a layer of their
    own. Skeleton entries for states, cultures, religions and settlements carry the facts above.
- **Pipeline panel** with the five statuses (empty, generated, edited by hand, out of date, locked),
  Run, Run what's out of date, Run everything, and a lock per stage. Running a stage whose upstream is out of date offers the chain ("Run Climate → Erosion (3)") as one before/after, with "Run Erosion only" as the second choice. Picking a stage shows the layer it made.
- **Three ways per stage**: generate (presets, Random, an Advanced noise stack), draw (brushes for
  land and sea, heights and biomes, kept as an override layer that survives re-runs, with locked
  areas), and upload (a land mask or height map, with an audit of what it implies).
- **Before and after** with Confirm or Cancel whenever results that already exist are made again.
- **Map**: globe or flat; layers Satellite, Land and sea, Heights, Temperature, Rainfall, Wind, Water,
  Biomes, Ice (per month), Erosion (rock removed and silt laid down), Resources (with a chooser
  for which one), Life and Civilisations (with a chooser for the map and a time control) with
  legends; month control (the satellite picture and the Ice layer follow it); a sea-level handle;
  overlays for rivers, wind arrows, grid, places and routes. The layers are in three groups (Ground, Air and water, Life and use), or one "Layer: …" list where the map is narrow; keys 1 to 9 and 0, Shift+1 for Resources, Shift+2 for Life and Shift+3 for Civilisations.
- **Layout**: three columns from 70rem wide (a 1440 laptop with the library closed); at a middle width (a laptop with the library
  open) the pipeline stays on the left and the stage's controls sit under the map in a panel that
  folds away; the toolbar is at most two rows (the layers scroll sideways in one row when the map
  is narrow).
- **Quick start**: a kind of world and a gallery of eight seeds drawn by the real stages.
- **Planet card**: radius, gravity, tilt, day, spin, stellar flux, eccentricity, year length and
  tidal locking come from the solar system and are shown on the card with an "Edit in System"
  link; greenhouse offset, biosphere and myth mode are edited on the card itself.
- **Solar-system level** (`?level=system`, from the breadcrumb): stages 1 The star, 3 Planets and
  4 Planet card, with the five statuses and a lock per stage; 2 listed as coming later (5, 6 and 7 are built: see "The full solar system" below).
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
  has run), biome zones (ice caps are the ice biome), rivers, lakes, the states, roads and sea
  lanes and markers linked to entries (resource deposits and holy sites on layers of their own),
  arriving as unsaved changes; plus PNG and GeoJSON files.
- One undo history per world; a coarse preview in about a second and full resolution in the
  background.

## Region level, travel times and story constraints

Built from the spec's region chapter (mock-up 5) and its notes on the story-constraint layer
(a solver "tunes free parameters or suggests anomalies and reports what it bent"). Where the spec
left a choice open, the simplest reading that fits the screen was taken; the choices are listed
here. Code: `apps/web/src/wizard/travel/` (the tool and the statements), `apps/web/src/wizard/region/`
(the region), the screen in `apps/web/src/pages/wizard/story/` and `.../region/`.

### Travel-time tool (surface and region)

- Two places (any settlement or fort, the author's own places, or a point clicked on the map), a
  way of travelling (foot, horse, ship, magic) and a season. The route is drawn on the map (A and B
  markers, a line in a colour and dash per way), and the panel gives the time, the distance along
  the way and in a straight line, the breakdown (kind of ground: road, open ground, forest, desert,
  marsh, mountains, ferry, river crossing; km and days, with a bar), what the season did in days and
  words, and the places passed with their distance along the way.
- It reuses the Civilisations stage's movement costs (`landEdgeCosts`: terrain, climb, big rivers as
  barriers, lakes as ferries) and the road raster (`civilisations.road`). Costs are turned into days:
  foot 24 km a day and horse 40 km on open ground; roads cut the effort (main 0.85 on foot, 0.7 by
  horse) and half-shelter from the weather; a horse suffers rough ground more. Ships need both places
  on the sea or one lake (a port, found as a water cell beside the place), sail 110 km a day, and the
  wind of the season's month sets the speed (a following wind helps, a head wind costs, a calm is slow,
  a gale is reefed); sea ice of 60% or more closes the way. Magic is a straight line at 500 km a day,
  untouched by weather. Seasons are the months January, April, July and October in the north, six
  months on in the south; they are the choices "Spring" to "Winter" and apply per cell, so a way across
  the equator reads both. Snow, deep cold, heat, desert heat and mud slow a walker or rider.
- Choices: one way of travelling for the whole trip (no "ship to the port, then walk"), no rest days or
  supplies, time in whole travelling days, no timeline (roads as they are now). The surface route is
  found on the grid the screen shows (210 km cells at full size, 620 km in the sketch), with the two
  ends joined to the first and last cell at the pace of the way, so times on the surface are
  approximate; a region measures finer.
- Where it is not built: river boats, carts, caravans, rest days, supplies, the timeline, travel
  between stars (a "Coming later" line on the panel).

### Story constraints

- A statement is saved with the world (`inputs.story` for the surface, `regions[].constraints` for a
  region; the statement only, never the verdict). Two kinds are built: **travel** ("A to B takes at
  most / about / at least N days by a way in a season"; "about" means within 15%) and **near** ("a place
  is within N km of a kind of ground", which is the spec's "desert empire next to jungle" reduced to
  one place and one biome). Places are named by stable feature id, so renaming or re-running keeps a
  statement attached; a place that is gone makes it "cannot be checked" with the reason.
- Each statement says Holds, Fails or Cannot be checked, with a one-line summary, and when open, why
  it fails in numbers (the gap, the part of the way that costs most, what the season adds, how much
  is on a road; for "near", the nearest such ground and which way it lies) and "What could change".
  A fix that changes the statement (another way of travelling, another season, another place near the
  end, the number the world gives, the other end of a "near") is checked to make it hold before it is
  offered and is applied with a button; the statement then carries a line "Bent: went by horse instead
  of on foot". A fix that changes the world (a main road along the way, checked to make it hold) is
  shown as "Proposal only": nothing in the world changes, as the spec says changes go up as proposals.
- Not built: the solver half (tuning the world's own parameters, adding an anomaly), statements about
  borders, peoples and sizes, and a statement's proposals going up from a region to the surface. A
  "Coming later" line says so.

### Fourth review (see `stage-36-world-wizard-review-4.md`)

Changed since: the shortest-path search stores and compares in one precision (state reach, settling
and routes of Civilisations moved; `OUTER_PER_TECH` 12 to 1.35); the travel tool has its own ground
costs (`travel/ground.ts`: lakes are boats, climb is time by the metre, rivers are delays) and a
travelling day of eight hours; surface times are rounded to whole days from three, say "about" and
carry a plain footnote; the four seasons are compared; a region has named market towns plus unnamed
villages and hamlets drawn as dots whose people add up to the surface's, names are unique across the
world, biomes and fields have curved edges, the Key works, and the map turns to a route or an area.

### Fifth review (see `stage-36-world-wizard-review-5.md`)

Changed since: the moons diagram draws two Roche limits (solid moons, ring material); the sky draws
rings by light (pale by day, dark where the planet's shadow falls, gaps, running down to the
horizon, a thin line at the equator), eclipses show in the whole sky and planets are named,
placed beside their dots and hidden by day unless very bright. Events and the calendar sit under
the sky as two tabs; the calendar is grouped by the twelve months, every day is a button, and the
year is written as days plus hours with a short last day. Eclipse wording follows the moon's tilt;
gas giants get no tide box. The step buttons are two rows of four, and the picture, time control
and list come in that order. Stored data is unchanged.

### Sixth review (see `stage-36-world-wizard-review-6.md`)

Changed since (tectonic plates): forward mode seeds its plates the way fitted mode does (each big
continent has plate hearts of its own and rides as a whole), defaults to 100 million years, and the
panel says what happened to the land ("Land: 30% at the start, 28% today. Your 15 landmasses became
8."), with a warning and two one-click fixes when the continents broke up. Ranges are narrow (500 km
either side of a collision, 380 km behind a subduction zone), only continent meeting continent raises
ranges along the way, at most 6% of the land keeps them, and if more than 9% of the land would stand
above about 3,000 m the ranges are lowered together; peaks stop at 5,400 m (the top of the height
key is 5,500) with Mountain scale 1. Places and rivers are hidden while the time slider looks back
(they are today's), faded before the rebuild, and start off on the Plates layer. The stage can be
**off** in the pipeline ("Off (optional)", dashed hollow dot), the off panel says what turning it on
changes and offers "Turn on: fit to my land" and "Turn on: move my land"; "Turn plates off" is always
at the bottom. The key lists only the boundary kinds in the frame with their length; boundaries are
drawn in patterns (teeth, ticks, double line, dashes, dots), plates in twelve muted fills coloured so
neighbours differ; short runs of another kind are absorbed (600 km) and lines simplified. The time
bar is "Geological time" with a tick per step and sits under the map on a phone; fitted mode keeps
its place with a line that offers "Move my land". Volcanoes are red triangles drawn over the other
pins. Stored data is unchanged except that a world that never set a history length now gets 100
million years instead of 200.

### Seventh review (see `stage-36-world-wizard-review-7.md`)

Changed since (the site level): the ground follows the region. Sea water is only the region's own
sea (three cells thick, so a river valley below the sea's level is not a sea) and what joins it;
the shore bends only near that shore; closed hollows are raised or become marsh (at most 8%) or a
backwater of the river; the river is one unbroken line to the sea, with a butt end that opens into it.
A sea is brought in only when it lies just off the map and covers at most a quarter of it; a river
town without a sea gets "The landing" instead of piers; the intake row says how far away the coast
is. Districts are clipped to the town of the shown year and named on dry land; a capital that has
shrunk to under 2,000 people has a headman's hall, not a keep and barracks; the Size row says "about
N people now, M at its largest" (and "you set it" with the world's count); the founding year has at
least `max(3, pop / 5)` homes standing; every road that enters gets a gate when a wall stands, in
every pattern; the stage cards and the "as of" note count the shown year. The plan has five building
colours (homes, trades, faith, rule, market) and a longer Key; streets keep at least 3, 2 and 1
pixels and from far off the buildings are soft blocks cut by the streets; farmland is strips along
the roads; the fallen are dashed outlines (overgrown ones only with the Ruins overlay). The time
bar's track has a row of its own, the marks are one tab stop after the slider, close events are one
mark with a count, there is one way to add an "event" (the bar's button opens the add row in "Time
and events"), every year field is "years ago", and on a phone a picked object is a sheet over the
map. Layer and stage names: Plan, Ground, Districts, Farmland. Stored data is unchanged.

### Eighth review (see `stage-36-world-wizard-review-8.md`)

Changed since (the space level): the sky chart wraps every longitude into -pi..pi and is centred on the
galaxy's centre (the sky view was never wrong: it reads direction vectors); the galaxy and
neighbourhood maps are drawn with north up and a compass; the galaxy has ribbon arms, denser arm dots
and an outlined habitable band; the neighbourhood draws stars far to near with height stems (blue
above the plane, orange dashed below) only on request, a line to the picked star and its distance,
and all labels on top; the planes diagram bends portal lines around other planes, puts names on
pills, places a new plane in an empty spot and lets a portal be drawn from one plane's edge to
another; the timeline is a full-width picture with every event named, "now" and the world's recorded
history marked, and a hollow dot where the light reaches home. Constellations are figures (4 to 8
stars, a closing triangle or box, a spine) spread over the sky. Travel is told as the distance, the
trip by ship and what a signal and a message carried by ship take. The first view says that space is
optional and what "Make all of space" does; on a phone the stage rings are one Stage select; the maps
are keyboard groups (arrows, Enter, Escape, Shift and arrows to move) with a live region; label
sizes follow the picture's size on screen. The stored space record is unchanged (a record already
saved opens as before; only generated content, such as the figures, may differ when made again).

### Region level

- Picking: **Regions** (in the "Across the world" list under the pipeline): "Pick an area on the map"
  (a click) or centre it on a place; size Province 200 km, Kingdom 500 km or Realm 1,000 km (the
  spec says kingdom or province); detail Normal 96 by 96 cells or Fine 144 by 144. A dashed outline
  with the name is drawn on the surface map for every region. "Open as a region" opens
  `?level=region&region=<id>`. The breadcrumb is Space › System › world › Surface › region; the
  phone's header link goes back to the Surface.
- A region is only its inputs (`inputs.regions`: centre, size, detail, amounts, rolls, locks, edits,
  statements); the map is rebuilt from the surface and the world seed each time it is opened or the
  surface or the region changes (about 0.3 s at normal detail, in the browser's main thread after a
  "Making the region…" note). It uses the full-size surface, and shows a sketch note while that is on
  its way. Because it is so cheap a region follows the surface at once instead of going out of date and
  waiting for Run: there is no "Out of date" status, and "Run again" is the "Roll again" of a stage.
- **Stage 1, base from the surface**: heights are the surface's, smoothed, plus detail from noise that
  depends on only the world seed and the position on the sphere (octaves by the cell size), with a
  size set by the relief; the detail is then corrected to leave each surface cell's mean height as it
  was. Coast, climate (with the cold of the added height), biomes (read through a small wobble so the
  surface's square cells do not show), lakes, borders and the surface's roads and places come from the
  surface; the surface's rivers are carved in as valleys, fed in where they enter and kept as rivers,
  and smaller rivers come from draining the new heights. Tests guard: land and sea agree with the
  surface away from the shore, the mean height per surface cell, the borders, the places and their
  ids, the rivers, determinism and that two overlapping regions agree.
- **Stage 2, small settlements**: villages where the land feeds them (the Life-free food model of the
  Civilisations stage on the finer ground), near water, off steep ground, spaced, away from the
  surface's towns; amount few, normal, many. **Stage 3, secondary roads**: the surface's roads laid
  over the finer ground between their own bends, and a track from every village to the nearest road or
  town (a stretch used by three ways is a secondary road). **Stage 4, forests and fields**: forests by
  biome, rain and noise; fields and meadows round places as far as their people can work. **Stage 5,
  fortresses**: forts and watchtowers on rises by borders, roads and rivers; amount none to many. Stage
  6 is the travel tool; **Story constraints** is the cross layer.
- The edit contract, as on the surface: rename (`featureMeta` by stable id), move, delete (with
  "Bring back"), add a village or a fort at a click, lock a place (it stays as it was), lock a stage
  (villages, roads or forts keep what they had; Roll again is off), roll a stage again (another
  throw of the same dice), and undo or redo of every step. All are kept in the world's inputs.
- Ids: a surface place keeps its surface id; a village, road or fort gets an id from the world seed and
  its position, so it is the same on every build and in any region that contains it.
- Not built: painting the heights or biomes of a region by hand, forests and fields as editable areas,
  other local places (monasteries, bridges, passes), the site level below, a timeline in the region,
  and changes in a region going up to the surface as proposals. Each has a "Coming later" line.
- Seen while building and fixed: `neighbourKm` on the unit vectors gives 0 km between neighbours of a
  cell a few kilometres wide (floats cannot hold the difference), which made a 200 km region
  build run without end; regions use their own `localNeighbourKm`.

## The full solar system: moons and rings, small bodies, the clock and the sky

Stages 5, 6 and 7 of the solar-system level, in `apps/web/src/wizard/system/` (`moons.ts`,
`smallBodies.ts`, `clock.ts`, `kepler.ts`; all pure and deterministic) and
`apps/web/src/pages/wizard/system/` (`MoonsPanel`, `MoonDiagram`, `SmallPanel`, `ClockPanel`,
`SkyBlock`, `SkyView`). The orbit view's tabs (Orbits, Moons, Belts and comets, Sky and calendar)
and the stage list switch between them; each stage's panel is on the right.

**Inputs and saving.** `system.moons`, `rings`, `belts` and `comets` are lists with stable ids
(`m1`, `r1`, `b1`, `c1`), a per-item `locked`, and flags `edited.moons`/`edited.small`,
`locks.moons`/`locks.small` and `made.moons`/`made.small` (whether "Make" has run, so an empty result
is still a result). Everything else (periods, masses, tides, eclipses, the calendar) is derived. All
of them default to empty and are read leniently, so a world saved before this step opens with no
moons, "Empty" chips on stages 5 and 6, the same planet card and no tide (a test loads such a
record). Edits go through `editSystem`/`session.edit`: one undo step each (a drag is one step),
saved with the world.

**Moons** (stage 5). Per moon: kind (rocky, icy, volcanic), size, mass (from size and kind unless
set), distance, period (editing the period sets the distance by Kepler's third law), oval-ness,
tilt of the orbit against the planet's orbit (above 90 degrees it goes backwards), where it starts
and where its orbit crosses the planet's plane. The physical checks are sentences, never blocks:
inside the planet, inside the Roche limit (solid 1.26, loose 2.44 R times the density ratio to the
one third), outside the Hill sphere or beyond 0.5 of it (0.7 going backwards), more than a tenth of
the planet's mass, crowded against another moon (mutual Hill radii), a volcanic kind with no tidal
heat, a moon inside a ring. Tidal locking (Peale), tidal heating (Io's formula, calibrated to
Io's 2 to 3 W/m2), apparent size from the planet and the tide a moon raises are shown. Myth mode
widens the ranges (sizes, distances past the Hill sphere, eccentricity, mass) and leaves the
warnings on. Moons exist for every planet; "Make moons" and Generate system make them from the
seed (a giant gets many and often rings, a rocky planet few; the world gets a large one with a
70 percent chance; kinds follow the frost line and tidal heating), keeping locked ones. Rings: two
edges in planet radii, thickness (also opacity), material, evenly spaced gaps, colour, a check
against the Roche limit of the material and against moons inside them.

**Tides and the surface.** Each moon and the star raise an equilibrium tide, `0.7 * 1.5 * (m/M)
(R/d)^3 R`: the Moon gives 0.37 m, the Sun 0.17 m, spring tides 0.55 m on Earth (tests). Once the
moons stage has been made or edited, the host's spring-tide range is written to `planet.tideRangeM`
(and shown as words with spring and neap, and as a "Tides" line on the planet card). It is an optional planet-card field: a world without it
(every world saved before) has no tidal wear, so its erosion is unchanged. The erosion stage reads
it (`inputsOf` adds it only when present) and wears the cells next to the sea by 12 m for an
Earth-like tide over a whole run, scaled with the tide up to four times, capped so no coast cell
goes under the sea, and counted as rock lost to the sea so the mass balance still holds. So adding
or changing a moon marks Erosion and what follows it "out of date: Tides changed", the same way the
star and orbit changes do, and not the land or the climate; undo and redo give the same reason.
A moon's phase, name, colour or tilt do not touch the surface. A large moon is said to hold the
tilt steady; the tide from the planet on a moon shows as locking and heating.

**Small bodies** (stage 6). Belts are bands between two distances with a crowding and a material
(rock, metal, ice), drawn in the orbit view with handles on the two edges when selected; comets are
long ellipses with a size and the years since they were last at their closest point, so their
returns are fixed. Made from the seed: belts in the gap just inside a giant planet, an icy belt past
the outermost planet, three to six comets (three that return within a few centuries). Warnings for a
belt crossed by a planet and for ice that is too near the star. A planet's meteor index (belts near
its orbit, crossing comets, rings) is a relative number shown beside them; it is not yet used by the
surface's events tool.

**The celestial clock** (stage 7; `clock.ts`). Analytic (Kepler), per world, from the host planet.
It is built to agree with the climate stage and the surface map's month control: the year starts at
the map's month 1, the planet is closest to the star at 1 percent of the year and the sun's
declination is `sin d = sin(tilt) sin(2 pi (f - 0.22))` exactly on a round orbit (tests compare it
to the climate formula; at Earth's eccentricity the difference is under 0.8 degrees). Day: the
card's day length is the turn against the stars; the calendar day is sunrise to sunrise (24.07 hours
for a 24-hour spin, so a 24-hour world has a 364.25-day year of 365.25 turns); a tidally locked world
has no days (its calendar day is its year, the sun stays put, and its tilt counts as 0 as in the
climate stage); a 3:2 world has a two-year day. Seasons: the four with their lengths from the
orbit's shape. Moons: sidereal and synodic months (phase cycle = synodic period, tested), months
per year, nodes sliding back (18 years for the Moon), the eclipse year. Events: solar eclipses
(total, annular, partial by the sun's and moon's angular sizes and the moon's parallax) and lunar
eclipses (umbra and penumbra) found at new and full moons and then refined, only near the nodes
(a test checks the moon's latitude and the 173-day spacing of eclipse seasons); one moon hiding
another or two side by side; every moon full or new together; seasons; closest and farthest from the
star; comet returns. The event list can be filtered, jumped to, and for an eclipse a coarse map of
where on the planet it can be seen is drawn from the real geometry at every place. The calendar is
a grid of the year's days with the phase of a chosen moon and the events, the dates of new and full
moons, the seasons, and a table of the surface map's twelve months with the sun's height and the
daylight at the chosen latitude.

**The sky view.** From a latitude and longitude, at a time: the star(s) at their true size and
colour (a second star shows when there is one), moons with phase, lit edge, apparent size and
shadow, other planets as wandering stars with a rough brightness, comets near the star with a tail
pointing away, the ring arch (computed from the equator plane), a field of stars from the world seed
(the space level's star map is later), sky colour from the sun's height, an eclipse darkening the
sky and a corona. Two pictures: a 180-degree panorama facing a compass direction (sun and moons are
drawn larger than life so they can be seen, and the list under the picture gives their real sizes
in words), and a close-up at true size on the star or a moon, where an eclipse can be watched. The
time control has year, day and time of day (typed and sliders), steps of an hour, day, month and
year both ways, play with a speed, and a jump to the next or previous event of a kind, including
"an eclipse seen from here". Keyboard: every control is a native input or button.

**Choices where the spec was open.**
- One moon's orbit tilt is measured against the planet's own orbit (not its equator), so eclipses
  follow from it directly.
- A moon's own direction uses its mean longitude (its oval-ness only changes its distance).
- Calendar days and "hours" are the world's own day split in 24 parts; real Earth hours are shown
  where a figure is a length of time.
- Moons of the other planets are listed, edited and drawn, but only the world's moons are in the
  clock and sky.
- Planets have no orbit tilt yet (the system is flat), so planets crossing the sun and planet
  meetings are not events; the other planets show in the sky.
- The time of the sky (year 1, day 1, midnight at longitude 0) is the clock's zero; the orbit
  view's time strip and the planets' starting phases are kept as they were, and the sky places the
  other planets so that they agree with the orbit picture at that moment.
- Generated moons and belts follow the "tendencies, not laws" of the spec: anything can be added by
  hand with a warning.

**Not built, shown as "Coming later" on the screens.** A moon as a world of its own (its own
surface), tilting a ring against the equator, the day growing longer from tides, meteors feeding
the surface events tool, dwarf planets and the comet cloud, the formation disc, constellations and
the star map behind the sky, culture calendars and holidays, planets meeting in the sky and
transits, the sky colour from an atmosphere, and the path of an eclipse drawn on the globe (the
coarse visibility map is built).

## Tectonics

Stage 2, tectonic plates, optional, between the crust and the heights. The spec is open on a lot
here; these are the choices made. The code is `wizard/stages/plates.ts` and `wizard/stages/tectonics/`
(`motion`, `generate`, `history`, `classify`, `present`, `hotspots`, `spread`); the screen is
`pages/wizard/tectonics/`.

**Optional, and off.** `stages.plates` is absent from every world saved before the stage existed
and from any world that never used it (`platesOf(inputs)` gives the defaults). `enabled` is the
switch. While it is off, "Run everything", "Run what's out of date" and the first build pass the
stage by (`StageDef.skipWhen`; running it by name still builds it), the stages that read it
(heights, erosion, landmarks, resources) see no plates, and the surface is exactly the one the
world had before (a test loads a record from before and compares every raster). Turning it on is an
undoable edit with a "Turn on" button (fit to my land, or move my land); "Turn plates off" (at the foot of the panel) turns it off
again, the stage then makes nothing and what follows goes back to being built without plates.
The reader stages declare the plates as an optional dependency, the way they declare erosion, so
turning tectonics on, changing it or off marks them out of date with the reason "Tectonic plates
changed" (or what changed in the settings: the number of plates, the mode, a plate's motion).

**Plates on the sphere.** A plate is a rigid cap that turns about an Euler pole (a unit vector) at a
rate in degrees per million years; speeds are shown in cm a year (1 degree a Myr, 90 degrees from
the pole, is 11 cm a year). The roll (seed, plate count, a `reroll` number) makes weighted Voronoi
cells bent by two noise fields; poles and rates are drawn ten times and the draw with the most
plausible mix (some boundaries closing, some opening, some sliding) is kept. By hand: the number
of plates, a roll again, each plate's compass direction and speed at its heart (stored as the
pole and rate, so the pole's distance from the plate's heart is kept), "Keep when rolling" (a kept
plate keeps its heart, pole and rate through a new roll; every other plate is rolled again and
unkept hand changes are dropped by the roll), and drawing: the brush has a "Draw a plate" mode
that paints a plate's number on `plates.start`, the plate map at the start (forward) or today
(inferred); the stage reads those strokes when it runs, so a stroke makes the stage out of date and
the stage is made again at once when the stroke ends (the only stage that is: it takes a fraction
of a second at the preview size).

**Forward.** The crust is the start, and the plates are seeded as in fitted mode (below), so a continent rides on plates of its own as a whole and breaks up only where a boundary was put through it. At any time t a cell of the world holds what, at the start,
lay where each plate would have to have come from to be there; this is a closed form of the
start, so there is no step-by-step drift, and scrubbing the timeline is exact. Where two plates
cover a cell the plates are closing: continental crust stays on top of ocean crust, and of two
of a kind the plate with the lower rank does (the ocean plate with the higher rank dives). Where
none covers it they are opening: new ocean crust, given to the plate it grew from. A one-cell gap
between continental cells is the grid's rounding and is closed with continental crust. The span
is a setting (50 to 600 million years, 100 by default), the timeline has ten steps and eleven
snapshots (`plates.snap.{plate,crust,edge}.NN`), the last is the frozen present. The heights
are built from the present crust (`plates.crust`), so forward mode moves the land. The crust
stage's own layer is still the start. Continental crust that two plates push together is lost to
the overlap, so the land share usually falls a little in forward mode.

**Inferred (the default).** The crust is today's and is never moved. Each big continent gets one
to three plate hearts inside it and its cells may only belong to those plates, so a boundary never
cuts a continent that has a plate of its own in two; a continent too small for a plate of its own
goes whole to the plate that held most of it; the remaining plates fill the oceans. Motions are
made up and chosen as above; the map says "Fitted to your land: nothing moved" and there
is no time slider. Ages of the ranges in inferred mode are made up from the place (young at the
active boundaries, old in the belts inside the continents).

**Boundaries** are classified per stretch (two neighbouring cells of different plates) from the
relative velocity of the plates there: apart is a rift (a spreading ridge in the ocean), together is
a collision (two continents) or a subduction zone (an ocean plate dives; of two oceans the plate
of the higher rank), and mostly along is a transform ("sliding"). A stretch takes the kind most of
the stretches near it between the same two plates have, so a line is not cut into dashes. Lines are
chained from the stretches' midpoints (`plates.boundary` has the raster, the `boundary` features
have the lines).

**Hotspots.** Plumes fixed in the mantle (0 to 10, mostly under the ocean, never on a boundary).
The chain a hotspot leaves is the small circle about the pole of the plate that lay over it,
youngest at the plume, older along the way the plate went; in forward mode the plate over the plume
at each moment is used, in inferred mode the plate that is over it today. Standing falls with age
and a chain is followed for 90 million years; a young volcano breaks the surface as an island, an
old one is a seamount.

**Records are features of the plates stage, not events.** The spec says a subduction zone, a
hotspot, an ancient basin are records in the event log, but `inputs.events` is the append-only
record of what the author or a world event put in, and these are made again on every run, so they
are output features: `plate`, `boundary`, `hotspot`, `hotspot-track`, `subduction-zone` and
`rift-zone` (the longest zones, with their length and rate), `orogen` (a range, with the age in
millions of years of the mountain building that raised it), `ancient-basin` (a foreland basin
beside a young range, a rift basin, or a sag far inland, with an age). They are drawn by the
Plates layer and listed in the stage's panel, and left out of the Places list.

**What the later stages do** (only when the plates have been run):
- Heights: ranges at collisions and arcs (`plates.uplift`, scaled by age so old ranges are low),
  old belts inside the continents, trenches at subduction zones, spreading ridges at rifts,
  narrow steep shelves where plates meet at a coast and wide ones elsewhere, foreland and rift
  basins low, and island chains and seamounts along the hotspots' chains.
- Erosion: the age of a range (`plates.orogenyAge`) makes it crumble more and at gentler slopes, so
  an old range ends lower and rounder; a young one wears exactly as without plates.
- Landmarks: a `volcano` kind, on the arc behind a subduction zone and on a hotspot's chain.
- Resources: metals along plate boundaries and in the roots of old mountains, coal and oil in the
  ancient basins.

**The screen.** A Plates layer (the fourteenth, Shift+4; in the Ground group) colours each plate
with its own hue, light over continental crust and dark over ocean crust, draws the boundaries in
four colours, an arrow per plate and the hotspots with their chains, and has a key. In forward
mode a time slider (Play, Home and End and the arrow keys work, as does the Season key pair) goes
from the start to the present; the tag at the top left names the moment. The lines and arrows also
draw over other layers while the stage is picked. On a phone the stage is a dot between Land and
sea and Heights, the panel sits under the map, and the plate list is a column of folding rows.

**Coming later** (shown as a box on the stage's panel and kept in the report): a plate splitting in
two during the history and plates fusing after a collision (plates keep their shape and number;
continents still split along a plate boundary and merge at a collision); stopping the history at a
moment and changing a plate's direction or speed from there on (motions are for the whole run);
comparing alternative histories (that is the world's version selector and "split here", which
is not built); and evolution trees from continents that split.

**Compatibility.** The new stored fields are optional; a world saved before this opens as before
and builds the same surface. Layer ids: `plates.*`. Reasons: see `engine/reasons.ts`.

## Site level

The site is a settlement opened as its own map (spec section 07, mock-up 6): a town plan, its
buildings, and its states over time. Code: `apps/web/src/wizard/site/` (the engine) and
`apps/web/src/pages/wizard/site/` (the screen). It is opened from a settlement's card on the region
map ("Open as a site") or from the Places list of the surface; the breadcrumb is Space > System >
world > Surface > region > site (`?level=site&site=<id>`).

**Stored, never made twice.** `inputs.sites` (optional, `[]` in every world saved before) holds only
the author's choices: the place's stable id, the region it was opened in, the growth pattern, walls,
width, a people override, a founding year, keyframes the author added, history keyframes they moved
or hid, locked stages and objects, and edits (move, delete, add, years, district kind). The map is
rebuilt from the surface, the world seed, the region and the site every time (0.3 to 0.7 s in a test
world of 37 places; the region it needs is kept while only the site changes). A test loads a record
from before and checks the sites come out empty and nothing else changes.

**Choices where the spec was open.**
- One site kind: a settlement (village, town, city, capital). The spec's other kinds (fort, monastery,
  temple, ruin, cave, forest, grove, camp, ship) and the standalone "environment" form are Coming later.
- The map is sized from the people the place had at its largest (6 per building, 2,600 buildings at
  most; above that a block stands for several, drawn bigger): a hamlet is about 400 m across, a
  great city 5 km. The author can set the width and the people.
- Growth patterns are the spec's own three, plus "By place": organic, planned grid, fortified round a
  citadel. "By place" takes the culture's technology (grid needs iron or better, flat land and a
  planner), the attacks the place has known (two make it fortified) and the lie of the land.
- The region knows ground to a cell (2 km on a province). The site uses its heights as the base and
  adds finer relief and a bending shore from the world seed, near the real shore only. Water on the
  map is the region's own sea or lake and what joins it: low ground that joins nothing becomes
  marsh (dashes, at most 8% of the map) or, if the river runs through it, a backwater. Where the
  surface says a place is a port and the region's sea (real sea, three cells thick, not a river
  valley) lies just off the map (within two region cells of its edge), the site brings the sea in
  (at most a quarter of the map); further away, the map has no sea and the intake says how far the
  coast is. A harbour (quay, piers, boats) is built only with that sea; a river town gets a landing
  on the bank. The roads of the region come in at the edge of the map and become the
  main streets, found by the cheapest way over the ground; a bridge stands where one crosses a
  river, and a gate where one meets the wall. With no road the site makes tracks of its own.
- Mines: a deposit of the surface (ore, coal, stone, salt) within 40 km, or metal or coal among the
  place's goods, puts a mine on a hillside, a smelter and a road to it.
- Districts begin at 1,500 people; a hamlet or village says it is too small. Walls come from the
  threat (an attack in its history, a city with iron-age tools, a capital, a fortified pattern) or by
  the author's choice; the wall has gates at the roads, towers, and in a fortified town an inner wall.
- Time: the map is made once for the town at its largest; every object has a rank (when in the
  growth it comes) and the town's size at a year (0 to 1 of its largest, from the place's own
  population record, passing through every keyframe that sets a size) says which objects stand.
  An object stands from the year the size reaches its rank and stops when it falls below, so
  the picture of a keyframe's year is exact by construction. Decay: abandoned, then ruined, then
  overgrown, by rolls from the seed. This is the spec's version 2 reading (differences as
  actions) without a simulation to fill in between.
- Events from the world's history that touched the place become keyframes (founding, growth into a
  city, plague and famine, attacks, giving up); a wall keyframe is made from the threat. The author
  can add keyframes (growth, wall, fire, siege, plague, abandoned, resettled, snapshot), set a size
  at one, move and delete any, and hide or bring back the history's. Fire, siege and plague act on
  the objects that stand that year (burnt, damaged, empty) and are mended after a few years.
- The time bar is its own: "Site time", steps of a year, keyframe marks and a population shape on
  it, play with a speed of 1, 2 or 4, previous and next keyframe (the `[` and `]` keys), Escape stops
  a play. A site opens at today; the shared time marker of the spec is not built.
- Export: the region does not export, so the site has its own on the Time stage: a PNG of the plan
  and a GeoJSON file of the objects, in any year, with each object's years and state.
- Edits: rename (by stable id), lock an object or a stage, roll a stage again, move, add and delete
  a building, set the years an object stands, paint a district as another kind, undo and redo.

**Coming later** (boxes on the screen): drawing streets, walls and district edges by hand; shaping
the ground by brush; vegetation as layers and seasons; underground levels; floor plans and dungeon
mode; points of interest of mystery, residents; other kinds of site; the standalone site form;
suggesting a big change as an event of the world's timeline; alternative histories (the world's
version selector); rotating and resizing a building and saving templates.

Ids are made from the world seed, the place and the position, so a locked or renamed object is the
same one after the dice are thrown again.


## Space and cosmology

The top level, in `apps/web/src/wizard/space/` (pure, deterministic: `schema`, `galaxy`,
`neighbourhood`, `sky`, `derive`, `generate`, `actions`, `link`) and `apps/web/src/pages/wizard/space/`
(`SpaceScreen`, the maps and the panels). The breadcrumb's "Space" is a link now on the surface,
system, region and site screens (a "Space ›" button in a phone's header row); the screen is
`?level=space`.

**Stages.** The spec's eight stages of the chapter, numbered as it numbers them: 1 The universe and
its laws, 2 The galaxy, 3 Stars and the neighbourhood, 4 Special objects, 5 The sky and
constellations, 6 Routes and travel, 7 Planes and parallel worlds, 8 Cosmic time and events. (The
second mock-up lists six; the chapter's text is followed, since it names the constellations and the
special objects the mock-up folds away.) Each has a status (Empty, Generated, Edited by hand, Out of
date, Locked), a lock, "Make from the seed" (then "Make again", which takes another roll), and
"Run again what follows" for the stages after it that are out of date. "Make space" makes every
unlocked stage; the stage's own work by hand, and anything locked, is kept by every make.

**Saving and compatibility.** One optional record, `inputs.space`, holds only inputs: the universe's
age and forces, the galaxy's shape, size and home's place, the neighbourhood's reach and crowding and
the stars the author added, changed or removed, objects, cultures and constellations, routes and
lanes, planes and portals, events, the systems made for other stars, and for each stage the stamp of
what it was made against (a stage whose stamp no longer matches what it reads shows "Out of date").
A world saved before has no record: it reads as `defaultSpace()` (ordinary physics, 13.8 billion
years, a Milky-Way-like galaxy with home in the middle of its habitable band, one plane), nothing is
written until the author edits or makes something, every stage shows Empty, and a banner says the
skeleton is automatic. Tests load a record without `space` and one with a damaged `space`.

**What is derived, not saved.** The galaxy's dots, the stars round home (found cell by cell from the
seed, so a star keeps its id when the reach grows and millions could be shown without being kept;
ids carry the roll so a new roll never reuses one), and the sky's stars. A star the author changed or
gave a system to is frozen as an added star before the stars are made again, so it survives.

**Cosmology.** One switch: Physical or Mythological on stage 1 is `inputs.mythMode`, the same value
every other stage already reads, not a second copy. Mixed cosmologies are the case of a physical
world with a plane that follows no physics and a portal to it; the card says so in words. The
universe's age (null = 13.8) limits the age slider of the home star (outside myth mode) and is
warned about if the star is older. Fantasy forces (name, source, spread, strength) are listed and
set per plane; in myth mode Make writes a creation story and a first force.

**Galaxy.** Spiral, barred spiral, elliptical, irregular; size, arms, winding, core, home's distance
and angle (the marker can be dragged). From the Milky Way's numbers: iron falls with radius, star
formation peaks on arms, the habitable band is 0.4 to 0.62 of the radius for a 0.25 core. The home
star's iron can be set from the galaxy with one button. The sky's crowding follows the local density.

**Neighbourhood.** A bubble of 5 to 60 light-years (20 by default) with a mass function that gives
mostly red dwarfs; filters by type, age and "could hold life"; place, move (drag) and remove stars;
"Make this star's system" makes a full solar-system record under the star's id from its mass and age
and the iron of home's place. Opening that system to edit it is Coming later, because a world record
holds one solar system.

**Sky.** Once stage 5 has been made, the sky view's stars come from the space level: the neighbours at
their true brightness and direction, distant stars crowding towards the galaxy's plane and centre by
home's place, the band of the galaxy, and each people's constellations (a "Constellations" box and a
people chooser appear in the sky view). Until it is made (and for every world saved before) the old
field of 420 random stars is used, unchanged: tests compare the two. Constellations are made from the
seed, drawn by pressing two bright stars on the chart (or with the two lists), named, given a myth,
locked and linked to an entry.

**Routes.** Slower than light, jump lanes, fixed gates or magic; the tool gives distance, trip time and
the delay of a message (always the light-travel time). Lanes are made between home, the stars with a
system or a name and likely worlds.

**Planes.** A diagram with this universe in the middle, plane cards (kind, how fast time runs, laws,
the strength of each force, note, entry) and portals (two ends each: a plane and a level: galaxy,
star, planet, or a named place of the surface; always open, opens again and again at every eclipse, full
moon or so many years, or opens once; first and last year; the next openings by the celestial clock). A
plane no portal reaches is flagged.

**Events.** A log-scale timeline and list; for each event the distance, when its light reaches home
and what it means (a supernova inside 25 light-years is dangerous).

**Entries.** Stars, objects, constellations, planes, portals and events can be linked to an entry:
none, a skeleton, or an AI draft the author accepts, as on the surface (the path is `Space/<name>.md`).

**Choices where the spec was open.** Zones are rings, not hand-shaped polygons. Constants of nature
are not offered. The neighbourhood is a bubble round home, not a cut of a whole-galaxy density map.
"Make again" on a stage gives another roll for the stages made after it. Events do not travel down.

**Not built, shown as "Coming later" on the screens.** Changing the constants of nature, fantasy
forces reaching the lower levels, a creation story linked to the gods of the religions stage, more than
one galaxy, noise layers, density brushes, arm handles and a picture as the density map, zones as
polygons; brown and white dwarfs and double stars, opening another star's system to edit it; the real
effect of objects on near systems, objects as polygons; an AI that suggests constellations from myths,
the sky from other worlds, the calendar's use of constellations; interstellar civilisations and their
areas, routes changing over time; species from another dimension linked to a plane, portals drawn as
points on the galaxy, system and surface maps, an AI proposal for a multiverse, plane laws changing
the surface's physics; stars that live and die on a time slider, the galaxy's state at a chosen time,
cosmic events appearing in a world's sky and passing down as "out of date".

## Import and audit

The last step of the build order: adopting an existing world, audit mode and World-lint. The spec
(section "Import and audit") asks for an import wizard whose layers lock as truth with the layers
before them marked "inferred", an audit mode ("this desert is not explained: add a ridge or an
anomaly?"), World-lint (consistency between the encyclopedia and the world, and a tension map) and
adopting a world that already exists in Frontier. What the first import already was (a land mask or
height map with a latitude band, a scale in metres and a sea grey, and a sentence-by-sentence
audit of what the picture implies) is unchanged and is reused.

### One engine, one list of rules (`wizard/audit/`)

- A **rule** (`AuditRule`) has an id (`<level>.<name>`), a level, a kind, a title, a sentence about
  what it checks, and `check(context)`, which returns **findings**. A finding says where, what, why
  (one plain sentence), how serious, and may carry a fix. The rules **reuse the checks that each
  level already has** (the planets' stability notes, `spacingWarnings`, `deriveMoon`/`deriveRing`/
  `deriveBelt`/`deriveComet` warnings, `planeWarnings`, `unreachablePlanes`, `galaxyFacts`,
  `eventFacts`, `deriveCard`, `maxMountainM`, `whittakerKind`, and the story layer's `evaluate`
  with its fixes) through the one interface, instead of copying them.
- The audit is **read-only**. `runAudit` reads the inputs and, once the surface is built, the maps
  and features of the frame on the screen. Nothing is written unless the author presses a fix, which
  runs `applyFix` inside `session.edit`: one undoable step through the ordinary edit path.
- Severity is in three words: "Cannot be true" (the physics says no), "Probably not meant", "Worth a
  look". Kinds: physics, climate and land, water, places, calendar and time, story statements,
  encyclopedia, reach and links, out of date. Findings never block anything.
- A finding's key is the rule plus the thing it is about (a plane, a moon, a place; for an area of
  the map, the position to ten degrees, so a mark survives the preview becoming the full build).
- **Marks** (`audit.marks` in the inputs): "Accept as is" and "Mark as intentional" (with the
  author's reason) silence a finding and keep it listed under "Set aside", where "Report it again"
  takes the mark away. They persist with the world. **Rules switched off** (`audit.rulesOff`) are per
  world. Both fields are optional: a world saved before them has none, loads unchanged, and saves
  without gaining them. A damaged section loads as if absent.
- **Speed**: the rules run one at a time with the screen free to paint between them, again 350 ms
  after the world changes (not while a run is going on), and on "Check again". On the default
  world the 26 rules take about 15 ms at the preview size and about 15 to 100 ms at full size; the
  panel states the time of the last run.

### The lint rules, by level

- **Space**: a plane no portal reaches; odd time or laws on a plane; a portal to a plane that is gone
  (fix: remove it); home outside the galaxy's habitable band; a star older than the universe; a
  supernova within 25 light-years in the past.
- **Solar system**: unstable orbits; orbits too close together; moons that cannot last, including one
  inside the Roche limit (fix: move it to a safe distance); rings that cannot hold; belts and comets
  that cannot last; the planet card disagreeing with the orbit, which is where a calendar that
  disagrees with the orbit shows (fix: take the card from the orbit); a living world outside the
  habitable zone.
- **Surface** (need the built world): a biome the climate does not explain (a desert where the rain
  says forest, rainforest where it is dry, ice where it is warm; fix: take away the author's biome
  strokes there, or, when there are none, leave an "Unexplained biome" marker to explain with a
  ridge or an anomaly); a river that runs uphill (more than 300 m over one cell; the water stage's
  own small steps over a plain are not reported); mountains taller than the gravity allows; a
  settlement with no water within about 150 km (fix: move it to the nearest water); a port far
  from the sea (a place called port, harbour, haven, quay, wharf or landing, or marked a port; fix:
  move it to the shore); a settlement in the sea (fix: move it to land; a generated place is moved
  by an edit, never overwritten); stages out of date (one note for all of them).
- **Regions and sites**: a region opened on open sea; a region wider than a tenth of the planet; a
  site whose place is gone; a site denser than 30,000 people to the square kilometre.
- **Story and encyclopedia**: a story statement that does not hold (fix: bend it as the statement's
  own fixes say, writing down what was bent); a place linked to a library entry that is gone (fix:
  remove the link).

### The panel

World-lint is a count badge ("Checks 3") in the header of every level and a row under "Across the
world" on the surface. The panel opens at the side (a sheet from the bottom on a phone), stays open
while the author moves between levels, and closes with Escape. It lists the findings (problems
first), filters by level, kind and how serious, opens one finding with its choices (let the wizard
fix it, go to the place, accept as is, mark as intentional), lists what was set aside and the checks
by level with a switch each, and keeps the report: Markdown or CSV downloads, or an entry
"World audits/<world> audit.md" made as an unsaved change (never written over an existing one). A
clean world says "Nothing to report." Before the surface is built it says the checks that need its
maps wait.

### Adopting an existing world

The worlds page has "Bring an existing world", a guided flow of up to five steps (the steps the
author ticks, then a review). What the author brings:

- **A picture of the land**: a land mask or a height map (the existing import's reading: a
  threshold, or black and white in metres and the sea's grey; the whole world or a part with four
  edges), with the preview and the sentences about what it implies. A height map can also give the
  land and sea ("Inferred") and the sea level.
- **Places**: a pasted list (`Name`, `Name, kind`, `Name, latitude, longitude`; compass letters
  work; a bad line is named, nothing is guessed) and entries of the library found by name. A place
  with a position is the author's own point, which no run replaces. A place without one **waits**:
  once the world is built, "Find places for them" in World-lint gives each the best cell (settlements:
  habitable, watered land; landmarks: high ground), apart from the others, the same every time.
- **Known facts**: the length of the day, the year (worked out as the orbit round the star), the
  axial tilt and the number of moons (zero is a fact). They are written on the solar system's own
  stages and the card follows.

Everything brought is **given**: the picture's stage is locked, the places are the author's own
points, the facts' stages of the solar system are locked, and a list `adopt.given` records each
item as "Given" or "Inferred" (shown as a chip on the stage, "Given by you" on a phone, and on a card
"What you brought"). The rest is made from the seed to fit. Nothing the author brought is changed
without asking: "Make the system again" and "Run everything" leave locked stages alone (tested).
The world is built when it opens (`?adopt=1`). To replace a given picture, unlock its stage first.

### Choices where the spec is open

- Imported layers lock as truth through the stage lock the pipeline already has; "inferred" is
  recorded for what is worked out from a given (the land from a height map, the sea level).
- "Add a ridge or an anomaly" is offered only as a marker to explain by hand; the wizard does not
  invent a ridge, since that would change the land the author may have given.
- The audit reads the frame on the screen, whatever its size; thresholds are shares of the area or
  distances on the planet, never cell counts.
- Findings are not saved, only the author's marks and switches.
- Moons given as a number are spaced evenly in the log of the distance between the break-up line
  and the stable limit, and are small ones when there are more than three, so the audit has no
  complaint about a world just adopted.

### Ninth review (see `stage-36-world-wizard-review-9.md`)

Import and checks. The feature is called Checks for the author. A fix lists what it will change before
it is pressed (made on a copy, so the list is the change) and its Undo stays in the panel; a Given
fact is never changed by a fix without a second, explicit choice. Places without a position are said
above the map after the build and placed by what they are (a port on a coast). The places step reads
each line back in a table, names the bad number, and takes a spot on the picture. A Given land stage
shows the share read from the mask and offers no roll or preset. The clean state lists what was
checked and what had nothing to look at; the panel docks on a wide screen and marks the place it goes
to with a ring.

## Not built yet (the spec's later steps)

- The level above the surface: space is built (see "Space and cosmology"; what it leaves for later is
  listed there). In the solar system: the formation disc, a third star,
  orbital inclination of planets, atmosphere and magnetic field on the card, and one world record
  per planet (one record holds one surface for now). What the full solar system still lacks is
  listed in its own section.
- Of stage 2 Tectonic plates: see "Tectonics" below for what is built and what is listed as coming
  later. Of stage 11 Civilisations (the six sub-stages are views of the one
  simulation): races as the author defines them with needs profiles (peoples are made by the
  simulation, all of one race, human), editing by hand (painting a culture or a border, moving or
  splitting states, drawing roads, adding an event at a point in time: only the author's own
  settlements, and the world's invasion, plague, famine and meteor events, are taken in), a
  fantasy-aware choice of homelands, the calendar of each culture from the celestial clock, the
  tree views (cultures, religions, the gods' family tree, the rule tree, dynasties) in the Trees
  tool, key people (prophets, founders, saints) as points, non-state actors (factions, orders),
  provinces and vassals as their own layer, bridges and passes as points, the trade layer with
  the goods on each route as its own layer (the goods are in the route's facts), the cultural
  and religious areas as polygons in Make maps (the screen draws them, the map file has states
  only), and the time control between the thirteen moments (it jumps; it does not slide through
  every year). Ruins are kept and drawn as ruins: small places are burnt in wars, sacked when a state is
  conquered, and given up now and then to flood, fever or bad harvests, so a long history leaves a few. Of stage 10
  Life: migration routes (paths between summer and winter ranges), the homelands of the sapient
  races (with their preferences) and races as species at all, evolution trees (and the tree tool
  they would be kept in), arrivals from outside as events with a place and time (a species can say it came
  from elsewhere or was made, with a note, but no event is written and no landmark made),
  "near an anomaly" as a condition (there are no anomalies yet), and species ranges as polygons in
  Make maps (they are layers on the screen and have entries, not map markers).
  Without tectonics turned on (it is optional): volcanoes and ranges by age are not derived, and
  metals follow the ranges and the crust rather than plate boundaries. Mountain passes between
  plates' ranges are not derived in either case.
- Of the surface stages: the ice-albedo and sea-level feedback loops (an ice age is an explicit
  setting instead; the cold extra over the poles stands in for the albedo), ocean currents, storms
  and hurricanes, fantasy precipitation, glacial erosion (U-shaped valleys, fjords), wind erosion
  (sand seas, dunes), erosion snapshots over time, fantasy resources and anomalies as sources,
  caves from rock types, and a "glacial maximum" picture for land bridges.
- The timeline with its three eras, the world-wide version selector and "split here". What is
  built of it is the History list and the time control of the Civilisations layer.
- Anomalies, and the solver half of the story-constraint layer (see "Region level, travel times and
  story constraints" below for what is built).
- Of import and audit: the tension map (disputed resources, bottlenecks, religious fault lines and
  non-state factions); adopting a world's relationship trees, timelines and values from the library
  (only places and entries as places are adopted); an import wizard for a map file's own projection,
  hemisphere and colour key (the picture is read as greys over a latitude and longitude band); the
  region's own story statements in the audit; fixes that add a ridge or an anomaly; auditing the
  sites' own contents (streets, buildings); a ruled audit of the civilisations' history. SVG export.

## Differences from the spec

- Stage 11's six sub-stages (settlement, cultures and peoples, religions, states and borders, roads
  and trade, history) are one stage with one simulation and one set of controls, as the spec's
  second version says; they are views of it (the maps of the layer, the sections of Places, the
  History list), not steps in a row.
- A preview (32 cells to a side) and a full build (96) run the same simulation on a different
  grid and give different histories (different capitals, a different count of states). The screen
  never mixes them: the full result replaces the preview's rasters and features in one step, so
  the key, the names, the list of states and the history always come from one run. Anything picked
  while the preview was showing is put down when the full result takes its place, since it may not
  exist in the new history.
- The wheel zoom of the map drew the world as it was at the first render (nothing, for a world
  opened and then built); it asks the latest drawing now.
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
