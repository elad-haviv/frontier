/**
 * Hints tied to the map's own features, and the hints as a build uses them: what the map keeps,
 * with each tied hint's shape, name and kind taken from its feature as the map has it now. Small
 * and alone, without the finder or the builder, so the map page can say a built height map is
 * out of date. See docs/designs/stage-21-infer-height-map.md and stage-40.
 */
import { outline, type Position, type Space } from "@frontier/geo";
import {
  countsAs,
  type MapFeature,
  type MapStyle,
  type MapTerrainHint,
  type TerrainHintKind,
} from "@frontier/schema";
import { newItemId } from "../viewUrl.ts";
import { LIKELY } from "./types.ts";

/** A hint in the dialog: as the map keeps it, with what is said of it while the dialog is open. */
export type Hint = MapTerrainHint & {
  /** Why it was found, in words; not kept in the map. */
  why?: string;
  /** Moved or changed by the owner since it was found: Find again leaves it as it is. */
  touched?: boolean;
};

export const round = (p: readonly number[]): [number, number] => [
  Math.round(p[0]! * 1000) / 1000,
  Math.round(p[1]! * 1000) / 1000,
];

/** "Mt. Corran", "Mount Arn", "Grey Peak": a name that reads as a mountain's. */
export const PEAK_NAME = /^(mt\.?|mount|mont|monte)\s|\bpeak$|\bpeaks?\s|\bmountain$/i;

/** The shape of a feature as it is drawn, in map positions. */
function shapeOf(space: Space, f: MapFeature): Position[] | null {
  if (f.kind !== "path" && f.kind !== "zone") return null;
  const { line } = outline(space, f.points, {
    curve: f.curve === "smooth",
    closed: f.kind === "zone",
  });
  return line.map(round);
}

/**
 * Hints from the map's own features, by their styles' "counts as": a zone that counts as water is
 * a lake, as mountains a highland, as marsh a marsh; a path that counts as a river is a river, as
 * a road a road. A marker or label named as a mountain is a peak (a suggestion), and so is one the
 * map keeps a peak tied to (made from a named peak at Use, stage 40), whatever it is called now.
 * Each is tied to its feature and takes its shape from it, and a peak its name; what the map keeps
 * of one (its state, its height) is kept here.
 */
export function tiedHints(
  space: Space,
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
  kept: readonly MapTerrainHint[],
): Hint[] {
  const out: Hint[] = [];
  for (const f of drawn) {
    const by = `feature:${f.id}`;
    const was = kept.find((h) => h.by === by);
    let kind: TerrainHintKind | null = null;
    let at: Position | undefined;
    let points: Position[] | undefined;
    let conf = 1;
    let label = f.label ?? "";
    if (f.kind === "marker" || f.kind === "label") {
      if (!PEAK_NAME.test(label.trim()) && was?.kind !== "peak") continue;
      kind = "peak";
      at = round(f.at);
      conf = was?.conf ?? 0.6;
    } else {
      const counts = f.style
        ? countsAs(styles.find((s) => s.id === f.style && s.for === f.kind))
        : null;
      const as: Partial<Record<string, TerrainHintKind>> =
        f.kind === "zone"
          ? { water: "lake", mountains: "highland", marsh: "marsh" }
          : { river: "river", road: "road" };
      kind = counts ? (as[counts] ?? null) : null;
      if (!kind) continue;
      points = shapeOf(space, f) ?? undefined;
      label = label || (styles.find((s) => s.id === f.style)?.name ?? "");
    }
    const hint: Hint = {
      ...(was ?? {}),
      id: was?.id ?? newItemId(),
      kind,
      state: was?.state ?? (conf >= LIKELY ? "accepted" : "waiting"),
      by,
      ...(conf < 1 ? { conf } : {}),
      why:
        kind === "peak"
          ? `A marker named ${label || "with no name"}.`
          : `From the ${f.kind} ${label ? `“${label}”` : "on your map"}: its style counts as ${kind === "lake" ? "water" : kind === "highland" ? "mountains" : kind}.`,
    };
    delete hint.at;
    delete hint.points;
    delete hint.name;
    delete hint.named;
    if (at) hint.at = at;
    if (points) hint.points = points;
    if (kind === "peak" && label.trim()) hint.name = label.trim().slice(0, 80);
    out.push(hint);
  }
  return out;
}

/**
 * The hints as a build uses them: the map's own hints, and those tied to its features with the
 * features' shapes and names as they are now. A tied hint whose feature no longer counts (its
 * style changed, its name no longer reads as a peak, it was removed) is left out.
 */
export function resolvedHints(
  space: Space,
  kept: readonly MapTerrainHint[],
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
): Hint[] {
  return [
    ...kept.filter((h) => !h.by.startsWith("feature:")),
    ...tiedHints(space, drawn, styles, kept),
  ];
}
