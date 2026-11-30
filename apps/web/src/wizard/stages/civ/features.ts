/**
 * Turns the simulation's result into features with stable ids and names, and rasters with the
 * layer ids the screen reads. Cross references between features use the raster index (the number
 * painted in the maps), because the pipeline may swap a feature's id for an older one on a re-run;
 * the index is of this run and always right. The author's own settlements are never emitted (they
 * are inputs and draw themselves), but they do take part in the simulation.
 */
import { featureId } from "../../core/edits.ts";
import { type Grid } from "../../core/grid.ts";
import { type Vec3, hashText } from "../../core/util.ts";
import { type Feature, type StageOutputs } from "../../core/worldState.ts";
import { FLAVOUR_LABELS } from "../../features/names.ts";
import { outlineOfCells, outlines } from "./outline.ts";
import { flavourOf } from "./names.ts";
import { stateLabel } from "./polity.ts";
import {
  CITY_POP,
  CITY_SHARE,
  type CivResult,
  KEYFRAMES,
  type SettlementSize,
  TOWN_POP,
  TOWN_SHARE,
  keyframeYears,
} from "./types.ts";

const vec = (g: Grid, cell: number): Vec3 => [g.x[cell]!, g.y[cell]!, g.z[cell]!];

/** The kinds of feature this stage makes. */
export const CIV_KINDS = {
  settlement: { singular: "Settlement", plural: "Settlements" },
  state: { singular: "State", plural: "States" },
  people: { singular: "People", plural: "Peoples" },
  culture: { singular: "Culture", plural: "Cultures" },
  religion: { singular: "Religion", plural: "Religions" },
  "holy-site": { singular: "Holy site", plural: "Holy sites" },
  road: { singular: "Road", plural: "Roads" },
  "sea-lane": { singular: "Sea lane", plural: "Sea lanes" },
  portal: { singular: "Gate", plural: "Gates" },
  event: { singular: "Event", plural: "Events" },
  battle: { singular: "Battle", plural: "Battles" },
  campaign: { singular: "Voyage or march", plural: "Voyages and marches" },
} as const;

/**
 * A place's size: a capital, or by its people against the biggest place of the world (see
 * `CITY_SHARE` and `TOWN_SHARE`), and never under the plain minimums.
 */
export const sizeOfSettlement = (pop: number, capital: boolean, biggest = 0): SettlementSize =>
  capital
    ? "capital"
    : pop >= Math.max(CITY_POP, CITY_SHARE * biggest)
      ? "city"
      : pop >= Math.max(TOWN_POP, TOWN_SHARE * biggest)
        ? "town"
        : "hamlet";

/** Every raster the stage makes, by layer id. */
export function rastersOf(r: CivResult): Record<string, Float32Array | Uint8Array> {
  const out: Record<string, Float32Array | Uint8Array> = {
    "civilisations.population": r.population,
    "civilisations.capacity": r.capacity,
    "civilisations.state": r.state,
    "civilisations.culture": r.culture,
    "civilisations.religion": r.religion,
    "civilisations.people": r.people,
    "civilisations.road": r.road,
  };
  r.keyframes.forEach((k, i) => {
    const v = `kf${i + 1}`;
    out[`civilisations.state.${v}`] = k.state;
    out[`civilisations.culture.${v}`] = k.culture;
    out[`civilisations.religion.${v}`] = k.religion;
    out[`civilisations.population.${v}`] = k.population;
  });
  return out;
}

function subsample(cells: number[], max: number): number[] {
  if (cells.length <= max) return cells;
  const stride = Math.ceil(cells.length / max);
  const out = cells.filter((_, i) => i % stride === 0);
  if (out[out.length - 1] !== cells[cells.length - 1]) out.push(cells[cells.length - 1]!);
  return out;
}

/** The features of a result. */
export function featuresOf(r: CivResult, g: Grid, seed: number): Feature[] {
  const out: Feature[] = [];
  const used = new Set<string>();
  const unique = (id: string): string => {
    let x = id;
    for (let k = 2; used.has(x); k++) x = `${id}-${k}`;
    used.add(x);
    return x;
  };
  const idOf = (kind: string, cell: number): string => unique(featureId(seed, kind, vec(g, cell)));
  const keyYears = keyframeYears(r.years);
  const stateRings = outlines(g, r.state);
  const cultureRings = outlines(g, r.culture);
  const religionRings = outlines(g, r.religion);
  const peopleRings = outlines(g, r.people);

  // Settlements. The author's own are inputs; the lock's snapshot is replaced afterwards, under its id.
  const capitals = new Set(r.states.filter((s) => s.fell === null).map((s) => s.capital));
  const biggest = Math.max(0, ...r.settlements.filter((x) => x.died === null).map((x) => x.pop));
  const cellCount = (arr: Uint8Array, v: number): number => {
    let n = 0;
    for (let i = 0; i < arr.length; i++) if (arr[i] === v) n++;
    return n;
  };
  for (const st of r.settlements) {
    if (st.forcedSource === "user" || st.forcedSource === "edit") continue;
    const id =
      st.forcedId !== null && st.forcedSource === "lock"
        ? unique(st.forcedId)
        : idOf("settlement", st.cell);
    const state = st.state >= 0 ? r.states[st.state] : undefined;
    out.push({
      id,
      kind: "settlement",
      stage: "civilisations",
      geom: "point",
      position: vec(g, st.cell),
      span: [Math.round(st.born), st.died === null ? null : Math.round(st.died)],
      props: {
        name: st.name,
        index: st.idx + 1,
        size: sizeOfSettlement(st.pop, capitals.has(st.idx), biggest),
        pop: Math.round(st.pop),
        peak: Math.round(st.peak),
        score: Math.round(st.score * 100) / 100,
        reasons: st.reasons,
        rank: st.rank,
        founded: Math.round(st.born),
        capital: capitals.has(st.idx),
        port: st.port,
        ruin: st.died !== null,
        race: r.peoples[st.people]?.race ?? "human",
        people: st.people + 1,
        peopleName: r.peoples[st.people]?.name ?? "",
        culture: st.culture + 1,
        cultureName: r.cultures[st.culture]?.name ?? "",
        religion: st.religion + 1,
        religionName: st.religion >= 0 ? (r.religions[st.religion]?.name ?? "") : "",
        state: st.state + 1,
        stateName: state ? stateLabel(state) : "",
        goods: st.goods,
        growth: st.growth,
        growthYears: [...keyYears, 0],
      },
    });
  }

  // States.
  for (const st of r.states) {
    const cap = r.settlements[st.capital]!;
    const rings =
      st.fell === null
        ? (stateRings.get(st.idx + 1) ?? [])
        : st.lastCells
          ? outlineOfCells(g, st.lastCells)
          : [];
    const ring = rings.length ? rings : outlineOfCells(g, [cap.cell]);
    const cells = st.fell === null ? cellCount(r.state, st.idx + 1) : (st.lastCells?.length ?? 0);
    const ruler = st.rulers[st.rulers.length - 1];
    out.push({
      id: idOf("state", cap.cell),
      kind: "state",
      stage: "civilisations",
      geom: "polygon",
      rings: ring,
      span: [Math.round(st.born), st.fell === null ? null : Math.round(st.fell)],
      props: {
        name: stateLabel(st),
        index: st.idx + 1,
        type: st.type,
        founded: Math.round(st.born),
        fell: st.fell === null ? null : Math.round(st.fell),
        fellHow: st.fellHow ?? "",
        alive: st.fell === null,
        capital: cap.idx + 1,
        capitalName: cap.name,
        people: st.people + 1,
        peopleName: r.peoples[st.people]?.name ?? "",
        religion: st.religion + 1,
        religionName: st.religion >= 0 ? (r.religions[st.religion]?.name ?? "") : "",
        suzerain: st.suzerain + 1,
        suzerainName: st.suzerain >= 0 ? stateLabel(r.states[st.suzerain]!) : "",
        parent: st.parent + 1,
        leader: ruler ? ruler.name : "",
        leaderTitle: st.leaderTitle,
        rulers: st.rulers,
        cells,
        settlements: r.settlements.filter((x) => x.died === null && x.state === st.idx).length,
        peakCells: st.peakCells,
      },
    });
  }

  // Peoples.
  for (const p of r.peoples) {
    const rings = peopleRings.get(p.idx + 1) ?? outlineOfCells(g, [p.home]);
    out.push({
      id: idOf("people", p.home),
      kind: "people",
      stage: "civilisations",
      geom: "polygon",
      rings: rings.length ? rings : outlineOfCells(g, [p.home]),
      props: {
        name: p.name,
        index: p.idx + 1,
        race: p.race,
        culture: p.culture + 1,
        tech: Math.round(p.tech * 100) / 100,
        pop: Math.round(p.pop),
        settlements: r.settlements.filter((x) => x.died === null && x.people === p.idx).length,
      },
    });
  }

  // Cultures: a tree, mother to daughter.
  for (const c of r.cultures) {
    const core = r.settlements[c.core] ?? r.settlements[0];
    const home = core ? core.cell : (r.peoples[c.people]?.home ?? 0);
    const rings = cultureRings.get(c.idx + 1) ?? [];
    out.push({
      id: idOf("culture", home),
      kind: "culture",
      stage: "civilisations",
      geom: "polygon",
      rings: rings.length ? rings : outlineOfCells(g, [home]),
      span: [Math.round(c.born), c.ended === null ? null : Math.round(c.ended)],
      props: {
        name: c.name,
        index: c.idx + 1,
        parent: c.parent + 1,
        parentName: c.parent >= 0 ? (r.cultures[c.parent]?.name ?? "") : "",
        people: c.people + 1,
        peopleName: r.peoples[c.people]?.name ?? "",
        race: r.peoples[c.people]?.race ?? "human",
        traits: c.traits,
        language: FLAVOUR_LABELS[flavourOf(c.flavour)],
        soundChanges: c.shifts.map(([a, b]) => `${a} > ${b}`),
        founded: Math.round(c.born),
        ended: c.ended === null ? null : Math.round(c.ended),
        alive: c.ended === null,
        settlements: r.settlements.filter((x) => x.died === null && x.culture === c.idx).length,
      },
    });
  }

  // Religions and their holy places.
  for (const rel of r.religions) {
    const rings = religionRings.get(rel.idx + 1) ?? [];
    const origin = r.settlements[rel.origin];
    out.push({
      id: idOf("religion", rel.holyCell),
      kind: "religion",
      stage: "civilisations",
      geom: "polygon",
      rings: rings.length ? rings : outlineOfCells(g, [rel.holyCell]),
      span: [Math.round(rel.born), rel.ended === null ? null : Math.round(rel.ended)],
      props: {
        name: rel.name,
        index: rel.idx + 1,
        parent: rel.parent + 1,
        parentName: rel.parent >= 0 ? (r.religions[rel.parent]?.name ?? "") : "",
        structure: rel.structure,
        deity: rel.deity,
        domains: rel.domains,
        anomaly: rel.anomaly ?? "",
        origin: origin ? origin.idx + 1 : 0,
        originName: origin?.name ?? "",
        founded: Math.round(rel.born),
        ended: rel.ended === null ? null : Math.round(rel.ended),
        alive: rel.ended === null,
        followers: r.settlements.filter((x) => x.died === null && x.religion === rel.idx).length,
      },
    });
    out.push({
      id: idOf("holy-site", rel.holyCell),
      kind: "holy-site",
      stage: "civilisations",
      geom: "point",
      position: vec(g, rel.holyCell),
      span: [Math.round(rel.born), rel.ended === null ? null : Math.round(rel.ended)],
      props: {
        name: `Holy place of ${rel.deity}`,
        religion: rel.idx + 1,
        religionName: rel.name,
        landmark: rel.holyLandmark ?? "",
        domains: rel.domains,
      },
    });
  }

  // Routes.
  for (const rt of r.routes) {
    const a = r.settlements[rt.a]!;
    const b = r.settlements[rt.b]!;
    const mid = rt.path[Math.floor(rt.path.length / 2)] ?? a.cell;
    out.push({
      id: idOf(rt.kind, mid),
      kind: rt.kind,
      stage: "civilisations",
      geom: "path",
      points: subsample(rt.path, 60).map((c) => vec(g, c)),
      span: [rt.from, rt.to],
      props: {
        name: rt.name,
        class: rt.cls === 3 ? "main" : rt.cls === 2 ? "secondary" : "path",
        from: a.idx + 1,
        to: b.idx + 1,
        fromName: a.name,
        toName: b.name,
        fromId: a.forcedId ?? "",
        toId: b.forcedId ?? "",
        goods: rt.goods,
        traffic: Math.round(rt.traffic),
        km: Math.round(rt.km),
      },
    });
  }

  // The history: events as points, battles as points, voyages and marches as paths.
  for (const e of r.events) {
    const cell =
      e.cell ??
      (e.settlements[0] !== undefined ? r.settlements[e.settlements[0]]?.cell : undefined) ??
      (e.states[0] !== undefined
        ? r.settlements[r.states[e.states[0]]?.capital ?? 0]?.cell
        : undefined) ??
      0;
    const kind = e.kind;
    const pos = vec(g, cell);
    const id = unique(
      `${kind}-${hashText(`${seed}|${kind}|${e.type}|${e.year}|${Math.round(pos[0] * 200)},${Math.round(pos[1] * 200)},${Math.round(pos[2] * 200)}`).slice(0, 8)}`,
    );
    const props = {
      year: e.year,
      type: e.type,
      title: e.title,
      text: e.text,
      importance: e.importance,
      pinned: e.pinned,
      source: e.source,
      states: e.states.map((x) => x + 1),
      settlements: e.settlements.map((x) => x + 1),
      cultures: e.cultures.map((x) => x + 1),
      religions: e.religions.map((x) => x + 1),
      peoples: e.peoples.map((x) => x + 1),
    };
    if (kind === "campaign" && e.path && e.path.length >= 2) {
      out.push({
        id,
        kind,
        stage: "civilisations",
        geom: "path",
        points: subsample(e.path, 40).map((c) => vec(g, c)),
        span: [e.year, e.year],
        props,
      });
    } else {
      out.push({
        id,
        kind: kind === "campaign" ? "event" : kind,
        stage: "civilisations",
        geom: "point",
        position: pos,
        span: [e.year, e.year],
        props,
      });
    }
  }
  return out;
}

/** The whole outputs of a result. */
export function outputsOf(r: CivResult, g: Grid, seed: number): StageOutputs {
  return { rasters: rastersOf(r), features: featuresOf(r, g, seed) };
}

export { KEYFRAMES };
