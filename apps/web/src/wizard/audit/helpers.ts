/** Small shared pieces of the rules: positions in words, finding makers, the cells of the surface. */
import { type Grid, type Raster, makeGrid } from "../core/grid.ts";
import type { Vec3 } from "../core/util.ts";
import { vecToLatLon } from "../core/util.ts";
import type { AuditContext, AuditRule, Finding, Severity, Where } from "./types.ts";

export const DEG = 180 / Math.PI;

/** "31°N, 12°E" for a position. */
export function placeWords(lat: number, lon: number): string {
  const f = (v: number, p: string, n: string) => `${Math.abs(Math.round(v))}°${v >= 0 ? p : n}`;
  return `${f(lat, "N", "S")}, ${f(lon, "E", "W")}`;
}

export function whereAt(v: Vec3, name = ""): Where {
  const { lat, lon } = vecToLatLon(v);
  const la = lat * DEG;
  const lo = lon * DEG;
  return {
    level: "surface",
    label: name ? `${name} (${placeWords(la, lo)})` : placeWords(la, lo),
    lat: la,
    lon: lo,
  };
}

/** The surface a rule may read, with its grid, or null before the world is built. */
export function surfaceOf(
  ctx: AuditContext,
): { grid: Grid; r: Readonly<Record<string, Raster>>; features: AuditContext["surface"] } | null {
  const s = ctx.surface;
  if (!s) return null;
  return { grid: makeGrid(s.n), r: s.rasters, features: s };
}

/** Rounds a position to ten degrees: the part of a key that survives a change of resolution. */
export const keyAt = (lat: number, lon: number): string =>
  `${Math.round(lat / 10)}:${Math.round(lon / 10)}`;

export function finding(
  rule: AuditRule,
  suffix: string,
  severity: Severity,
  where: Where,
  what: string,
  why: string,
  extra: Pick<Finding, "fix" | "data"> = {},
): Finding {
  return {
    key: suffix ? `${rule.id}:${suffix}` : rule.id,
    rule: rule.id,
    level: rule.level,
    kind: rule.kind,
    severity,
    where,
    what,
    why,
    ...extra,
  };
}

/** The first sentence of a longer piece of text. */
export const firstSentence = (t: string): string => {
  const m = /^.*?[.!?](?=\s|$)/.exec(t.trim());
  return m ? m[0] : t.trim();
};

/** Connected groups of cells (8 neighbours) among those `pick` accepts, biggest first. */
export function clusters(grid: Grid, pick: (i: number) => boolean): number[][] {
  const seen = new Uint8Array(grid.count);
  const out: number[][] = [];
  for (let i = 0; i < grid.count; i++) {
    if (seen[i] || !pick(i)) continue;
    const group: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      group.push(c);
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[c * 8 + k]!;
        if (j !== c && !seen[j] && pick(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    out.push(group);
  }
  return out.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
}

/** The mean position of a group of cells, as a unit vector's latitude and longitude in degrees. */
export function centroidOf(grid: Grid, cells: readonly number[]): { lat: number; lon: number } {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const c of cells) {
    x += grid.x[c]!;
    y += grid.y[c]!;
    z += grid.z[c]!;
  }
  const n = Math.hypot(x, y, z) || 1;
  const { lat, lon } = vecToLatLon([x / n, y / n, z / n]);
  return { lat: lat * DEG, lon: lon * DEG };
}
