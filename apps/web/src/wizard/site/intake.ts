/**
 * What the site takes in from the levels above (the spec's "automatic intake"): the place's own
 * record (its size, people, culture, religion, technology, why it was founded where it is), its
 * history (the events that touched it, how its people grew), and what the land round it holds
 * (a mine, a harbour, a river). A place the author added, or a village the region made, has no
 * simulated history: it gets a founding year and a growth curve made from the world seed.
 */
import type { Feature, PointFeature, WorldInputs } from "../core/worldState.ts";
import { type Vec3, hashText } from "../core/util.ts";
import type { RegionBuild } from "../region/generate.ts";
import type { SurfaceData } from "../travel/world.ts";
import { type StyleId } from "./kinds.ts";
import { roll, strSeed } from "./geom.ts";
import type { KeyframeKind, SiteInput } from "./schema.ts";

export interface PopPoint {
  year: number;
  pop: number;
}

export interface HistoryEvent {
  id: string;
  year: number;
  kind: KeyframeKind;
  title: string;
  text: string;
}

export interface Deposit {
  id: string;
  kind: string;
  position: Vec3;
  name: string;
}

export interface PlaceIntake {
  placeId: string;
  name: string;
  position: Vec3;
  /** Where the record came from: the surface's history, or made for a village the region drew. */
  source: "surface" | "region";
  pop: number;
  /** The most people it ever had: what the map is sized for. */
  peak: number;
  founded: number;
  /** The year it was given up, or null if people still live there. */
  ended: number | null;
  popSeries: PopPoint[];
  size: string;
  capital: boolean;
  port: boolean;
  race: string;
  peopleName: string;
  cultureName: string;
  religionName: string;
  stateName: string;
  tech: number;
  era: string;
  reasons: string[];
  goods: string[];
  events: HistoryEvent[];
  /** How many attacks the place has known. */
  threat: number;
  deposit: Deposit | null;
  /** The length of the world's history, in years. */
  years: number;
  style: StyleId;
  tempC: number;
  rainMm: number;
}

const ERAS: readonly [number, string][] = [
  [0.22, "Stone and early bronze"],
  [0.4, "Bronze age"],
  [0.55, "Iron age"],
  [0.75, "Medieval"],
  [1.01, "Renaissance"],
];
export const eraWords = (tech: number): string => ERAS.find(([t]) => tech < t)?.[1] ?? "Medieval";

const DEPOSITS = new Set(["ore-deposit", "coal-field", "quarry", "salt-flat"]);

const EVENT_KIND: Record<string, KeyframeKind> = {
  city: "growth",
  plague: "plague",
  famine: "plague",
  battle: "siege",
  conquest: "siege",
  invasion: "siege",
  ruin: "abandoned",
};

const strOr = (v: unknown, d = ""): string => (typeof v === "string" && v.trim() ? v.trim() : d);
const numOr = (v: unknown, d: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : d;

export function findPlace(
  surface: SurfaceData,
  region: RegionBuild | null,
  placeId: string,
): PointFeature | null {
  const pools: readonly (readonly Feature[])[] = [region?.features ?? [], surface.features];
  for (const pool of pools)
    for (const f of pool)
      if (f.id === placeId && f.geom === "point" && f.kind === "settlement") return f;
  return null;
}

export function styleFor(tempC: number, rainMm: number, culture: string): StyleId {
  const h = roll(strSeed(culture || "x"), 3);
  if (tempC < 3) return h < 0.6 ? "log" : "timber";
  if (tempC > 19 && rainMm < 550) return "adobe";
  if (tempC > 14 && rainMm < 1100) return h < 0.7 ? "tile" : "adobe";
  if (rainMm > 900) return h < 0.7 ? "timber" : "stone";
  return h < 0.5 ? "stone" : "timber";
}

export function intakeOf(
  surface: SurfaceData,
  inputs: WorldInputs,
  region: RegionBuild | null,
  place: PointFeature,
  site: Pick<SiteInput, "popOverride" | "founded">,
  climate: { tempC: number; rainMm: number },
): PlaceIntake {
  const p = place.props;
  const years = inputs.stages.civilisations.years;
  const fromSurface = typeof p["founded"] === "number" && Array.isArray(p["growth"]);
  const pop = Math.max(1, Math.round(numOr(p["pop"], 150)));
  const ruin = p["ruin"] === true;
  const span = (place.span ?? [null, null]) as [number | null, number | null];
  const peakWorld = Math.max(pop, Math.round(numOr(p["peak"], pop)));
  const peak = site.popOverride ?? peakWorld;

  let founded: number;
  let ended: number | null = null;
  const series: PopPoint[] = [];
  if (fromSurface) {
    founded = Math.round(numOr(p["founded"], span[0] ?? -years));
    if (ruin) ended = span[1];
    const ys = Array.isArray(p["growthYears"]) ? (p["growthYears"] as unknown[]) : [];
    const gs = p["growth"] as unknown[];
    for (let k = 0; k < gs.length; k++) {
      const g = gs[k];
      const y = ys[k];
      if (typeof g === "number" && typeof y === "number" && y >= founded)
        series.push({ year: y, pop: g });
    }
  } else {
    const h = roll(strSeed(`${inputs.seed}|${place.id}`), 11);
    founded = -Math.round(years * (0.06 + 0.58 * h));
    const m = (f: number, share: number): PopPoint => ({
      year: Math.round(founded * (1 - f)),
      pop: Math.max(5, Math.round(pop * share)),
    });
    series.push(m(0, 0.12), m(0.3, 0.35), m(0.65, 0.72), { year: 0, pop });
  }
  if (site.founded !== null) founded = Math.min(0, site.founded);
  const sorted = series.filter((s) => s.year >= founded).sort((a, b) => a.year - b.year);
  if (sorted.length === 0 || sorted[0]!.year > founded)
    sorted.unshift({
      year: founded,
      pop: Math.max(2, Math.round(Math.min(peak * 0.05, (sorted[0]?.pop ?? peak) * 0.8))),
    });
  if (ended === null && sorted[sorted.length - 1]!.year < 0) sorted.push({ year: 0, pop });
  const popSeries = sorted;

  // Who lives there.
  const idx = numOr(p["index"], -1);
  const peopleIdx = numOr(p["people"], -1);
  const peopleF = surface.features.find(
    (f) => f.kind === "people" && numOr(f.props["index"], -2) === peopleIdx,
  );
  const tech = peopleF
    ? numOr(peopleF.props["tech"], 0.5)
    : numOr(inputs.stages.civilisations.era === "tribal" ? 0.2 : 0.5, 0.5);

  // The events that touched this place.
  const events: HistoryEvent[] = [];
  if (fromSurface) {
    for (const f of surface.features) {
      const sl = f.props["settlements"];
      if (!Array.isArray(sl) || !sl.includes(idx)) continue;
      const type = strOr(f.props["type"]);
      const kind = EVENT_KIND[type];
      const year = f.props["year"];
      if (!kind || typeof year !== "number") continue;
      if (year < founded - 1 || (ended !== null && year > ended + 1 && kind !== "abandoned"))
        continue;
      events.push({
        id: f.id,
        year: Math.round(year),
        kind,
        title: strOr(f.props["title"], kind),
        text: strOr(f.props["text"]),
      });
    }
    events.sort((a, b) => a.year - b.year || a.id.localeCompare(b.id));
  }
  const threat = events.filter((e) => e.kind === "siege").length;

  // A deposit near enough to put a mine at the place.
  let deposit: Deposit | null = null;
  let bd = Infinity;
  for (const f of surface.features) {
    if (!DEPOSITS.has(f.kind) || f.geom !== "point") continue;
    const q = f.position;
    const pos = place.position;
    const d =
      Math.acos(Math.max(-1, Math.min(1, q[0] * pos[0] + q[1] * pos[1] + q[2] * pos[2]))) *
      6371 *
      inputs.planet.radiusEarth;
    if (d < bd && d < 40) {
      bd = d;
      deposit = {
        id: f.id,
        kind: f.kind,
        position: q as Vec3,
        name: inputs.featureMeta[f.id]?.name?.trim() || strOr(f.props["name"], f.kind),
      };
    }
  }

  const reasons = Array.isArray(p["reasons"])
    ? (p["reasons"] as unknown[]).filter((x): x is string => typeof x === "string")
    : typeof p["reasons"] === "string"
      ? String(p["reasons"])
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const goods = Array.isArray(p["goods"])
    ? (p["goods"] as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const cultureName = strOr(p["cultureName"]);
  const named = inputs.featureMeta[place.id]?.name?.trim();
  return {
    placeId: place.id,
    name: named || strOr(p["name"], "Unnamed settlement"),
    position: place.position as Vec3,
    source: fromSurface ? "surface" : "region",
    pop,
    peak,
    founded,
    ended,
    popSeries,
    size: strOr(p["size"], p["scale"] === "village" ? "village" : "hamlet"),
    capital: p["capital"] === true || p["size"] === "capital",
    port: p["port"] === true,
    race: strOr(p["race"], "human"),
    peopleName: strOr(p["peopleName"]),
    cultureName,
    religionName: strOr(p["religionName"]),
    stateName: strOr(p["stateName"]),
    tech,
    era: eraWords(tech),
    reasons,
    goods,
    events,
    threat,
    deposit,
    years,
    style: styleFor(
      climate.tempC,
      climate.rainMm,
      cultureName || hashText(String(inputs.seed)).slice(0, 4),
    ),
    tempC: climate.tempC,
    rainMm: climate.rainMm,
  };
}
