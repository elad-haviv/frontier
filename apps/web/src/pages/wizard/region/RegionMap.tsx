/**
 * The map of a region: the cells coloured by a layer, with the roads, the places, the travel
 * route and its two ends drawn over them. Drag pans, the wheel and a pinch zoom, the arrow keys and
 * plus and minus do the same from the keyboard, and a click picks the nearest place (or, while the
 * screen asks for a point, sets that point). North is up.
 */
import {
  type KeyboardEvent as ReactKey,
  type PointerEvent as ReactPointer,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Feature } from "../../../wizard/index.ts";
import type { Vec3 } from "../../../wizard/index.ts";
import { dot, normalise } from "../../../wizard/index.ts";
import {
  type RegionBuild,
  type RegionLayer,
  type WindowPlan,
  planKey,
  planWindow,
  regionColours,
  regionPicture,
  regionRows,
} from "../../../wizard/region/index.ts";
import { placeIcons } from "../../../wizard/markers/place.ts";
import {
  PLACE_KINDS,
  PLACE_WORDS,
  type PlaceKind,
  iconRank,
  placeKindOf,
} from "../../../wizard/markers/sets.ts";
import {
  ICON_GAP,
  type MarkerDraw,
  NOTHING_SEEN,
  type PlacesSeen,
  pictureOf,
  sameSeen,
  useIconsLoaded,
} from "../features/markerIcons.ts";
import type { MapPick } from "../mapDraw.ts";

export interface RegionDraw {
  route: Vec3[] | null;
  mode: "foot" | "horse" | "ship" | "magic";
  a: Vec3 | null;
  b: Vec3 | null;
}

export interface RegionOverlays {
  roads: boolean;
  places: boolean;
}

interface View {
  zoom: number;
  /** The middle of the view in the region's own coordinates: 0 to 1 from the west and from the north. */
  cx: number;
  cy: number;
}

interface Marker {
  id: string;
  x: number;
  y: number;
  label: string;
}

const ZOOM_MAX = 12;

/**
 * What share of the unnamed villages and hamlets is drawn where a kilometre is `kmPx` pixels. A
 * realm (a thousand kilometres on a screen) has thousands, a speckle that hides the land and the
 * roads, so zoomed out only a share of the dots is drawn, growing with the zoom to all of them from
 * about 3 px to the kilometre (a province on a screen), never fewer than one in twelve.
 */
export function hamletShare(kmPx: number): number {
  return clamp(Math.pow(kmPx / 3, 1.5), 1 / 12, 1);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** The places whose names are always written: rank 0 and 1, a capital and a city. */
export const MUST_NAME_RANK = 1;

/**
 * Where a place's name goes: to the right of its mark, or if something is there (a name, an icon,
 * the mark of a place as important or more) to the left, then above, below, and at the four
 * corners. The marks of less important places (`rank` higher than the place's own) are not
 * dodged: a capital's name does not give way to a hamlet. Null if there is no room anywhere, and
 * the name is left out; a name that `must` be written (the picked place, a capital or a city) is
 * written to the right whatever is there. `at` is the place (`r` the reach of its mark), `w` by `h`
 * the name's box; the result is the box's top left.
 */
export function placeName(
  at: {
    x: number;
    y: number;
    r: number;
    w: number;
    h: number;
    must?: boolean;
    rank?: number;
  },
  written: readonly Rect[],
  marks: readonly (Rect & { rank?: number })[],
): { x: number; y: number } | null {
  const gap = at.r + 3;
  const spots = [
    { x: at.x + gap, y: at.y - at.h / 2 },
    { x: at.x - gap - at.w, y: at.y - at.h / 2 },
    { x: at.x - at.w / 2, y: at.y - gap - at.h },
    { x: at.x - at.w / 2, y: at.y + gap },
    { x: at.x + gap, y: at.y - gap - at.h + 4 },
    { x: at.x + gap, y: at.y + gap - 4 },
    { x: at.x - gap - at.w, y: at.y - gap - at.h + 4 },
    { x: at.x - gap - at.w, y: at.y + gap - 4 },
  ];
  const rank = at.rank;
  const dodge = marks.filter((m) => rank === undefined || m.rank === undefined || m.rank <= rank);
  const free = spots.find((s) => {
    const box = { x: s.x, y: s.y, w: at.w, h: at.h };
    return !written.some((o) => overlaps(box, o)) && !dodge.some((o) => overlaps(box, o));
  });
  return free ?? (at.must ? spots[0]! : null);
}

/** A place's fixed position in 0 to 1 in the order its dot is shown as the zoom grows. */
export function hamletRank(index: number): number {
  const h = Math.imul(index + 1, 2654435761) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** How thick roads are drawn where a kilometre is `kmPx` pixels: slimmer zoomed out, so they do not heap up. */
export function roadScale(kmPx: number): number {
  return clamp(0.55 + kmPx / 2, 0.6, 1);
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A point of the sphere in the region's own coordinates (0..1 from the west, 0..1 from the north). */
export function toNorm(b: RegionBuild, v: Vec3): { x: number; y: number } | null {
  const g = b.grid;
  const d = dot(v, g.centre);
  if (d <= 1e-6) return null;
  const u = dot(v, g.east) / d / g.reach;
  const w = dot(v, g.north) / d / g.reach;
  return { x: (u + 1) / 2, y: (1 - w) / 2 };
}

/** The point of the sphere at region coordinates. */
export function fromNorm(b: RegionBuild, x: number, y: number): Vec3 {
  const g = b.grid;
  const u = (2 * x - 1) * g.reach;
  const w = (1 - 2 * y) * g.reach;
  return normalise([
    g.centre[0] + u * g.east[0] + w * g.north[0],
    g.centre[1] + u * g.east[1] + w * g.north[1],
    g.centre[2] + u * g.east[2] + w * g.north[2],
  ]);
}

const nice = (km: number): number => {
  const p = Math.pow(10, Math.floor(Math.log10(km)));
  const m = km / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
};

const SIZE_RANK: Record<string, number> = {
  capital: 0,
  city: 1,
  town: 2,
  tower: 4,
  keep: 3,
  hamlet: 5,
};

export function RegionMap({
  build,
  layer,
  overlays,
  names,
  selected,
  onSelect,
  draw,
  pick,
  fit,
  hamlets,
  children,
  label,
  markerSet = null,
  onPlacesSeen,
}: {
  /** The marker set the places are drawn with; none draws the region's own shapes. */
  markerSet?: MarkerDraw | null;
  /** Told what the map drew of the places (which kinds as icons, any dots), for the key. */
  onPlacesSeen?: (seen: PlacesSeen) => void;
  build: RegionBuild;
  layer: RegionLayer;
  overlays: RegionOverlays;
  /** Display names by feature id (the author's names over the stage's). */
  names: ReadonlyMap<string, string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  draw: RegionDraw;
  pick: MapPick | undefined;
  /** A request to turn the map to some points (a new route); a new `seq` is a new request. */
  fit?: { seq: number; points: readonly Vec3[] } | null;
  /** The unnamed villages and hamlets, as unit vectors three to a place. */
  hamlets?: Float32Array;
  children?: ReactNode;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ zoom: 1, cx: 0.5, cy: 0.5 });
  const size = useRef({ w: 0, h: 0 });
  const markers = useRef<Marker[]>([]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pinch = useRef(0);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const raf = useRef(0);
  const lastSeen = useRef<PlacesSeen>(NOTHING_SEEN);
  // A picture of the marker set that arrives is drawn at once (the map paints after every render).
  useIconsLoaded();

  // The picture: a few pixels to a cell, the edges between kinds of ground bent.
  const cells = useMemo(() => regionColours(build, layer), [build, layer]);
  const picture = useMemo(() => {
    const pic = regionPicture(build, layer, cells);
    const el = document.createElement("canvas");
    el.width = pic.width;
    el.height = pic.height;
    const ctx = el.getContext("2d");
    if (ctx) {
      const img = ctx.createImageData(pic.width, pic.height);
      img.data.set(pic.data);
      ctx.putImageData(img, 0, 0);
    }
    return el;
  }, [build, layer, cells]);
  // The sharp picture: of the part on the screen, at the screen's own pixels, made a moment after
  // the view stops (see `makeSharp`) and drawn over the whole-region picture, which stays under it.
  const sharp = useRef<{
    picture: HTMLCanvasElement;
    plan: WindowPlan;
    zoom: number;
    canvas: HTMLCanvasElement;
    /** When it was finished, for the fade-in. */
    at: number;
  } | null>(null);
  // The picture being waited for or made: asked for again on every paint, but only started over
  // when the plan (the picture, the zoom, the part shown) really changes, so a hover, which
  // repaints, never keeps it from finishing.
  const sharpPending = useRef<{ key: string; picture: HTMLCanvasElement } | null>(null);
  const sharpTimer = useRef(0);
  const sharpJob = useRef(0);

  const geometry = () => {
    const { w, h } = size.current;
    const fit = Math.min(w, h) * view.current.zoom;
    return { w, h, fit, ox: w / 2 - view.current.cx * fit, oy: h / 2 - view.current.cy * fit };
  };
  const project = (v: Vec3): { x: number; y: number } | null => {
    const n = toNorm(build, v);
    if (!n) return null;
    const { fit, ox, oy } = geometry();
    return { x: ox + n.x * fit, y: oy + n.y * fit };
  };

  const paint = () => {
    const cv = canvas.current;
    if (!cv) return;
    const { w: cssW, h: cssH } = size.current;
    if (cssW < 4 || cssH < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#11151c";
    ctx.fillRect(0, 0, cssW, cssH);
    const { fit, ox, oy } = geometry();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, ox, oy, fit, fit);
    const sh = sharp.current;
    if (sh && sh.picture === picture) {
      const ratio = view.current.zoom / sh.zoom;
      if (ratio > 0.9 && ratio < 1.12) {
        const win = sh.plan.window;
        // It comes in over about 120 ms: the shapes are the same as the picture under it, so
        // only the focus changes.
        const fade = Math.min(1, (performance.now() - sh.at) / 120);
        ctx.globalAlpha = fade;
        ctx.drawImage(
          sh.canvas,
          ox + win.x0 * fit,
          oy + win.y0 * fit,
          (win.x1 - win.x0) * fit,
          (win.y1 - win.y0) * fit,
        );
        ctx.globalAlpha = 1;
        if (fade < 1) kick();
      }
    }
    queueSharp(dpr);
    const g = build.grid;
    const kmPx = fit / g.widthKm;

    // Roads.
    if (overlays.roads) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const rs = roadScale(kmPx);
      const roads = build.features.filter(
        (f): f is Extract<Feature, { geom: "path" }> =>
          f.kind === "road" &&
          f.geom === "path" &&
          // The footpaths wait for a zoom: zoomed out they are a net over everything.
          (kmPx >= 1.2 || f.props["class"] === "main" || f.props["class"] === "secondary"),
      );
      for (const pass of [0, 1] as const) {
        for (const f of roads) {
          const cls = f.props["class"] === "main" ? 3 : f.props["class"] === "secondary" ? 2 : 1;
          ctx.beginPath();
          let pen = false;
          for (const p of f.points) {
            const q = project(p as Vec3);
            if (!q) {
              pen = false;
              continue;
            }
            if (pen) ctx.lineTo(q.x, q.y);
            else ctx.moveTo(q.x, q.y);
            pen = true;
          }
          if (pass === 0) {
            ctx.strokeStyle = "rgba(34,24,14,0.78)";
            ctx.lineWidth = (1.4 + cls * 1.1) * rs;
            ctx.setLineDash([]);
          } else {
            ctx.strokeStyle = cls === 3 ? "#f1e2b0" : cls === 2 ? "#e2cf9a" : "#d6c394";
            ctx.lineWidth = (0.6 + cls * 0.7) * rs;
            ctx.setLineDash(cls === 1 ? [4, 3] : []);
          }
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    // The route and its two ends.
    if (draw.route && draw.route.length > 1) {
      for (const pass of [0, 1] as const) {
        ctx.beginPath();
        let pen = false;
        for (const p of draw.route) {
          const q = project(p);
          if (!q) {
            pen = false;
            continue;
          }
          if (pen) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
          pen = true;
        }
        if (pass === 0) {
          ctx.strokeStyle = "rgba(10,14,20,0.9)";
          ctx.lineWidth = 6;
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle =
            draw.mode === "ship" ? "#8cd2ff" : draw.mode === "magic" ? "#e0aaff" : "#ffe278";
          ctx.lineWidth = 3;
          ctx.setLineDash(draw.mode === "ship" ? [9, 5] : draw.mode === "magic" ? [2, 6] : []);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Villages and hamlets with no name: small dots under the places.
    if (overlays.places && hamlets && hamlets.length > 0) {
      const r = Math.max(1.1, Math.min(2.2, kmPx * 0.55));
      const keep = hamletShare(kmPx);
      ctx.fillStyle = keep < 1 ? "rgba(250,244,230,0.78)" : "rgba(250,244,230,0.92)";
      ctx.strokeStyle = "rgba(14,18,26,0.7)";
      ctx.lineWidth = keep < 1 ? 0.5 : 0.8;
      for (let k = 0; k + 2 < hamlets.length; k += 3) {
        // Zoomed out, only some of the dots are drawn: the same ones each time, so sliding the map
        // never changes which, and zooming in only adds (see `hamletShare`).
        if (hamletRank(k / 3) >= keep) continue;
        const q = project([hamlets[k]!, hamlets[k + 1]!, hamlets[k + 2]!]);
        if (!q || q.x < -4 || q.y < -4 || q.x > cssW + 4 || q.y > cssH + 4) continue;
        ctx.beginPath();
        ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Places. With a marker set, a place whose kind has a picture is drawn as that icon, or as a
    // dot when the icon would overlap one already placed (the same rule as on the surface). The
    // villages and hamlets with no name stay the small dots drawn above.
    const list: Marker[] = [];
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const feats = build.features
      .filter(
        (f): f is Extract<Feature, { geom: "point" }> => f.geom === "point" && overlays.places,
      )
      .map((f) => {
        const size = String(f.props["size"] ?? "hamlet");
        const rank = f.props["capital"] === true ? 0 : (SIZE_RANK[size] ?? 5);
        const place = placeKindOf(f.kind, f.props);
        return { f, size, rank, place, q: project(f.position as Vec3) };
      })
      .sort((a, b) => a.rank - b.rank);
    const zoom = view.current.zoom;
    const showName = (rank: number) =>
      rank <= 2 ? true : rank === 3 || rank === 4 ? zoom >= 1.6 : zoom >= 2.4;
    const iconPx = markerSet?.size ?? 0;
    // The pictures are kept at the canvas' own pixels, so they stay sharp on a dense screen.
    const pictureFor = (place: PlaceKind | null) => pictureOf(markerSet, place, iconPx * dpr);
    const withPicture = feats.filter((x) => x.q && pictureFor(x.place));
    // Every place of the region is weighed, also one off the screen, so sliding the map never
    // changes which of two neighbours has the icon.
    const asIcon = placeIcons(
      withPicture.map((x) => ({
        id: x.f.id,
        x: x.q!.x,
        y: x.q!.y,
        rank: iconRank(x.place!),
        // The author's own places come first and are never dots.
        must: x.f.props["own"] === true || x.f.props["adopted"] === true,
      })),
      iconPx,
      ICON_GAP,
    );
    const hasPicture = new Set(withPicture.map((x) => x.f.id));
    const kinds = new Set<PlaceKind>();
    let dots = false;
    const toName: { name: string; x: number; y: number; r: number; sel: boolean; rank: number }[] =
      [];
    // Where every mark of a place is, so a name is kept off the marks of its neighbours.
    const marks: { x: number; y: number; w: number; h: number; rank: number }[] = [];
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    // Dots first, so an icon or a shape is never under one.
    for (const pass of markerSet ? (["dot", "rest"] as const) : (["rest"] as const)) {
      for (const { f, size, rank, place, q } of feats) {
        const dot = hasPicture.has(f.id) && !asIcon.has(f.id);
        if (!q || dot !== (pass === "dot")) continue;
        if (q.x < -20 || q.y < -20 || q.x > cssW + 20 || q.y > cssH + 20) continue;
        const isFort = f.kind === "fort";
        const sel = f.id === selected;
        const picture = asIcon.has(f.id) ? pictureFor(place) : null;
        let r =
          rank <= 2
            ? 5.5
            : isFort
              ? kmPx < 1.2
                ? 4
                : 4.5
              : rank === 5 && size !== "village"
                ? 3.2
                : 3.6;
        if (dot) {
          dots = true;
          r = 2.6;
          ctx.beginPath();
          ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
          ctx.fillStyle = isFort ? "#3b3f4a" : "#f3ede0";
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = isFort ? "#fff" : "rgba(14,18,26,0.95)";
          ctx.stroke();
        } else if (picture) {
          kinds.add(place!);
          const pw = picture.w / dpr;
          const ph = picture.h / dpr;
          ctx.drawImage(picture.source, q.x - pw / 2, q.y - ph / 2, pw, ph);
          boxes.push({ x: q.x - pw / 2, y: q.y - ph / 2, w: pw, h: ph });
          r = pw / 2;
        } else {
          ctx.beginPath();
          if (isFort) ctx.rect(q.x - r, q.y - r, 2 * r, 2 * r);
          else ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
          ctx.fillStyle = isFort ? "#3b3f4a" : rank <= 2 ? "#fff6dc" : "#f3ede0";
          ctx.fill();
          ctx.lineWidth = rank === 0 ? 2.4 : 1.6;
          ctx.strokeStyle = sel ? "#ffd666" : isFort ? "#ffffff" : "rgba(14,18,26,0.95)";
          if (sel) ctx.lineWidth = 3;
          ctx.stroke();
          if (isFort) {
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 1;
            ctx.strokeRect(q.x - r + 1.5, q.y - r + 1.5, 2 * r - 3, 2 * r - 3);
          }
        }
        if (sel && (dot || picture)) {
          // The picked place: a ring round its icon or its dot.
          r = picture ? iconPx / 2 + 4 : 7;
          ctx.beginPath();
          ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(14,18,26,0.9)";
          ctx.stroke();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffd666";
          ctx.stroke();
        }
        marks.push({ x: q.x - r - 1, y: q.y - r - 1, w: 2 * r + 2, h: 2 * r + 2, rank });
        const name = names.get(f.id) ?? "";
        // What the pointer shows and a screen reader hears: the place and its kind.
        const kindWord = markerSet && place && name ? `, ${PLACE_WORDS[place].toLowerCase()}` : "";
        list.push({
          id: f.id,
          x: q.x,
          y: q.y,
          label: name ? name + kindWord : isFort ? "Fort" : "Place",
        });
        // A place that became a dot has no name beside it until it is zoomed to (or picked).
        if (name && (sel || (showName(rank) && !dot)))
          toName.push({ name, x: q.x, y: q.y, r, sel, rank });
      }
    }
    // The names go on last, over the marks, and never over an icon, another place's mark or another
    // name (see `placeName`).
    for (const t of toName) {
      const tw = ctx.measureText(t.name).width + 4;
      const at = placeName(
        {
          x: t.x,
          y: t.y,
          r: t.r,
          w: tw,
          h: 14,
          must: t.sel || t.rank <= MUST_NAME_RANK,
          rank: t.rank,
        },
        boxes,
        marks,
      );
      if (!at) continue;
      boxes.push({ x: at.x, y: at.y, w: tw, h: 14 });
      ctx.textAlign = "left";
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = "rgba(10,14,20,0.85)";
      ctx.strokeText(t.name, at.x + 2, at.y + 7);
      ctx.fillStyle = t.sel ? "#ffd666" : "#fff";
      ctx.fillText(t.name, at.x + 2, at.y + 7);
    }
    const seen: PlacesSeen =
      markerSet && overlays.places
        ? { kinds: PLACE_KINDS.filter((k) => kinds.has(k)), dots, given: false, inferred: false }
        : NOTHING_SEEN;
    if (!sameSeen(seen, lastSeen.current)) {
      lastSeen.current = seen;
      onPlacesSeen?.(seen);
    }
    markers.current = list;

    // The two ends of the tool: smaller when they are close, so they never hide the line between them.
    const qa = draw.a ? project(draw.a) : null;
    const qb = draw.b ? project(draw.b) : null;
    const apart = qa && qb ? Math.hypot(qa.x - qb.x, qa.y - qb.y) : Infinity;
    const er = Math.max(3.5, Math.min(9, apart / 4));
    for (const [q, letter, colour] of [
      [qa, "A", "#2b8a57"],
      [qb, "B", "#c2410c"],
    ] as const) {
      if (!q) continue;
      ctx.beginPath();
      ctx.arc(q.x, q.y, er, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.stroke();
      if (er >= 7) {
        ctx.fillStyle = "#fff";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(letter, q.x, q.y + 0.5);
      }
    }

    // A scale bar.
    const km = nice(110 / kmPx);
    const bw = km * kmPx;
    const bx = 12;
    const by = cssH - 16;
    ctx.fillStyle = "rgba(14,18,26,0.7)";
    ctx.fillRect(bx - 6, by - 14, bw + 12 + 46, 26);
    ctx.fillStyle = "#fff";
    ctx.fillRect(bx, by, bw, 3);
    ctx.fillRect(bx, by - 4, 2, 8);
    ctx.fillRect(bx + bw - 2, by - 4, 2, 8);
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${km.toLocaleString("en")} km`, bx + bw + 8, by + 1);
    ctx.fillText("N ↑", bx, by - 8);
  };

  /** The plan for the view now, or null while the whole-region picture is as sharp as the screen. */
  const planNow = (dpr: number): WindowPlan | null => {
    const { w, h, fit } = geometry();
    return planWindow({
      side: build.grid.side,
      fit,
      cx: view.current.cx,
      cy: view.current.cy,
      cssW: w,
      cssH: h,
      dpr,
    });
  };
  /** True if the sharp picture on hand still covers what the view shows, at about this zoom. */
  const sharpServes = (dpr: number): boolean => {
    if (!planNow(dpr)) return true;
    const sh = sharp.current;
    if (!sh || sh.picture !== picture) return false;
    const ratio = view.current.zoom / sh.zoom;
    if (ratio < 0.9 || ratio > 1.12) return false;
    const { w, h, fit } = geometry();
    const v = view.current;
    const win = sh.plan.window;
    const hw = w / 2 / fit;
    const hh = h / 2 / fit;
    const eps = 1e-3;
    return (
      Math.max(0, v.cx - hw) >= win.x0 - eps &&
      Math.min(1, v.cx + hw) <= win.x1 + eps &&
      Math.max(0, v.cy - hh) >= win.y0 - eps &&
      Math.min(1, v.cy + hh) <= win.y1 + eps
    );
  };
  /** Asks for a sharp picture of the view, to be made once the view has been still a moment. */
  const queueSharp = (dpr: number) => {
    if (sharpServes(dpr)) return;
    const plan = planNow(dpr);
    if (!plan) return;
    const key = planKey(view.current.zoom, plan.window, dpr);
    const waiting = sharpPending.current;
    // Already waiting for, or making, this very picture: leave it be.
    if (waiting && waiting.picture === picture && waiting.key === key) return;
    sharpPending.current = { key, picture };
    if (sharpTimer.current) window.clearTimeout(sharpTimer.current);
    sharpJob.current++;
    sharpTimer.current = window.setTimeout(() => {
      sharpTimer.current = 0;
      makeSharp(dpr);
    }, 140);
  };
  /**
   * Makes the sharp picture in slices (about 12 ms each) so the screen stays alive, and drops it
   * if the view moved on meanwhile. The time it took is on the canvas (`data-sharp`).
   */
  const makeSharp = (dpr: number) => {
    const plan = planNow(dpr);
    if (!plan) return;
    const job = ++sharpJob.current;
    const zoom = view.current.zoom;
    const el = document.createElement("canvas");
    el.width = plan.width;
    el.height = plan.height;
    const img = new ImageData(plan.width, plan.height);
    const started = performance.now();
    let row = 0;
    const step = () => {
      if (job !== sharpJob.current) return;
      const t0 = performance.now();
      while (row < plan.height && performance.now() - t0 < 12) {
        const to = Math.min(plan.height, row + 16);
        // The pixels are a fraction of a cell: a faint grain in the colour is worth having.
        regionRows(
          build,
          layer,
          cells,
          plan.window,
          plan.width,
          plan.height,
          img.data,
          row,
          to,
          true,
        );
        row = to;
      }
      if (row < plan.height) {
        window.setTimeout(step, 0);
        return;
      }
      el.getContext("2d")?.putImageData(img, 0, 0);
      sharp.current = { picture, plan, zoom, canvas: el, at: performance.now() };
      sharpPending.current = null;
      const ms = Math.round(performance.now() - started);
      if (canvas.current) canvas.current.dataset["sharp"] = `${plan.width}x${plan.height} ${ms}ms`;
      kick();
    };
    step();
  };

  const paintRef = useRef(paint);
  paintRef.current = paint;
  const kick = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      paintRef.current();
    });
  };
  useEffect(() => {
    kick();
  });
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      paintRef.current();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
      window.clearTimeout(sharpTimer.current);
      sharpJob.current++;
    };
  }, []);

  const keepIn = () => {
    const v = view.current;
    const half = 0.5 / v.zoom;
    v.cx = clamp(v.cx, Math.min(0.5, half), Math.max(0.5, 1 - half));
    v.cy = clamp(v.cy, Math.min(0.5, half), Math.max(0.5, 1 - half));
  };
  // A new route (or request to show some points) turns the view to them: they fill about 70% of the map.
  const fitSeq = fit?.seq;
  useEffect(() => {
    if (!fit || fit.points.length === 0) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of fit.points) {
      const n = toNorm(build, p);
      if (!n) continue;
      x0 = Math.min(x0, n.x);
      x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y);
      y1 = Math.max(y1, n.y);
    }
    if (!(x1 >= x0)) return;
    const span = Math.max(x1 - x0, y1 - y0, 0.02);
    const v = view.current;
    v.zoom = clamp(0.7 / span, 1, ZOOM_MAX);
    v.cx = (x0 + x1) / 2;
    v.cy = (y0 + y1) / 2;
    keepIn();
    kick();
    // Only a new request is a new view.
  }, [fitSeq]);

  // Escape ends picking, wherever the focus is.
  const cancelPick = pick?.on ? pick.onCancel : undefined;
  useEffect(() => {
    if (!cancelPick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelPick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelPick]);

  const zoomBy = (f: number, at?: { x: number; y: number }) => {
    const v = view.current;
    const before = at ? normAt(at.x, at.y) : null;
    v.zoom = clamp(v.zoom * f, 1, ZOOM_MAX);
    if (at && before) {
      const { w, h } = size.current;
      const fit = Math.min(w, h) * v.zoom;
      v.cx = before.x - (at.x - w / 2) / fit;
      v.cy = before.y - (at.y - h / 2) / fit;
    }
    keepIn();
    kick();
  };
  const normAt = (px: number, py: number): { x: number; y: number } => {
    const { fit, ox, oy } = geometry();
    return { x: (px - ox) / fit, y: (py - oy) / fit };
  };
  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(Math.exp(-e.deltaY * 0.0015), {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const pan = (dx: number, dy: number) => {
    const { w, h } = size.current;
    const fit = Math.min(w, h) * view.current.zoom;
    view.current.cx -= dx / fit;
    view.current.cy -= dy / fit;
    keepIn();
    kick();
  };

  const rectOf = (e: ReactPointer<HTMLDivElement>) => e.currentTarget.getBoundingClientRect();
  const nearest = (x: number, y: number): Marker | null => {
    let best: Marker | null = null;
    let bd = 14 * 14;
    for (const m of markers.current) {
      const d = (m.x - x) ** 2 + (m.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  };

  const down = (e: ReactPointer<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
    setHover(null);
    press.current =
      pointers.current.size === 1 && e.button === 0
        ? { x: e.clientX, y: e.clientY, moved: false }
        : null;
  };
  const move = (e: ReactPointer<HTMLDivElement>) => {
    const was = pointers.current.get(e.pointerId);
    const r = rectOf(e);
    if (!was) {
      const m = nearest(e.clientX - r.left, e.clientY - r.top);
      setHover((old) => (m ? { x: m.x, y: m.y, text: m.label } : old ? null : old));
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const pr = press.current;
    if (pr && (pointers.current.size > 1 || Math.hypot(now.x - pr.x, now.y - pr.y) > 4))
      pr.moved = true;
    if (pointers.current.size === 1) pan(now.x - was.x, now.y - was.y);
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current > 0)
        zoomBy(d / pinch.current, { x: (a!.x + b!.x) / 2 - r.left, y: (a!.y + b!.y) / 2 - r.top });
      pinch.current = d;
    }
  };
  const up = (e: ReactPointer<HTMLDivElement>) => {
    const pr = press.current;
    if (pr && pointers.current.has(e.pointerId) && !pr.moved) {
      const r = rectOf(e);
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (pick?.on) {
        const n = normAt(x, y);
        if (n.x >= 0 && n.x <= 1 && n.y >= 0 && n.y <= 1) pick?.onPick(fromNorm(build, n.x, n.y));
      } else {
        const m = nearest(x, y);
        onSelect(m ? m.id : null);
      }
    }
    press.current = null;
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };
  const key = (e: ReactKey<HTMLDivElement>) => {
    const step = 40;
    const map: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = map[e.key];
    if (m) {
      e.preventDefault();
      pan(m[0], m[1]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1.25);
    else if (e.key === "-") zoomBy(0.8);
  };

  return (
    <div
      ref={box}
      className={`ww-map rg-map${pick?.on ? " is-placing" : ""}`}
      data-sea="off"
      role="group"
      aria-label={label}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
    >
      <canvas ref={canvas} className="ww-canvas" aria-hidden="true" data-testid="region-canvas" />
      {pick?.on && pick.label && (
        <div className="ww-pickbar" role="status" data-nodrag data-occupies>
          <span>{pick.label}</span>
          {pick.onCancel && (
            <button type="button" className="ww-pickbar-cancel" onClick={pick.onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}
      {hover && (
        <div className="ww-hover" style={{ left: hover.x, top: hover.y }} role="status">
          {hover.text}
        </div>
      )}
      {children}
    </div>
  );
}
