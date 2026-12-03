/**
 * The sky from a place on the planet: a field of 180 degrees of horizon (face north, east, south
 * or west), the sun or suns, moons with their phase, other planets, comets, the rings and the
 * stars; or a close-up on the sun or a moon at true size, where an eclipse can be watched. The
 * picture is for the eye; the list under it says the same in words, and the time control moves it.
 */
import { useMemo } from "react";
import {
  type SkyDisc,
  type SkyMoon,
  type SkyPoint,
  type SkyRing,
  type SkyView as Sky,
  planetSight,
  planetSkyName,
} from "../../../wizard/system/index.ts";

export const W = 360;
export const H = 200;
const PER_DEG = 2;
const ALT_TOP = 90;
const HORIZON_Y = ALT_TOP * PER_DEG;

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const mix = (a: number[], b: number[], t: number) =>
  a.map((v, i) => Math.round(v + (b[i]! - v) * t));
const rgb = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

/** The sky's two colours (top and horizon) for how high the sun is. */
export function skyColours(
  sunAlt: number,
  hidden = 0,
): { top: string; low: string; glow: number; lowRgb: number[] } {
  const day = Math.max(0, Math.min(1, (sunAlt + 6) / 12));
  const dim = 1 - 0.9 * Math.min(1, hidden);
  const topDay = [64, 130, 205];
  const lowDay = [196, 226, 245];
  const topNight = [5, 9, 24];
  const lowNight = [14, 22, 46];
  const k = day * dim;
  const top = mix(topNight, topDay, k);
  const low = mix(lowNight, lowDay, k);
  const glow = Math.max(0, 1 - Math.abs(sunAlt) / 9) * dim;
  return { top: rgb(top), low: rgb(low), glow, lowRgb: low };
}

const hexRgb = (h: string): number[] => {
  const v = h.replace("#", "");
  const n = parseInt(v.length === 3 ? v.replace(/(.)/g, "$1$1") : v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

type Pt = [number, number];

/** A polygon cut at the horizon line: what is below it is dropped and the edge runs along the line. */
export function clipAboveHorizon(poly: Pt[], horizonY: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ain = a[1] <= horizonY;
    const bin = b[1] <= horizonY;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (horizonY - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, horizonY]);
    }
  }
  return out;
}

/** How many steps of darkness the shadow's soft edge is drawn in. */
const SHADE_STEPS = 16;
/** How finely a piece that the shadow's edge crosses is cut, along the ring and across it. */
const CUT_ALONG = 10;
const CUT_ACROSS = 6;

/**
 * The ring as screen paths for each strip: the pieces in full light, those in the planet's full
 * shadow, and the pieces along the shadow's edge by how dark they are (`k`, between 0 and 1). The
 * edge follows the shadow's own shape: a piece it crosses is cut small and each bit takes the
 * darkness at its own middle, so the edge slants and fades instead of ending in a straight cut.
 * Ends run down to the horizon.
 */
export function ringShapes(
  ring: SkyRing,
  az0: number,
): { from: number; to: number; lit: string; dark: string; soft: { k: number; d: string }[] }[] {
  const inView = (p: SkyPoint) => Math.abs(wrap180(p.az - az0)) < 100;
  const fmt = (poly: Pt[]) =>
    poly.length < 3
      ? ""
      : `M${poly.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("L")}Z`;
  const lerp = (a: Pt, b: Pt, t: number): Pt => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  return ring.bands.map((band) => {
    let lit = "";
    let dark = "";
    const soft = new Map<number, string>();
    for (let i = 0; i < band.inner.length - 1; i++) {
      const ps = [band.outer[i], band.outer[i + 1], band.inner[i + 1], band.inner[i]] as SkyPoint[];
      if (ps.some((p) => Math.abs(wrap180(p.az - ps[0]!.az)) > 45)) continue;
      if (!ps.some(inView)) continue;
      const [x0] = project(ps[0]!, az0);
      const poly: Pt[] = ps.map((p) => [
        x0 + wrap180(p.az - ps[0]!.az) * PER_DEG,
        (ALT_TOP - p.alt) * PER_DEG,
      ]);
      // How dark the four corners are, in the corners' order. A sky made before the strips had
      // their own shadow falls back on the ring's one yes-or-no for the whole piece.
      const whole = ring.shadow[i] ? 1 : 0;
      const ks = [
        band.shadowOuter?.[i] ?? whole,
        band.shadowOuter?.[i + 1] ?? whole,
        band.shadowInner?.[i + 1] ?? whole,
        band.shadowInner?.[i] ?? whole,
      ];
      if (ks.every((k) => k <= 0)) lit += fmt(clipAboveHorizon(poly, HORIZON_Y));
      else if (ks.every((k) => k >= 1)) dark += fmt(clipAboveHorizon(poly, HORIZON_Y));
      else {
        // The shadow's edge crosses this piece.
        const at = (u: number, v: number): Pt =>
          lerp(lerp(poly[0]!, poly[1]!, u), lerp(poly[3]!, poly[2]!, u), v);
        for (let a = 0; a < CUT_ALONG; a++) {
          for (let c = 0; c < CUT_ACROSS; c++) {
            const u0 = a / CUT_ALONG;
            const u1 = (a + 1) / CUT_ALONG;
            const v0 = c / CUT_ACROSS;
            const v1 = (c + 1) / CUT_ACROSS;
            const u = (u0 + u1) / 2;
            const v = (v0 + v1) / 2;
            const k =
              (ks[0]! * (1 - u) + ks[1]! * u) * (1 - v) + (ks[3]! * (1 - u) + ks[2]! * u) * v;
            const step = Math.round(k * SHADE_STEPS);
            const d = fmt(
              clipAboveHorizon([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], HORIZON_Y),
            );
            if (step <= 0) lit += d;
            else if (step >= SHADE_STEPS) dark += d;
            else soft.set(step, (soft.get(step) ?? "") + d);
          }
        }
      }
    }
    return {
      from: band.from,
      to: band.to,
      lit,
      dark,
      soft: [...soft.entries()]
        .sort((p, q) => p[0] - q[0])
        .map(([step, d]) => ({ k: step / SHADE_STEPS, d })),
    };
  });
}

/** A moon's lit shape: the lit side faces up before it is turned by `limbDeg`. */
export function phasePath(k: number, r: number): string {
  const b = Math.abs(1 - 2 * k) * r;
  const sweep = k > 0.5 ? 1 : 0;
  return `M${-r} 0A${r} ${r} 0 0 1 ${r} 0A${r} ${b.toFixed(3)} 0 0 ${sweep} ${-r} 0Z`;
}

export function MoonDisc({
  r,
  illuminated,
  limbDeg,
  color,
  shadowed = 0,
  outline = false,
}: {
  r: number;
  illuminated: number;
  limbDeg: number;
  color: string;
  shadowed?: number;
  /** A thin light edge, so a new moon still reads as a disc. */
  outline?: boolean;
}) {
  const full = illuminated > 0.995;
  return (
    <g className="ws-moon-disc">
      <circle r={r} fill="#1d2230" opacity={0.92} />
      {illuminated > 0.004 &&
        (full ? (
          <circle r={r} fill={color} />
        ) : (
          <path
            d={phasePath(illuminated, r)}
            fill={color}
            transform={`rotate(${limbDeg.toFixed(1)})`}
          />
        ))}
      {shadowed > 0 && <circle r={r} fill="#7a1f12" opacity={0.75 * shadowed} />}
      {outline && <circle r={r} fill="none" stroke="#9aa3b5" strokeWidth={0.8} />}
    </g>
  );
}

function project(p: SkyPoint, face: number): [number, number] {
  return [W / 2 + wrap180(p.az - face) * PER_DEG, (ALT_TOP - p.alt) * PER_DEG];
}

/**
 * Where a label centred under a body at `x` (a disc `r` wide each way) goes so that it stays
 * inside the picture: in the middle as a rule; near the left or right edge it is pinned to that
 * edge and grows inwards, so it is never cut off, whatever size the letters are drawn at. `dx` is
 * from the body to the label's anchor. Null when the body itself is wholly outside the picture:
 * a name with nothing over it would only mislead.
 */
export function edgeLabel(
  x: number,
  r: number,
  text: string,
  width = W,
): { dx: number; anchor: "start" | "middle" | "end" } | null {
  if (x + r <= 0 || x - r >= width) return null;
  const pad = 3;
  // Half the label's width at the biggest size it is drawn (on a phone), so it turns in time.
  const half = (text.length * 12.5 * 0.56) / 2;
  if (x + half > width - pad) return { dx: width - pad - x, anchor: "end" };
  if (x - half < pad) return { dx: pad - x, anchor: "start" };
  return { dx: 0, anchor: "middle" };
}

const FACES = { north: 0, east: 90, south: 180, west: 270 } as const;
export type Face = keyof typeof FACES;
export const faceAz = (f: Face): number => FACES[f];

/** Labels for the planets, to the right of each dot; a label that would sit on another moves down and gets a short leader line. */
export function placeLabels<T extends { x: number; y: number; w: number }>(
  items: T[],
): (T & { lx: number; ly: number; moved: boolean })[] {
  const sorted = [...items].sort((p, q) => p.y - q.y || p.x - q.x);
  const out: (T & { lx: number; ly: number; moved: boolean })[] = [];
  for (const it of sorted) {
    let ly = it.y + 2.5;
    let moved = false;
    for (let guard = 0; guard < 12; guard++) {
      const hit = out.find((o) => Math.abs(o.ly - ly) < 9 && Math.abs(o.lx - (it.x + it.w)) < 46);
      if (!hit) break;
      ly = hit.ly + 9;
      moved = true;
    }
    out.push({ ...it, lx: it.x + it.w, ly, moved });
  }
  return out;
}

/** The picture of the whole sky in front of you. */
/** The band of the galaxy as runs of screen points: a run ends where the band leaves the picture or goes under the horizon. */
export function bandRuns(band: NonNullable<Sky["band"]>, az0: number): Pt[][] {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  for (const p of band.points) {
    const ok = Math.abs(wrap180(p.az - az0)) < 100 && p.alt > -3;
    if (!ok) {
      if (run.length > 1) runs.push(run);
      run = [];
      continue;
    }
    run.push(project(p, az0));
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

export function SkyPanorama({
  sky,
  face,
  describedBy,
  showConstellations = true,
}: {
  sky: Sky;
  face: Face;
  describedBy?: string;
  /** Draw the lines and names of the constellations the sky carries. */
  showConstellations?: boolean;
}) {
  const az0 = FACES[face];
  const colours = skyColours(sky.sunAlt, sky.sunHidden);
  const night = sky.daylight < 0.95;
  const total = sky.sunHidden > 0.98;
  const inView = (p: SkyPoint) => Math.abs(wrap180(p.az - az0)) < 100;
  const shapes = useMemo(
    () =>
      sky.rings.map((r) => ({
        ring: r,
        shapes: Math.abs(sky.latDeg) < 1 ? [] : ringShapes(r, az0),
      })),
    [sky.rings, sky.latDeg, az0],
  );
  const edgeOn = Math.abs(sky.latDeg) < 1;
  const scaleSun = 6;
  const planets = sky.planets
    .filter((p) => ["visible", "daylight"].includes(planetSight(sky, p)) && inView(p))
    .map((p) => {
      const [x, y] = project(p, az0);
      const r = Math.max(0.9, 3.2 - p.magnitude * 0.6);
      return { p, x, y, r, w: r + 2.5 };
    });
  const labelled = placeLabels(planets);
  return (
    <svg
      className="ws-sky"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Sky facing ${face}`}
      {...(describedBy ? { "aria-describedby": describedBy } : {})}
      data-testid="sky-view"
      data-night={night ? "true" : "false"}
    >
      <defs>
        <linearGradient id="ws-sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={colours.top} />
          <stop offset="1" stopColor={colours.low} />
        </linearGradient>
        <radialGradient id="ws-sky-bulge">
          <stop offset="0" stopColor="#ffe9b8" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffe9b8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ws-sky-glow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff9a4a" stopOpacity="0" />
          <stop offset="1" stopColor="#ff9a4a" stopOpacity={0.55 * colours.glow} />
        </linearGradient>
      </defs>
      <rect width={W} height={HORIZON_Y} fill="url(#ws-sky-g)" />
      <rect width={W} height={HORIZON_Y} fill="url(#ws-sky-glow)" />
      {night &&
        sky.stars.filter(inView).map((s, i) => {
          const [x, y] = project(s, az0);
          const a = Math.max(0.15, (6.2 - s.mag) / 5.2) * (1 - sky.daylight);
          return (
            <circle key={i} cx={x} cy={y} r={s.mag < 2.2 ? 0.9 : 0.55} fill={s.color} opacity={a} />
          );
        })}
      {night && sky.band && (
        <g data-sky="band" aria-hidden="true" data-strength={sky.band.strength.toFixed(2)}>
          {bandRuns(sky.band, az0).map((run, i) => {
            const d = `M${run.map((p) => `${p[0].toFixed(1)} ${Math.min(p[1], HORIZON_Y).toFixed(1)}`).join("L")}`;
            const k = (1 - sky.daylight) * sky.band!.strength;
            return (
              <g key={i}>
                <path
                  d={d}
                  fill="none"
                  stroke="#cdd8ff"
                  strokeLinecap="butt"
                  strokeWidth={sky.band!.halfWidthDeg * 2 * PER_DEG}
                  opacity={0.03 + 0.07 * k}
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#e9eeff"
                  strokeLinecap="butt"
                  strokeWidth={sky.band!.halfWidthDeg * 0.9 * PER_DEG}
                  opacity={0.02 + 0.1 * k}
                />
              </g>
            );
          })}
          {inView(sky.band.centre) && sky.band.centre.alt > -3 && (
            <circle
              data-sky="bulge"
              cx={project(sky.band.centre, az0)[0]}
              cy={Math.min(project(sky.band.centre, az0)[1], HORIZON_Y)}
              r={sky.band.halfWidthDeg * 4 * PER_DEG}
              fill="url(#ws-sky-bulge)"
              opacity={(1 - sky.daylight) * (0.4 + 0.6 * sky.band.strength)}
            />
          )}
        </g>
      )}
      {night && showConstellations && sky.constellations.length > 0 && (
        <g data-sky="constellations">
          {sky.constellations.map((c) => (
            <g key={c.id} data-constellation={c.id}>
              {c.lines
                .filter((l) => inView(l.a) && inView(l.b) && l.a.alt > -1 && l.b.alt > -1)
                .map((l, i) => {
                  const [x1, y1] = project(l.a, az0);
                  const [x2, y2] = project(l.b, az0);
                  return (
                    <line
                      key={i}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#ffd98a"
                      strokeWidth="0.6"
                      opacity={0.55 * (1 - sky.daylight)}
                    />
                  );
                })}
              {inView(c.label) &&
                c.label.alt > 2 &&
                c.lines.length > 0 &&
                c.lines.filter((l) => inView(l.a) && inView(l.b)).length * 2 >= c.lines.length &&
                (() => {
                  const half = (c.name.length * 7 * 0.56) / 2 + 4;
                  return (
                    <text
                      x={Math.max(half, Math.min(W - half, project(c.label, az0)[0]))}
                      y={Math.min(HORIZON_Y - 4, project(c.label, az0)[1] - 8)}
                      textAnchor="middle"
                      fontSize="7"
                      fill="#ffd98a"
                      opacity={0.8 * (1 - sky.daylight)}
                      className="ws-constellation"
                    >
                      {c.name}
                    </text>
                  );
                })()}
            </g>
          ))}
        </g>
      )}
      {shapes.map(({ ring, shapes: bands }) => {
        // By day the ring is pale and thin against the blue; by night the lit part is bright and the part
        // in the planet's shadow goes dark.
        const k = sky.daylight;
        const base = hexRgb(ring.color);
        const mixed = rgb(mix(base, colours.lowRgb, 0.6 * k));
        const lit = (0.45 + 0.45 * ring.density) * (1 - k) + (0.25 + 0.35 * ring.density) * k;
        const dark = 0.08 + (lit - 0.08) * k;
        return (
          <g
            key={ring.id}
            data-sky="ring"
            data-id={ring.id}
            data-edge-on={edgeOn ? "true" : undefined}
          >
            {bands.map((b, i) => {
              const depth = 0.7 + 0.3 * ((b.from + b.to) / 2);
              return (
                <g key={i}>
                  {b.lit && <path d={b.lit} fill={mixed} opacity={lit * depth} />}
                  {b.soft.map((p) => (
                    <path
                      key={p.k}
                      d={p.d}
                      fill={mixed}
                      opacity={(lit + (dark - lit) * p.k) * depth}
                    />
                  ))}
                  {b.dark && <path d={b.dark} fill={mixed} opacity={dark * depth} />}
                </g>
              );
            })}
            {edgeOn &&
              ([90, 270] as const).map((az) =>
                Math.abs(wrap180(az - az0)) < 100 ? (
                  <line
                    key={az}
                    x1={W / 2 + wrap180(az - az0) * PER_DEG}
                    x2={W / 2 + wrap180(az - az0) * PER_DEG}
                    y1={0}
                    y2={HORIZON_Y}
                    stroke={mixed}
                    strokeWidth={0.8}
                    opacity={Math.min(1, lit + 0.3)}
                  />
                ) : null,
              )}
            {edgeOn && (
              <line
                x1={0}
                x2={W}
                y1={0.4}
                y2={0.4}
                stroke={mixed}
                strokeWidth={0.8}
                opacity={Math.min(1, lit + 0.3)}
              />
            )}
          </g>
        );
      })}
      {labelled.map(({ p, x, y, r, lx, ly, moved }) => (
        <g key={p.id} data-sky="planet" data-id={p.id}>
          <circle cx={x} cy={y} r={r + 1.8} fill={p.color} opacity={0.25} />
          <circle cx={x} cy={y} r={r} fill={p.color} />
          {moved && (
            <line x1={x + r} y1={y} x2={lx} y2={ly - 2.5} stroke="#e9e6df" strokeWidth={0.4} />
          )}
          <text className="ws-sky-label" x={lx} y={ly} textAnchor="start">
            {planetSkyName(p.label)}
          </text>
        </g>
      ))}
      {sky.comets
        .filter((c) => c.alt > -1 && inView(c))
        .map((c) => {
          const [x, y] = project(c, az0);
          const a = (c.tailDeg * Math.PI) / 180;
          const len = c.tailLength * PER_DEG * 0.6;
          return (
            <g key={c.id} data-sky="comet" data-id={c.id} opacity={Math.max(0.2, 1 - sky.daylight)}>
              <line
                x1={x}
                y1={y}
                x2={x + Math.sin(a) * len}
                y2={y - Math.cos(a) * len}
                stroke="#cfe6ff"
                strokeWidth={1.4}
                opacity={0.7}
              />
              <circle cx={x} cy={y} r={1.6} fill="#ffffff" />
            </g>
          );
        })}
      {sky.suns
        .filter((s) => inView(s) && s.alt > -3)
        .map((s, i) => {
          const [x, y] = project(s, az0);
          const r = Math.max(i === 0 ? 5.5 : 3.2, (s.diameterDeg / 2) * PER_DEG * scaleSun);
          return (
            <g key={s.id} data-sky="sun" data-id={s.id}>
              <circle
                cx={x}
                cy={y}
                r={r * 3.2}
                fill={s.color}
                opacity={0.18 * (1 - 0.8 * sky.sunHidden)}
              />
              <circle cx={x} cy={y} r={r} fill={s.color} />
              {total && i === 0 && (
                <circle
                  cx={x}
                  cy={y}
                  r={r * 1.5}
                  fill="none"
                  stroke="#fff"
                  strokeWidth={1.2}
                  opacity={0.7}
                />
              )}
            </g>
          );
        })}
      {sky.moons
        .filter((m) => inView(m))
        .map((m) => {
          const [x, y] = project(m, az0);
          const r = Math.max(4.2, (m.diameterDeg / 2) * PER_DEG * scaleSun);
          // Over the sun a moon is a black disc (its dark side faces us), so the bite shows.
          const onSun = m.coversSun > 0;
          // The name stays inside the picture when the moon is at its edge.
          const at = edgeLabel(x, r, m.label);
          return (
            <g
              key={m.id}
              data-sky="moon"
              data-id={m.id}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
            >
              {onSun ? (
                <circle r={r} fill="#05060a" />
              ) : (
                <MoonDisc
                  r={r}
                  illuminated={m.illuminated}
                  limbDeg={m.limbDeg}
                  color={m.color}
                  shadowed={m.shadowed}
                />
              )}
              {at && (
                <text className="ws-sky-label" x={at.dx} y={r + 9} textAnchor={at.anchor}>
                  {m.label}
                </text>
              )}
            </g>
          );
        })}
      <rect y={HORIZON_Y} width={W} height={H - HORIZON_Y} fill="#1d231b" />
      <line x1={0} x2={W} y1={HORIZON_Y} y2={HORIZON_Y} stroke="#3c4a36" strokeWidth={0.8} />
      {([0, 45, 90, 135, 180, 225, 270, 315] as const).map((a) => {
        const off = wrap180(a - az0);
        if (Math.abs(off) > 84) return null;
        const names: Record<number, string> = {
          0: "N",
          45: "NE",
          90: "E",
          135: "SE",
          180: "S",
          225: "SW",
          270: "W",
          315: "NW",
        };
        return (
          <text
            key={a}
            className="ws-sky-compass"
            x={W / 2 + off * PER_DEG}
            y={HORIZON_Y + 12}
            textAnchor="middle"
          >
            {names[a]}
          </text>
        );
      })}
    </svg>
  );
}

/** A close-up at true size: the sun and moons near a chosen body, a few degrees across. */
export function SkyCloseUp({
  sky,
  targetId,
  fovDeg,
  describedBy,
}: {
  sky: Sky;
  targetId: string;
  fovDeg?: number;
  describedBy?: string;
}) {
  const target: SkyDisc | undefined =
    targetId === "star" || targetId === "companion"
      ? sky.suns.find((s) => s.id === targetId)
      : sky.moons.find((m) => m.id === targetId);
  const centre = target ?? sky.suns[0]!;
  const widest = Math.max(
    sky.suns[0]!.diameterDeg,
    ...sky.moons.map((m) => m.diameterDeg),
    (target as { diameterDeg?: number } | undefined)?.diameterDeg ?? 0,
  );
  const fov = fovDeg ?? Math.max(1.2, widest * 3.4);
  const px = W / fov; // units per degree
  const at = (p: SkyPoint): [number, number] => [
    W / 2 + wrap180(p.az - centre.az) * Math.cos((centre.alt * Math.PI) / 180) * px,
    H / 2 - (p.alt - centre.alt) * px,
  ];
  const colours = skyColours(centre.alt, sky.sunHidden);
  const hidden = sky.sunHidden;
  return (
    <svg
      className="ws-sky"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Close-up at true size on ${centre.label.toLowerCase()}${
        hidden > 0.01
          ? `: ${Math.round(hidden * 100)}% covered by ${sky.moons.find((m) => m.coversSun > 0)?.label ?? "a moon"}`
          : ""
      }`}
      {...(describedBy ? { "aria-describedby": describedBy } : {})}
      data-testid="sky-closeup"
    >
      <rect width={W} height={H} fill={sky.daylight > 0.2 ? colours.low : "#04070f"} />
      {/* The ground, when the horizon is in view. */}
      {centre.alt < fov * 0.6 && (
        <rect
          x={0}
          y={Math.min(H, H / 2 + centre.alt * px)}
          width={W}
          height={Math.max(0, H - (H / 2 + centre.alt * px))}
          fill="#1d231b"
        />
      )}
      {sky.suns.map((s) => {
        const [x, y] = at(s);
        const r = (s.diameterDeg / 2) * px;
        return (
          <g key={s.id} data-sky="sun" data-id={s.id}>
            <circle cx={x} cy={y} r={r * 1.7} fill={s.color} opacity={0.2 * (1 - 0.8 * hidden)} />
            <circle cx={x} cy={y} r={r} fill={s.color} />
          </g>
        );
      })}
      {sky.moons.map((m: SkyMoon) => {
        const [x, y] = at(m);
        const r = (m.diameterDeg / 2) * px;
        // Over the sun a moon is a black disc (its dark side faces us), whatever its phase.
        const onSun = m.coversSun > 0;
        const label = edgeLabel(x, r, m.label);
        return (
          <g
            key={m.id}
            data-sky="moon"
            data-id={m.id}
            transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
          >
            {onSun ? (
              <circle r={r} fill="#05060a" />
            ) : (
              <MoonDisc
                r={r}
                illuminated={m.illuminated}
                limbDeg={m.limbDeg}
                color={m.color}
                shadowed={m.shadowed}
              />
            )}
            {label && (
              <text className="ws-sky-label" x={label.dx} y={r + 12} textAnchor={label.anchor}>
                {m.label}
              </text>
            )}
          </g>
        );
      })}
      <text className="ws-sky-compass" x={6} y={H - 6}>
        {`${fov.toFixed(1)}° across, true size`}
      </text>
    </svg>
  );
}
