/**
 * Settlements: founded where people have spread and the land is good, spaced out, and growing
 * from hamlet to town to city with the people around them (their catchment), with trade and with
 * rank-size concentration. Settlements are points; the population map is what holds the rest.
 */
import { clamp } from "../../core/util.ts";
import { spreadFrom } from "./spatial.ts";
import { cultureWord, uniqueName } from "./names.ts";
import { CITY_POP, type ForcedSite, type SimSettlement, TOWN_POP } from "./types.ts";
import { cellCapacity, populate } from "./demography.ts";
import { religionForNew } from "./culture.ts";
import { type Sim, aliveSettlements, emit, kmBetween, techOf } from "./world.ts";

const MIN_SCORE = 0.12;

/** How much of the people round a place live in it: more as technology grows. */
export function urbanShare(tech: number): number {
  const t = clamp(tech / 0.8, 0, 1);
  return 0.01 + 0.075 * t * t * (3 - 2 * t);
}

function nearestPopulated(s: Sim, cell: number): number {
  let best = -1;
  let bestKm = Infinity;
  for (const i of s.popList) {
    if (s.pop[i]! <= 0) continue;
    const km = kmBetween(s, i, cell);
    if (km < bestKm) {
      bestKm = km;
      best = i;
    }
  }
  return best;
}

/** Adds a settlement at a cell, inheriting people, culture and state from the land it stands on. */
export function addSettlement(
  s: Sim,
  cell: number,
  forced: ForcedSite | null = null,
): SimSettlement {
  const g = s.g;
  if (s.pop[cell]! <= 0 || s.cp[cell] === 0) {
    // The author put it where no one lives yet: its people come from the nearest who do.
    const donor = nearestPopulated(s, cell);
    const people = donor >= 0 ? s.cp[donor]! - 1 : 0;
    const culture = donor >= 0 ? s.cc[donor]! - 1 : (s.peoples[0]?.culture ?? 0);
    populate(
      s,
      cell,
      people,
      culture,
      Math.max(60, Math.min(300, 0.4 * cellCapacity(s, cell, 0.1))),
    );
    s.cp[cell] = people + 1;
    s.cc[cell] = culture + 1;
  }
  const people = s.cp[cell]! - 1;
  const culture = s.cc[cell]! - 1;
  const cu = s.cultures[culture]!;
  const idx = s.settlements.length;
  let port = false;
  for (let k = 0; k < 8; k++) {
    const j = g.nbr8[cell * 8 + k]!;
    if (j !== cell && s.t.sea[j]) port = true;
  }
  const st: SimSettlement = {
    idx,
    cell,
    born: s.year,
    died: null,
    people,
    culture,
    religion: -1,
    state: s.stateOf[cell]! > 0 ? s.stateOf[cell]! - 1 : -1,
    pop: Math.max(40, 0.1 * (s.pop[cell] ?? 0)),
    peak: 0,
    port: port && techOf(s, people) >= 0.15,
    score: s.inp.score[cell]!,
    reasons: (s.inp.reasons[cell] ?? []).join(", "),
    name: uniqueName(s.taken, (a) =>
      cultureWord(s.inp.seed, `settlement-${idx}`, cu.flavour, cu.shifts, a),
    ),
    forcedId: forced?.id ?? null,
    forcedSource: forced?.source ?? null,
    goods: [],
    growth: [],
    rank: 0,
    townAt: null,
    cityAt: null,
  };
  s.settlements.push(st);
  if (cu.core < 0) cu.core = idx;
  // Nothing within `apart` of it may be founded.
  const cx = g.x[cell]!;
  const cy = g.y[cell]!;
  const cz = g.z[cell]!;
  for (let i = 0; i < g.count; i++) {
    const d = cx * g.x[i]! + cy * g.y[i]! + cz * g.z[i]!;
    if (d > s.nearDot[i]!) s.nearDot[i] = d;
  }
  st.religion = religionForNew(s, st);
  const first = s.settlements.filter((x) => x.people === people).length === 1;
  emit(s, {
    year: s.year,
    type: "founding",
    title: first ? `${st.name} founded by the ${s.peoples[people]!.name}` : `${st.name} founded`,
    text: `${st.name} is founded${st.reasons ? ` (${st.reasons})` : ""}.`,
    cell,
    settlements: [idx],
    cultures: [culture],
    peoples: [people],
    importance: first ? 2 : 1,
  });
  return st;
}

/** Founds new settlements where people have spread and the ground suits, and the author's own. */
export function foundSettlements(s: Sim): void {
  const apartCos = Math.cos(s.apartKm / s.inp.radiusKm);
  // The author's settlements come first: when their ground is reached, or by the middle of history.
  const stillPending: ForcedSite[] = [];
  for (const f of s.pendingForced) {
    if (s.pop[f.cell]! > 1 || s.tickIndex >= Math.floor(s.ticks * 0.45)) {
      addSettlement(s, f.cell, f);
    } else stillPending.push(f);
  }
  s.pendingForced = stillPending;

  let budget = 3;
  // The setting is how many places stand at once: a ruin gives its place back (with a ceiling on
  // all the places ever founded, so a violent history cannot found without end).
  const ceiling = 3 * s.settlementCap + 12;
  while (
    budget > 0 &&
    s.settlements.length < ceiling &&
    aliveSettlements(s).length < s.settlementCap
  ) {
    let best = -1;
    let bestV = 0;
    for (const i of s.popList) {
      const p = s.pop[i]!;
      if (p < 150 || !s.t.land[i]) continue;
      if (s.nearDot[i]! >= apartCos) continue;
      const sc = s.inp.score[i]!;
      if (sc < MIN_SCORE) continue;
      if (s.K[i]! <= 0) continue;
      const v = sc * Math.sqrt(p);
      if (v > bestV || (v === bestV && i < best)) {
        bestV = v;
        best = i;
      }
    }
    if (best < 0) break;
    addSettlement(s, best);
    budget--;
  }
}

/** Marks a settlement as destroyed. */
export function destroySettlement(s: Sim, st: SimSettlement): void {
  st.died = s.year;
  st.pop = 0;
  s.pop[st.cell] = s.pop[st.cell]! * 0.4;
}

/**
 * Each settlement's catchment (the people nearest it by travel cost), its urban population from
 * that catchment, trade and rank-size, and its place as hamlet, town or city.
 */
export function updateSettlements(s: Sim): void {
  const alive = aliveSettlements(s);
  const g = s.g;
  s.catchOf.fill(-1);
  if (alive.length === 0) return;
  // A place draws on the people within its market reach (key <= 1); beyond, up to key 4, only labels.
  const sources = alive.map((x) => ({
    cell: x.cell,
    reach: (120 + 330 * techOf(s, x.people)) * (0.8 + 0.5 * Math.min(1, x.pop / 20000)),
    label: x.idx,
  }));
  const field = spreadFrom(g, s.t.edge, sources, s.scratch, 4);
  const catchPop = new Float64Array(s.settlements.length);
  for (const i of s.popList) {
    const lab = field.label[i]!;
    if (lab < 0 || s.pop[i]! <= 0) continue;
    s.catchOf[i] = lab;
    if (field.key[i]! <= 1) catchPop[lab]! += s.pop[i]!;
    // The cell speaks the culture of the place it belongs to.
    if (field.key[i]! <= 2) {
      s.cc[i] = s.settlements[lab]!.culture + 1;
      s.cp[i] = s.settlements[lab]!.people + 1;
    }
  }
  // Market access: how much trade a place can reach.
  const trade = s.inp.settings.trade;
  const total = alive.reduce((a, x) => a + x.pop, 0) + 1;
  const hub = new Map<number, number>();
  for (const a of alive) {
    let m = 0;
    const reach = 500 + 900 * techOf(s, a.people);
    for (const b of alive) {
      if (a === b) continue;
      const d = kmBetween(s, a.cell, b.cell);
      const waterBoost = a.port && b.port ? 1.8 : 1;
      m += b.pop * Math.exp((-d / reach) * (1 / waterBoost));
    }
    hub.set(a.idx, clamp((m / total) * 3, 0, 1));
  }
  // Targets.
  const raw = new Map<number, number>();
  let rawTotal = 0;
  for (const a of alive) {
    const tech = techOf(s, a.people);
    const capital = a.state >= 0 && s.states[a.state]!.capital === a.idx;
    const agg =
      1 +
      trade * (0.35 * (a.port ? 1 : 0) + 0.45 * (hub.get(a.idx) ?? 0)) +
      (capital ? 0.25 : 0) +
      0.15 * s.inp.settings.magic;
    const v = Math.max(40, urbanShare(tech) * catchPop[a.idx]! * agg);
    raw.set(a.idx, v);
    rawTotal += v;
  }
  // Rank-size: a few big places and many small, with the total kept.
  let sharp = 0;
  for (const a of alive) sharp += Math.pow(raw.get(a.idx)!, 1.15);
  let biggest = 0;
  for (const a of alive) biggest = Math.max(biggest, a.pop);
  for (const a of alive) {
    const target = Math.pow(raw.get(a.idx)!, 1.15) * (rawTotal / Math.max(1, sharp));
    a.pop = a.pop + 0.5 * (Math.max(40, target) - a.pop);
    if (a.pop > a.peak) a.peak = a.pop;
    if (a.townAt === null && a.pop >= Math.max(TOWN_POP, 0.025 * biggest)) a.townAt = s.year;
    if (a.cityAt === null && a.pop >= Math.max(CITY_POP, 0.12 * biggest)) {
      a.cityAt = s.year;
      emit(s, {
        year: s.year,
        type: "city",
        title: `${a.name} becomes a city`,
        text: `${a.name} grows to ${Math.round(a.pop / 1000) * 1000 || Math.round(a.pop)} people and is now a city.`,
        cell: a.cell,
        settlements: [a.idx],
        importance: 1,
      });
    }
    if (!a.port && techOf(s, a.people) >= 0.15) {
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[a.cell * 8 + k]!;
        if (j !== a.cell && s.t.sea[j]) a.port = true;
      }
    }
  }
}
