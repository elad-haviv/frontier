# Stage 56 · F-51 Paint: colour, gradient and noise, with blending and masks

## What's wrong today

The map's look comes from its pictures, zone fills and biome patterns. There is no way to wash the
sea a deeper blue, put a vignette round the edge, add paper grain, tint one kingdom, or fade
clouds over the mountains without making a picture in another program and bringing it in.

## The design

**Paint items.** Images (stage 48) are ordinary items in layers. Paint is a new item of the same
sort, added from the Layers pane's **Add ▾ → Paint…** (next to Add an image… and Add shapes from an
SVG file…). It comes in three kinds:

| Kind | Settings |
| --- | --- |
| **Colour** | One colour |
| **Gradient** | Linear or radial, 2–5 stops (colour plus where it sits), angle; drag its two handles on the map |
| **Noise** | Ten patterns in four families (below), two colours, scale, contrast and seed |

Noise patterns (each has a small preview tile in the panel):

| Family | Patterns | Looks like |
| --- | --- | --- |
| Grain | **Uniform** (white noise), **Gaussian** | Film grain, static, paper |
| Smooth | **Value**, **Perlin** | Soft blobs, gentle hills and hollows |
| Fractal | **fBm**, **Turbulence**, **Ridged**, **Warped** (domain-warped fBm) | Clouds and fog; billows and smoke; mountain crests and veins; marble and flowing rock |
| Cells | **Cells** (Worley), **Cracks** (cell edges) | Stone and scales; dried mud and crazed glaze |

The fractal patterns also have **Octaves** (1–8), **Roughness** (how much each finer layer adds)
and **Lacunarity** (how much finer each layer is). Fractal patterns are built on Perlin noise.
Simplex noise was left out because on a map it looks the same as Perlin.

Every paint item, and from now on every image, has:

- **Opacity**, 0–100%.
- **Blend**: Normal, Multiply, Screen, Overlay, Soft light, Darken, Lighten, Colour and
  Luminosity. These are the browser's own blend modes, so they look the same everywhere.
- **Mask** (where it shows):
  - *Everywhere*, the default.
  - *On land* or *At sea*: where the height map is above or below its sea level (only on maps
    with a terrain).
  - *Inside zones…*: pick one or more zones, or a whole layer of zones. Turn on **outside** to
    paint everywhere except there.
  - **Feather**: a soft edge from 0 to 40 screen pixels.
  - The mask follows the zones. Edit the zone and the paint follows.

**Where it draws.** A paint item draws at its place in its layer, with the images and zones. So a
paint layer above the map picture and below the features tints the land but not the names. A paint
item at the very top washes over everything except the labels, which always stay on top.

**Editing on the map.** Selecting a paint item shows its frame, the same frame images have, to
move, size and turn it. New paint covers the whole map. A gradient also shows its two stop handles.

**Globes.** Paint is drawn in longitude and latitude and goes through the same projection as images,
so it wraps the globe. Noise is seamless round the globe (it is sampled on the sphere), so there is
no seam at 180°.

**Readers** see the paint as part of the map. Paint has no name on the map and no entry, and it
does not show in the legend.

## Phone

The paint panel is a sheet: kind, colours, opacity, blend, mask. The gradient handles can be
dragged with a finger.

## Empty states

- Inside zones… with no zones on the map: "Draw a zone first, or use Everywhere."
- Turning a mask on while all its zones are hidden: the paint is hidden too. The panel says so.

## Decisions

1. **Paint is an item in a layer** (like images), not a layer setting. **Recommend yes.** It can
   be dragged between layers, turned off with its eye and reordered, as stage 48 decided for
   images.
2. **Blend modes on images too.** (a) Yes, the same Opacity, Blend and Mask on images. (b) Paint
   only. **Recommend (a).** It is the same drawing code, and a multiplied paper texture is the
   classic use.
3. **Custom patterns.** (a) The ten built-in patterns only. (b) Also "custom": upload a picture
   to tile as a pattern. **Recommend (a).** A picture is already an image, and with blend and mask
   it does the same job.


Approved by Elad on 2026-12-09 with every recommended decision (paint is an item in a layer; the
same opacity, blend and mask on images; the ten built-in patterns only). He asked for more noise
types before approving; they are the ten above.

## As built

- **Data.** Paint is an entry of the map's `images` with `paint` set and an empty `path`, so it gets
  layers, its eye, the frame, dragging between layers and reordering from stage 48 with no new
  code. `paint` is `{kind: "colour"}`, `{kind: "gradient", shape, angle, stops}` or
  `{kind: "noise", pattern, colours, scale, contrast, seed, octaves, roughness, lacunarity}`.
  Every image may have `blend` (left out: normal) and `mask` `{where: zones|land|sea, zones,
  outside, feather}`. A mask's `zones` may hold a layer's id, meaning every zone of that layer.
  `picturesOf(images)` in the schema leaves paint out, for everything that reads pictures: Find
  areas, Find paths, Suggest biomes, the Terrain dialog and its hints, the offline keeper, the 3D
  stack and the server's map preview.
- **Pixels.** `apps/web/src/map/paint.ts` makes the pixels (pure, unit-tested): 4×4 for a colour,
  256 along the long side for a gradient, 512 for noise. Noise is 3D Perlin (improved), value noise
  and Worley cells; fBm, turbulence, ridged and warped (domain warping) are built from Perlin. On a
  globe each pixel is sampled at its place on the sphere, so a whole-globe frame has no seam at
  180°. The renderer keeps a canvas as a texture (`loadCanvas`), made again only when the paint or
  the shape of its frame changes.
- **Blending and masks.** `apps/web/src/map/paintDraw.ts`. Once any shown image or paint blends or
  is masked, every image is drawn through the features' 2D canvas in layer order (not on the WebGL
  canvas under it), so blending works against the pictures and zones below. A masked item is drawn
  on a canvas of its own, cut with `destination-in` (or `destination-out` for "except there"), and
  laid on the map with the browser's `globalCompositeOperation`. Zones are cut by the same fill as
  the overlay draws (a new `fillZone` in overlay.ts, which the zone drawing now shares), so holes,
  globes and projections work. Feather is a canvas blur.
- **Land and sea** come from the height map through Find paths' worker (`paths.shade` with
  `land: true`), on flat maps with a terrain. In the panel those choices are greyed out with
  "(needs a height map)" otherwise.
- **Panel.** Layers › **Add paint…** adds a warm colour, multiplied, over the whole map, in the
  current layer, and opens its panel under the layers ("Paint: <name>"). Every image's and paint's
  menu has **Look…** / **Paint…** for the same panel. Paint rows show a swatch instead of a
  thumbnail. Opacity now goes down to 0 % (it was 10 %). "Take it off the map" on paint asks
  "Delete …?"; the last picture of a map still can't be taken off, but paint always can.
- **Saved pictures and embeds** draw paint, blending and zone masks. Land/sea masks show everywhere
  in a saved picture.
- **Not built:** dragging a gradient's two stop handles on the map (the angle and the stops are set
  in the panel), and a Paint… button on the image frame's bar.
- Tests: `paint.test.ts` (all ten patterns are deterministic by seed and vary, gradients, sizes, no
  seam on a globe), `paintDraw.test.ts`, `imageLayers.test.ts` (blending sends all images through
  the 2D canvas), e2e `mappaint.spec.ts` (add paint, noise, blend, mask to a zone and outside it,
  delete).
