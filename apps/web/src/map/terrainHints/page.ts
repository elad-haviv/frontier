/**
 * Terrain hints on the page: hints as the map keeps them (map positions), what the picture found
 * turned into them, hints tied to the map's own features by their styles' "counts as", Find
 * again's merge, the hash that says a built map is stale, peaks named from the picture's
 * lettering, and the words the dialog shows. Plain functions, so the tests can call them.
 * See docs/designs/stage-21-infer-height-map.md and stage-40-height-map-cliffs-and-peaks.md.
 */
import type { Position } from "@frontier/geo";
import type { MapFeature, MapLayer, MapTerrainHint, TerrainHintKind } from "@frontier/schema";
import type { Px } from "../findAreas/contour.ts";
import { type ImageFrame, toPosition, toPx } from "../findAreas/frame.ts";
import { newItemId } from "../viewUrl.ts";
import { DEFAULT_HEIGHT } from "./build.ts";
import { compass } from "./find.ts";
import type { HintsFound } from "./protocol.ts";
import { type Hint, PEAK_NAME, round } from "./tied.ts";
import { LIKELY, type PxHint } from "./types.ts";

export { type Hint, tiedHints, resolvedHints } from "./tied.ts";

/** The kinds in the order the Hints tab lists them, with their names. */
export const KINDS: { kind: TerrainHintKind; name: string; one: string }[] = [
  { kind: "sea", name: "Sea", one: "The sea" },
  { kind: "coast", name: "Coast", one: "The coast" },
  { kind: "lake", name: "Lakes", one: "Lake" },
  { kind: "river", name: "Rivers", one: "River" },
  { kind: "ridge", name: "Ridges", one: "Ridge" },
  { kind: "peak", name: "Peaks", one: "Peak" },
  { kind: "highland", name: "Highlands", one: "Highland" },
  { kind: "hills", name: "Hills", one: "Hills" },
  { kind: "hollow", name: "Hollows", one: "Hollow" },
  { kind: "valley", name: "Valleys", one: "Valley" },
  { kind: "cliff", name: "Cliffs", one: "Cliff" },
  { kind: "lowland", name: "Lowlands", one: "Lowland" },
  { kind: "plain", name: "Plains", one: "Plain" },
  { kind: "marsh", name: "Marsh", one: "Marsh" },
  { kind: "road", name: "Roads", one: "Road" },
];
export const kindName = (k: TerrainHintKind): string => KINDS.find((x) => x.kind === k)!.one;

/** Kinds that are a point, a line, a ring, or the picture's water. */
export const POINT_KINDS: TerrainHintKind[] = ["peak", "hollow"];
export const LINE_KINDS: TerrainHintKind[] = ["river", "ridge", "valley", "cliff", "road"];
export const ZONE_KINDS: TerrainHintKind[] = [
  "lake",
  "highland",
  "hills",
  "lowland",
  "plain",
  "marsh",
];

const frameOf = (extent: readonly number[], w: number, h: number): ImageFrame => ({
  extent: extent as [number, number, number, number],
  sphere: false,
  w,
  h,
});

/**
 * What the picture found, as hints of the map: likely ones in use, the rest waiting (stage 21,
 * decision 2). A found cliff always waits (stage 40, decision 3): a wrong one walls off the land.
 */
export function foundHints(found: HintsFound, extent: readonly number[]): Hint[] {
  const f = frameOf(extent, found.w, found.h);
  return found.hints.map((x) => {
    const hint: Hint = {
      id: newItemId(),
      kind: x.kind,
      ...(x.at ? { at: round(toPosition(f, x.at)) } : {}),
      ...(x.points ? { points: x.points.map((p) => round(toPosition(f, p))) } : {}),
      ...(x.h !== undefined ? { h: Math.round(x.h * 1000) / 1000 } : {}),
      ...(x.h2 !== undefined ? { h2: Math.round(x.h2 * 1000) / 1000 } : {}),
      state: x.conf >= LIKELY && x.kind !== "cliff" ? "accepted" : "waiting",
      by: "found",
      conf: Math.round(x.conf * 100) / 100,
      why: x.why,
    };
    return hint;
  });
}

const middle = (h: MapTerrainHint): Position | null => {
  if (h.at) return h.at;
  const pts = h.points;
  if (!pts || pts.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
};

/** Whether two hints are the same thing found twice: one kind, about one place. */
function sameHint(a: MapTerrainHint, b: MapTerrainHint, near: number): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "sea" || a.kind === "coast") return true;
  const ma = middle(a);
  const mb = middle(b);
  return !!ma && !!mb && Math.hypot(ma[0] - mb[0], ma[1] - mb[1]) < near;
}

/**
 * Find again: what the picture says now, merged with the hints there are. The owner's own hints,
 * hints tied to features, rejected ones and ones he moved or changed stay as they are; a found
 * hint that is the same as one of those is not added again.
 */
export function mergeFound(now: readonly Hint[], fresh: readonly Hint[], near: number): Hint[] {
  const kept = now.filter((h) => h.by !== "found" || h.state === "rejected" || h.touched);
  const out = [...kept];
  for (const f of fresh) {
    const was = now.find(
      (h) => h.by === "found" && !h.touched && h.state !== "rejected" && sameHint(h, f, near),
    );
    if (kept.some((k) => sameHint(k, f, near))) continue;
    // A suggestion he already accepted stays accepted when found again.
    out.push(was ? { ...f, id: was.id, state: was.state } : f);
  }
  return out;
}

/** The hints as the map keeps them: no words, and no shape for a hint tied to a feature. */
export function forStore(hints: readonly Hint[]): MapTerrainHint[] {
  return hints.map((h) => {
    const { why, touched, ...rest } = h;
    void why;
    void touched;
    if (rest.by.startsWith("feature:")) {
      delete rest.at;
      delete rest.points;
      delete rest.name;
      delete rest.named;
    }
    return rest;
  });
}

/** The hints in use, in the worker's pixels. */
export function inUse(
  hints: readonly MapTerrainHint[],
  extent: readonly number[],
  w: number,
  h: number,
): PxHint[] {
  const f = frameOf(extent, w, h);
  const out: PxHint[] = [];
  for (const x of hints) {
    if (x.state !== "accepted") continue;
    const at = x.at ? (toPx(f, x.at) as Px) : undefined;
    const points = x.points ? x.points.map((p) => toPx(f, p) as Px) : undefined;
    if ((POINT_KINDS.includes(x.kind) && !at) || (LINE_KINDS.includes(x.kind) && !points)) continue;
    out.push({
      id: x.id,
      kind: x.kind,
      ...(at ? { at } : {}),
      ...(points ? { points } : {}),
      ...(x.h !== undefined ? { h: x.h } : {}),
      ...(x.h2 !== undefined ? { h2: x.h2 } : {}),
      ...(x.strength !== undefined ? { strength: x.strength } : {}),
      ...(x.flip ? { flip: true } : {}),
    });
  }
  return out;
}

export { hintsHash } from "./hash.ts";

// ---- Words ------------------------------------------------------------------------------------

const RELATIVE: [number, string][] = [
  [0.03, "at sea level"],
  [0.15, "lowland"],
  [0.35, "hills"],
  [0.6, "highland"],
  [0.85, "mountains"],
  [Infinity, "high peaks"],
];

/** A height in words: relative ("hills") until the highest point is given, then in its unit. */
export function heightWords(h: number, top: { value: number; unit: string } | null): string {
  if (top) return `${Math.round(h * top.value).toLocaleString("en")} ${top.unit}`;
  return RELATIVE.find(([below]) => h < below)![1];
}

/** The height a hint holds, as given or by its kind. */
export const heightOf = (h: MapTerrainHint): number => h.h ?? DEFAULT_HEIGHT[h.kind] ?? 0.3;

/** A hint's name in the list: "River, flowing north-east", "Peak · high peaks". */
export function hintName(
  h: MapTerrainHint,
  top: { value: number; unit: string } | null,
  kmPerUnit: number | null,
): string {
  const words = (v: number) => heightWords(v, top);
  const line = (h.points ?? []) as Px[];
  const length = () => {
    let l = 0;
    for (let i = 1; i < line.length; i++) {
      l += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
    }
    return kmPerUnit ? `, ${Math.round(l * kmPerUnit).toLocaleString("en")} km` : "";
  };
  const way = () => (line.length >= 2 ? compass(h.flip ? [...line].reverse() : line) : "");
  switch (h.kind) {
    case "sea":
      return "The sea · below 0";
    case "coast":
      return "The coast · held at 0";
    case "lake":
      return "Lake · flat water in a hollow";
    case "river":
      return `River, flowing ${way()}`;
    case "valley":
      return `Valley, falling ${way()}`;
    case "ridge":
      return `Ridge · ${words(heightOf(h))}${length()}`;
    case "cliff":
      return `Cliff · ${stepWords(heightOf(h))}${length()}`;
    case "highland":
      return `Highland · ${words(heightOf(h))} to ${words(h.h2 ?? Math.max(heightOf(h), 0.75))}`;
    case "hills":
      return `Hills · ${words(heightOf(h))} to ${words(h.h2 ?? Math.max(heightOf(h), 0.35))}`;
    case "peak":
      return `${h.name ?? "Peak"} · ${words(heightOf(h))}`;
    case "marsh":
      return "Marsh · very low and flat";
    case "road":
      return "Road · gentle ground";
    default:
      return `${kindName(h.kind)} · ${words(heightOf(h))}`;
  }
}

/** A cliff's step in words, from a bank to a wall. */
export const stepWords = (h: number): string =>
  h < 0.08 ? "a bank" : h < 0.16 ? "a step" : h < 0.26 ? "a tall step" : "a wall";

/** Where a peak's name came from, as the selected peak says it. */
export function nameSource(h: MapTerrainHint, read: boolean): string {
  if (h.by.startsWith("feature:")) return h.name ? `From the marker ${h.name}.` : "From a marker.";
  if (!h.name) {
    return read
      ? "No name in the lettering beside it."
      : "Read names finds names in the picture's lettering.";
  }
  return h.named === "lettering" ? "Read from the lettering beside it." : "Named by you.";
}

/** Why a hint is there, for one that has no words of its own (kept from an earlier visit). */
export function reasonOf(h: Hint): string {
  if (h.why) return h.why;
  if (h.by === "you") return "Drawn by you.";
  if (h.by.startsWith("feature:"))
    return "From a feature of your map, by what its style counts as.";
  return "Found in the picture.";
}

// ---- Names in the lettering (stage 40) --------------------------------------------------------

/** A piece of the picture's lettering, as the AI read it: where its middle is, 0 to 1 across. */
export interface Lettering {
  text: string;
  x: number;
  y: number;
}

export interface NamesRead {
  hints: Hint[];
  /** Names given to peaks found in the picture. */
  named: string[];
  /** Names like "Mt. X" with no peak beside them: new peaks, waiting for review. */
  added: string[];
  /** Names that name no peak. */
  unused: string[];
  /** How many pieces of lettering were read. */
  read: number;
}

/**
 * Peaks named from the picture's lettering. A name beside a peak (within about two symbol widths:
 * 7% of the picture's larger side) names the nearest one, nearest first, unless the owner named
 * it already or it takes its name from a marker. A name like "Mt. X" or "X Peak" with no peak
 * beside it is a new peak there, waiting for review. The rest name no peak (ranges, lakes, seas):
 * they are listed as not used.
 */
export function namesFromLettering(
  hints: readonly Hint[],
  read: readonly Lettering[],
  extent: readonly number[],
): NamesRead {
  const [x0, y0, x1, y1] = extent as [number, number, number, number];
  const near = Math.max(x1 - x0, y1 - y0) * 0.07;
  const places = read
    .map((r) => ({
      text: r.text.trim().replace(/\s+/g, " ").slice(0, 80),
      at: round([x0 + r.x * (x1 - x0), y0 + r.y * (y1 - y0)]),
    }))
    .filter((r) => r.text !== "");
  const open = hints.filter(
    (h) =>
      h.kind === "peak" &&
      h.at &&
      h.state !== "rejected" &&
      !h.by.startsWith("feature:") &&
      h.named !== "you",
  );
  const pairs: { peak: Hint; name: (typeof places)[number]; d: number }[] = [];
  for (const peak of open) {
    for (const name of places) {
      const d = Math.hypot(name.at[0] - peak.at![0], name.at[1] - peak.at![1]);
      if (d <= near) pairs.push({ peak, name, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const given = new Map<string, string>();
  const used = new Set<(typeof places)[number]>();
  for (const { peak, name } of pairs) {
    if (given.has(peak.id) || used.has(name)) continue;
    given.set(peak.id, name.text);
    used.add(name);
  }
  const out: Hint[] = hints.map((h) =>
    given.has(h.id) ? { ...h, name: given.get(h.id)!, named: "lettering", touched: true } : h,
  );
  const added: string[] = [];
  const unused: string[] = [];
  for (const name of places) {
    if (used.has(name)) continue;
    // Already the name of a peak (the owner's, or a marker's): nothing to add.
    if (hints.some((h) => h.kind === "peak" && h.name === name.text)) continue;
    if (PEAK_NAME.test(name.text)) {
      added.push(name.text);
      out.push({
        id: newItemId(),
        kind: "peak",
        at: name.at,
        name: name.text,
        named: "lettering",
        state: "waiting",
        by: "found",
        conf: 0.6,
        why: `The lettering “${name.text}” names a peak, with no peak symbol beside it.`,
      });
    } else unused.push(name.text);
  }
  const named = places.filter((p) => used.has(p)).map((p) => p.text);
  return { hints: out, named, added, unused, read: places.length };
}

/** What Read names says it did, in a sentence or two. */
export function namesNote(r: Omit<NamesRead, "hints">): string {
  if (r.read === 0) return "No lettering found in the picture.";
  const list = (xs: string[]) => xs.join(", ");
  const parts = [`Read ${r.read} ${r.read === 1 ? "name" : "names"}.`];
  if (r.named.length === 0 && r.added.length === 0) {
    parts.push("None is beside a peak. Name a peak by selecting it.");
  } else if (r.named.length) {
    parts.push(
      `${r.named.length} ${r.named.length === 1 ? "is" : "are"} beside a peak and name${r.named.length === 1 ? "s" : ""} it: ${list(r.named)}.`,
    );
  }
  if (r.added.length) {
    parts.push(
      `${list(r.added)}: ${r.added.length === 1 ? "a peak" : "peaks"} with no symbol beside ${r.added.length === 1 ? "it" : "them"}, waiting for you.`,
    );
  }
  if (r.unused.length) parts.push(`Not used, as they name no peak: ${list(r.unused)}.`);
  return parts.join(" ");
}

// ---- Peak names on your map (stage 40) ---------------------------------------------------------

/** The named peaks in use that no marker holds: the ones Use can put on the map. */
export const namedWithoutMarker = (hints: readonly Hint[]): Hint[] =>
  hints.filter(
    (h) =>
      h.kind === "peak" &&
      h.state === "accepted" &&
      !!h.name &&
      !!h.at &&
      !h.by.startsWith("feature:"),
  );

/**
 * Markers for the ticked named peaks, in a layer (a new one when `layer` is not among the map's),
 * and each peak tied to its marker: the marker holds it, so moving the marker moves the peak.
 */
export function peakMarkers(
  hints: readonly Hint[],
  ticked: ReadonlySet<string>,
  layer: string | MapLayer,
): { hints: Hint[]; markers: MapFeature[] } {
  const layerId = typeof layer === "string" ? layer : layer.id;
  const markers: MapFeature[] = [];
  const out = hints.map((h) => {
    if (!ticked.has(h.id) || !h.name || !h.at || h.by.startsWith("feature:")) return h;
    const marker: MapFeature = {
      id: newItemId(),
      kind: "marker",
      layer: layerId,
      at: h.at as Position,
      entry: null,
      label: h.name,
      icon: null,
      child: null,
    };
    markers.push(marker);
    return { ...h, by: `feature:${marker.id}` };
  });
  return { hints: out, markers };
}
