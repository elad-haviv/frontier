/**
 * A picture of a map as it is shown: the same view, projection, images, layers and features, at a
 * larger size, drawn in the browser on canvases of its own and saved as a PNG.
 */
import { makeView, type ViewState } from "@frontier/geo";
import { type MapFile, planarSpace } from "@frontier/schema";
import { drawLegendCard, type LegendRow } from "./biomeLegend.ts";
import { drawOverlay, type OverlayInput } from "./overlay.ts";
import { MapRenderer } from "./renderer.ts";
import { splitImages } from "./imageLayers.ts";
import { composited, drawComposited, paintCanvas, paintKey } from "./paintDraw.ts";
import { heatCanvas, heatGridNow, heatKey } from "./heatStore.ts";

/** The view scaled up: the same place in the middle, everything `f` times larger. */
export function scaleView(state: ViewState, f: number): ViewState {
  if (state.kind === "projected")
    return { ...state, k: state.k * f, x: state.x * f, y: state.y * f };
  return { ...state, k: state.k * f };
}

/** The largest side a picture may have, in device pixels: what phones' canvases still draw. */
const LARGEST = 8192;

export async function mapPicture(input: {
  map: MapFile;
  state: ViewState;
  width: number;
  height: number;
  scale: number;
  images: (MapFile["images"][number] & { url: string })[];
  overlay: Omit<
    OverlayInput,
    "map" | "view" | "selected" | "selectedVertex" | "sketch" | "editing"
  >;
  /** The biomes' legend card, drawn at the bottom left when there are rows. */
  legend?: readonly LegendRow[];
}): Promise<Blob> {
  const ratio = window.devicePixelRatio || 1;
  const f = Math.min(input.scale, LARGEST / (Math.max(input.width, input.height) * ratio));
  const w = Math.round(input.width * f);
  const h = Math.round(input.height * f);
  const state = scaleView(input.state, f);

  const glCanvas = document.createElement("canvas");
  const top = document.createElement("canvas");
  glCanvas.style.width = `${w}px`;
  glCanvas.style.height = `${h}px`;
  // The images are fetched again for this canvas; the picture is drawn once they have arrived.
  let arrived = 0;
  let ready: () => void = () => undefined;
  const all = new Promise<void>((resolve) => (ready = resolve));
  const space = planarSpace(input.map.space);
  // Paint (stage 56) is made here, with nothing to wait for.
  const fetched = input.images.filter((i) => !i.paint && !i.heat);
  const renderer = new MapRenderer(glCanvas, () => {
    arrived += 1;
    if (arrived >= fetched.length) ready();
  });
  for (const image of input.images) {
    if (image.paint) {
      renderer.loadCanvas(image.id, paintKey(image, space), paintCanvas(image, space));
    } else if (image.heat) {
      // A heat map (stage 57): its grid through its ramp.
      const grid = await heatGridNow(image);
      if (grid) renderer.loadCanvas(image.id, heatKey(image, grid), heatCanvas(image, grid));
    } else renderer.load(image.id, image.url);
  }
  if (fetched.length === 0) ready();
  await Promise.race([all, new Promise((r) => setTimeout(r, 30_000))]);

  top.width = Math.round(w * ratio);
  top.height = Math.round(h * ratio);
  const out = document.createElement("canvas");
  out.width = top.width;
  out.height = top.height;
  const ctx = out.getContext("2d")!;
  const view = makeView(state, w, h);
  // Images under every zone first; those between zones are drawn with the features (stage 48).
  const shownIds = new Set(input.images.map((i) => i.id));
  const byId = new Map(input.images.map((i) => [i.id, i]));
  const split = splitImages(
    { ...input.map, images: input.map.images.filter((i) => byId.has(i.id)) },
    shownIds,
    input.overlay.hidden,
  );
  renderer.draw(space, state, split.under, w, h, false);
  // Copied at once, before the browser may clear a canvas it has not been asked to keep.
  ctx.drawImage(glCanvas, 0, 0, out.width, out.height);
  const images = split.between.map(({ image, order }) => ({
    order,
    draw: (c: CanvasRenderingContext2D) => {
      renderer.draw(space, state, [image], w, h, false);
      if (composited(image)) {
        const at = { map: input.map, view, space, hidden: input.overlay.hidden, land: null };
        drawComposited(c, glCanvas, image, at);
        return;
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.filter = "none";
      c.drawImage(glCanvas, 0, 0, c.canvas.width, c.canvas.height);
    },
  }));
  // The names of paths and zones are written where they were on the screen, `f` times larger.
  const again = input.overlay.pathNames?.again;
  drawOverlay(top.getContext("2d")!, {
    ...input.overlay,
    ...(again ? { pathNames: { on: true, again: { placed: again.placed, scale: f } } } : {}),
    map: input.map,
    view,
    selected: null,
    selectedVertex: null,
    sketch: null,
    editing: false,
    images,
  });
  if (input.legend?.length) drawLegendCard(top.getContext("2d")!, input.legend, h, ratio);
  ctx.drawImage(top, 0, 0);
  return new Promise((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("The picture could not be made."))),
      "image/png",
    ),
  );
}
