/**
 * Draws the map: its images with WebGL, and its features on the canvas above, which also tells
 * where each feature landed so that a tap can find it.
 */
import { makeView, type Position, type ViewState } from "@frontier/geo";
import { type MapFeature, type MapFile, type MapStyle, planarSpace } from "@frontier/schema";
import { useCallback, useEffect, useRef, useState } from "react";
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
  /** The canvas above the features, for what follows the pointer: the hover halo. */
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<MapRenderer | null>(null);
  /** Draws the images that lie between zones, one at a time, to be copied in (stage 48). */
  const between = useRef<MapRenderer | null>(null);
  /** Where each feature landed on the screen at the last draw. */
  const shapes = useRef<DrawnShape[]>([]);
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
    const handle = requestAnimationFrame(() => {
      r.draw(space, view, under, size.width, size.height, coarse.current);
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
      const canvas = topCanvas.current!;
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(size.width * ratio))
        canvas.width = Math.round(size.width * ratio);
      if (canvas.height !== Math.round(size.height * ratio))
        canvas.height = Math.round(size.height * ratio);
      shapes.current = drawOverlay(canvas.getContext("2d")!, {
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
      });
      // The names written, for the browser tests, which cannot read the canvas.
      canvas.dataset["names"] = [
        ...new Set(written.current.placed.map((n) => n.letters.map((l) => l.ch).join(""))),
      ].join("|");
      setSelectedName(selected ? (written.current.states.get(selected) ?? null) : null);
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
