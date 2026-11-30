/**
 * What the screen knows about the civilisations stage, pure: the six moments of the time control,
 * which settlements, states and routes existed at one, the history as a list, the summary of a run,
 * where to write a state's name, and the plain facts about each kind of place. The simulation
 * itself is in `stages/civ/`; this reads only the features and rasters it made.
 */
import { type Feature, type Grid, type Raster, type Vec3, featureAnchor } from "../core/index.ts";
import { roundSig } from "../core/util.ts";
import { KEYFRAMES, keyframeYears } from "../stages/civ/types.ts";
import { sizeOfSettlement } from "../stages/civ/features.ts";
import type { SettlementSize } from "../stages/civ/types.ts";
import { PRESENT_STEP, TIME_STEPS } from "../render/civ.ts";
import type { FeatureRow } from "./model.ts";

/** The kinds the Places panel lists under the civilisations sections. */
export const CIV_PLACE_KINDS = [
  "settlement",
  "state",
  "people",
  "culture",
  "religion",
  "holy-site",
  "road",
  "sea-lane",
  "portal",
] as const;
/** The kinds that are the history, not places: they live in the History list. */
export const HISTORY_KINDS = ["event", "battle", "campaign"] as const;

const CIV_PLACE = new Set<string>(CIV_PLACE_KINDS);
const HISTORY = new Set<string>(HISTORY_KINDS);
export const isCivPlace = (kind: string): boolean => CIV_PLACE.has(kind);
export const isHistoryKind = (kind: string): boolean => HISTORY.has(kind);
export const isRouteKind = (kind: string): boolean =>
  kind === "road" || kind === "sea-lane" || kind === "portal";
/** The kinds whose territory is a map of owners that a pick can highlight. */
export const isTerritoryKind = (kind: string): boolean =>
  kind === "state" || kind === "culture" || kind === "religion" || kind === "people";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

// ---- Years -----------------------------------------------------------------------------------------

/** "−1,600" for the past, "now" for the present (a real minus sign). */
export function yearLabel(y: number): string {
  return y >= 0
    ? y === 0
      ? "now"
      : `year ${y.toLocaleString("en")}`
    : `−${(-y).toLocaleString("en")}`;
}

/** "1,600 years ago", "now". */
export function yearWords(y: number): string {
  return y >= 0
    ? y === 0
      ? "now"
      : `year ${y.toLocaleString("en")}`
    : `${(-y).toLocaleString("en")} years ago`;
}

export interface TimeStop {
  /** 0..4 the keyframes, 5 the present. */
  step: number;
  year: number;
  /** On the control's scale: "−2,000", "Now". */
  label: string;
  /** In a sentence: "2,000 years ago", "now". */
  words: string;
}

/**
 * The six moments of the time control. Their years are read from the settlements' own record of
 * them (`growthYears`), so they are the years the run was made with; without settlements they come
 * from the setting.
 */
export function timeStops(features: readonly Feature[], years: number): TimeStop[] {
  let ys: number[] | null = null;
  for (const f of features) {
    if (f.kind !== "settlement") continue;
    const g = f.props["growthYears"];
    if (Array.isArray(g) && g.length === TIME_STEPS && g.every((v) => typeof v === "number")) {
      ys = g as number[];
      break;
    }
  }
  const all = ys ?? [...keyframeYears(years), 0];
  return all.map((year, step) => ({
    step,
    year,
    label: step === PRESENT_STEP ? "Now" : yearLabel(year),
    words: yearWords(year),
  }));
}

/**
 * Whether something with this span (from, to) is there at a year. At the present (`ruins`) a place
 * that was abandoned still stands as a ruin, so only its start counts.
 */
export function existsAt(
  span: readonly [number | null, number | null] | undefined,
  year: number,
  ruins = false,
): boolean {
  if (!span) return true;
  const [from, to] = span;
  if (from !== null && from > year) return false;
  if (ruins) return true;
  return to === null || to > year;
}

/** The step nearest a year, for jumping the time control to an event. */
export function nearestStep(stops: readonly TimeStop[], year: number): number {
  let best = stops.length - 1;
  let bestD = Infinity;
  for (const s of stops) {
    const d = Math.abs(s.year - year);
    if (d < bestD) {
      bestD = d;
      best = s.step;
    }
  }
  return best;
}

// ---- What existed then -------------------------------------------------------------------------------

export interface SettlementNow {
  size: SettlementSize;
  pop: number | null;
  ruin: boolean;
}

/** The states standing at a moment: those founded by then and not yet fallen. */
export function statesAt(features: readonly Feature[], stop: TimeStop): Feature[] {
  return features.filter((f) => f.kind === "state" && existsAt(f.span, stop.year));
}

/**
 * The settlements that existed at a moment, each with its size and people then (from the growth the
 * simulation kept at each keyframe). At the present, ruins are kept and marked.
 */
export function settlementsAt(
  features: readonly Feature[],
  stop: TimeStop,
): Map<string, SettlementNow> {
  const out = new Map<string, SettlementNow>();
  const present = stop.step === PRESENT_STEP;
  const caps = new Set<number>();
  for (const s of statesAt(features, stop)) {
    const c = num(s.props["capital"]);
    if (c !== null) caps.add(c);
  }
  const live: { f: Feature; pop: number }[] = [];
  for (const f of features) {
    if (f.kind !== "settlement" || !existsAt(f.span, stop.year, present)) continue;
    const growth = f.props["growth"];
    const at = Array.isArray(growth) ? growth[stop.step] : null;
    const pop = present ? (num(f.props["pop"]) ?? 0) : typeof at === "number" ? at : 0;
    live.push({ f, pop });
  }
  const biggest = Math.max(
    0,
    ...live.filter((x) => !(present && x.f.props["ruin"] === true)).map((x) => x.pop),
  );
  for (const { f, pop } of live) {
    const ruin = present && f.props["ruin"] === true;
    const index = num(f.props["index"]);
    const size = present
      ? ((str(f.props["size"]) || "hamlet") as SettlementSize)
      : sizeOfSettlement(pop, index !== null && caps.has(index), biggest);
    out.set(f.id, { size, pop: ruin ? null : pop, ruin });
  }
  return out;
}

/** The routes in use at a moment. */
export function routesAt(features: readonly Feature[], stop: TimeStop): Feature[] {
  return features.filter(
    (f) => isRouteKind(f.kind) && f.geom === "path" && existsAt(f.span, stop.year),
  );
}

// ---- Territory names ----------------------------------------------------------------------------------

export interface LabelPoint {
  owner: number;
  position: Vec3;
  /** Area on the unit sphere. */
  area: number;
}

/**
 * Where to write each owner's name: the cell of its territory nearest the middle of it (the middle
 * of a crescent is in the sea, so the point is moved onto the land it holds).
 */
export function labelPoints(grid: Grid, raster: Raster): LabelPoint[] {
  const sums = new Map<number, { x: number; y: number; z: number; area: number }>();
  for (let i = 0; i < grid.count; i++) {
    const v = raster[i]!;
    if (v === 0) continue;
    let s = sums.get(v);
    if (!s) sums.set(v, (s = { x: 0, y: 0, z: 0, area: 0 }));
    const a = grid.area[i]!;
    s.x += grid.x[i]! * a;
    s.y += grid.y[i]! * a;
    s.z += grid.z[i]! * a;
    s.area += a;
  }
  const best = new Map<number, { cell: number; dot: number }>();
  for (let i = 0; i < grid.count; i++) {
    const v = raster[i]!;
    const s = sums.get(v);
    if (!s) continue;
    const len = Math.hypot(s.x, s.y, s.z) || 1;
    const d = (grid.x[i]! * s.x + grid.y[i]! * s.y + grid.z[i]! * s.z) / len;
    const b = best.get(v);
    if (!b || d > b.dot) best.set(v, { cell: i, dot: d });
  }
  return [...sums].map(([owner, s]) => {
    const c = best.get(owner)!.cell;
    return {
      owner,
      position: [grid.x[c]!, grid.y[c]!, grid.z[c]!] as Vec3,
      area: s.area,
    };
  });
}

// ---- History ---------------------------------------------------------------------------------------------------

export interface HistoryItem {
  id: string;
  kind: "event" | "battle" | "campaign";
  year: number;
  type: string;
  title: string;
  text: string;
  importance: 1 | 2 | 3;
  position: Vec3;
}

/** The events of the history in date order, from those at least this important. */
export function historyOf(features: readonly Feature[], minImportance = 1): HistoryItem[] {
  const out: HistoryItem[] = [];
  for (const f of features) {
    if (!isHistoryKind(f.kind)) continue;
    const year = num(f.props["year"]);
    const importance = num(f.props["importance"]);
    if (year === null) continue;
    const imp = (importance === 2 || importance === 3 ? importance : 1) as 1 | 2 | 3;
    if (imp < minImportance) continue;
    out.push({
      id: f.id,
      kind: f.kind as HistoryItem["kind"],
      year,
      type: str(f.props["type"]),
      title: str(f.props["title"]) || "Event",
      text: str(f.props["text"]),
      importance: imp,
      position: featureAnchor(f),
    });
  }
  return out.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
}

export const IMPORTANCE_WORDS: Record<1 | 2 | 3, string> = {
  1: "Minor",
  2: "Notable",
  3: "Major",
};

// ---- The summary of a run -----------------------------------------------------------------------------------

export interface CivSummary {
  statesNow: number;
  statesEver: number;
  peoples: number;
  culturesNow: number;
  culturesEver: number;
  religionsNow: number;
  religionsEver: number;
  settlements: number;
  /** Cities and capitals together. */
  cities: number;
  hamlets: number;
  towns: number;
  /** Cities that are not capitals, and capitals. */
  citiesOnly: number;
  capitals: number;
  ruins: number;
  population: number;
  wars: number;
  events: number;
}

/** How many of everything the run made, for the controls' summary. Null when the stage has not run. */
export function civSummary(features: readonly Feature[]): CivSummary | null {
  const mine = features.filter((f) => f.stage === "civilisations");
  if (mine.length === 0) return null;
  const count = (kind: string, alive?: boolean): number =>
    mine.filter(
      (f) => f.kind === kind && (alive === undefined || (f.props["alive"] !== false) === alive),
    ).length;
  let population = 0;
  for (const f of mine) if (f.kind === "people") population += num(f.props["pop"]) ?? 0;
  const places = mine.filter((f) => f.kind === "settlement");
  const living = places.filter((f) => f.props["ruin"] !== true);
  return {
    statesNow: count("state", true),
    statesEver: count("state"),
    peoples: count("people"),
    culturesNow: count("culture", true),
    culturesEver: count("culture"),
    religionsNow: count("religion", true),
    religionsEver: count("religion"),
    settlements: living.length,
    cities: living.filter((f) => f.props["size"] === "city" || f.props["size"] === "capital")
      .length,
    hamlets: living.filter((f) => f.props["size"] === "hamlet").length,
    towns: living.filter((f) => f.props["size"] === "town").length,
    citiesOnly: living.filter((f) => f.props["size"] === "city").length,
    capitals: living.filter((f) => f.props["size"] === "capital").length,
    ruins: places.length - living.length,
    population,
    wars: mine.filter((f) => f.kind === "event" && f.props["type"] === "war").length,
    events: mine.filter((f) => isHistoryKind(f.kind)).length,
  };
}

/** "1.2 million", "690,000", "850": a count of people, rounded to two or three figures. */
export function peopleText(n: number): string {
  if (n >= 1e9) return `${Number((n / 1e9).toFixed(1))} billion`;
  if (n >= 1e6) return `${Number((n / 1e6).toFixed(n >= 1e7 ? 0 : 1))} million`;
  return roundSig(Math.round(n), 2).toLocaleString("en");
}

/** The summary as sentences for the controls. */
export function summaryLines(s: CivSummary): string[] {
  const n = (v: number, one: string, many: string) =>
    `${v.toLocaleString("en")} ${v === 1 ? one : many}`;
  const lines = [
    `${n(s.statesNow, "state", "states")} stand now (${s.statesEver} rose in all), among ${n(s.peoples, "people", "peoples")}.`,
    `${n(s.culturesNow, "culture", "cultures")} and ${n(s.religionsNow, "religion", "religions")} live on (${s.culturesEver} and ${s.religionsEver} in all).`,
    `${n(s.settlements, "settlement", "settlements")}: ${n(s.hamlets, "hamlet", "hamlets")}, ${n(s.towns, "town", "towns")}, ${n(s.citiesOnly, "city", "cities")} and ${n(s.capitals, "capital", "capitals")}${s.ruins > 0 ? `; ${n(s.ruins, "ruin", "ruins")}` : ""}.`,
    `About ${peopleText(s.population)} people in all.`,
    `${n(s.wars, "war", "wars")} among ${n(s.events, "event", "events")} in the history.`,
  ];
  return lines;
}

// ---- Facts about each kind of place ---------------------------------------------------------------------------

const SIZE_WORDS: Record<string, string> = {
  hamlet: "Hamlet",
  town: "Town",
  city: "City",
  capital: "Capital",
};
const STATE_TYPES: Record<string, string> = {
  tribe: "Tribe",
  "city-state": "City-state",
  kingdom: "Kingdom",
  empire: "Empire",
  theocracy: "Theocracy",
};
const STRUCTURE_WORDS: Record<string, string> = {
  animism: "Animism",
  ancestor: "Ancestor worship",
  pantheon: "A pantheon",
  monotheism: "One god",
};
const ROUTE_WORDS: Record<string, string> = {
  road: "Road",
  "sea-lane": "Sea lane",
  portal: "Gate",
};
const CLASS_WORDS: Record<string, string> = { main: "main", secondary: "secondary", path: "path" };

/** The name of the feature of a kind with this index, as the author has it now, or the stage's. */
function nameByIndex(
  rows: readonly Pick<FeatureRow, "kind" | "name" | "props">[],
  kind: string,
  index: number | null,
  fallback: string,
): string {
  if (index === null || index <= 0) return fallback;
  const row = rows.find((r) => r.kind === kind && r.props["index"] === index);
  return row?.name ?? fallback;
}

/** A short line of what a civilisation place is, for the list and the picked place's heading. */
export function civDescribe(kind: string, props: Record<string, unknown>): string | null {
  switch (kind) {
    case "settlement": {
      const size = SIZE_WORDS[str(props["size"])] ?? "Settlement";
      if (props["ruin"] === true) {
        const peak = num(props["peak"]);
        return `Ruin of a ${size.toLowerCase()}${peak ? `, once about ${peopleText(peak)} people` : ""}`;
      }
      const pop = num(props["pop"]);
      return pop !== null ? `${size}, about ${peopleText(pop)} people` : size;
    }
    case "state": {
      const type = STATE_TYPES[str(props["type"])] ?? "State";
      return props["alive"] === false
        ? `${type}, fallen`
        : `${type}, ${str(props["leaderTitle"]) || "ruled"}`;
    }
    case "people":
      return `${str(props["race"]) || "People"}, about ${peopleText(num(props["pop"]) ?? 0)} people`;
    case "culture":
      return `Culture${str(props["language"]) ? `, ${str(props["language"]).toLowerCase()} speech` : ""}`;
    case "religion":
      return `${STRUCTURE_WORDS[str(props["structure"])] ?? "Religion"}${str(props["deity"]) ? `, ${str(props["deity"])}` : ""}`;
    case "holy-site":
      return `Holy site${str(props["religionName"]) ? ` of ${str(props["religionName"])}` : ""}`;
    case "road":
    case "sea-lane":
    case "portal": {
      const km = num(props["km"]);
      return `${CLASS_WORDS[str(props["class"])] ?? ""} ${(ROUTE_WORDS[kind] ?? "Route").toLowerCase()}${km ? `, ${km.toLocaleString("en")} km` : ""}`
        .trim()
        .replace(/^./, (c) => c.toUpperCase());
    }
    default:
      return null;
  }
}

const span = (props: Record<string, unknown>, from: string, to: string): string[] => {
  const a = num(props[from]);
  const b = props[to] === null ? null : num(props[to]);
  const out: string[] = [];
  if (a !== null) out.push(`Founded: ${yearWords(a)}`);
  if (b !== null) out.push(`Ended: ${yearWords(b)}`);
  return out;
};

/**
 * The facts of a civilisation place as `[label, text]` pairs, with the places it refers to (its
 * state, culture, religion) named as the author has them now.
 */
export function civFactPairs(
  row: Pick<FeatureRow, "kind" | "props" | "name">,
  all: readonly Pick<FeatureRow, "kind" | "name" | "props">[],
): [string, string][] {
  const p = row.props;
  const out: [string, string][] = [];
  const add = (label: string, text: string | null | undefined) => {
    if (text) out.push([label, text]);
  };
  const ref = (kind: string, key: string, nameKey: string): string =>
    nameByIndex(all, kind, num(p[key]), str(p[nameKey]));
  switch (row.kind) {
    case "settlement": {
      const ruin = p["ruin"] === true;
      add(
        "Size",
        `${SIZE_WORDS[str(p["size"])] ?? "Settlement"}${p["port"] === true ? ", a port" : ""}`,
      );
      const pop = num(p["pop"]);
      const peak = num(p["peak"]);
      if (ruin) add("Population", peak ? `none (it once held ${peopleText(peak)})` : "none");
      else if (pop !== null)
        add(
          "Population",
          `${peopleText(pop)}${peak && peak > pop * 1.1 ? ` (it peaked at ${peopleText(peak)})` : ""}`,
        );
      const founded = num(p["founded"]);
      add("Founded", founded !== null ? yearWords(founded) : "");
      add("State", ref("state", "state", "stateName"));
      add("People", ref("people", "people", "peopleName"));
      add("Culture", ref("culture", "culture", "cultureName"));
      add("Religion", ref("religion", "religion", "religionName"));
      add("Trade goods", list(p["goods"]).join(", "));
      add("Sited for", str(p["reasons"]));
      break;
    }
    case "state": {
      add("Type", STATE_TYPES[str(p["type"])] ?? "State");
      for (const l of span(p, "founded", "fell")) {
        const [k, v] = l.split(": ") as [string, string];
        add(k === "Ended" ? "Fell" : k, v);
      }
      if (p["alive"] === false) add("How it ended", str(p["fellHow"]));
      else add("Now", "Still stands");
      add("Capital", nameByIndex(all, "settlement", num(p["capital"]), str(p["capitalName"])));
      const leader = str(p["leader"]);
      add(p["alive"] === false ? "Last ruler" : "Ruler", leader);
      const rulers = Array.isArray(p["rulers"]) ? p["rulers"].length : 0;
      if (rulers > 1) add("Rulers known", String(rulers));
      add("People", ref("people", "people", "peopleName"));
      add("Official religion", ref("religion", "religion", "religionName"));
      add("Overlord", ref("state", "suzerain", "suzerainName"));
      const n = num(p["settlements"]);
      if (n !== null) add("Settlements", String(n));
      break;
    }
    case "people": {
      add("Race", str(p["race"]));
      add("Culture", ref("culture", "culture", ""));
      const tech = num(p["tech"]);
      if (tech !== null)
        add("Technology", `${Math.round(tech * 100)}% of the way to the era's limit`);
      const pop = num(p["pop"]);
      if (pop !== null) add("Population", peopleText(pop));
      const n = num(p["settlements"]);
      if (n !== null) add("Settlements", String(n));
      break;
    }
    case "culture": {
      add("Of the people", ref("people", "people", "peopleName"));
      add("Grew from", ref("culture", "parent", "parentName"));
      add("Language", str(p["language"]));
      const traits = list(p["traits"]);
      if (traits.length) add("Ways", traits.join(", "));
      for (const l of span(p, "founded", "ended")) {
        const [k, v] = l.split(": ") as [string, string];
        add(k === "Ended" ? "Gave way" : k, v);
      }
      const n = num(p["settlements"]);
      if (n !== null) add("Settlements", String(n));
      break;
    }
    case "religion": {
      add("Belief", STRUCTURE_WORDS[str(p["structure"])] ?? "");
      const domains = list(p["domains"]);
      add("Chief god", `${str(p["deity"])}${domains.length ? `, of ${domains.join(", ")}` : ""}`);
      add("Grew from", ref("religion", "parent", "parentName"));
      add("Began at", nameByIndex(all, "settlement", num(p["origin"]), str(p["originName"])));
      add("Born of", str(p["anomaly"]));
      for (const l of span(p, "founded", "ended")) {
        const [k, v] = l.split(": ") as [string, string];
        add(k === "Ended" ? "Faded" : k, v);
      }
      const n = num(p["followers"]);
      if (n !== null) add("Settlements of the faith", String(n));
      break;
    }
    case "holy-site":
      add("Religion", ref("religion", "religion", "religionName"));
      add("Holds", list(p["domains"]).join(", "));
      break;
    case "road":
    case "sea-lane":
    case "portal": {
      add(
        "Kind",
        `${CLASS_WORDS[str(p["class"])] ?? ""} ${(ROUTE_WORDS[row.kind] ?? "route").toLowerCase()}`.trim(),
      );
      add("From", nameByIndex(all, "settlement", num(p["from"]), str(p["fromName"])));
      add("To", nameByIndex(all, "settlement", num(p["to"]), str(p["toName"])));
      const km = num(p["km"]);
      if (km !== null) add("Length", `about ${km.toLocaleString("en")} km`);
      add("Carries", list(p["goods"]).join(", "));
      break;
    }
  }
  return out;
}

/** The same facts as lines of text, for an entry and for the AI. */
export const civFactLines = (
  row: Pick<FeatureRow, "kind" | "props" | "name">,
  all: readonly Pick<FeatureRow, "kind" | "name" | "props">[],
): string[] => civFactPairs(row, all).map(([k, v]) => `${k}: ${v}`);

/**
 * Whether a feature is one the civilisations stage made (so its facts apply): a state, people,
 * culture, religion or settlement it numbered, or a route or holy site (which it does not number).
 * A settlement the author placed has no facts of the stage's.
 */
export const hasCivFacts = (kind: string, props: Record<string, unknown>): boolean =>
  isCivPlace(kind) &&
  (typeof props["index"] === "number" || isRouteKind(kind) || kind === "holy-site");

export const isCivRow = (row: Pick<FeatureRow, "kind" | "props">): boolean =>
  hasCivFacts(row.kind, row.props);

// ---- The growth line --------------------------------------------------------------------------------------------

/** The points of a settlement's growth: its people at each moment it existed. */
export function growthPoints(props: Record<string, unknown>): { year: number; pop: number }[] {
  const g = props["growth"];
  const y = props["growthYears"];
  if (!Array.isArray(g) || !Array.isArray(y)) return [];
  const out: { year: number; pop: number }[] = [];
  g.forEach((v, i) => {
    const year = y[i];
    if (typeof v === "number" && typeof year === "number") out.push({ year, pop: v });
  });
  return out;
}

export { KEYFRAMES };
