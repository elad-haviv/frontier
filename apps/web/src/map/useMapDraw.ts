/**
 * Draws the map: its images with WebGL, and its features on the canvas above, which also tells
 * where each feature landed so that a tap can find it.
 */
import { makeView, type Position, type ViewState } from "@frontier/geo";
import { type MapFeature, type MapFile, type MapStyle, planarSpace } from "@frontier/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { imageUrl, mapImageUrl } from "../api.ts";
import type { PointerKind } from "./gesture.ts";
import type { NameState } from "./featureNames.ts";
import { type DrawnShape, drawOverlay, type NameReport, type OverlayInput } from "./overlay.ts";
import { MapRenderer, MapsNeedWebGL } from "./renderer.ts";
import { splitImages } from "./imageLayers.ts";
import { composited, drawComposited, type Land, paintCanvas, paintKey } from "./paintDraw.ts";
import { shadeOf } from "./findPaths/client.ts";
import { heatCanvas, heatGrid, heatKey, onHeat } from "./heatStore.ts";
import { terrainExtent } from "./findPaths/page.ts";
import type { Tool } from "./tools.ts";
import { type GlLayer, makeGlLayer } from "./glFeatures.ts";
import type { MarkerSets, Names } from "./useMapFile.ts";

export function useMapDraw(
  map: MapFile | null,
  input: {
    /** The features as drawn now, with the shape on screen. */
    shownMap: MapFile | null;
    presence: NonNullable<OverlayInput["presence"]>;
    view: ViewState | null;
    size: { width: number; height: number };
    hidden: Set<string>;
    shownImages: Set<string>;
    selected: string | null;
    vertex: number | null;
    sketch: Position[];
    tool: Tool;
    editing: boolean;
    names: Names;
    pendingNames: Record<string, string>;
    sets: MarkerSets;
    /** New paths and zones are curved: the sketch is drawn as its curve. */
    curve: boolean;
    /** The kind of pointer that last pressed the map, which sizes the "+" handles. */
    pressKind: PointerKind;
    /** The library's path and zone styles. */
    styles: readonly MapStyle[];
    /** Groups: what is picked with the selection, the selected group's box, and their names. */
    groups: Pick<OverlayInput, "picked" | "groupBox" | "groupNames" | "unpickable">;
    /** Biome zones: the owner's biomes, and whether patterns and Soft edges are on. */
    biomes: NonNullable<OverlayInput["biomes"]>;
    /** The names of paths and zones are written (Layers › Names). */
    pathNames?: boolean;
    /** In points (stage 58): the shapes being edited and the points picked. */
    points?: OverlayInput["points"];
  },
) {
  const { shownMap, presence, view, size, hidden, shownImages, selected, vertex } = input;
  const { sketch, tool, editing, names, pendingNames, sets, curve, pressKind, styles } = input;
  const { groups, biomes } = input;
  const namesOn = input.pathNames !== false;
  /** The names of paths and zones written at the last draw, and what each did. */
  const written = useRef<NameReport>({ placed: [], states: new Map() });
  /** What the selected feature's name did at the last draw, for its side bar. */
  const [selectedName, setSelectedName] = useState<NameState | null>(null);
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const topCanvas = useRef<HTMLCanvasElement>(null);
  /**
   * The canvas the features are drawn on, under the top one, which takes the presses (stage 59):
   * while the view moves it is slid and scaled as a picture, and drawn again once it rests.
   */
  const featureCanvas = useRef<HTMLCanvasElement>(null);
  /** The canvas above the features, for what follows the pointer: the hover halo. */
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<MapRenderer | null>(null);
  /** Draws the images that lie between zones, one at a time, to be copied in (stage 48). */
  const between = useRef<MapRenderer | null>(null);
  /** Where each feature landed on the screen at the last draw. */
  const drawnShapes = useRef<DrawnShape[]>([]);
  /** WebGL for the plain zones and paths, where it helps (stage 59, part C); made at the first draw. */
  const glLayer = useRef<GlLayer | null | undefined>(undefined);
  /** While a finger pans, the images are drawn at a lower resolution. */
  const coarse = useRef(false);
  const icons = useRef(new Map<string, HTMLImageElement>());
  const [iconsLoaded, setIconsLoaded] = useState(0);

  const titleOf = useCallback(
    (f: MapFeature) =>
      f.label ?? (f.entry ? names[f.entry]?.title : undefined) ?? pendingNames[f.id] ?? "",
    [names, pendingNames],
  );

  const iconFor = useCallback(
    (f: MapFeature) => {
      if (f.kind !== "marker" || !f.icon) return null;
      const path = sets
        .find((s) => s.name === f.icon!.set)
        ?.icons.find((i) => i.name === f.icon!.name)?.path;
      if (!path) return null;
      const known = icons.current.get(path);
      if (known) return known.complete && known.naturalWidth > 0 ? known : null;
      const image = new Image();
      image.onload = () => setIconsLoaded((n) => n + 1);
      image.src = imageUrl(path);
      icons.current.set(path, image);
      return null;
    },
    [sets],
  );

  /**
   * While the view moves (stage 59): what else the last drawing was made from, the view of the last
   * full drawing, and the timer for the full drawing once it rests.
   */
  const motion = useRef<{
    others: unknown[] | null;
    stillView: ViewState | null;
    rest: number | null;
    /** Draws the features in full, while what is on screen is a moment old. */
    pending: (() => void) | null;
  }>({ others: null, stillView: null, rest: null, pending: null });
  /**
   * Where each feature landed on the screen at the last full drawing. Read while the view is
   * moving, it is drawn in full first, so a press finds what is under it now.
   */
  const shapes = useMemo(
    () => ({
      get current(): DrawnShape[] {
        const pending = motion.current.pending;
        if (pending) {
          motion.current.pending = null;
          pending();
        }
        return drawnShapes.current;
      },
      set current(next: DrawnShape[]) {
        drawnShapes.current = next;
      },
    }),
    [],
  );
  const [glError, setGlError] = useState<string | null>(null);
  const [redraw, setRedraw] = useState(0);
  // A heat map's grid arrived or was painted on: drawn again (stage 57).
  useEffect(() => onHeat(() => setRedraw((n) => n + 1)), []);

  // The height map's land, for paint and images shown only on land or at sea (stage 56).
  const terrain = map?.space.kind === "flat" ? (map.terrain ?? null) : null;
  const wantsLand =
    terrain !== null &&
    (map?.images.some((i) => i.mask?.where === "land" || i.mask?.where === "sea") ?? false);
  const landKey = wantsLand ? JSON.stringify(terrain) : null;
  const [land, setLand] = useState<{ key: string; land: Land } | null>(null);
  useEffect(() => {
    if (!landKey || !terrain || !map) return;
    let stale = false;
    const extent = terrainExtent(map, terrain);
    shadeOf({
      url: mapImageUrl(terrain.image, 2560),
      invert: terrain.invert === true,
      smoothing: terrain.smoothing ?? 0,
      seaLevel: terrain.seaLevel ?? null,
      land: true,
    }).then(
      (r) => {
        if (stale) return;
        const picture = document.createElement("canvas");
        picture.width = r.w;
        picture.height = r.h;
        picture
          .getContext("2d")!
          .putImageData(new ImageData(new Uint8ClampedArray(r.rgba), r.w, r.h), 0, 0);
        setLand({ key: landKey, land: { picture, extent } });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
    // The key is the terrain.
  }, [landKey]);
  const landNow = land && land.key === landKey ? land.land : null;
  useEffect(() => {
    if (!map || !view || size.width === 0 || !glCanvas.current || !topCanvas.current) return;
    if (!featureCanvas.current) return;
    if (!renderer.current) {
      try {
        renderer.current = new MapRenderer(glCanvas.current, () => setRedraw((n) => n + 1));
      } catch (err) {
        setGlError(err instanceof MapsNeedWebGL ? err.message : "The map could not be drawn.");
        return;
      }
    }
    const r = renderer.current;
    const wanted = window.innerWidth < 700 || r.maxTexture < 4096 ? 2560 : 4096;
    // Images under every zone shown go on their own canvas; those between zones are drawn into
    // the features' canvas in turn, from a second, hidden one.
    const { under, between: mid } = splitImages(map, shownImages, hidden);
    const space = planarSpace(map.space);
    /** A picture is fetched; paint (stage 56) is made here. */
    const load = (to: MapRenderer, image: MapFile["images"][number]) => {
      if (image.paint) to.loadCanvas(image.id, paintKey(image, space), paintCanvas(image, space));
      else if (image.heat) {
        // A heat map (stage 57): its grid through its ramp, once the grid has arrived.
        const grid = heatGrid(image);
        if (grid) to.loadCanvas(image.id, heatKey(image, grid), heatCanvas(image, grid));
      } else to.load(image.id, mapImageUrl(image.path, wanted));
    };
    for (const image of under) load(r, image);
    if (mid.length > 0 && !between.current) {
      try {
        const canvas = document.createElement("canvas");
        between.current = new MapRenderer(canvas, () => setRedraw((n) => n + 1), true);
      } catch {
        between.current = null;
      }
    }
    const b = between.current;
    if (b) for (const { image } of mid) load(b, image);
    // How many images are drawn, for the browser tests, which cannot read the canvas.
    glCanvas.current.dataset["between"] = String(mid.length);
    // Only the view changed: it is moving under a finger, a drag, the wheel or a key. The features
    // then slide as a picture, or are drawn rough, and are drawn in full once the view has rested
    // for a moment (decision 2). Even the first step of a move is cheap, so a slow full drawing
    // never makes the next step wait on another.
    const others = [
      map,
      shownMap,
      presence,
      size,
      hidden,
      shownImages,
      selected,
      vertex,
      sketch,
      tool,
      editing,
      curve,
      pressKind,
      styles,
      groups,
      input.points,
      biomes,
      namesOn,
      redraw,
      iconsLoaded,
      titleOf,
      iconFor,
      landNow,
    ];
    const m = motion.current;
    const onlyView = m.others !== null && others.every((o, i) => o === m.others![i]);
    const moving = onlyView;
    m.others = others;
    if (m.rest !== null) window.clearTimeout(m.rest);
    m.rest = moving ? window.setTimeout(() => setRedraw((n) => n + 1), MOVING_FOR) : null;
    const canvas = featureCanvas.current;
    /** Draws the features: coarser and without names while `rough` (the view is moving). */
    const drawFeatures = (rough: boolean) => {
      // Until a full drawing, the places the features were last drawn at are a moment old: a press
      // that reads them draws in full first (`shapes` below).
      m.pending = rough ? () => drawFeatures(false) : null;
      const drawnView = makeView(view, size.width, size.height);
      const images = b
        ? mid.map(({ image, order }) => ({
            order,
            draw: (ctx: CanvasRenderingContext2D) => {
              b.draw(space, view, [image], size.width, size.height, coarse.current);
              if (composited(image)) {
                const at = { map, view: drawnView, space, hidden, land: landNow };
                drawComposited(ctx, b.target, image, at);
                return;
              }
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              ctx.globalAlpha = 1;
              ctx.filter = "none";
              ctx.drawImage(b.target, 0, 0, ctx.canvas.width, ctx.canvas.height);
            },
          }))
        : [];
      const ratio = window.devicePixelRatio || 1;
      // The top canvas only takes the presses, but is sized as the features' (the browser tests
      // read its size to know the map is drawn at the size it is laid out at).
      for (const c of [canvas, topCanvas.current!]) {
        if (c.width !== Math.round(size.width * ratio)) c.width = Math.round(size.width * ratio);
        if (c.height !== Math.round(size.height * ratio))
          c.height = Math.round(size.height * ratio);
      }
      drawnShapes.current = drawOverlay(canvas.getContext("2d")!, {
        map: shownMap ?? map,
        presence,
        styles,
        view: drawnView,
        hidden,
        selected,
        selectedVertex: vertex,
        iconFor,
        titleOf,
        // The spot or area to place features in with AI is drawn as a straight zone being drawn.
        sketch:
          tool === "path" || tool === "zone" || tool === "measure"
            ? { kind: tool, points: sketch, curve }
            : tool === "split"
              ? { kind: "measure", points: sketch }
              : tool === "place"
                ? { kind: "zone", points: sketch }
                : null,
        editing,
        pluses: editing && tool === "select" ? pressKind : null,
        points: input.points ?? null,
        ...groups,
        biomes,
        pathNames: { on: namesOn, report: written.current },
        images,
        moving: rough,
        gl: glLayer.current === undefined ? (glLayer.current = makeGlLayer()) : glLayer.current,
      });
      // Drawn where it stands: no longer slid (stage 59), and the view it was drawn at kept, to
      // slide from while the view next moves.
      canvas.style.transform = "";
      m.stillView = rough ? null : view;
      // The names written, for the browser tests, which cannot read the canvas.
      topCanvas.current!.dataset["names"] = [
        ...new Set(written.current.placed.map((n) => n.letters.map((l) => l.ch).join(""))),
      ].join("|");
      setSelectedName(selected ? (written.current.states.get(selected) ?? null) : null);
    };
    // A press before the next frame reads the features as they are now, not as last drawn.
    m.pending = () => drawFeatures(false);
    const handle = requestAnimationFrame(() => {
      m.pending = null;
      r.draw(space, view, under, size.width, size.height, coarse.current);
      // On a flat map or a globe laid flat, the last full drawing slides and scales with the view.
      if (moving && m.stillView && slide(canvas, m.stillView, view)) {
        m.pending = () => drawFeatures(false);
        return;
      }
      drawFeatures(moving);
    });
    return () => cancelAnimationFrame(handle);
  }, [
    map,
    shownMap,
    presence,
    view,
    size,
    hidden,
    shownImages,
    selected,
    vertex,
    sketch,
    tool,
    editing,
    curve,
    pressKind,
    styles,
    groups,
    input.points,
    biomes,
    namesOn,
    redraw,
    iconsLoaded,
    titleOf,
    iconFor,
    landNow,
  ]);

  return {
    glCanvas,
    topCanvas,
    featureCanvas,
    liveCanvas,
    shapes,
    coarse,
    glError,
    titleOf,
    iconFor,
    selectedName,
    /** What a saved picture draws over its images. */
    overlay: {
      hidden,
      presence,
      styles,
      iconFor,
      titleOf,
      biomes,
      // The saved picture writes the names as the screen does, with no selection.
      groupNames: groups.groupNames?.map((g) => ({ ...g, ring: false })) ?? [],
      // The names of paths and zones as they were written on the screen, read when the picture
      // is made; the picture writes them again at its own size.
      get pathNames() {
        return { on: namesOn, again: { placed: written.current.placed, scale: 1 } };
      },
    },
    /** Draws again, as after a pan with a finger, at the full resolution. */
    redrawNow: () => setRedraw((n) => n + 1),
  };
}

/** How long the view rests before the features are drawn in full again, in milliseconds. */
const MOVING_FOR = 150;

/**
 * Slides and scales the features' canvas, drawn at `from`, to where they stand at `to`, as a
 * picture, on a flat map or a globe laid flat (stage 59). Nothing is copied: the browser moves
 * the canvas. False where a view cannot be slid so: a globe or a projection turns.
 */
function slide(canvas: HTMLCanvasElement, from: ViewState, to: ViewState): boolean {
  let dx: number;
  let dy: number;
  if (from.kind === "flat" && to.kind === "flat") {
    dx = (from.x - to.x) * to.k;
    dy = (from.y - to.y) * to.k;
  } else if (from.kind === "plate" && to.kind === "plate") {
    // A globe laid flat repeats every 360°: the nearer way round.
    const turn = ((((from.lon - to.lon + 180) % 360) + 360) % 360) - 180;
    dx = turn * to.k;
    dy = (to.lat - from.lat) * to.k;
  } else return false;
  // About the middle of the canvas, as its transform-origin is: s' = (s - c) * scale + d + c.
  canvas.style.transform = `translate(${dx}px, ${dy}px) scale(${to.k / from.k})`;
  return true;
}
