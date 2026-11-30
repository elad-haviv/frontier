/**
 * The civilisations simulation, one run forward in time from the first settlement to the present:
 * population grows and spreads on the grid; settlements are founded and grow; peoples found
 * states and fight over land; cultures split and religions spread; trade routes join the places
 * that exist. Then routes and goods are laid over the world that history made, and the rasters,
 * the keyframes and the event list are collected.
 *
 * Pure and deterministic: the same input gives the same `CivResult`.
 */
import { makeRng } from "../../core/util.ts";
import {
  colonise,
  compactPopList,
  disasters,
  seedPeoples,
  stepDemography,
  totalPopulation,
} from "./demography.ts";
import { driftCultures, newFaiths, spreadReligions, anomalyFaiths } from "./culture.ts";
import { diplomacy, foundStates, manualEvents, territory } from "./polity.ts";
import { buildRoutes } from "./routes.ts";
import { foundSettlements, updateSettlements } from "./settle.ts";
import { capacityDensity } from "./terrain.ts";
import { cultureWord, leaderTitle } from "./names.ts";
import {
  type CivInput,
  type CivResult,
  KEYFRAMES,
  type Keyframe,
  type SimState,
  keyframeYears,
} from "./types.ts";
import { type Sim, makeSim } from "./world.ts";

export interface SimHooks {
  progress?: (fraction: number, label?: string) => void;
  check?: () => void;
}

/** The culture, religion and people of every lived-in cell, from the settlement it belongs to. */
function ownershipRasters(s: Sim): {
  culture: Uint8Array;
  religion: Uint8Array;
  people: Uint8Array;
} {
  const n = s.g.count;
  const culture = new Uint8Array(n);
  const religion = new Uint8Array(n);
  const people = new Uint8Array(n);
  for (const i of s.popList) {
    if (s.pop[i]! / s.t.areaKm2[i]! < 0.02) continue;
    const lab = s.catchOf[i]!;
    if (lab >= 0) {
      const st = s.settlements[lab]!;
      culture[i] = Math.min(255, st.culture + 1);
      religion[i] = st.religion >= 0 ? Math.min(255, st.religion + 1) : 0;
      people[i] = Math.min(255, st.people + 1);
    } else {
      culture[i] = s.cc[i]!;
      people[i] = s.cp[i]!;
      const sIdx = s.stateOf[i]! - 1;
      if (sIdx >= 0 && s.states[sIdx]!.religion >= 0) religion[i] = s.states[sIdx]!.religion + 1;
    }
  }
  return { culture, religion, people };
}

function density(s: Sim): Float32Array {
  const out = new Float32Array(s.g.count);
  for (const i of s.popList) out[i] = s.pop[i]! / s.t.areaKm2[i]!;
  return out;
}

function snapshot(s: Sim, year: number): Keyframe {
  const o = ownershipRasters(s);
  return {
    year,
    state: Uint8Array.from(s.stateOf),
    culture: o.culture,
    religion: o.religion,
    population: density(s),
  };
}

/** Tech spreads between peoples that touch. */
function contactTech(s: Sim): void {
  const g = s.g;
  const pairs = new Set<number>();
  for (const i of s.popList) {
    const a = s.cp[i]!;
    if (a === 0 || s.pop[i]! <= 0) continue;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      const b = s.cp[j]!;
      if (j !== i && b !== 0 && b !== a && s.pop[j]! > 0)
        pairs.add(Math.min(a, b) * 256 + Math.max(a, b));
    }
  }
  const tickYears = s.years / s.ticks;
  const rate = Math.min(0.5, (tickYears / 150) * (0.4 + s.inp.settings.trade));
  for (const key of pairs) {
    const a = s.peoples[(key >> 8) - 1];
    const b = s.peoples[(key & 255) - 1];
    if (!a || !b) continue;
    const hi = Math.max(a.tech, b.tech);
    a.tech += rate * 0.5 * (hi - a.tech);
    b.tech += rate * 0.5 * (hi - b.tech);
  }
}

function makeRulers(s: Sim, st: SimState): void {
  const rng = makeRng(s.inp.seed, "rulers", st.name);
  const cu = s.cultures[st.cultureOfCapital]!;
  const end = st.fell ?? 0;
  let t = st.born;
  let dynasty = cultureWord(s.inp.seed, `dynasty-${st.name}-0`, cu.flavour, cu.shifts);
  let d = 0;
  const all: SimState["rulers"] = [];
  let guard = 0;
  while ((t < end || all.length === 0) && guard++ < 200) {
    if (all.length > 0 && rng.next() < 0.18) {
      d++;
      dynasty = cultureWord(s.inp.seed, `dynasty-${st.name}-${d}`, cu.flavour, cu.shifts);
    }
    const female = rng.next() < 0.3;
    const title = leaderTitle(st.type, female);
    const given = cultureWord(s.inp.seed, `ruler-${st.name}-${all.length}`, cu.flavour, cu.shifts);
    all.push({
      name: `${title[0]!.toUpperCase()}${title.slice(1)} ${given}`,
      from: Math.round(t),
      dynasty,
    });
    t += 14 + rng.int(30);
  }
  st.rulers = all.slice(-14);
}

/** Runs the whole simulation. */
export function simulate(inp: CivInput, hooks: SimHooks = {}): CivResult {
  const g = inp.grid;
  const s = makeSim(inp, g);
  const progress = hooks.progress ?? (() => undefined);
  const check = hooks.check ?? (() => undefined);
  progress(0, "Settling the first peoples");
  seedPeoples(s);
  const kfYears = keyframeYears(s.years);

  if (s.peoples.length > 0) {
    for (let tick = 0; tick < s.ticks; tick++) {
      check();
      s.tickIndex = tick;
      for (let k = 0; k < s.stepsPerTick; k++) {
        stepDemography(s);
        s.year += s.dt;
      }
      s.year = Math.round(s.year * 100) / 100;
      compactPopList(s);
      contactTech(s);
      manualEvents(s);
      disasters(s);
      colonise(s);
      foundSettlements(s);
      updateSettlements(s);
      diplomacy(s);
      foundStates(s);
      territory(s);
      driftCultures(s);
      anomalyFaiths(s);
      if (s.religions.length < 200) newFaiths(s);
      spreadReligions(s);
      s.techLog.push(s.peoples.map((p) => p.tech));
      if (s.keyframeAt.has(tick)) {
        const k = s.keyframes.length;
        const snap = snapshot(s, kfYears[k] ?? s.year);
        s.keyframes.push(snap);
        for (const st of s.settlements) {
          while (st.growth.length < k) st.growth.push(null);
          st.growth[k] = st.died === null && st.born <= s.year ? Math.round(st.pop) : null;
        }
      }
      progress(((tick + 1) / s.ticks) * 0.85, `Year ${Math.round(s.year)}`);
    }
  }
  s.year = 0;

  progress(0.86, "Laying roads and sea lanes");
  const routes = s.peoples.length > 0 ? buildRoutes(s) : [];
  check();

  // The present.
  const own = ownershipRasters(s);
  const population = density(s);
  const capacity = new Float32Array(g.count);
  const maxTech = s.peoples.reduce((m, p) => Math.max(m, p.tech), 0);
  for (let i = 0; i < g.count; i++) {
    if (!s.t.land[i]) continue;
    capacity[i] =
      capacityDensity(
        inp.food.crops[i]!,
        inp.food.pasture[i]!,
        inp.food.habit[i]!,
        maxTech,
        inp.settings.magic,
      ) *
      s.t.bonus.river[i]! *
      s.t.bonus.coast[i]!;
  }
  const road = new Uint8Array(g.count);
  for (const r of routes) {
    if (r.kind !== "road") continue;
    for (const c of r.path) road[c] = Math.max(road[c]!, r.cls);
  }

  // Ranks, growth, rulers.
  const living = s.settlements
    .filter((x) => x.died === null)
    .sort((a, b) => b.pop - a.pop || a.idx - b.idx);
  living.forEach((x, k) => (x.rank = k + 1));
  s.settlements.filter((x) => x.died !== null).forEach((x, k) => (x.rank = living.length + k + 1));
  for (const st of s.settlements) {
    while (st.growth.length < KEYFRAMES) st.growth.push(null);
    st.growth[KEYFRAMES] = st.died === null ? Math.round(st.pop) : null;
  }
  for (const st of s.states) makeRulers(s, st);

  // Dates: nothing after the present, in date order.
  for (const e of s.events) e.year = Math.max(-s.years, Math.min(0, Math.round(e.year)));
  s.events.sort((a, b) => a.year - b.year || a.seq - b.seq);
  progress(1);
  return {
    peoples: s.peoples,
    cultures: s.cultures,
    religions: s.religions,
    states: s.states,
    settlements: s.settlements,
    routes,
    events: s.events,
    keyframes: s.keyframes,
    state: Uint8Array.from(s.stateOf),
    culture: own.culture,
    religion: own.religion,
    people: own.people,
    population,
    capacity,
    road,
    totalPop: totalPopulation(s),
    years: s.years,
  };
}
