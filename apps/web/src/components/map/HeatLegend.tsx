/**
 * Reading heat maps (stage 57): each shown heat map's ramp in the legend, with its name, unit and
 * range; and the value under the pointer (or a tap) on the map, as "Rain here: about 900 mm".
 */
import { makeView, type ViewState } from "@frontier/geo";
import { type MapFile, type MapImage, planarSpace } from "@frontier/schema";
import { type RefObject, useEffect, useState } from "react";
import { rampCss, sayValue, valueAt } from "../../map/heat.ts";
import { toCell } from "../../map/heatSources.ts";
import { heatGrid, onHeat } from "../../map/heatStore.ts";
import "./HeatBrush.css";

/** The heat maps shown now, top first. */
export function shownHeat(
  map: MapFile,
  shownImages: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
): MapImage[] {
  return map.images
    .filter((i) => i.heat && shownImages.has(i.id) && !(i.layer && hidden.has(i.layer)))
    .reverse();
}

export function HeatLegend({
  map,
  shownImages,
  hidden,
}: {
  map: MapFile;
  shownImages: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
}) {
  const heats = shownHeat(map, shownImages, hidden);
  if (heats.length === 0) return null;
  return (
    <section className="map-legend" aria-label="Heat maps">
      <h3>Heat maps</h3>
      {heats.map((image) => {
        const heat = image.heat!;
        return (
          <div key={image.id} className="heat-legend">
            <span>
              {image.name}
              {heat.unit ? ` (${heat.unit})` : ""}
            </span>
            <span className="heat-ramp is-wide" style={{ background: rampCss(heat) }} />
            <span className="heat-legend-ends">
              <span>{sayValue(heat.range[0], "")}</span>
              <span>{sayValue(heat.range[1], "")}</span>
            </span>
          </div>
        );
      })}
    </section>
  );
}

/** The value of the topmost heat map under a point of the screen, in words; null when none. */
export function heatWords(
  map: MapFile,
  heats: readonly MapImage[],
  view: ViewState,
  size: { width: number; height: number },
  x: number,
  y: number,
): string | null {
  const at = makeView(view, size.width, size.height).unproject(x, y);
  if (!at) return null;
  const space = planarSpace(map.space);
  for (const image of heats) {
    const grid = heatGrid(image);
    if (!grid) continue;
    const [cx, cy] = toCell({ space, extent: image.extent, w: grid.w, h: grid.h }, at);
    const value = valueAt(grid.values, grid.w, grid.h, cx / grid.w, cy / grid.h);
    if (value === null) continue;
    return `${image.name} here: about ${sayValue(value, image.heat!.unit)}`;
  }
  return null;
}

/** The value under the pointer, beside it; a tap shows it on a touch screen. */
export function HeatRead({
  map,
  view,
  size,
  shownImages,
  hidden,
  frame,
}: {
  map: MapFile;
  view: ViewState;
  size: { width: number; height: number };
  shownImages: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  frame: RefObject<HTMLElement | null>;
}) {
  const heats = shownHeat(map, shownImages, hidden);
  const any = heats.length > 0;
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [, setArrived] = useState(0);
  useEffect(() => (any ? onHeat(() => setArrived((n) => n + 1)) : undefined), [any]);
  useEffect(() => {
    const el = frame.current;
    if (!el || !any) return;
    const place = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      setAt({ x: e.clientX - box.left, y: e.clientY - box.top });
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.buttons === 0) place(e);
      else if (e.pointerType === "mouse") setAt(null);
    };
    const tap = (e: PointerEvent) => e.pointerType !== "mouse" && place(e);
    const leave = () => setAt(null);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", tap);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", tap);
      el.removeEventListener("pointerleave", leave);
    };
  }, [frame, any]);
  if (!any || !at) return null;
  const words = heatWords(map, heats, view, size, at.x, at.y);
  if (!words) return null;
  return (
    <span className="map-heat-read" role="status" style={{ left: at.x, top: at.y }}>
      {words}
    </span>
  );
}
