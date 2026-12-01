/**
 * The sky from a place on the planet: a field of 180 degrees of horizon (face north, east, south
 * or west), the sun or suns, moons with their phase, other planets, comets, the rings and the
 * stars; or a close-up on the sun or a moon at true size, where an eclipse can be watched. The
 * picture is for the eye; the list under it says the same in words, and the time control moves it.
 */
import { useMemo } from "react";
import { type SkyMoon, type SkyPoint, type SkyView as Sky } from "../../../wizard/system/index.ts";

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
export function skyColours(sunAlt: number, hidden = 0): { top: string; low: string; glow: number } {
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
  return { top: rgb(top), low: rgb(low), glow };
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
}: {
  r: number;
  illuminated: number;
  limbDeg: number;
  color: string;
  shadowed?: number;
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
    </g>
  );
}

function project(p: SkyPoint, face: number): [number, number] {
  return [W / 2 + wrap180(p.az - face) * PER_DEG, (ALT_TOP - p.alt) * PER_DEG];
}

const FACES = { north: 0, east: 90, south: 180, west: 270 } as const;
export type Face = keyof typeof FACES;
export const faceAz = (f: Face): number => FACES[f];

/** The picture of the whole sky in front of you. */
export function SkyPanorama({ sky, face }: { sky: Sky; face: Face }) {
  const az0 = FACES[face];
  const colours = skyColours(sky.sunAlt, sky.sunHidden);
  const night = sky.daylight < 0.95;
  const total = sky.sunHidden > 0.98;
  const inView = (p: SkyPoint) => Math.abs(wrap180(p.az - az0)) < 100;
  const ringPaths = useMemo(() => {
    const out: { id: string; d: string; color: string; opacity: number }[] = [];
    for (const r of sky.rings) {
      let d = "";
      for (let i = 0; i < r.inner.length - 1; i++) {
        const pts = [r.outer[i], r.outer[i + 1], r.inner[i + 1], r.inner[i]];
        if (pts.some((p) => !p)) continue;
        const ps = pts as SkyPoint[];
        if (ps.some((p) => Math.abs(wrap180(p.az - ps[0]!.az)) > 20)) continue;
        if (!ps.some(inView)) continue;
        d += `M${ps
          .map((p) =>
            project(p, az0)
              .map((v) => v.toFixed(1))
              .join(" "),
          )
          .join("L")}Z`;
      }
      if (d) out.push({ id: r.id, d, color: r.color, opacity: r.opacity });
    }
    return out;
  }, [sky.rings, az0]);
  const scaleSun = 6;
  return (
    <svg
      className="ws-sky"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Sky facing ${face}`}
      data-testid="sky-view"
      data-night={night ? "true" : "false"}
    >
      <defs>
        <linearGradient id="ws-sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={colours.top} />
          <stop offset="1" stopColor={colours.low} />
        </linearGradient>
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
      {ringPaths.map((r) => (
        <path key={r.id} d={r.d} fill={r.color} opacity={r.opacity} />
      ))}
      {sky.planets
        .filter((p) => p.alt > -1 && p.magnitude < 3 && inView(p))
        .map((p) => {
          const [x, y] = project(p, az0);
          const r = Math.max(0.9, 3.2 - p.magnitude * 0.6);
          return (
            <g
              key={p.id}
              data-sky="planet"
              data-id={p.id}
              opacity={Math.max(0.2, 1 - sky.daylight * 0.9)}
            >
              <circle cx={x} cy={y} r={r + 1.8} fill={p.color} opacity={0.25} />
              <circle cx={x} cy={y} r={r} fill={p.color} />
              <text className="ws-sky-label" x={x} y={y + r + 8} textAnchor="middle">
                {p.label}
              </text>
            </g>
          );
        })}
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
      {sky.moons
        .filter((m) => inView(m))
        .map((m) => {
          const [x, y] = project(m, az0);
          const r = Math.max(4.2, (m.diameterDeg / 2) * PER_DEG * scaleSun);
          return (
            <g
              key={m.id}
              data-sky="moon"
              data-id={m.id}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
            >
              <MoonDisc
                r={r}
                illuminated={m.illuminated}
                limbDeg={m.limbDeg}
                color={m.color}
                shadowed={m.shadowed}
              />
              <text className="ws-sky-label" y={r + 7} textAnchor="middle">
                {m.label}
              </text>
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
      <rect y={HORIZON_Y} width={W} height={H - HORIZON_Y} fill="#1d231b" />
      <line x1={0} x2={W} y1={HORIZON_Y} y2={HORIZON_Y} stroke="#3c4a36" strokeWidth={0.8} />
      {([0, 45, 90, 135, 180, 225, 270, 315] as const).map((a) => {
        const off = wrap180(a - az0);
        if (Math.abs(off) > 92) return null;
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
}: {
  sky: Sky;
  targetId: string;
  fovDeg?: number;
}) {
  const target: SkyPoint | undefined =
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
      aria-label="Close-up of the sky at true size"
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
            <text className="ws-sky-label" y={r + 12} textAnchor="middle">
              {m.label}
            </text>
          </g>
        );
      })}
      <text className="ws-sky-compass" x={6} y={H - 6}>
        {`${fov.toFixed(1)}° across, true size`}
      </text>
    </svg>
  );
}
