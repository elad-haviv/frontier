/**
 * Images in layers (stage 48): an image is drawn at the start of its layer, with the zones, so it
 * lies over the zones of the layers drawn before and under its layer's own. Paths, markers and
 * labels are drawn after every zone, so they stay above every image and can always be reached.
 */
import { type Position, imageUV, type Space } from "@frontier/geo";
import { layerTree, type MapFile, type MapImage } from "@frontier/schema";

/** Each layer's place in the order of drawing. An image in no layer comes before them all. */
export function layerOrder(map: MapFile): Map<string, number> {
  return new Map(layerTree(map.layers).map((n, i) => [n.layer.id, i]));
}

/** Where an image is drawn among the layers: its layer's place, or -1 when it has none. */
export const imageOrderOf = (order: ReadonlyMap<string, number>, image: MapImage): number =>
  image.layer != null ? (order.get(image.layer) ?? -1) : -1;

/** The images shown, in the order they are drawn: by layer, then as listed in the map. */
export function drawnImages(
  map: MapFile,
  shown: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
): { image: MapImage; order: number }[] {
  const order = layerOrder(map);
  return map.images
    .map((image, i) => ({ image, order: imageOrderOf(order, image), i }))
    .filter(({ image }) => shown.has(image.id) && !(image.layer != null && hidden.has(image.layer)))
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map(({ image, order }) => ({ image, order }));
}

/**
 * The images drawn under every zone shown, which can be drawn on their own canvas beneath the
 * features as before, and those drawn between zones, which the features' canvas draws in turn.
 */
export function splitImages(
  map: MapFile,
  shown: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
): { under: MapImage[]; between: { image: MapImage; order: number }[] } {
  const drawn = drawnImages(map, shown, hidden);
  // An image that blends or is masked (stage 56) is drawn through the features' canvas, and so
  // is every image, so that it blends with those under it.
  if (drawn.some(({ image }) => image.blend !== undefined || image.mask !== undefined)) {
    return { under: [], between: drawn };
  }
  const order = layerOrder(map);
  let lowest = Infinity;
  for (const f of map.features) {
    if (f.kind !== "zone" || hidden.has(f.id) || hidden.has(f.layer)) continue;
    lowest = Math.min(lowest, order.get(f.layer) ?? 0);
  }
  // An image of the lowest zone's layer is drawn before that layer's zones: still under them all.
  const under = drawn.filter((d) => d.order <= lowest).map((d) => d.image);
  const between = drawn.filter((d) => d.order > lowest);
  return { under, between };
}

/** An image covers the whole map: it gets no frame, and is not picked by a tap. */
export function coversWhole(space: Space, image: MapImage): boolean {
  if (image.rotate) return false;
  const [x0, y0, x1, y1] = image.extent;
  if (space.kind === "sphere") return x1 - x0 >= 359.9 && y1 - y0 >= 179.9;
  return x0 <= 0 && y0 <= 0 && x1 >= space.width && y1 >= space.height;
}

/**
 * The image a tap at a place picks: the topmost one there that is shown, not in a locked layer,
 * and does not cover the whole map. Null when none.
 */
export function imageAt(
  map: MapFile,
  space: Space,
  shown: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
  locked: ReadonlySet<string>,
  at: Position,
): MapImage | null {
  const drawn = drawnImages(map, shown, hidden);
  for (let i = drawn.length - 1; i >= 0; i--) {
    const { image } = drawn[i]!;
    if (coversWhole(space, image) || (image.layer != null && locked.has(image.layer))) continue;
    const [u, v] = imageUV(space.kind, image, at);
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return image;
  }
  return null;
}
