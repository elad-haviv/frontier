/**
 * The whole sky as seen from home, flattened (longitude along the galaxy's plane, latitude above
 * it), centred on the galaxy's centre, so the band of the galaxy is a stripe across the middle. The
 * brightest stars can be joined into constellations: press one star, then another, to draw (or take
 * away) the line between them. The arrow keys move between the bright stars, Enter presses one. The
 * list under the chart does the same.
 */
import { useMemo, useRef } from "react";
import {
  type Constellation,
  type SkyField,
  type SkyStar,
  wrapPi,
} from "../../../wizard/space/index.ts";
import { FocusRing, useLabelSize, useMapNav } from "./Parts.tsx";
import { type Rect, dotBox, pickSpot } from "./labelPlace.ts";

const W = 360;
const H = 180;
/** Longitude (−π…π, 0 at the galaxy's centre once shifted) to the chart's width. */
export const chartX = (l: number, centreL: number): number =>
  ((wrapPi(l - centreL) / Math.PI + 1) / 2) * W;
const y = (b: number): number => (0.5 - b / Math.PI) * H;

/**
 * Places the names of the figures with the same collision rule as the planes diagram: a name takes
 * the first of its places (above the top star, below the lowest, left, right, then further out)
 * where its box touches no other name, no dot and not the bright core of the galaxy band; when none
 * is clear it settles for one that only crosses the band, then one that only crosses a dot, and a
 * name that fits nowhere is left out (the selected one is always placed). Pure.
 */
export function placeNames(
  figures: readonly {
    id: string;
    name: string;
    pts: readonly [number, number][];
    first: boolean;
  }[],
  fs: number,
  width = W,
  avoid: { dots?: readonly Rect[]; band?: Rect } = {},
): Map<string, { x: number; y: number; w: number; h: number }> {
  const placed: Rect[] = [];
  const out = new Map<string, { x: number; y: number; w: number; h: number }>();
  const bounds: Rect = { x: 0, y: 0, w: width, h: H };
  const dots = avoid.dots ?? [];
  for (const f of figures) {
    if (!f.pts.length) continue;
    const w = f.name.length * fs * 0.56 + 3;
    const h = fs + 1;
    const cx = f.pts.reduce((p, q) => p + q[0], 0) / f.pts.length;
    const top = Math.min(...f.pts.map((q) => q[1]));
    const bottom = Math.max(...f.pts.map((q) => q[1]));
    const left = Math.min(...f.pts.map((q) => q[0]));
    const right = Math.max(...f.pts.map((q) => q[0]));
    const clampX = (x: number) => Math.max(w / 2 + 2, Math.min(width - w / 2 - 2, x));
    const mid = (top + bottom) / 2 + h / 2;
    const tries: [number, number][] = [
      [clampX(cx), top - 6],
      [clampX(cx), bottom + 6 + h],
      [clampX(left - 4 - w / 2), mid],
      [clampX(right + 4 + w / 2), mid],
      [clampX(cx), top - 6 - h],
      [clampX(cx), bottom + 6 + 2 * h],
      [clampX(left - 4 - w / 2), mid - h],
      [clampX(right + 4 + w / 2), mid + h],
      [clampX(cx - w), top - 6],
      [clampX(cx + w), bottom + 6 + h],
    ];
    const tiers: Rect[][] = [
      [...placed, ...dots, ...(avoid.band ? [avoid.band] : [])],
      [...placed, ...dots],
      [...placed],
    ];
    let spot = null as ReturnType<typeof pickSpot>;
    for (const taken of tiers) {
      const s = pickSpot(tries, f.name.length, fs, taken, bounds, 0.3);
      if (s && !s.crowded) {
        spot = s;
        break;
      }
    }
    if (spot) {
      placed.push(spot.box);
      out.set(f.id, { x: spot.x, y: spot.y, w: spot.box.w, h: spot.box.h });
    } else if (f.first) {
      const y0 = Math.max(h, top - 6);
      out.set(f.id, { x: clampX(cx), y: y0, w, h });
    }
  }
  return out;
}

export function SkyChart({
  field,
  constellations,
  selected,
  from,
  drawing,
  onPickStar,
}: {
  field: SkyField;
  /** The constellations of the people shown. */
  constellations: readonly Constellation[];
  selected: string;
  from: string;
  drawing: boolean;
  onPickStar: (id: string) => void;
}) {
  const centreL = field.band?.centreL ?? 0;
  const x = (l: number): number => chartX(l, centreL);
  const byId = useMemo(() => new Map(field.stars.map((s) => [s.id, s])), [field]);
  const strength = field.band?.strength ?? 0.1;
  const half = ((field.band?.halfWidth ?? 0.25) / Math.PI) * H;
  const bright = (s: SkyStar) => s.mag < 3.6;
  const ref = useRef<SVGSVGElement>(null);
  const { style, fs: measured } = useLabelSize(ref, W, H, 12);
  const fs = measured || 6;
  const nav = useMapNav();
  const firstBright = field.stars.find(bright)?.id ?? "";
  const names = useMemo(() => {
    const seen = new Set<string>();
    const dots: Rect[] = [];
    for (const c of constellations)
      for (const id of c.stars) {
        const st = byId.get(id);
        if (st && !seen.has(id)) {
          seen.add(id);
          dots.push(dotBox(x(st.l), y(st.b), 2.2));
        }
      }
    for (const st of field.stars)
      if (bright(st) && !seen.has(st.id)) dots.push(dotBox(x(st.l), y(st.b), 2.2));
    const band: Rect = { x: 0, y: H / 2 - half * 0.8, w: W, h: half * 1.6 };
    return placeNames(
      [...constellations]
        .sort((a, b) => (a.id === selected ? -1 : b.id === selected ? 1 : 0))
        .map((c) => ({
          id: c.id,
          name: c.name,
          first: c.id === selected,
          pts: c.stars
            .map((id) => byId.get(id))
            .filter((s): s is SkyStar => !!s)
            .map((s) => [x(s.l), y(s.b)] as [number, number]),
        })),
      fs,
      W,
      { dots, band },
    );
  }, [constellations, byId, selected, fs, centreL, field, half]);
  const segments = (c: Constellation) =>
    c.lines.flatMap(([a, b], i) => {
      const sa = byId.get(a);
      const sb = byId.get(b);
      if (!sa || !sb || Math.abs(x(sa.l) - x(sb.l)) > W / 2) return [];
      return [{ key: `${c.id}-${i}`, x1: x(sa.l), y1: y(sa.b), x2: x(sb.l), y2: y(sb.b) }];
    });
  return (
    <svg
      ref={ref}
      style={style}
      className="sp-map sp-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="group"
      aria-label="The whole sky from home. The band of the galaxy runs across the middle. Use the arrow keys to move between bright stars and Enter to join them into constellations."
      data-testid="sky-chart"
      data-drawing={drawing ? "true" : undefined}
      {...nav.props}
    >
      <defs>
        <linearGradient id="sp-mw" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#bcd0ff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#dfe6ff" stopOpacity={0.12 + 0.45 * strength} />
          <stop offset="1" stopColor="#bcd0ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y={H / 2 - half * 1.6} width={W} height={half * 3.2} fill="url(#sp-mw)" />
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="sp-ring" />
      {constellations
        .filter((c) => c.id === selected)
        .flatMap(segments)
        .map((l) => (
          <line
            key={`halo-${l.key}`}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            className="sp-cline-halo"
          />
        ))}
      {constellations.flatMap((c) =>
        segments(c).map((l) => (
          <line
            key={l.key}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            className={`sp-cline${c.id === selected ? " is-selected" : selected ? " is-faded" : ""}`}
          />
        )),
      )}
      {field.stars.map((s) => {
        const r = Math.max(0.5, 2.1 - s.mag * 0.33);
        const b = bright(s);
        return (
          <g
            key={s.id}
            data-sky-star={s.id}
            className={s.id === from ? "is-from" : undefined}
            {...(b
              ? {
                  "data-nav": s.id,
                  role: "button",
                  tabIndex: nav.tab(s.id, s.id === firstBright),
                  "aria-label": `Star ${s.name || s.id}, brightness ${s.mag.toFixed(1)}`,
                  onClick: () => onPickStar(s.id),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onPickStar(s.id);
                    }
                  },
                }
              : {})}
          >
            <circle cx={x(s.l)} cy={y(s.b)} r={r} fill={s.color} opacity={b ? 1 : 0.55} />
            {b && (
              <>
                <circle
                  cx={x(s.l)}
                  cy={y(s.b)}
                  r={Math.max(3, r + 1.5)}
                  className={`sp-pick${s.id === from ? " is-on" : ""}`}
                />
                <FocusRing x={x(s.l)} y={y(s.b)} r={Math.max(3, r + 1.5) + 1} />
              </>
            )}
          </g>
        );
      })}
      {constellations.map((c) => {
        const at = names.get(c.id);
        if (!at) return null;
        return (
          <g key={c.id}>
            <rect
              x={at.x - at.w / 2}
              y={at.y - at.h + 1}
              width={at.w}
              height={at.h}
              rx="1.5"
              className="sp-label-pill"
            />
            <text
              x={at.x}
              y={at.y}
              textAnchor="middle"
              className={`sp-label sp-label-chart${c.id === selected ? " is-selected" : ""}`}
            >
              {c.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
