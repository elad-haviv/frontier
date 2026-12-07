# Stage 40: cliffs, hills and peak names when building a height map from the picture

- **Status:** Approved by Elad on 2026-12-07, with every decision as recommended.
- **Board card:** F-27, "Maps: cliffs, hill symbols and peak names when reading a height map".
- **Builds on:** `stage-21-infer-height-map.md` (its "Left for later": cliffs from hachures, peak
  names in the picture's lettering, hill symbols, a thin-plate solve, and the stale marking that
  ignores moved features). Everything approved there stands.

Mockup: `stage-40-height-map-cliffs-and-peaks.html` (desktop and phone, five scenes; "Mark what's
new" outlines the changes in purple). Screens of today's app and of the mockup are in
`stage-40-shots/` (`today-*`, `mock-*`).

## What's wrong today

- **Cliffs are never found.** The Cliff tool (C) exists, but Find hints doesn't look for
  hachures, the rows of short ticks painters draw along an escarpment. The builder makes a gentle
  slope where the picture shows a wall.
- **Hill marks are ignored.** Small ⌒ arcs (rolling ground) aren't looked for, and there is no
  kind for them. Land between plain and mountains gets only the faint rise away from the sea.
- **Peaks have no names.** A found peak reads "Peak · high peaks". Two peaks in one range read the
  same in the list and on the preview (`today-d-03`). A marker named "Mt. Corran" becomes a peak,
  but its name shows only in the reason line (`today-d-05`). Names lettered in the picture are
  never read.
- **Peaks look like cones.** The smooth fill (Laplace) puts rings of contours around a point
  (`today-d-07`, `today-d-09`). Stage 21 named the thin-plate solve as the cure.
- **Moving a feature doesn't mark the height map stale.** Hints tied to a feature (a zone that
  counts as mountains, a river path, a marker named as a peak) keep no shape, so the hash doesn't
  change. Move the Mt. Corran marker across the island and Layers still says "from 8 hints", not
  "Hints changed" (`today-d-11`). Changing a style's "counts as", or renaming the marker so it no
  longer reads as a peak, is missed too.
- Small: the Layers row runs the name and the tag together ("from hintsgenerated").

## The design

### 1. Find hints looks for two more things

| Kind | How it is found | Says about height | Reason, as shown |
| --- | --- | --- | --- |
| **Cliff** | Rows of short ticks, about evenly spaced and parallel, all on one side of a line (hachures). Not taken: ticks along the coast that run parallel to it (shore ripples), or crossed hatching | A step, high on the side the ticks start from | 64% "31 short ticks in a row along a line, all on its south side: hachures. A cliff, high on its north side." |
| **Hills** (a new zone kind) | ⌒ arcs, wider than tall and with no point, drawn close together, smoothed into an area (like highland from mountain symbols) | Rolling ground, "lowland" to "hills": lower than highland, with no ridged detail | 74% "16 hill marks (⌒, wider than tall, no point) drawn close together: rolling ground, lower than mountains." |

- On the preview, found cliffs use the cliff mark that already exists (a line with ticks down the
  slope). Hills get their own mark: a dotted outline filled with faint arcs (mockup scene 1). Both
  have a row in the Hints tab, with ✓ all / ✕ all.
- The selected cliff's controls are the ones stage 21 approved: **Height of the step** (a bank …
  a wall), **High side the other way**, Accept / Reject (scene 3). Hills get **From / To** and
  **Holds**, like highland.
- The Zone tool's kinds gain **Hills**. The Cliff tool stays as it is.
- With a build, a new check: **Cliffs stand: 1/1**, meaning the step is there along the cliff's
  whole length. It's also a badge on the preview. It fails when a river or a peak pulls against
  the cliff.

### 2. Peak names

- **A peak can have a name**, typed by Elad or read from the picture. It shows everywhere the peak
  does: on the preview ("Mt. Corran · high peaks"), in the list, and as the title of the selected
  hint. The selected peak gets a **Name** field (scene 2), with a line saying where the name came
  from: "Read from the lettering beside it", "From the marker Mt. Corran" or "Named by you".
  Clearing the field leaves the peak unnamed.
- **Read names** (decision 1). Below the summary on the Hints tab is a short box, "Names in the
  lettering". Its button sends the picture to the project's AI once and asks for each piece of
  lettering and where it sits. A name beside a found peak (within about two symbol widths) names
  that peak. A name like "Mt. X" or "X Peak" with no peak symbol nearby becomes a peak that waits
  for review. Other names are listed as not used, with the reason: "The Grey Downs, Lough Ama:
  they name no peak". Reading the lettering for other names (ranges, lakes) is left for later.
- **Names on the preview** have a chip, **Names** (L), next to **Hints**, because tags can cover
  the picture's own lettering.
- **Putting named peaks on the map** (decision 2). The Build tab gets a box, **Peak names on your
  map**, listing the named peaks the map has no marker for. Each has a tick, and there's a choice
  of layer. On **Use**, every ticked peak becomes a marker with that name. The marker then holds
  its peak (the hint is tied to it, as for markers today), so moving the marker moves the peak.
  The toast says so: "Height map built from 13 hints, and 2 peaks added as markers". Undo takes
  both back in one step.
- Cliffs and hills don't become features. On the map they show as Relief (H): after a build the
  cliff is a hard shaded edge and the hills are soft bumps (scene 4, scene 5).

### 3. Rounder mountains (thin-plate)

- At **Normal** and **Fine**, the builder solves for smooth curvature (thin-plate) rather than
  smooth slope (Laplace). Peaks come out rounded, not as cones, and a cliff can be a sharp step
  without dragging the land around it. **Draft** keeps the faster smooth fill. There's no new
  control: Mountain sharpness still adds the ridged detail on top.
- The build line says so: "Built in 0.46 s from 13 hints · mountains rounded (thin-plate)".
  `generated.solve` records which solve was used. A height map built before this stage is left as
  it is until it's built again.
- Budget: Normal stays under 0.8 s on a desktop and 2 s on an iPhone 13. If thin-plate can't fit
  that on a phone, phones build Normal with the smooth fill and say so.

### 4. Stale marking that sees features (the card's bug)

- The hash in `terrain.generated.hints` covers the hints **as they are used**: a tied hint's
  shape taken from its feature, a peak's name and position taken from its marker, and what its
  style counts as. A tied feature that is moved, reshaped, deleted, restyled or renamed (so it no
  longer reads as a peak) now changes the hash.
- When the height map is out of date (scene 5):
  - The **Terrain chip** gets an amber dot and reads "Terrain · out of date".
  - The **Layers → Terrain** row turns amber and says why, when it can: "Hints changed since it
    was built: you moved the marker “Mt. Corran”, which holds a peak". Next to it are **Build
    again** (primary) and **Adjust…**.
  - The first time it happens in a visit, a toast says "“Mt. Corran” holds a peak: the height map
    is now out of date · **Build again**".
  - Find paths' terrain line keeps the wording it has today.
- **Build again** rebuilds where it is (decision 4): the same hints, settings and seed, in the
  worker, then it uploads the image and saves `terrain` as one step, with "Height map built
  again from 13 hints · Undo". It does not open the dialog. Offline it is greyed out, with "Needs
  a connection to save the image", and Adjust… still works.
- Also fixed: the missing space and dot between the name and "generated" in the Layers row.

## Phone and desktop

- **Desktop:** everything happens in the Terrain dialog, as in stage 21. The Names chip sits by
  Hints under the preview. The Name field and the Read names box are on the Hints tab. Peak names
  on your map is on the Build tab, under the checks.
- **Phone:** the same full-height sheet. Names sits after Hints on the strip under the preview
  (it wraps to a second line at 390 px). The Name field is 44 px tall in the selected hint's card.
  The Build step has the names box above the bottom bar, which stays **‹ Hints · Use this height
  map**. On the map, the chip at the top left shows the amber dot and "Out of date". A tap opens
  the Terrain part of the Layers sheet with **Build again** as a full-width button.
- Touch: a cliff is drawn as today (a tap adds a point; tapping the last point again finishes it).
  A marker that holds a peak is dragged like any marker.

## Empty states

- **No hachures:** "Cliffs · none found · draw one with C". **No hill marks:** "Hills · none found
  in the picture". These are the same quiet rows that stage 21 used for Hills.
- **Read names, no AI set up:** the button is greyed out, with "Reading the lettering needs the
  project's AI with a model that reads pictures. Set one up in Settings › AI." **Offline:** "Needs
  a connection." Typing names still works.
- **Read, but no name beside a peak:** "Read 4 names. None is beside a peak. Name a peak by
  selecting it." **No lettering at all:** "No lettering found in the picture."
- **Build tab, no named peaks:** "No peak has a name. Name one on the Hints tab, or Read names."
  **All named peaks already have markers:** the box shows "Every named peak is on your map."
- **Up to date:** no dot, no toast, and the row reads "from 13 hints · coast 100% · rivers 2/2".

## Keyboard

- Unchanged: V P O R Y **C** Z, Enter finishes a line, Esc, N / A / X, H, B, S, 1–4, undo and redo.
- New in the dialog: **L** shows or hides peak names. **F2** on a selected peak focuses its Name
  field (Enter or Esc leaves it, and Esc there doesn't close the dialog).
- Read names, the ticks in Peak names on your map, and Build again are ordinary buttons and
  checkboxes. The preview's announcement includes the name ("Selected: Mt. Corran, high peaks, in
  use").

## Decisions

1. **How are peak names read from the picture's lettering?**
   a) Elad presses **Read names**, which sends the picture once to the project's AI (a model that
   reads pictures). It handles curved and decorative lettering well. It needs a connection and AI
   set up, and costs a few cents. b) Text recognition in the browser: it works offline and is free
   after a download of about 4 MB, but does badly on curved, spaced-out or italic map lettering.
   c) Don't read the lettering: names come only from markers and labels on the map and from typing.
   **Recommend a**, behind a button so nothing is sent unasked. Typing a name is always possible.

2. **Do named peaks go onto the map?**
   a) Offered at Use as a ticked list, **off by default**. The markers made hold their peaks.
   b) Names stay in the hints and only show in the Terrain dialog. c) Always added.
   **Recommend a.** A marker makes the peak searchable, linkable to an entry, and a place Find
   paths can route to. It's off by default because a name already lettered in the picture is then
   printed twice: marker labels can't be hidden today (scene 5 shows the doubling).

3. **How do found cliffs start?**
   a) Like every other hint: in use at 70% and above. b) **Cliffs always wait** for review in
   this first version, and hills follow the 70% rule.
   **Recommend b.** A wrong cliff puts a wall across the land, and hachures are easy to confuse
   with other ink, as stage 21 found. It's one click per cliff, and Next suggestion (N) goes
   straight to it.

4. **What happens when a tied feature changes after a build?**
   a) Mark it out of date (chip, Layers row, a toast once), with **Build again** rebuilding where
   it is. b) Rebuild by itself after the change. c) Mark it, and Build again opens the dialog (as
   the button does today).
   **Recommend a.** Each build uploads a new image and makes a commit: rebuilding on every drag
   would add one per nudge, and a marker dragged five times would make five. One click is cheap,
   and the dialog stays for real changes.

## Data

```jsonc
"terrainHints": [
  { "id": "k3m9p2qa", "kind": "peak", "at": [452, 112], "h": 0.94, "name": "Mt. Corran",
    "named": "lettering", "state": "accepted", "by": "found", "conf": 0.88 },   // named: lettering | you
  { "id": "c7d1e0aa", "kind": "cliff", "points": [[176, 244], …], "h": 0.55, "flip": false,
    "state": "waiting", "by": "found", "conf": 0.64 },
  { "id": "h2l9s0qe", "kind": "hills", "points": [[200, 138], …], "h": 0.15, "h2": 0.35,
    "state": "accepted", "by": "found", "conf": 0.74 }
],
"terrain": { …, "generated": { …, "solve": "thin-plate", "hints": "9e1c…" } } // hash of the hints as used
```

- `TERRAIN_HINT_KINDS` gains `hills`. `MapTerrainHint` gains `name?` (at most 80 characters) and
  `named?`. Older readers pass both through, as stage 21's fields do.
- `hintsHash` takes the hints as they are used (after `tiedHints`), so the map page computes it
  from the hints, the features and the styles. `hintsChanged` gets the same inputs. The hash
  changes for every existing generated map once. On first load each one is quietly re-stamped
  if its built hints match the resolved ones, so no map shows "out of date" just because of the
  upgrade.

## Build notes (about 7 days)

- **Finding (2.5 days):** `terrainHints/find.ts` gets hachure rows (ink components that are short
  and thin, grouped by spacing and direction, the line fitted through their roots, and the high
  side from which end of each tick sits on the line) and hill arcs (components wider than tall,
  with no apex, rounded tops, by density). Synthetic test pictures go in `synthetic.ts`: a hachured
  cliff, a coast with shore ripples (which must not count as a cliff), and hill marks.
- **Read names (1 day):** a server route that sends the map picture to the project's AI and asks
  for `{ text, x, y }`. It is refused when the model can't read pictures, and its cost is logged as
  other AI calls are. The page matches the results to peaks.
- **Builder (1.5 days):** a thin-plate multigrid in `build.ts` next to the Laplace solve, a step
  constraint for cliffs, the hills target, and the new check. Tests: peaks with no cone (the
  curvature at the summit is bounded), the cliff's step height, and the time budget.
- **Workspace (1 day):** `TerrainHints.tsx`: the Name field, the Names chip and L, the Read names
  box, the Hills kind and zone option, the Peak names box and making markers on Use (one Undo step).
- **Stale (0.5 day):** `hash.ts` over the hints as used; `MapPage.tsx`: the chip, the Layers row,
  the toast, Build again without the dialog, and the re-stamp on load.
- **Browser tests (0.5 day):** add a hachure row and hill marks to the `infer-heights` fixture;
  `terrainhints.spec.ts`: find the cliff and accept it, name a peak, Use with one marker, move the
  marker and see "out of date", then Build again.

## Not in this stage

- Names for ranges, lakes and seas from the lettering (they're read, then listed as not used).
- Hiding a marker's label, so a lettered peak isn't printed twice.
- Cliffs found in a real height map. This stage only reads the painted picture.

## Built

How the build differs from the plan above:

- Detection and the solve live in `apps/web/src/map/terrainHints/` (with their tests there,
  `cliffs.test.ts` and `page.test.ts`), where the stage 21 finder and builder are, not in
  `packages/geo`.
- A cliff is found from its backbone: the line the ticks hang from, with ticks on one side only.
  Hachures drawn with no line joining them are not found; draw those with C.
- A cliff lifts its high side rather than cutting a trench on its low side, so it reads as the
  edge of higher ground. Near a cliff the build adds less detail and does no thermal settling,
  which would wear the step away.
- A marker or label holds its peak whatever it is called once the peak is tied to it (made at
  Use, or kept tied before), so renaming "Mt. Corran" to "The Anvil" keeps the peak.
- The refusal for a model that cannot read pictures uses the existing `ai_off` code, with the
  wording of the design.
- Thin-plate at Normal and Fine stayed within the time budget on the test pictures, so there is
  no fallback to the quick fill on phones.
- Out of date is worked out from the features as drawn at the map's year, as Find paths and the
  Terrain dialog see them.
