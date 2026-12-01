/**
 * The site through time. The map is made once, for the town at its largest; every object in it has
 * a rank (0 the first thing built, 1 the last), and the town's size at a year (`extent`, 0 to 1 of
 * its largest) says how much of it exists: an object stands from the first year the size reaches its
 * rank, and stops standing in a year the size falls below it. Because the size curve passes through
 * every keyframe that sets one, the map shows exactly that size at that year, whatever came before.
 *
 * Events (a fire, a siege, a plague) do not move the size; they act on the objects that stand that
 * year, by rolls from the world seed: some burn, some are damaged, some homes stand empty. After an
 * object stops standing it decays: abandoned, ruined, then overgrown. Nothing here uses the clock or
 * a random source other than the seed, so the same keyframes always give the same years.
 */
import { type HistoryEvent, type PlaceIntake } from "./intake.ts";
import { roll, strSeed } from "./geom.ts";
import { buildingKind } from "./kinds.ts";
import type { KeyframeKind, SiteInput } from "./schema.ts";

export interface ResolvedKeyframe {
  id: string;
  year: number;
  kind: KeyframeKind;
  label: string;
  note: string;
  extent?: number;
  /** Where it comes from: the world's history, or the author. */
  source: "history" | "author";
  /** A history keyframe the author moved. */
  moved: boolean;
}

export interface Span {
  from: number;
  to: number | null;
}

export interface Timeline {
  founded: number;
  /** The year the people left for good, or null. */
  ended: number | null;
  keyframes: ResolvedKeyframe[];
  /** Hidden history keyframes (the author took them off the bar). */
  hidden: ResolvedKeyframe[];
  points: { year: number; e: number }[];
  wallYear: number | null;
  extentAt(year: number): number;
  popAt(year: number): number;
  /** The years something of this rank stands. */
  lives(rank: number): Span[];
}

const smooth = (u: number): number => u * u * (3 - 2 * u);
/** The u in [0, 1] with smooth(u) = q. */
const unsmooth = (q: number): number =>
  0.5 - Math.sin(Math.asin(Math.max(-1, Math.min(1, 1 - 2 * q))) / 3);

const LABELS: Record<KeyframeKind, string> = {
  founding: "Founded",
  growth: "Growth",
  wall: "A wall is raised",
  fire: "A fire",
  siege: "A siege",
  plague: "Plague",
  abandoned: "Abandoned",
  resettled: "Resettled",
  snapshot: "Snapshot",
};
export const keyframeLabel = (kind: KeyframeKind): string => LABELS[kind];

/** The keyframes the bar shows: the history's, as the author left them, and the author's own. */
export function resolveKeyframes(
  intake: PlaceIntake,
  site: Pick<SiteInput, "keyframes" | "derived" | "founded">,
  wallWanted: boolean,
): { shown: ResolvedKeyframe[]; hidden: ResolvedKeyframe[] } {
  const all: ResolvedKeyframe[] = [];
  const mk = (
    e: Omit<ResolvedKeyframe, "moved" | "source" | "year" | "label" | "note"> &
      Partial<ResolvedKeyframe> & { year: number },
  ): void => {
    const d = site.derived[e.id];
    all.push({
      label: e.label ?? LABELS[e.kind],
      note: e.note ?? "",
      source: "history",
      moved: d?.year !== undefined && d.year !== e.year,
      ...e,
      year: Math.min(0, d?.year ?? e.year),
    });
  };
  mk({
    id: "founding",
    kind: "founding",
    year: intake.founded,
    label: `${intake.name} is founded`,
  });
  let sawAbandon = false;
  for (const ev of intake.events) {
    if (ev.kind === "abandoned") sawAbandon = true;
    mk({ id: ev.id, kind: ev.kind, year: ev.year, label: shorten(ev), note: ev.text });
  }
  if (intake.ended !== null && !sawAbandon)
    mk({
      id: "abandon",
      kind: "abandoned",
      year: intake.ended,
      label: `${intake.name} is given up`,
    });
  if (wallWanted && !intake.events.some((e) => e.kind === "wall"))
    mk({
      id: "wall-auto",
      kind: "wall",
      year: autoWallYear(intake),
      label: "A wall is raised round the town",
    });
  for (const k of site.keyframes)
    all.push({
      id: k.id,
      year: Math.min(0, k.year),
      kind: k.kind,
      label: k.label.trim() || LABELS[k.kind],
      note: k.note ?? "",
      ...(k.extent !== undefined ? { extent: k.extent } : {}),
      source: "author",
      moved: false,
    });
  const shown = all.filter((k) => !(k.source === "history" && site.derived[k.id]?.hidden));
  const hidden = all.filter((k) => k.source === "history" && site.derived[k.id]?.hidden);
  const order = (a: ResolvedKeyframe, b: ResolvedKeyframe): number =>
    a.year - b.year || a.id.localeCompare(b.id);
  return { shown: shown.sort(order), hidden: hidden.sort(order) };
}

function shorten(ev: HistoryEvent): string {
  const t = ev.title.trim();
  return t.length > 70 ? `${t.slice(0, 67)}…` : t;
}

/** When a wall would go up without a keyframe: before the first attack, or as the town reaches size. */
function autoWallYear(intake: PlaceIntake): number {
  const first = intake.events.find((e) => e.kind === "siege");
  const peakYear =
    intake.popSeries.find((p) => p.pop >= intake.peak * 0.4)?.year ??
    Math.round(intake.founded * 0.4);
  const y = first ? Math.min(peakYear, first.year - 12) : peakYear;
  return Math.max(intake.founded + 5, Math.min(0, Math.round(y)));
}

export function buildTimeline(
  intake: PlaceIntake,
  keyframes: { shown: ResolvedKeyframe[]; hidden: ResolvedKeyframe[] },
  hasWall: boolean,
): Timeline {
  const founded = Math.min(
    0,
    ...[intake.founded, ...keyframes.shown.filter((k) => k.kind === "founding").map((k) => k.year)],
  );
  const peak = Math.max(1, intake.peak);
  let pts: { year: number; e: number; user: boolean }[] = intake.popSeries
    .filter((p) => p.year >= founded)
    .map((p) => ({ year: p.year, e: Math.min(1, p.pop / peak), user: false }));
  const evalPts = (list: { year: number; e: number }[], y: number): number => curve(list, y);
  const span = Math.max(40, -founded);
  const tol = Math.max(6, span * 0.015);
  // Keyframes that set a size, and the ones that end or restart the town, in order.
  const ordered = [...keyframes.shown].sort((a, b) => a.year - b.year);
  for (const k of ordered) {
    if (k.kind === "abandoned") {
      const next = ordered.find((x) => x.kind === "resettled" && x.year > k.year);
      const before = evalPts(pts, k.year);
      pts = pts.filter((p) => !(p.year > k.year && (!next || p.year < next.year)));
      pts = pts.filter((p) => p.year !== k.year);
      const gone = Math.min(k.year + 25, next ? next.year - 1 : 0);
      pts.push({ year: k.year, e: before, user: true });
      pts.push({ year: Math.max(k.year + 1, gone), e: 0, user: true });
    } else if (k.kind === "resettled") {
      pts = pts.filter((p) => !(p.year >= k.year && p.year < k.year + 30));
      pts.push({ year: k.year, e: 0, user: true });
      pts.push({
        year: Math.min(0, k.year + 30),
        e: k.extent ?? Math.max(0.2, evalPts(pts, k.year + 30)),
        user: true,
      });
    } else if (k.extent !== undefined && k.kind !== "founding") {
      pts = pts.filter((p) => Math.abs(p.year - k.year) > tol);
      pts.push({ year: k.year, e: k.extent, user: true });
    } else if (k.kind === "founding" && k.extent !== undefined) {
      pts = pts.filter((p) => p.year > k.year);
      pts.push({ year: k.year, e: k.extent, user: true });
    }
  }
  pts.sort((a, b) => a.year - b.year || (a.user ? 1 : 0) - (b.user ? 1 : 0));
  // One point to a year (the later of two); the curve starts at the founding.
  const points: { year: number; e: number }[] = [];
  for (const p of pts) {
    const last = points[points.length - 1];
    if (last && last.year === p.year) last.e = p.e;
    else points.push({ year: p.year, e: p.e });
  }
  if (points.length === 0 || points[0]!.year > founded) points.unshift({ year: founded, e: 0.04 });
  const wallKf = ordered.find((k) => k.kind === "wall");
  const wallYear = hasWall && wallKf ? wallKf.year : null;
  const lastYear = points[points.length - 1]!.year;
  const ended = intake.ended ?? (curve(points, lastYear) <= 0 && lastYear < 0 ? lastYear : null);
  const tl: Timeline = {
    founded,
    ended,
    keyframes: keyframes.shown,
    hidden: keyframes.hidden,
    points,
    wallYear,
    extentAt: (y) => (y < founded ? 0 : curve(points, y)),
    popAt: (y) => Math.round(curve(points, y) * peak),
    lives: (rank) => livesOf(points, founded, rank),
  };
  return tl;
}

function curve(points: readonly { year: number; e: number }[], y: number): number {
  if (points.length === 0) return 0;
  if (y <= points[0]!.year) return points[0]!.e;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (y <= b.year) {
      const u = (y - a.year) / Math.max(1e-9, b.year - a.year);
      return a.e + (b.e - a.e) * smooth(u);
    }
  }
  return points[points.length - 1]!.e;
}

/** The runs of years in which the size is at least `rank`, found exactly on each smooth step. */
function livesOf(
  points: readonly { year: number; e: number }[],
  founded: number,
  rank: number,
): Span[] {
  const out: Span[] = [];
  let open: number | null = null;
  const eps = 1e-9;
  const push = (year: number, up: boolean): void => {
    if (up && open === null) open = year;
    else if (!up && open !== null) {
      out.push({ from: Math.round(open), to: Math.round(year) });
      open = null;
    }
  };
  if (points.length === 0) return out;
  const first = points[0]!;
  if (first.e + eps >= rank) push(first.year, true);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const above0 = a.e + eps >= rank;
    const above1 = b.e + eps >= rank;
    if (!above0 && above1) {
      const q = (rank - a.e) / (b.e - a.e);
      push(a.year + (b.year - a.year) * unsmooth(q), true);
    } else if (above0 && !above1) {
      const q = (rank - a.e) / (b.e - a.e);
      push(a.year + (b.year - a.year) * unsmooth(q), false);
    }
  }
  const still: number | null = open;
  if (still !== null) out.push({ from: Math.round(still), to: null });
  void founded;
  return out.filter((s) => s.to === null || s.to > s.from);
}

// ---- Events act on the objects ----------------------------------------------------------------------------

export interface StateRun {
  from: number;
  to: number;
  state: "burnt" | "damaged" | "empty";
  by: string;
  /** The year it was set right again (for a burnt or damaged object), or null if it never was. */
  mended: number | null;
}

export interface Effects {
  byObject: Map<string, StateRun[]>;
}

/** A shape the events need of an object: where it is and how it burns. */
export interface Subject {
  id: string;
  kind: string;
  at: [number, number];
  rank: number;
  home: boolean;
  burns: number;
  /** The years it stands, with the author's changes. */
  spans: Span[];
  isWall?: boolean;
}

export function computeEffects(
  seed: number,
  subjects: readonly Subject[],
  tl: Timeline,
  geometry: {
    rPeak: number;
    core: [number, number];
    gates: [number, number][];
    wall: [number, number][] | null;
  },
): Effects {
  const byObject = new Map<string, StateRun[]>();
  const add = (id: string, run: StateRun): void => {
    const list = byObject.get(id);
    if (list) list.push(run);
    else byObject.set(id, [run]);
  };
  const stands = (s: Subject, y: number): boolean =>
    s.spans.some((p) => y >= p.from && (p.to === null || y < p.to));
  const end = tl.ended ?? 1e9;
  for (const k of tl.keyframes) {
    if (k.kind !== "fire" && k.kind !== "siege" && k.kind !== "plague") continue;
    const ks = seed ^ strSeed(k.id);
    const y = k.year;
    const alive = subjects.filter((s) => !s.isWall && stands(s, y));
    if (alive.length === 0) continue;
    const e = tl.extentAt(y);
    const rBuilt = geometry.rPeak * Math.sqrt(Math.max(0.02, e));
    if (k.kind === "plague") {
      const dur = 6 + Math.round(roll(ks, 1) * 22);
      for (const s of alive) {
        if (!s.home || roll(ks, strSeed(s.id)) > 0.3) continue;
        add(s.id, {
          from: y,
          to: Math.min(end, y + dur + Math.round(roll(ks, strSeed(s.id), 4) * 8)),
          state: "empty",
          by: k.id,
          mended: null,
        });
      }
    } else if (k.kind === "fire") {
      // The fire starts at one building and takes the ones round it, wood first.
      const start = alive[Math.floor(roll(ks, 2) * alive.length)]!;
      const radius = Math.max(40, Math.min(240, rBuilt * 0.32 + 25));
      for (const s of alive) {
        const d = Math.hypot(s.at[0] - start.at[0], s.at[1] - start.at[1]);
        if (d > radius) continue;
        const p = s.burns * (1 - 0.55 * (d / radius));
        if (roll(ks, strSeed(s.id), 7) > p) continue;
        const rebuild = y + 3 + Math.round(roll(ks, strSeed(s.id), 9) * 22);
        add(s.id, {
          from: y,
          to: Math.min(end, rebuild),
          state: "burnt",
          by: k.id,
          mended: rebuild < end ? rebuild : null,
        });
      }
    } else {
      // A siege comes at the wall's weakest place, or at the edge of an unwalled town.
      const walled = tl.wallYear !== null && y >= tl.wallYear && geometry.wall !== null;
      const gates = geometry.gates;
      let at: [number, number];
      if (walled && gates.length > 0) at = gates[Math.floor(roll(ks, 3) * gates.length)]!;
      else {
        const a = roll(ks, 3) * Math.PI * 2;
        at = [
          geometry.core[0] + Math.cos(a) * rBuilt * 0.9,
          geometry.core[1] + Math.sin(a) * rBuilt * 0.9,
        ];
      }
      const reach = Math.max(50, rBuilt * 0.35);
      for (const s of subjects) {
        if (!stands(s, y)) continue;
        if (s.isWall) {
          if (!walled) continue;
          const near = s.at;
          void near;
          const mended = y + 8 + Math.round(roll(ks, 11) * 30);
          add(s.id, {
            from: y,
            to: Math.min(end, mended),
            state: "damaged",
            by: k.id,
            mended: mended < end ? mended : null,
          });
          continue;
        }
        const d = Math.hypot(s.at[0] - at[0], s.at[1] - at[1]);
        if (d > reach) continue;
        const r = roll(ks, strSeed(s.id), 5);
        const heat = 1 - d / reach;
        if (r < 0.5 * heat * (0.4 + s.burns)) {
          const rebuild = y + 4 + Math.round(roll(ks, strSeed(s.id), 9) * 26);
          add(s.id, {
            from: y,
            to: Math.min(end, rebuild),
            state: "burnt",
            by: k.id,
            mended: rebuild < end ? rebuild : null,
          });
        } else if (r < 0.8 * heat + 0.1) {
          const fixed = y + 2 + Math.round(roll(ks, strSeed(s.id), 6) * 14);
          add(s.id, {
            from: y,
            to: Math.min(end, fixed),
            state: "damaged",
            by: k.id,
            mended: fixed < end ? fixed : null,
          });
        }
      }
    }
  }
  return { byObject };
}

// ---- State at a year ---------------------------------------------------------------------------------------

export type LiveState =
  | "future"
  | "standing"
  | "damaged"
  | "burnt"
  | "empty"
  | "abandoned"
  | "ruined"
  | "overgrown"
  | "removed";

export interface StateAt {
  state: LiveState;
  /** The year it first stood. */
  built: number | null;
  /** The year it stopped standing (that run), or null. */
  ended: number | null;
  /** Something happened to it that year (a rebuild, a fire). */
  note: string;
}

/** How long after it stopped standing an object is called abandoned, then ruined (until overgrown), by its own roll. */
export function decayOf(
  seed: number,
  id: string,
  burns: number,
): { ruined: number; overgrown: number } {
  const wood = 0.5 + 0.5 * (1 - Math.min(1, burns));
  const ruined = Math.round((6 + 46 * roll(seed, strSeed(id), 21)) * wood);
  const overgrown = ruined + Math.round((70 + 150 * roll(seed, strSeed(id), 22)) * wood);
  return { ruined, overgrown };
}

export function stateAt(
  seed: number,
  s: Subject,
  runs: readonly StateRun[] | undefined,
  year: number,
  fate: "ruin" | "removed" | undefined,
): StateAt {
  const spans = s.spans;
  const inside = spans.find((p) => year >= p.from && (p.to === null || year < p.to));
  const first = spans[0];
  if (!first || year < first.from)
    return { state: "future", built: first?.from ?? null, ended: null, note: "" };
  if (inside) {
    let state: LiveState = "standing";
    let note = "";
    for (const r of runs ?? []) {
      if (year >= r.from && year < r.to) {
        if (r.state === "burnt") state = "burnt";
        else if (r.state === "damaged" && state !== "burnt") state = "damaged";
        else if (r.state === "empty" && state === "standing") state = "empty";
      } else if (r.mended !== null && year >= r.mended && year < r.mended + 4) note = "rebuilt";
    }
    return { state, built: inside.from, ended: inside.to, note };
  }
  // Not standing now: it stood, and stopped. How long ago decides how it looks.
  const prev = [...spans].reverse().find((p) => p.to !== null && p.to <= year);
  if (!prev || prev.to === null)
    return { state: "future", built: first.from, ended: null, note: "" };
  if (fate === "removed") return { state: "removed", built: prev.from, ended: prev.to, note: "" };
  const d = decayOf(seed, s.id, s.burns);
  const age = year - prev.to;
  const state: LiveState =
    age < Math.min(10, d.ruined) ? "abandoned" : age < d.overgrown ? "ruined" : "overgrown";
  return { state, built: prev.from, ended: prev.to, note: "" };
}

export const burnsOf = (kind: string): number => buildingKind(kind).burns;
