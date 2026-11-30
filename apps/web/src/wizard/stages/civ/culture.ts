/**
 * Cultures and religions: the culture tree (daughter cultures split off from mother cultures with
 * distance and barriers, small ones are absorbed), the three levels of the spec (race, culture,
 * people), religions that arise from the land (or from an anomaly), spread from a point along
 * the links between settlements, and split into sects.
 */
import { cellAt } from "../../core/grid.ts";
import { clamp } from "../../core/util.ts";
import {
  ALPINE,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  ROCK,
  SAND,
  SAVANNA,
  TAIGA,
  TUNDRA,
} from "../biomes.ts";
import { cultureWord, newShift, uniqueName } from "./names.ts";
import { type ReligionStructure, type SimReligion, type SimSettlement } from "./types.ts";
import { type Sim, aliveSettlements, emit, keyed, kmBetween, techOf } from "./world.ts";

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Sacred domains an environment suggests, most striking first. */
export function domainsAt(s: Sim, cell: number): string[] {
  const out: string[] = [];
  const g = s.g;
  let coast = false;
  let river = s.inp.river[cell]! > 0;
  for (let k = 0; k < 8; k++) {
    const j = g.nbr8[cell * 8 + k]!;
    if (j === cell) continue;
    if (s.t.sea[j]) coast = true;
    if (s.inp.river[j]! > 0) river = true;
  }
  const alt = s.inp.height[cell]! - s.inp.seaLevelM;
  const b = s.inp.biome[cell]!;
  if (alt > 900 || b === ALPINE) out.push("mountain");
  if (coast) out.push("sea");
  if (river) out.push("river");
  if (b === SAND || b === ROCK || b === SAVANNA) out.push("sun");
  if (b === FOREST || b === JUNGLE || b === TAIGA) out.push("forest");
  if (b === TUNDRA || b === ICE) out.push("winter");
  if (b === GRASSLAND) out.push("harvest");
  if (out.length === 0) out.push("sky");
  return out;
}

const LANDMARK_FOR: Record<string, string[]> = {
  sea: ["cape", "bay", "island", "strait", "river-mouth"],
  river: ["river-mouth", "river-source", "waterfall"],
  mountain: ["range", "glacier", "canyon"],
  sun: ["desert", "oasis", "badlands"],
  forest: ["forest"],
  winter: ["ice-cap", "glacier"],
  harvest: ["floodplain"],
  sky: ["wonder", "range"],
};

/** The landmark nearest to `cell` that suits the domains, within reach, or null. */
export function holyLandmark(
  s: Sim,
  cell: number,
  domains: readonly string[],
): { id: string; cell: number } | null {
  const marks = s.inp.landmarks;
  if (!marks || marks.length === 0) return null;
  const want = new Set(domains.flatMap((d) => LANDMARK_FOR[d] ?? []));
  let best: { id: string; cell: number } | null = null;
  let bestKm = 700;
  for (const m of marks) {
    if (!want.has(m.kind)) continue;
    const c = cellAt(s.g, m.position[0], m.position[1], m.position[2]);
    const km = kmBetween(s, cell, c);
    if (km < bestKm) {
      bestKm = km;
      best = { id: m.id, cell: c };
    }
  }
  return best;
}

function structureFor(s: Sim, tech: number, key: string): ReligionStructure {
  const r = keyed(s, "structure", key).next();
  if (tech < 0.15) return r < 0.7 ? "animism" : "ancestor";
  if (tech < 0.35) return r < 0.35 ? "animism" : r < 0.65 ? "ancestor" : "pantheon";
  return r < 0.45 ? "pantheon" : r < 0.85 ? "monotheism" : "ancestor";
}

export function religionName(
  structure: ReligionStructure,
  deity: string,
  domain: string,
  culture: string,
  attempt = 0,
): string {
  switch (structure) {
    case "animism":
      return attempt === 0 ? `The ${cap(domain)} Spirits` : `The ${deity} Spirit-Way`;
    case "ancestor":
      return attempt === 0 ? `The ${culture} Ancestor Rites` : `The ${deity} Ancestors`;
    case "pantheon":
      return attempt === 0 ? `The ${deity} Pantheon` : `The Many Gods of ${deity}`;
    default:
      return attempt === 0 ? `The Church of ${deity}` : `The ${deity} Faith`;
  }
}

/** Founds a religion at a settlement (or at an anomaly) and returns it. */
export function foundReligion(
  s: Sim,
  o: {
    origin: SimSettlement;
    parent?: number;
    structure?: ReligionStructure;
    anomaly?: string | null;
    holyCell?: number;
    domains?: string[];
    quiet?: boolean;
  },
): SimReligion {
  const origin = o.origin;
  const culture = s.cultures[origin.culture]!;
  const idx = s.religions.length;
  const tech = techOf(s, origin.people);
  const domains = o.domains ?? domainsAt(s, origin.cell);
  const structure = o.structure ?? structureFor(s, tech, origin.name);
  const domain = domains[keyed(s, "domain", origin.name).int(Math.min(2, domains.length))]!;
  // Named by the culture's own count of faiths, not the world's, so the names hold at any size.
  const nth = s.religions.filter((x) => s.settlements[x.origin]?.culture === origin.culture).length;
  const deity = uniqueName(s.taken, (a) =>
    cultureWord(s.inp.seed, `deity-${culture.name}-${nth}`, culture.flavour, culture.shifts, a),
  );
  const landmark = holyLandmark(s, o.holyCell ?? origin.cell, domains);
  const rel: SimReligion = {
    idx,
    name: uniqueName(s.taken, (a) => religionName(structure, deity, domain, culture.name, a)),
    parent: o.parent ?? -1,
    born: s.year,
    ended: null,
    structure,
    domains: domains.slice(0, 3),
    origin: origin.idx,
    holyCell: o.holyCell ?? landmark?.cell ?? origin.cell,
    holyLandmark: landmark?.id ?? null,
    deity,
    anomaly: o.anomaly ?? null,
    lastSplit: s.year,
  };
  s.religions.push(rel);
  if (!o.quiet) {
    emit(s, {
      year: s.year,
      type: o.parent !== undefined && o.parent >= 0 ? "schism" : "religion",
      // Titles that read right for a name that is plural ("The Forest Spirits") or singular.
      title:
        o.anomaly !== undefined && o.anomaly
          ? `${rel.name} founded after the ${o.anomaly}`
          : o.parent !== undefined && o.parent >= 0
            ? `Schism in ${s.religions[o.parent]!.name}: ${rel.name}`
            : `${rel.name} first worshipped near ${origin.name}`,
      text:
        o.anomaly !== undefined && o.anomaly
          ? `After the ${o.anomaly}, the ${culture.name} begin to worship ${rel.name}.`
          : o.parent !== undefined && o.parent >= 0
            ? `A sect of ${s.religions[o.parent]!.name} breaks away and follows ${rel.name}.`
            : `Worship of ${rel.name} begins among the ${culture.name} near ${origin.name}.`,
      cell: rel.holyCell,
      religions: o.parent !== undefined && o.parent >= 0 ? [idx, o.parent] : [idx],
      settlements: [origin.idx],
      cultures: [origin.culture],
      importance: o.parent !== undefined && o.parent >= 0 ? 1 : 2,
    });
  }
  return rel;
}

/** The religion a new settlement takes: its neighbours' of the same culture, or a first one. */
export function religionForNew(s: Sim, st: SimSettlement): number {
  let best = -1;
  let bestKm = Infinity;
  for (const o of s.settlements) {
    if (o.idx === st.idx || o.died !== null || o.religion < 0) continue;
    const km = kmBetween(s, o.cell, st.cell) * (o.people === st.people ? 1 : 2);
    if (km < bestKm) {
      bestKm = km;
      best = o.religion;
    }
  }
  if (best >= 0 && bestKm < 2500) return best;
  return foundReligion(s, { origin: st, quiet: false }).idx;
}

/** What a culture's way of life is, from where it began (with the odd surprise). */
export function culturalTraits(s: Sim, cell: number, culture: number | string): string[] {
  const doms = domainsAt(s, cell);
  const rng = s.rng.fork(`traits-${culture}`);
  const table: Record<string, string[][]> = {
    sea: [
      ["seafaring", "trade"],
      ["fishing", "shipwrights"],
    ],
    river: [["irrigation", "farming"], ["river trade"]],
    mountain: [
      ["highland clans", "mining"],
      ["stonework", "herding"],
    ],
    sun: [["nomadic herding", "water-keeping"], ["caravan trade"]],
    forest: [["hunters", "woodcraft"], ["forest villages"]],
    winter: [["hunting", "winter feasts"], ["whaling"]],
    harvest: [["farming", "horse-riding"], ["herding"]],
    sky: [["star-watching", "farming"]],
  };
  const dom = doms[0]!;
  const options = table[dom] ?? table["sky"]!;
  let traits = options[rng.int(options.length)]!;
  // Not every coastal people takes to the sea, nor every desert people to the sand.
  if (rng.next() < 0.22) {
    traits = dom === "sea" ? ["inland farming", "wary of the sea"] : ["settled", "market towns"];
  }
  return traits;
}

/** Splits cultures that have spread far apart, and folds small ones back into a neighbour. */
export function driftCultures(s: Sim): void {
  const alive = aliveSettlements(s);
  const tickYears = s.years / s.ticks;
  for (const c of s.cultures) {
    if (c.ended !== null) continue;
    const mine = alive.filter((x) => x.culture === c.idx);
    if (mine.length === 0) {
      c.ended = s.year;
      continue;
    }
    const core =
      mine.find((x) => x.idx === c.core) ??
      mine.reduce((a, b) => (b.pop > a.pop ? b : a), mine[0]!);
    c.core = core.idx;
    // Split: a place far from the core (or across the sea) drifts away.
    if (mine.length >= 3 && s.year - c.lastSplit >= 350) {
      const tech = techOf(s, c.people);
      const reachKm = Math.max(700 * (1 + 0.6 * (1 - tech)), 1.8 * s.apartKm);
      let far: SimSettlement | null = null;
      let farKm = 0;
      for (const x of mine) {
        const km = kmBetween(s, x.cell, core.cell);
        if (km > reachKm && km > farKm) {
          farKm = km;
          far = x;
        }
      }
      if (
        far &&
        keyed(s, "split", c.name).next() < 0.25 * (tickYears / 60) &&
        s.cultures.length < 120
      )
        splitCulture(s, c.idx, far, core, mine);
    }
  }
  // Absorption of small cultures living inside the same state as a bigger one.
  for (const c of s.cultures) {
    if (c.ended !== null) continue;
    const mine = alive.filter((x) => x.culture === c.idx);
    if (mine.length === 0 || mine.length > 2 || s.year - c.born < 200) continue;
    const st = mine[0]!.state;
    if (st < 0 || !mine.every((x) => x.state === st)) continue;
    const bigger = alive.filter((x) => x.state === st && x.culture !== c.idx);
    if (bigger.length < 3) continue;
    if (keyed(s, "absorb", c.name).next() > 0.08 * (tickYears / 60)) continue;
    const counts = new Map<number, number>();
    for (const b of bigger) counts.set(b.culture, (counts.get(b.culture) ?? 0) + 1);
    let into = -1;
    let n = 0;
    for (const [k, v] of counts) {
      if (v > n || (v === n && k < into)) {
        n = v;
        into = k;
      }
    }
    if (into < 0 || s.cultures[into]!.ended !== null) continue;
    for (const m of mine) m.culture = into;
    c.ended = s.year;
    emit(s, {
      year: s.year,
      type: "culture-merge",
      title: `The ${c.name} are absorbed`,
      text: `The ${c.name} merge into the ${s.cultures[into]!.name} under one rule.`,
      cell: mine[0]!.cell,
      cultures: [c.idx, into],
      states: [st],
      importance: 1,
    });
  }
}

function splitCulture(
  s: Sim,
  mother: number,
  far: SimSettlement,
  core: SimSettlement,
  mine: SimSettlement[],
): void {
  const m = s.cultures[mother]!;
  const idx = s.cultures.length;
  // Keyed by the mother's name and how many daughters she has had, not the culture's number.
  const key = `culture-${m.name}-${s.cultures.filter((x) => x.parent === mother).length}`;
  const shift = newShift(s.inp.seed, key, m.shifts);
  const shifts: [string, string][] = [...m.shifts, shift];
  const name = uniqueName(s.taken, (a) => cultureWord(s.inp.seed, key, m.flavour, shifts, a));
  // A daughter culture with its own people when it lies far from, or across the sea from, the mother.
  let people = far.people;
  const separate = kmBetween(s, far.cell, core.cell) > 1100;
  if (
    separate &&
    keyed(s, "daughter-people", key).next() < 0.7 &&
    s.peoples.length < 2 * s.inp.settings.peoples + 2
  ) {
    const pIdx = s.peoples.length;
    const base = s.peoples[far.people]!;
    s.peoples.push({
      idx: pIdx,
      name,
      flavour: m.flavour,
      home: far.cell,
      tech: base.tech,
      race: base.race,
      culture: idx,
      pop: 0,
    });
    people = pIdx;
  }
  s.cultures.push({
    idx,
    name,
    parent: mother,
    born: s.year,
    ended: null,
    people,
    flavour: m.flavour,
    shifts,
    core: far.idx,
    traits: culturalTraits(s, far.cell, name),
    lastSplit: s.year,
  });
  m.lastSplit = s.year;
  const dFar = (x: SimSettlement) => kmBetween(s, x.cell, far.cell);
  const dCore = (x: SimSettlement) => kmBetween(s, x.cell, core.cell);
  const members = mine.filter(
    (x) => x.idx === far.idx || (dFar(x) < 0.6 * dCore(x) && dFar(x) < 1200),
  );
  for (const x of members) {
    x.culture = idx;
    if (people !== x.people) x.people = people;
  }
  emit(s, {
    year: s.year,
    type: "culture-split",
    title: `The ${name} part from the ${m.name}`,
    text: `Far from ${core.name}, the people of ${far.name} grow apart: the ${name} culture splits from the ${m.name}, with a speech of its own.`,
    cell: far.cell,
    cultures: [idx, mother],
    settlements: [far.idx],
    peoples: [people],
    importance: 2,
  });
}

/** Lets religions move between settlements that are close, in the same state, or favoured by a state. */
export function spreadReligions(s: Sim): void {
  const alive = aliveSettlements(s);
  if (alive.length < 2) return;
  const tickYears = s.years / s.ticks;
  const trade = s.inp.settings.trade;
  const link = 1000;
  const next = new Map<number, number>();
  for (const a of alive) {
    const w = new Map<number, number>();
    for (const b of alive) {
      if (b.idx === a.idx || b.religion < 0) continue;
      const d = kmBetween(s, a.cell, b.cell);
      if (d > link) continue;
      let v = Math.sqrt(b.pop + 100) * Math.exp(-d / 420) * (0.6 + trade);
      if (a.state >= 0 && a.state === b.state) v *= 2.2;
      if (b.state >= 0 && s.states[b.state]!.religion === b.religion) v *= 1.5;
      if (a.state >= 0 && s.states[a.state]!.religion === b.religion) v *= 2;
      w.set(b.religion, (w.get(b.religion) ?? 0) + v);
    }
    const own = (w.get(a.religion) ?? 0) + Math.sqrt(a.pop + 100) * 0.9;
    let best = -1;
    let bestV = 0;
    for (const [r, v] of w) {
      if (r === a.religion) continue;
      if (v > bestV || (v === bestV && r < best)) {
        bestV = v;
        best = r;
      }
    }
    if (best >= 0) {
      const p = clamp((0.35 * bestV) / (bestV + own * 1.2), 0, 0.5) * (tickYears / 60);
      if (keyed(s, "relspread", a.name).next() < p) next.set(a.idx, best);
    }
  }
  for (const [idx, r] of next) s.settlements[idx]!.religion = r;
  // A faith nobody keeps is over.
  for (const r of s.religions) {
    if (r.ended !== null) continue;
    if (!alive.some((x) => x.religion === r.idx) && s.year - r.born > 40) {
      r.ended = s.year;
      emit(s, {
        year: s.year,
        type: "religion-fades",
        title: `End of ${r.name}`,
        text: `No one follows ${r.name} any more.`,
        religions: [r.idx],
        importance: 1,
      });
    }
  }
}

/** Now and then a new faith arises, and a big one splits in sects. */
export function newFaiths(s: Sim): void {
  const alive = aliveSettlements(s);
  if (alive.length === 0) return;
  const tickYears = s.years / s.ticks;
  // New faith in a big place.
  const tech = Math.max(...alive.map((x) => techOf(s, x.people)));
  const fr = keyed(s, "newfaith");
  if (tech >= 0.2 && fr.next() < 0.04 * (tickYears / 60) * (0.5 + tech)) {
    const weights = alive.map((x) => Math.sqrt(x.pop + 50));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = fr.next() * total;
    let pick = alive[0]!;
    for (let k = 0; k < alive.length; k++) {
      r -= weights[k]!;
      if (r <= 0) {
        pick = alive[k]!;
        break;
      }
    }
    const rel = foundReligion(s, { origin: pick });
    pick.religion = rel.idx;
  }
  // Sects: a religion kept in four places or more, an age old, splits far from its holy place.
  for (const r of [...s.religions]) {
    if (r.ended !== null || s.year - r.lastSplit < 300) continue;
    const mine = alive.filter((x) => x.religion === r.idx);
    if (mine.length < 4 || keyed(s, "sect", r.name).next() > 0.06 * (tickYears / 60)) continue;
    let far = mine[0]!;
    let farKm = 0;
    for (const x of mine) {
      const km = kmBetween(s, x.cell, r.holyCell);
      if (km > farKm) {
        farKm = km;
        far = x;
      }
    }
    if (farKm < 600) continue;
    const child = foundReligion(s, { origin: far, parent: r.idx, structure: r.structure });
    r.lastSplit = s.year;
    for (const x of mine) {
      if (kmBetween(s, x.cell, far.cell) < 0.45 * kmBetween(s, x.cell, r.holyCell) + 250)
        x.religion = child.idx;
    }
    far.religion = child.idx;
  }
}

/** Religions of the author's meteor impacts and the like: a cult grows round a place that fell from the sky. */
export function anomalyFaiths(s: Sim): void {
  const events = s.inp.worldEvents ?? [];
  const alive = aliveSettlements(s);
  events.forEach((ev, k) => {
    if (ev.kind !== "meteor-impact" || s.anomalyDone.has(k) || !ev.position) return;
    if (ev.time > s.year) return;
    const cell = cellAt(s.g, ev.position[0], ev.position[1], ev.position[2]);
    let near: SimSettlement | null = null;
    let nearKm = 1800;
    for (const x of alive) {
      const km = kmBetween(s, x.cell, cell);
      if (km < nearKm) {
        nearKm = km;
        near = x;
      }
    }
    if (!near) return;
    s.anomalyDone.add(k);
    const rel = foundReligion(s, {
      origin: near,
      anomaly: "meteor impact",
      holyCell: cell,
      domains: ["sky"],
      structure: "pantheon",
    });
    near.religion = rel.idx;
  });
}
