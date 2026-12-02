/**
 * The stars around home, from above: every star a dot coloured by its type, rings for the
 * distance, home marked "You are here", a ring on the stars that have a system, the jump lanes and
 * the trip being measured. Press a dot (or pick it in the list under the map) to read it. In
 * "place a star" mode a press puts a new star there.
 */
import { useRef } from "react";
import { type Lane, type NeighbourStar, lyWords } from "../../../wizard/space/index.ts";
import { Compass, FocusRing, svgPoint, useLabelSize, useMapNav } from "./Parts.tsx";
import { modelY, screenY } from "./mapMath.ts";
import { type Rect, type Spot, dotBox, nameBox, pickSpot } from "./labelPlace.ts";

const HALF = 46;

export interface StarFilter {
  classes: readonly string[];
  age: "any" | "young" | "mid" | "old";
  life: boolean;
}
export const NO_FILTER: StarFilter = { classes: [], age: "any", life: false };

export function matchesFilter(s: NeighbourStar, f: StarFilter): boolean {
  if (f.classes.length > 0 && !f.classes.includes(s.cls)) return false;
  if (f.age === "young" && s.ageGyr >= 1) return false;
  if (f.age === "mid" && (s.ageGyr < 1 || s.ageGyr > 5)) return false;
  if (f.age === "old" && s.ageGyr <= 5) return false;
  if (f.life && !s.candidate) return false;
  return true;
}

const radiusOfStar = (s: NeighbourStar): number =>
  Math.max(0.7, Math.min(2.4, 0.9 + 0.55 * Math.log10(1 + s.luminosity * 8)));

export function NeighbourMap({
  stars,
  radiusLy,
  selected,
  filter,
  lanes,
  trip,
  placing,
  draggable,
  showHeights,
  onSelect,
  onPlace,
  onMove,
}: {
  stars: readonly NeighbourStar[];
  radiusLy: number;
  selected: string;
  filter: StarFilter;
  lanes: readonly Lane[];
  /** The two stars of the trip being measured, and the stars it passes. */
  trip: { a: string; b: string; path: readonly string[] } | null;
  placing: boolean;
  draggable: boolean;
  /** Draw a stem for every star clear of the galaxy's plane (the selected star always has one). */
  showHeights: boolean;
  onSelect: (id: string) => void;
  onPlace: (x: number, y: number) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const k = HALF / radiusLy;
  const svg = useRef<SVGSVGElement>(null);
  const { style, fs: measured } = useLabelSize(svg, 110, 110, 13);
  const fs = measured || 2.6;
  const nav = useMapNav();
  const drag = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null);
  const byId = new Map(stars.map((s) => [s.id, s]));
  const step = radiusLy > 40 ? 20 : radiusLy > 18 ? 10 : 5;
  const rings = Array.from({ length: Math.floor(radiusLy / step) }, (_, i) => (i + 1) * step);
  // Far stars first, so the near ones (and their labels) are on top.
  const order = [...stars].sort((a, b) => b.distLy - a.distLy);
  const home = stars.find((s) => s.home);
  const sel = stars.find((s) => s.id === selected && !s.home);
  const stemOf = (s: NeighbourStar): boolean =>
    !s.home && s.z !== 0 && (s.id === selected || (showHeights && Math.abs(s.z) > 0.5));

  // Names keep apart: the distance sits at the middle of its line, then home's, then the picked star's.
  const labels = (() => {
    const bounds: Rect = { x: -54, y: -54, w: 108, h: 108 };
    const taken: Rect[] = stars.map((s) =>
      dotBox(s.x * k, screenY(s.y) * k, radiusOfStar(s) + 0.9),
    );
    const ringAt = new Map<number, { x: number; y: number }>();
    for (const r of rings) {
      const chars = `${r} light-years`.length;
      // On the ring, up and to the right by preference; a place off the dots, inside the picture.
      const tries: [number, number][] = [
        -45, -35, -55, -25, -65, -15, -75, 30, 40, 20, -105, -135,
      ].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return [r * k * Math.cos(a), r * k * Math.sin(a) + fs * 0.35] as [number, number];
      });
      const spot = pickSpot(tries, chars, fs * 1.05, taken, bounds);
      if (spot) {
        ringAt.set(r, { x: spot.x, y: spot.y });
        taken.push(spot.box);
      }
    }
    const out: {
      rings: Map<number, { x: number; y: number }>;
      dist?: Spot | undefined;
      distText?: string;
      home?: Spot | undefined;
      sel?: Spot | undefined;
    } = { rings: ringAt };
    if (home && sel) {
      const mx = ((home.x + sel.x) / 2) * k;
      const my = screenY((home.y + sel.y) / 2) * k;
      out.distText = lyWords(sel.distLy);
      const mid = nameBox(mx, my + fs * 0.35, out.distText.length, fs);
      const lineLen = Math.hypot((home.x - sel.x) * k, screenY(home.y - sel.y) * k);
      const free = lineLen - radiusOfStar(home) - radiusOfStar(sel) - 5;
      let spot: Spot | null = { x: mx, y: my + fs * 0.35, box: mid, crowded: false };
      if (mid.w > free) {
        // A short line: the middle is under the two dots, so the distance goes beside the line.
        const off = mid.h / 2 + 2.2;
        const ang = Math.atan2(screenY(sel.y - home.y), sel.x - home.x);
        const nx = -Math.sin(ang);
        const ny = Math.cos(ang);
        const tries: [number, number][] = [];
        for (const m of [1, -1, 2, -2])
          tries.push([mx + nx * off * m * 1.6, my + ny * off * m * 1.6 + fs * 0.35]);
        tries.push([mx, my - off - 1 + fs * 0.35], [mx, my + off + 1 + fs * 0.35]);
        spot = pickSpot(tries, out.distText.length, fs, taken, bounds) ?? spot;
      }
      out.dist = spot;
      taken.push(spot.box);
    }
    if (home) {
      const hx = home.x * k;
      const hy = screenY(home.y) * k;
      const r = radiusOfStar(home) + 2.4;
      out.home =
        pickSpot(
          [
            [hx, hy - r - 0.6],
            [hx, hy + r + fs + 0.6],
            [hx - 12, hy - r - 0.6],
            [hx + 12, hy - r - 0.6],
            [hx - 12, hy + r + fs + 0.6],
            [hx + 12, hy + r + fs + 0.6],
            [hx, hy - r - fs - 4],
            [hx, hy + r + 2 * fs + 4],
          ],
          "You are here".length,
          fs,
          taken,
          bounds,
        ) ?? undefined;
      if (out.home) taken.push(out.home.box);
    }
    if (sel) {
      const sx = sel.x * k;
      const sy = screenY(sel.y) * k;
      const r = radiusOfStar(sel) + 2.4;
      const tries: [number, number][] = [
        [sx, sy + r + fs],
        [sx, sy - r - 0.6],
        [sx + 10, sy + r + fs],
        [sx - 10, sy + r + fs],
        [sx + 10, sy - r - 0.6],
        [sx - 10, sy - r - 0.6],
        [sx, sy + r + 2 * fs + 2],
        [sx, sy - r - fs - 3],
      ];
      out.sel = pickSpot(tries, sel.name.length, fs, taken, bounds) ?? undefined;
    }
    return out;
  })();

  return (
    <svg
      ref={svg}
      className={`sp-map${placing ? " is-placing" : ""}`}
      style={style}
      viewBox="-55 -55 110 110"
      role="group"
      aria-label={`The ${stars.length} stars within ${radiusLy} light-years of home, seen from above, north up. Use the arrow keys to move between stars and Enter to read one.`}
      data-testid="neighbour-map"
      data-count={stars.length}
      {...nav.props}
      onPointerDown={(e) => {
        if (!placing || !svg.current) return;
        const [x, y] = svgPoint(svg.current, e);
        if (Math.hypot(x, y) > HALF) return;
        onPlace(Math.round((x / k) * 10) / 10, Math.round((modelY(y) / k) * 10) / 10);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !svg.current) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        d.moved = true;
        const [x, y] = svgPoint(svg.current, e);
        onMove(d.id, Math.round((x / k) * 10) / 10, Math.round((modelY(y) / k) * 10) / 10);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) onSelect(d.id);
      }}
    >
      {rings[0] !== undefined && <circle r={rings[0] * k} className="sp-ring-fill" />}
      {rings.map((r) => {
        const at = labels.rings.get(r);
        return (
          <g key={r}>
            <circle r={r * k} className="sp-ring" />
            {at && (
              <text
                x={at.x}
                y={at.y}
                textAnchor="middle"
                className="sp-label sp-label-scale sp-label-ring"
                data-ring-label={r}
              >
                {r} light-years
              </text>
            )}
          </g>
        );
      })}
      <circle r={HALF} className="sp-edge" />
      {order.filter(stemOf).map((s) => {
        const x = s.x * k;
        const y = screenY(s.y) * k;
        const up = s.z > 0;
        return (
          <g key={`stem-${s.id}`} className="sp-stemgroup" data-height={up ? "above" : "below"}>
            <ellipse cx={x} cy={y} rx="0.6" ry="0.3" className="sp-foot" />
            <line
              x1={x}
              y1={y}
              x2={x}
              y2={y - s.z * k * 0.5}
              className={`sp-stem ${up ? "is-above" : "is-below"}`}
            />
          </g>
        );
      })}
      {lanes.map((l) => {
        const a = byId.get(l.a);
        const b = byId.get(l.b);
        if (!a || !b) return null;
        return (
          <line
            key={l.id}
            x1={a.x * k}
            y1={screenY(a.y) * k}
            x2={b.x * k}
            y2={screenY(b.y) * k}
            className={`sp-lane${l.kind === "gate" ? " is-gate" : ""}`}
            data-lane={l.id}
          />
        );
      })}
      {trip && trip.path.length > 1 && (
        <polyline
          className="sp-trip"
          points={trip.path
            .map((id) => byId.get(id))
            .filter((s): s is NeighbourStar => !!s)
            .map((s) => `${s.x * k},${screenY(s.y) * k}`)
            .join(" ")}
        />
      )}
      {home && sel && (
        <line
          x1={home.x * k}
          y1={screenY(home.y) * k}
          x2={sel.x * k}
          y2={screenY(sel.y) * k}
          className="sp-tohome"
          data-testid="line-to-home"
        />
      )}
      {order.map((s) => {
        const on = matchesFilter(s, filter);
        const isSel = s.id === selected;
        const x = s.x * k;
        const y = screenY(s.y) * k;
        const r = radiusOfStar(s);
        return (
          <g
            key={s.id}
            className={`sp-star${on ? "" : " is-dim"}${isSel ? " is-selected" : ""}`}
            data-star={s.id}
            data-nav={s.id}
            data-defined={s.defined ? "true" : undefined}
            data-class={s.cls}
            role="button"
            tabIndex={nav.tab(s.id, !!s.home)}
            aria-label={`${s.home ? "You are here, the home star" : s.name}, ${lyWords(s.distLy)} from home`}
            aria-pressed={isSel}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(s.id);
              }
            }}
            onPointerDown={(e) => {
              if (placing) return;
              e.stopPropagation();
              drag.current = { id: s.id, sx: e.clientX, sy: e.clientY, moved: false };
              if (draggable && !s.home) (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
          >
            <circle cx={x} cy={y} r={Math.max(r, 2.4)} fill="transparent" />
            <circle
              cx={x}
              cy={y}
              r={r}
              fill={s.colour}
              stroke="rgb(0 0 0 / 0.5)"
              strokeWidth="0.2"
            />
            {s.home && <circle cx={x} cy={y} r={r + 1.5} className="sp-home-ring" />}
            {s.defined && !s.home && (
              <rect
                x={x - r - 1}
                y={y - r - 1}
                width={2 * r + 2}
                height={2 * r + 2}
                className="sp-defined"
              />
            )}
            {isSel && !s.home && <circle cx={x} cy={y} r={r + 2} className="sp-select" />}
            <FocusRing x={x} y={y} r={Math.max(r, 2.4) + 1.2} />
          </g>
        );
      })}
      <g className="sp-labels">
        {labels.dist && (
          <>
            <rect
              x={labels.dist.box.x}
              y={labels.dist.box.y}
              width={labels.dist.box.w}
              height={labels.dist.box.h}
              rx="1.2"
              className="sp-label-pill"
            />
            <text
              x={labels.dist.x}
              y={labels.dist.y}
              textAnchor="middle"
              className="sp-label sp-label-dist"
              data-testid="label-dist"
            >
              {labels.distText}
            </text>
          </>
        )}
        {labels.home && (
          <text
            x={labels.home.x}
            y={labels.home.y}
            textAnchor="middle"
            className="sp-label sp-label-home"
            data-testid="label-home"
          >
            You are here
          </text>
        )}
        {labels.sel && sel && (
          <text
            x={labels.sel.x}
            y={labels.sel.y}
            textAnchor="middle"
            className="sp-label"
            data-testid="label-selected"
          >
            {sel.name}
          </text>
        )}
      </g>
      <Compass x={49} y={-47} />
    </svg>
  );
}
