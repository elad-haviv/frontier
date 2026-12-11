# Stage 61: change how many points a zone or path has

- **Status:** Approved by Elad 2026-12-11 with all recommended decisions (1a, 2a, 3a, 4a), plus
  Rough with How far, Scale and Seed (his additions). Built; see "As built" at the end.
- **Board card:** F-55 (Maps: change how many points a zone or path has)
- **Asked:** Elad, 2026-12-11: "Give me an option in polygons/paths to edit the level of detail
  (number of points)".
- **Mockup:** `stage-61-point-detail.html` (Desktop, Desktop · picked stretch, Phone), artifact
  https://claude.ai/artifact/QgDQazurkj2PZ3ozAg3Znn, shots in `stage-61-shots/`.

## What's wrong today

- A traced or imported coastline (SVG import, Find areas, freehand zones) can have hundreds of
  points. There is no way to thin it except deleting points by hand in Edit points.
- The other way round, a rough zone drawn with 8 clicks can't be given more points to shape
  finely, except "Add points between" on picked points, which only halves the picked sides.
- Stage 59 thins shapes only while drawing (invisible, never saved), so files stay as heavy as
  they were drawn.

## The design

A **Detail** control in the panel's **Shape** section (under Turn by / Size), for a picked path or
zone, or several at once:

- A heading with the point count ("Detail · 340 points") and a **Fewer ↔ More** slider whose
  middle mark is "as it is". Left goes down to the least a shape can keep (3 for a zone, 2 for a
  path); right goes up to 8× as many points.
- Moving the slider previews the result on the map at once: the new outline with its points as
  dots, the old outline faint and dashed beneath. Nothing is saved yet.
- Under the slider: "340 → 86 points · the edge moves up to 3 px at this zoom", and **Apply** /
  **Cancel**. Apply is one step to undo.
- **Fewer** drops the points that matter least first (the smallest wiggles, Visvalingam's rule),
  so the coast keeps its character as long as it can.
- **More** splits the longest sides first. A three-way switch, **Keep shape / Round off /
  Rough**, says what happens to the line: Keep puts new points on the straight sides (nothing
  moves), Round puts them on a smooth curve through the old points. A shape set to Curved gets
  points on its curve under Keep, so it looks the same.
- **Rough** (added at Elad's ask, 2026-12-11) makes the line irregular: every point is pushed off
  the line by fractal noise along its length, big slow bends plus small quick ones. Three controls
  (Elad, 2026-12-11): **How far** (Near ↔ Far) sets how far points move from where they were;
  **Scale** (Smooth ↔ Spiky) sets how they move against each other, from a few long soft bends to
  short sharp ones; **Seed**, a text field (a word or number) that fixes the pattern, with a ↻
  icon button (tooltip "Again") that puts in a new random seed. It works at the same
  point count too (a rough sketch can be roughened without adding points), and with the slider to
  the right it adds points first so the small bends have points to show in. Path ends, joins and
  stretch corners stay put; a path's roughness fades out near its ends.
- The point count can be clicked and typed exactly.
- **Several picked:** the slider works as a share (e.g. "50% of their points", 1,204 → 602).
- **Zones with holes or islands** (stage 55 rings): every ring is thinned by the same rule;
  no ring goes below 3 points, and none is removed.
- **Never moved:** the ends of a path, corners where another path joins (keepJoins), and the
  corners that bound a tunnel, steps or a climb (Find paths stretches).
- **Later shapes in time:** the shape in force at the current moment is changed, as stage 58's
  turn and size do.
- **Globe:** the same, measured on the sphere, so far-north coasts are not over-thinned.

### Part of a shape (in points)

In Edit points, with points picked, the strip at the foot gets a **Detail** button. It opens the
same slider in a small pop-up, and it works only on the stretch from the first picked point to the
last. The rest of the coast keeps every point. (Today "Add points between" stays as it is.)

### Phone

The same Detail block in the bottom sheet's Shape section, with a taller slider and full-width
Apply / Cancel. The map above shows the preview.

### Keyboard

The slider takes ← → (one step) and PgUp / PgDn (ten). Enter applies, Esc puts it back.

### Empty states

- An image, marker, label or route picked: no Detail (they have no points).
- A shape on a locked layer (or locked by itself, once stage 60 adds that): Detail is greyed with
  "Its layer is locked".
- A zone already at 3 points: the left half of the slider does nothing, and says "As few as a zone
  can have".

### Also reached from

The ⋯ menu on a zone or path row in Layers, and the map's right-click menu (stage 60 is making
those one shared list): **Detail…** picks the feature and puts the focus on the slider.

## Decisions

1. **The control.**
   (a) One Fewer ↔ More slider with a live preview and Apply (and the count to type).
   (b) Two buttons, Simplify and Add detail, each halving or doubling at a click.
   **Recommend (a):** you see the result before you commit, and you can stop exactly where the
   coast still looks right.
2. **New points when adding detail.**
   (a) A switch, Keep shape (default) / Round off / Rough.
   (b) Always keep the shape (only on straight sides).
   **Recommend (a):** keep is the safe default; round and rough are what make a sketch look
   natural, smooth or ragged.
3. **Part of a shape.**
   (a) Also in Edit points, on the picked stretch only (the Detail button in the strip).
   (b) Whole shapes only for now.
   **Recommend (a):** a coast often needs to be thinned only where a river delta was traced
   too finely.
4. **Several shapes picked.**
   (a) One slider for all, as a share of each one's points.
   (b) Only one shape at a time.
   **Recommend (a):** thinning a whole imported layer at once is the main use for big maps.

## Not in this stage

Thinning on save, automatically; a per-map "detail budget"; points kept per zoom level (stage 59
already draws far-away shapes thinner without changing the file).

## As built

- Geometry: `packages/geo/src/detail.ts`. `dropOrder` runs Visvalingam–Whyatt once with a heap
  (O(n log n)), so the slider only picks how many to keep; `more` shares new points among the
  sides by length (O(n)), on the straight side, or on the centripetal Catmull-Rom curve the map
  already draws for Curved (`catmullRom` from curve.ts); `roughen` pushes points along the side
  direction by 6 octaves of seeded value noise along the line's length. Lines are worked on as
  vectors ([x, y, 0] flat, unit vectors on a globe), so poles and the date line need no special case.
- Map level: `apps/web/src/map/detail.ts` (`planDetail`, `detailResult`, `countAt`/`posAt`);
  state: `map/useDetail.ts`, inside `useShapeEdit` as `shapeEdit.detail`. UI: `DetailBlock` in
  `components/map/ShapeTools.tsx` (in the Shape section, and as a pop-up over the points strip),
  `DetailGhost.tsx` (the old lines, dashed).
- The preview changes the map as a drag does (not remembered); Apply puts the map back and makes
  the change again as one remembered step; Cancel or Esc (the first step of Esc on the map) puts
  it back. Picking something else puts it back too.
- The slider: 0 = the fewest the lines may have, 50 = as they are, 100 = 8× (at most 200,000
  points in all), on a log scale. The count field takes an exact number.
- Pinned: a path's ends, corners other paths are joined at (`joinedTo`), and a path's stretch
  corners. Rough fades in over 6% of the line's length from each of them.
- In points, the picked stretch (first to last picked point of each ring, two or more picked)
  stays picked at its new points while the slider moves.
- Seed: any text; the ↻ button (tooltip "Again") puts in a new word-and-number seed.
- The "Detail…" item in the feature menus (stage 60's shared list: right-click and the Layers
  row ⋯) picks the path or zone, opens its panel and puts the focus on `#shape-detail-slider`.
  It is left out for a feature that is locked (by itself, its group or its layer).
