/**
 * Zone shapes on the map page (stage 55): Merge, Cut away and Keep the overlap on what is picked,
 * with a preview while the pointer is over a tool, and Split with a line. The work is in
 * zoneShapes.ts; this wires it to the map, the picks and the toast.
 */
import type { MapFeature, MapFile } from "@frontier/schema";
import type { RefObject } from "react";
import { featuresInPickOrder } from "./pickMany.ts";
import { newItemId } from "./viewUrl.ts";
import {
  applyZoneOp,
  pickedShapes,
  splitZones,
  zoneOp,
  zoneOpReason,
  type ZoneOp,
} from "./zoneShapes.ts";

export const ZONE_OPS: ZoneOp[] = ["merge", "cut", "overlap"];

/** The key of each tool, in the keys registry. */
export const ZONE_OP_KEYS: Record<ZoneOp, string> = {
  merge: "map.merge",
  cut: "map.cutAway",
  overlap: "map.overlap",
};

export function useZoneShapes(o: {
  map: MapFile | null;
  mapRef: RefObject<MapFile | null>;
  change: (next: MapFile) => void;
  /** What is picked, in the order picked: the several, or the one selected. */
  picked: string[];
  /** A feature's name, or "" when it has none. */
  titleOf: (f: MapFeature) => string;
  say: (words: string) => void;
  toast: (t: { message: string; action?: { label: string; run: () => void } }) => void;
  undo: () => void;
  /** Picks these after a tool: one is selected, more are picked. */
  pick: (items: string[]) => void;
  preview: (next: { features: MapFeature[]; gone: string[] } | null) => void;
}) {
  const nameOf = (f: MapFeature) => o.titleOf(f) || `the ${f.kind}`;
  const labelOf = o.titleOf;
  const shapesOf = (map: MapFile) => pickedShapes(featuresInPickOrder(map, o.picked));

  /** Why a tool cannot be used on what is picked now, or null. */
  const reason = (op: ZoneOp): string | null =>
    o.map ? zoneOpReason(o.map, shapesOf(o.map), op, nameOf) : "No map";

  /** Whether the zone tools apply to what is picked at all: a zone among two or more. */
  const offered = !!o.map && shapesOf(o.map).zones.length > 0 && o.picked.length > 1;

  /** Shows what a tool would make, or takes the preview away. */
  function previewOp(op: ZoneOp | null) {
    const now = o.mapRef.current;
    if (!op || !now) return o.preview(null);
    const r = zoneOp(now, shapesOf(now), op, nameOf);
    if (typeof r === "string") return o.preview(null);
    const features: MapFeature[] = [];
    if (r.first) features.push(r.first);
    const own = new Map(now.features.map((f) => [f.id, f]));
    for (const p of r.paths) {
      const was = own.get(p.id);
      if (was?.kind !== "path") continue;
      for (const points of p.pieces) features.push({ ...was, points } as MapFeature);
    }
    const gone = [...r.removed, ...(r.first ? [r.first.id] : []), ...r.paths.map((p) => p.id)];
    o.preview({ features, gone });
  }

  /** Does a tool: one step, with what it did in the toast. */
  function run(op: ZoneOp) {
    const now = o.mapRef.current;
    if (!now) return false;
    o.preview(null);
    const r = zoneOp(now, shapesOf(now), op, nameOf);
    if (typeof r === "string") {
      o.say(r);
      return;
    }
    const done = applyZoneOp(now, r, { parts: "one", newId: newItemId, nameOf, labelOf });
    o.change(done.map);
    const exists = (id: string) =>
      done.map.features.some((f) => f.id === id) || !!done.map.groups?.some((g) => g.id === id);
    const kept = o.picked.filter((id) => !r.removed.includes(id) && exists(id));
    o.pick(op === "merge" && r.first ? [r.first.id] : kept);
    const words = op === "merge" ? "Merged" : op === "cut" ? "Cut away" : "Kept the overlap";
    const joins =
      done.dropped > 0
        ? ` ${done.dropped === 1 ? "1 join" : `${done.dropped} joins`} dropped.`
        : "";
    if (r.first && r.parts > 1) {
      o.toast({
        message: `${words}: one zone with ${r.parts} parts.${joins}`,
        action: {
          label: `Make ${r.parts} zones`,
          run: () => {
            const split = applyZoneOp(now, r, {
              parts: "split",
              newId: newItemId,
              nameOf,
              labelOf,
            });
            o.change(split.map);
            o.pick([
              r.first!.id,
              ...split.made.filter(
                (id) => split.map.features.find((f) => f.id === id)?.kind === "zone",
              ),
            ]);
          },
        },
      });
    } else {
      o.toast({ message: `${words}.${joins}`, action: { label: "Undo", run: o.undo } });
    }
  }

  /** Split with a line: cuts each of these zones that the line crosses, and picks the pieces. */
  function split(zones: string[], line: [number, number][]) {
    const now = o.mapRef.current;
    if (!now) return false;
    const want = new Set(zones);
    const targets = now.features.filter(
      (f): f is Extract<MapFeature, { kind: "zone" }> => f.kind === "zone" && want.has(f.id),
    );
    const done = splitZones(now, targets, line, { newId: newItemId, nameOf, labelOf });
    if (typeof done === "string") {
      o.say(done);
      return false;
    }
    o.change(done.map);
    o.pick([...done.cut, ...done.made]);
    const first = targets.find((z) => z.id === done.cut[0])!;
    o.toast({
      message:
        done.cut.length === 1
          ? `Split ${nameOf(first)} in two.`
          : `Split ${done.cut.length} zones in two.`,
      action: { label: "Undo", run: o.undo },
    });
    return true;
  }

  return { offered, reason, previewOp, run, split };
}
