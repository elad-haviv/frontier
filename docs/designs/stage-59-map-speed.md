# Stage 59: keeping maps fast with many features and detailed shapes

- **Status:** Approved by Elad on 2026-12-11: parts A, B and C, one PR each, in that order, with
  the recommended answers to decisions 2–4. Part A is built (see "Built" below).
- **Board card:** F-54 (Maps: stay fast with many features and detailed shapes)
- **Measuring:** `scripts/map-speed/` (gen.mjs makes the test worlds, setup.mjs loads them into
  the e2e server, measure.mjs times them). See its README.
- No mockup: nothing on screen changes, except what decision 2 allows while a map is moving.

## How it was measured

Test worlds, each made twice (a globe map and a flat map), loaded through the real app on the
e2e server and driven by Playwright at 1440×900. Every timing is one redraw while panning (a 300 px
drag), zooming with the wheel, and moving the mouse over the map without pressing.

| World  | Zones × points | Paths × points | Markers | Points in all | File size |
| ------ | -------------- | -------------- | ------- | ------------- | --------- |
| Empty  | 0              | 0              | 0       | 0             | tiny      |
| Light  | 30 × 60        | 40 × 40        | 200     | 3,400         | 0.1 MB    |
| Medium | 150 × 300      | 150 × 300      | 1,000   | 91,000        | 2 MB      |
| Heavy  | 400 × 1,200    | 400 × 800      | 4,000   | 800,000       | 17 MB     |

Medium is roughly a realm map with traced coastlines and rivers; heavy is a world with detailed
SVG-imported borders. The cloud machine has no graphics card, so absolute times are about a slow
laptop's. A phone is slower still. What matters is the ratios.

## Today (before)

Time per redraw while panning (lower is better; 16 ms = smooth 60 fps, 33 ms = 30 fps):

| World  | Flat map | Globe  | Globe laid flat | Projection (Robinson) |
| ------ | -------- | ------ | --------------- | --------------------- |
| Empty  | 17 ms    | 17 ms  | 21 ms           | 36 ms                 |
| Light  | 28 ms    | 34 ms  | 43 ms           | 57 ms                 |
| Medium | 251 ms   | 365 ms | 565 ms          | 483 ms                |
| Heavy  | 1.1 s    | 1.2 s  | 3.2 s           | 1.9 s                 |

So a medium map pans at 2 to 4 frames a second and a heavy one at under 1. Zooming is about half
as slow as panning. Hovering is fine up to medium. On heavy it drops to 5 to 35 fps.

**Where the time goes** (CPU profile of the medium pan):

- **Redoing work that never changes, every frame: 55–70%.** Every redraw rebuilds each shape's
  curve and great-circle line from its points (`outline`, `densify`, `geoDistance`), and asks d3
  for each zone's area twice (`hasInside`, `zonePolygon`) just to learn whether it has an inside
  and which way round it goes. None of that depends on the view.
- **Placing zone names: 8–25%.** Each frame searches every on-screen zone's full outline for the
  best spot for its name (`polylabel`), at full detail.
- **Drawing to the canvas: 12–38%.** Stroking and filling every point of every shape, including
  points far smaller than a pixel and shapes that are off the screen.
- **Not the problem:** React re-renders while panning (0.2%), the images (an empty map pans at
  58 fps, apart from the projection's image mesh, which is rebuilt each frame), and hit testing
  (except on heavy).

**Also found: big maps can't be saved.** The server takes at most 1 MB in one request (Fastify's
default), and a map is saved whole. A map with more than about 50,000 points (the medium world
above) fails to save. It has to be raised for detailed maps to be possible at all.

## A trial (thrown away, not for merging)

To check the top finding, I tried two small changes locally: keep each shape's outline and its
globe checks until its points change, and drop screen points closer than half a pixel to the one
before. Results, panning:

| World / view          | Before  | Trial  | Faster by |
| --------------------- | ------- | ------ | --------- |
| Medium, flat map      | 251 ms  | 99 ms  | 2.5×      |
| Medium, globe         | 365 ms  | 83 ms  | 4.4×      |
| Medium, globe flat    | 565 ms  | 188 ms | 3.0×      |
| Medium, projection    | 483 ms  | 162 ms | 3.0×      |
| Heavy, flat map       | 1.1 s   | 245 ms | 4.7×      |
| Heavy, globe          | 1.2 s   | 371 ms | 3.3×      |
| Heavy, globe flat     | 3.2 s   | 1.1 s  | 2.9×      |
| Heavy, projection     | 1.9 s   | 717 ms | 2.6×      |

Zooming improved by the same amount or more (heavy globe 844 → 156 ms). Faster, but medium is
still at 6 to 12 fps, so the rest of the plan is needed too.

## The plan, ranked by gain for the work

### Part A: stop redoing work (invisible, low risk)

1. **Keep each shape's geometry until it changes.** Its curve, its densified line, its bounds,
   whether it has an inside, its d3 polygon. Kept per feature, keyed by its points, thrown away
   when it is edited. *Measured in the trial: 2.5–4.7×.*
2. **Thin to the pixel.** Points under half a pixel apart on screen are not drawn. *In the trial.*
3. **Zone names from a simple outline.** The best spot for a name is searched on a simplified
   outline (about 1 px tolerance), and kept while the zone and zoom stay the same. *Expected: the
   remaining 10–28% of a frame goes to almost nothing.*
4. **A grid index for hover, taps, snapping and name collisions,** so finding what is under the
   pointer looks at nearby shapes only. *Expected: heavy hover back to 60 fps.*
5. **Bigger maps can be saved.** Map saves accept up to 32 MB, sent compressed (the test maps
   shrink about 3× compressed). *Fixes a hard failure.*
6. **Projection image mesh kept** between frames while only the pan changes. *Small: the empty
   projected map goes from 28 to about 45 fps.*

*Expected after A: medium maps at 20–40 fps everywhere, heavy at 4–10 fps.*

### Part B: draw only what is seen, at the detail seen

7. **Skip what is off screen.** Each shape's bounds (kept in step 1) are tested against the view.
   On a globe, shapes on the far side are skipped by their bounding cap. *Expected: zoomed in to a
   tenth of the map, 5–10× fewer shapes drawn. No gain at the whole-world view.*
8. **Levels of detail.** For each shape, simplified copies for a few zoom bands (Visvalingam
   simplification, tolerance half a screen pixel at that band, so the difference can't be seen),
   made in a worker when the map opens and again for a shape after it is edited. The selected shape
   and one being edited are always drawn at full detail. *Expected: at the whole-world view a
   1,200-point border draws as 60–150 points, 5–10× less on heavy. This is what makes heavy usable
   zoomed out.*
9. **While moving, reuse the last picture.** On flat maps and globes laid flat, a pan or zoom
   moves and scales the last drawn picture straight away. The real redraw follows when the
   pointer or wheel rests (about 120 ms). On a globe or projection the picture can't be moved that
   way, so while a drag lasts shapes are drawn one detail level coarser and zone names wait. (This
   is decision 2.) *Expected: flat maps pan at 60 fps whatever their size; globes 30+ fps on medium.*
10. **Unpicked shapes kept as a picture.** Everything not picked or hovered is drawn once into an
    off-screen canvas. Picking, hovering or dragging a corner then redraws only that shape on top.
    *Expected: editing one zone on a heavy map feels like editing on an empty one.*

*Expected after A + B: medium smooth (50–60 fps) in every view, heavy 30+ fps zoomed out and
smooth zoomed in.*

### Part C: WebGL for features (proposed as "not now"; built after Elad chose it)

Drawing shapes with the GPU (fills cut into triangles, lines as strips, markers instanced) has the
highest ceiling, but it would rewrite the whole 1,000-line overlay: patterns, soft edges, dashes,
Find paths stretches, names along paths, paint masks by zones, the saved picture. A and B get
nearly all of the gain for a fraction of the risk. Worth looking at again only if real worlds go
well beyond "heavy".

## Phone and desktop

Same code for both. Phones are 3–5× slower than this machine, so every gain matters more there.
Step 9 does the most for them, because a finger pan is where slowness shows. The existing "draw
images coarsely while a finger pans" switch is reused for shapes.

## Decisions for Elad

1. **How far to go.** a) A then B, as two PRs (A first, so its gain ships quickly). b) A only.
   c) A, B and then C. *Recommended: a.*
2. **While a map moves, may it be briefly a little rougher?** a) Yes: on flat maps the picture
   slides and refreshes when you stop; on globes, slightly simpler shapes and no zone or path names
   until you stop. b) No: always full detail, so globes stay slower. *Recommended: a.* (Markers and
   their labels stay as they are either way.)
3. **How much to simplify when zoomed out.** a) Invisible (half a pixel). b) Faster but visible on
   close look (2 px, softer coastlines when zoomed far out). *Recommended: a.*
4. **Saving big maps.** a) Allow up to 32 MB, compressed. b) Keep 1 MB and say "too big to save"
   clearly. *Recommended: a.*

## After building

The same three scripts are run again on the same worlds, and the before/after table goes into
`docs/designs/stage-59-map-speed.md`, with a check that a picture of each test map is the same
pixel for pixel (within anti-aliasing) before and after Part A.

## Built

### Part A (PR for stage 59 A)

- `outline` keeps the outline made from an array of points with that array (a `WeakMap`), so a
  shape's curve and great-circle line are made once, not every frame. Map points are never
  changed in place, so an edit (a new array) makes a new outline. `hasInside` and `zonePolygon`
  keep their answer with the ring the same way.
- `screenLines` (and the pieces of a zone in a projection or on a globe laid flat) drop points
  within 0.7 px of the point kept before them (`thin` in `overlay.ts`).
- A zone's name is placed on its outline simplified to 1 px (`simplify` in `@frontier/geo`,
  Douglas–Peucker), and screen boxes are found without spreading huge arrays into `Math.max`.
- `shapeAt` and `snapAt` skip a path or zone whose screen box is out of reach of the pointer
  (`boxOf`, kept with each screen line).
- Map saves take up to 32 MB (unpacked) and may be sent gzipped; the web app packs any save over
  256 KB where the browser has `CompressionStream` (`maps/packed.ts`, `sendPacked` in `api.ts`).
- Not done in A: keeping the projection's image mesh between frames (step 6). It depends on the
  part of the globe on screen, so it moves to Part B with the other work on gestures.

Time per redraw while panning, before → after A (same machine and worlds as above; heavy runs are
short, so their numbers move by ±30% from run to run):

| World / view       | Before | After A | Faster by |
| ------------------ | ------ | ------- | --------- |
| Light, flat map    | 28 ms  | 23 ms   | 1.2×      |
| Light, globe       | 34 ms  | 20 ms   | 1.7×      |
| Medium, flat map   | 251 ms | 81 ms   | 3.1×      |
| Medium, globe      | 365 ms | 80 ms   | 4.6×      |
| Medium, globe flat | 565 ms | 118 ms  | 4.8×      |
| Medium, projection | 483 ms | 137 ms  | 3.5×      |
| Heavy, flat map    | 1.1 s  | 253 ms  | 4.5×      |
| Heavy, globe       | 1.2 s  | 350 ms  | 3.5×      |
| Heavy, globe flat  | 3.2 s  | 491 ms  | 6.5×      |
| Heavy, projection  | 1.9 s  | 423 ms  | 4.4×      |

Zooming: medium globe 237 → 48 ms, heavy globe 844 → 160 ms. Hover on heavy, globe laid flat:
5 → 45 fps. After A, 35–57% of a medium frame is the browser filling and stroking pixels, and on
a globe most of the rest is projecting each point: both are what Part B cuts.

### Part B (PR for stage 59 B)

- **Levels of detail** (`lod.ts` in `@frontier/geo`): every path and zone outline is drawn
  simplified to half a screen pixel (`detailOf`, Douglas–Peucker in map units), made once per zoom
  band (powers of two) and kept with the outline. `unitsPerPixel` gives a pixel's size in map
  units for each view; projections divide it by 3 (Mercator by 12), as they stretch away from
  their middle. Picked shapes, shapes in a group and shapes whose points are being edited are
  always drawn whole.
- **Off the screen** (`onScreenTest`): a flat map tests each outline's box; a globe, and a globe
  laid flat, test a cap round the outline against the part of the ball in view, so the far side
  and everything beyond a close view are skipped. Projections draw everything. Markers were
  already skipped off screen.
- **While the view moves** (decision 2): any change of the view alone counts as moving. The
  features are drawn on a canvas of their own (`.map-features`, under `.map-top`, which only takes
  the presses). On a flat map and a globe laid flat that canvas is slid and scaled by CSS as a
  picture, with nothing redrawn; on a ball or a projection the shapes are drawn at 2 px detail and
  the names of paths and zones wait. 150 ms after the view last changed, everything is drawn in
  full. A press that reads where the features are (`shapes.current`) draws in full first, so it
  never hits a shape where it used to be.
- Path and zone names gather each feature's screen lines once instead of searching every shape
  for every feature (that was quadratic in the map's size).

Time per frame while panning (on flat maps and globes laid flat this is the slide; the full
drawing once the view rests costs about what "After A" says, once):

| World / view          | Before | After A | After B | fps after B |
| --------------------- | ------ | ------- | ------- | ----------- |
| Medium, flat map      | 251 ms | 81 ms   | 20 ms   | 51          |
| Medium, globe         | 365 ms | 80 ms   | 27 ms   | 37          |
| Medium, globe flat    | 565 ms | 118 ms  | 21 ms   | 49          |
| Medium, projection    | 483 ms | 137 ms  | 70 ms   | 14          |
| Heavy, flat map       | 1.1 s  | 253 ms  | 23 ms   | 43          |
| Heavy, globe          | 1.2 s  | 350 ms  | 65 ms   | 15          |
| Heavy, globe (close)  |        |         | 24 ms   | 41          |
| Heavy, globe flat     | 3.2 s  | 491 ms  | 27 ms   | 37          |
| Heavy, projection     | 1.9 s  | 423 ms  | 240 ms  | 4           |

After B, more than half of what is left on a globe or a projection is the browser filling and
stroking (on this machine, in software). Projections are the slowest: the whole world is in
view, nothing can be skipped, and the picture can't slide. Part C (WebGL) is aimed there.

Not done in B: keeping unpicked shapes as a picture while one is edited (step 10), and keeping
the projection's image mesh between frames (step 6). Both move to Part C, where shapes and
images are drawn by the same GPU pipeline.

### Part C (PR for stage 59 C)

Elad chose to build WebGL after A and B (2026-12-11). The speed test page
(`/home/claude/glproto/bench.html`, published as the artifact "Map drawing speed test") on his
computer (AMD Radeon, Direct3D 11 through ANGLE) drew the heavy world in 3 ms with WebGL against
75 ms on a canvas, and the medium world in 2.8 ms against 8.6 ms.

Rather than rewrite the overlay, WebGL takes over only the bulk of the work: **plain zones and
paths** (`glFeatures.ts`).

- The overlay still decides what is drawn, in what order, and where each feature lands for a tap.
  A zone of one ring with no pattern, soft edge, dashes or undated perforation, that is not
  picked and not faded by time, and a path with no dashes, stretches or river end, that is not
  picked and not faded, are handed to the WebGL layer as triangles with their colours. Everything
  else is drawn on the canvas as before.
- **Order is kept**: the triangles gathered so far are drawn in one call on a WebGL canvas of
  their own and laid onto the features' canvas (`drawImage`) just before anything the canvas
  draws itself: an image between zones, a patterned or picked zone, a path with stretches, the
  markers. A map of plain shapes is one draw call and one lay.
- **Fills** are cut into triangles by earcut. On a flat map the triangles are kept with the
  outline at each level of detail (moving and scaling changes no triangle); on a ball they are
  kept too, made on the plane touching the globe at the zone's middle, and used while the zone
  lies wholly on the side in view; a zone across the edge is clipped by d3 and cut afresh (or left
  to the canvas when d3 gives a piece within another). A globe laid flat keeps its pieces and
  triangles for as long as its middle longitude stays; a projection cuts its pieces afresh.
- **Lines** are strips mitred at the joins (mitres kept short at sharp turns), with round caps;
  paths get their paper casing, then their colour, as on the canvas. Joins are mitred, not round:
  at the widths used the two can't be told apart.
- **Where WebGL is not used**: no WebGL 2, a lost context, or WebGL drawn in software (SwiftShader,
  llvmpipe: there it is slower than the canvas). `localStorage["frontier.glMap"]` set to `"off"`
  or `"on"` overrides, to compare on one machine. The browser tests run in software, so they draw
  on the canvas; the map specs were also run here with WebGL forced on (33 passed), and the
  pictures of every view of the medium world match the canvas's to 0.1% of pixels (antialiasing).

Time per frame can't be measured in this container: it has no graphics card, so WebGL is drawn
in software, and waiting for it (`drawImage`) is half of each frame. The JavaScript the layer
adds (strips, triangles, packing) is about 2% of a heavy globe's frame. On a real graphics card
the GPU's share is what the speed test measured: a few milliseconds.

Not done: markers and names stay on the canvas (they are few, and names are text); the
projection's image mesh (step 6) and a kept picture of unpicked shapes while one is edited
(step 10) were left out: with shapes on the GPU they matter less. Worth doing only if a real map
still feels slow.
