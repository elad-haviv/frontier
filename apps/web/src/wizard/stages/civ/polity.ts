/**
 * States and borders. Peoples that have grown big enough found states round their main
 * settlements; each state's territory spreads from its settlements by cost distance, so ridges,
 * deserts and seas stop it and rivers carry it (borders fall on barriers, not on rivers). States
 * go to war, win ground, take whole states, make vassals, split in revolt and fall, and every
 * change goes into the history.
 */
import { clamp, hashString, roundSig } from "../../core/util.ts";
import { spreadFrom } from "./spatial.ts";
import { cultureWord, leaderTitle, stateName, uniqueName } from "./names.ts";
import { type SimSettlement, type SimState, type StateType, TOWN_POP } from "./types.ts";
import { addSettlement, destroySettlement } from "./settle.ts";
import { cellCapacity, populate, newPeople } from "./demography.ts";
import {
  type Sim,
  aliveSettlements,
  aliveStates,
  emit,
  keyed,
  kmBetween,
  techOf,
} from "./world.ts";

const MAX_STATES = 200;
/** A place smaller than this, within this many km of a battle, can be burnt down. */
const RAZE_BELOW = 4000;
const RAZE_KM = 600;
/**
 * Over land that is lived on, a state's rule reaches 1 + this times the square of its technology
 * (0..1), times its reach: a people with ploughs and roads rules beyond its towns, a tribe hardly
 * beyond them. Was 12 while the shortest-path search skipped about half the cells (so rule never
 * got that far); with the search fixed 12 put 90-100% of the peopled land under a state at the
 * Medieval era, and 1.35 gives the 63-84% (mean 75%) the world was tuned to.
 */
const OUTER_PER_TECH = 1.35;
/** People per km2 from which land counts as lived on (a state rules it, out to its far reach). */
const SETTLED_KM2 = 0.4;

/** The state's name as it reads now (its type decides the form). */
export const stateLabel = (st: SimState): string =>
  stateName(st.type === "city-state" ? st.capitalName : st.name, st.type, hashString(st.name));

const isTheocratic = (s: Sim, idx: number): boolean =>
  hashString(`${s.inp.seed}|theocracy|${idx}`) % 100 < 14;

/** How far a settlement's own state reaches, in km of travel effort. */
export function reachKm(s: Sim, st: SimSettlement): number {
  const T = techOf(s, st.people);
  const size = clamp(Math.sqrt((st.pop + 300) / 8000), 0.5, 1.5);
  const capital = st.state >= 0 && s.states[st.state]!.capital === st.idx;
  return (
    (350 + 1500 * T) * (0.5 + 0.5 * size) * (capital ? 1.3 : 1) * (1 + 0.4 * s.inp.settings.magic)
  );
}

function stateTypeFor(s: Sim, st: SimState): StateType {
  const cap = s.settlements[st.capital]!;
  const T = techOf(s, st.people);
  const n = s.settlements.filter((x) => x.died === null && x.state === st.idx).length;
  const area = s.stateArea[st.idx + 1]!;
  const vassals = s.states.filter((x) => x.fell === null && x.suzerain === st.idx).length;
  if (T < 0.22) return "tribe";
  const cultures = new Set(
    s.settlements.filter((x) => x.died === null && x.state === st.idx).map((x) => x.culture),
  ).size;
  if ((area > 0.035 * s.t.landAreaKm2 && (cultures >= 2 || n >= 6)) || vassals >= 2)
    return "empire";
  if (isTheocratic(s, st.idx) && T >= 0.3 && st.religion >= 0) {
    const r = s.religions[st.religion]!;
    if (r.structure === "pantheon" || r.structure === "monotheism") return "theocracy";
  }
  if (n <= 2 && cap.pop >= 6000) return "city-state";
  return "kingdom";
}

/** Founds a state with a settlement as its capital. */
export function createState(
  s: Sim,
  capital: SimSettlement,
  how: { parent?: number; text?: string; title?: string },
): SimState {
  const idx = s.states.length;
  const cu = s.cultures[capital.culture]!;
  const T = techOf(s, capital.people);
  const type: StateType = T < 0.22 ? "tribe" : "kingdom";
  // The word is the people's own (its first state, its second...), not the state's number, so a
  // coarse run and a fine one that found the same states give them the same names.
  const nth = s.states.filter((x) => x.people === capital.people).length;
  const base = uniqueName(s.taken, (a) =>
    cultureWord(s.inp.seed, `state-${capital.people}-${nth}`, cu.flavour, cu.shifts, a),
  );
  const st: SimState = {
    idx,
    name: base,
    people: capital.people,
    born: s.year,
    fell: null,
    capital: capital.idx,
    capitalName: capital.name,
    type,
    religion: capital.religion,
    suzerain: -1,
    parent: how.parent ?? -1,
    cultureOfCapital: capital.culture,
    lastWar: s.year - 500,
    peakCells: 0,
    lastCells: null,
    leaderTitle: leaderTitle(type, false),
    rulers: [],
    fellHow: null,
  };
  s.states.push(st);
  capital.state = idx;
  for (const x of s.settlements) {
    if (
      x.died === null &&
      x.state < 0 &&
      x !== capital &&
      kmBetween(s, x.cell, capital.cell) < 0.8 * s.apartKm * 1.6
    )
      x.state = idx;
  }
  emit(s, {
    year: s.year,
    type: how.parent !== undefined && how.parent >= 0 ? "secession" : "state",
    title: how.title ?? `${stateLabel(st)} is founded`,
    text:
      how.text ??
      `The ${s.peoples[capital.people]!.name} found ${stateLabel(st)} with its capital at ${capital.name}.`,
    cell: capital.cell,
    states: how.parent !== undefined && how.parent >= 0 ? [idx, how.parent] : [idx],
    settlements: [capital.idx],
    peoples: [capital.people],
    importance: 3,
  });
  return st;
}

/** Peoples with settlements big enough, outside any state, found one. */
export function foundStates(s: Sim): void {
  if (aliveStates(s).length >= MAX_STATES) return;
  const cands = aliveSettlements(s).filter((x) => {
    if (x.state >= 0) return false;
    const T = techOf(s, x.people);
    if (T < 0.1) return false;
    const thr = T < 0.22 ? 400 : 2000;
    if (x.pop < thr || s.stateOf[x.cell] !== 0) return false;
    // A new state needs room: no other state's settlement close by.
    const gap = Math.max(500 + 600 * T, 1.5 * s.apartKm);
    return !s.settlements.some(
      (o) => o.died === null && o.state >= 0 && kmBetween(s, o.cell, x.cell) < gap,
    );
  });
  cands.sort((a, b) => b.pop - a.pop || a.idx - b.idx);
  let made = 0;
  for (const c of cands) {
    if (made >= 2) break;
    if (c.state >= 0) continue;
    if (keyed(s, "found", c.name).next() < 0.65) {
      createState(s, c, {});
      made++;
    }
  }
}

/** Gives a cell to a state (number `st`, from 0) and counts it in the state's totals. */
function claim(s: Sim, i: number, st: number): void {
  s.stateOf[i] = st + 1;
  if (s.t.land[i]) {
    s.statePop[st + 1]! += s.pop[i]!;
    s.stateCap[st + 1]! += s.K[i]! > 0 ? s.K[i]! : 0;
    s.stateCells[st + 1]!++;
    s.stateArea[st + 1]! += s.t.areaKm2[i]!;
  }
}

/**
 * Where each state's rule reaches this tick: a spread from every settlement of a state, weighted
 * by that settlement's reach. Also gathers each state's people, capacity and area, and which
 * states touch where.
 */
export function territory(s: Sim): void {
  const g = s.g;
  const sources = [];
  for (const x of s.settlements) {
    if (x.died !== null || x.state < 0) continue;
    sources.push({ cell: x.cell, reach: reachKm(s, x), label: x.idx });
  }
  s.stateOf.fill(0);
  s.statePop.fill(0);
  s.stateCap.fill(0);
  s.stateCells.fill(0);
  s.stateArea.fill(0);
  s.borders.clear();
  if (sources.length === 0) return;
  const field = spreadFrom(g, s.t.edge, sources, s.scratch, 1 + OUTER_PER_TECH);
  const outer: { cell: number; key: number }[] = [];
  for (let i = 0; i < g.count; i++) {
    const lab = field.label[i]!;
    if (lab < 0) continue;
    const st = s.settlements[lab]!.state;
    if (st < 0) continue;
    // Out to the first reach every cell is the state's.
    if (field.key[i]! > 1) {
      // Beyond it, a state rules the land that its people live on, as far as its technology
      // carries its rule (below), and only where that land runs on without a break (further down).
      if (s.t.land[i] && s.pop[i]! >= SETTLED_KM2 * s.t.areaKm2[i]!)
        outer.push({ cell: i, key: field.key[i]! });
      continue;
    }
    claim(s, i, st);
  }
  outer.sort((a, b) => a.key - b.key || a.cell - b.cell);
  for (const { cell, key } of outer) {
    const lab = field.label[cell]!;
    const owner = s.settlements[lab]!;
    if (key > 1 + OUTER_PER_TECH * techOf(s, owner.people) ** 2) continue;
    let joined = false;
    for (let k = 0; k < 8 && !joined; k++) {
      const j = g.nbr8[cell * 8 + k]!;
      joined = j !== cell && s.stateOf[j] === owner.state + 1;
    }
    if (joined) claim(s, cell, owner.state);
  }
  // Independent settlements inside a state's reach join it.
  for (const x of s.settlements) {
    if (x.died !== null || x.state >= 0) continue;
    const o = s.stateOf[x.cell]!;
    if (o > 0) x.state = o - 1;
  }
  // Who touches whom.
  for (let i = 0; i < g.count; i++) {
    const a = s.stateOf[i]!;
    if (a === 0 || !s.t.land[i]) continue;
    for (let k = 0; k < 4; k++) {
      const j = g.nbr4[i * 4 + k]!;
      const b = s.stateOf[j]!;
      if (b === 0 || b === a || !s.t.land[j]) continue;
      const key = Math.min(a, b) * 256 + Math.max(a, b);
      const rec = s.borders.get(key);
      if (rec) {
        rec.count++;
        if (rec.cells.length < 10) rec.cells.push(i);
      } else s.borders.set(key, { count: 1, cells: [i] });
    }
  }
  for (const st of s.states) {
    if (st.fell === null) st.peakCells = Math.max(st.peakCells, s.stateCells[st.idx + 1]!);
  }
}

const power = (s: Sim, st: SimState): number => {
  const pop = s.statePop[st.idx + 1]!;
  const T = techOf(s, st.people);
  return (
    Math.pow(pop + 500, 0.9) *
    (0.5 + T) *
    (1 + 0.6 * s.inp.settings.magic) *
    (st.suzerain >= 0 ? 0.85 : 1)
  );
};

const settlementsOf = (s: Sim, st: SimState): SimSettlement[] =>
  s.settlements.filter((x) => x.died === null && x.state === st.idx);

/** A state ends: its settlements pass to `to` (or go free if -1). */
function endState(s: Sim, st: SimState, how: string, to: number): void {
  st.fell = s.year;
  st.fellHow = how;
  const cells: number[] = [];
  for (let i = 0; i < s.g.count; i++) if (s.stateOf[i] === st.idx + 1) cells.push(i);
  st.lastCells = Int32Array.from(cells);
  for (const x of settlementsOf(s, st)) x.state = to;
  for (const o of s.states) if (o.fell === null && o.suzerain === st.idx) o.suzerain = to;
}

function war(s: Sim, a: SimState, b: SimState, borderCells: number[]): void {
  const rng = keyed(s, "war", a.name, b.name);
  const pa = power(s, a) * (0.85 + 0.3 * rng.next());
  const pb = power(s, b) * 1.15 * (0.85 + 0.3 * rng.next());
  const ratio = pa / Math.max(1, pb);
  const winP = (ratio * ratio) / (1 + ratio * ratio);
  const aWins = rng.next() < winP;
  const win = aWins ? a : b;
  const lose = aWins ? b : a;
  const margin = aWins ? winP : 1 - winP;
  // The fight is at the hardest place to cross along the border.
  let battle = borderCells[0] ?? s.settlements[a.capital]!.cell;
  let hard = -1;
  for (const c of borderCells) {
    let e = 0;
    for (let k = 0; k < 8; k++) {
      const v = s.t.edge[c * 8 + k]!;
      if (v !== Infinity) e = Math.max(e, v / Math.max(1, s.t.km[c * 8 + k]!));
    }
    if (e > hard) {
      hard = e;
      battle = c;
    }
  }
  const shortage = s.statePop[a.idx + 1]! / Math.max(1, s.stateCap[a.idx + 1]!);
  const aRel = s.settlements[a.capital]!.religion;
  const bRel = s.settlements[b.capital]!.religion;
  const cause =
    shortage > 0.85
      ? `a shortage of land and food in ${stateLabel(a)}`
      : aRel !== bRel && rng.next() < 0.5
        ? "religious hatred"
        : rng.next() < 0.25
          ? "a quarrel over succession"
          : "a dispute over the border";
  emit(s, {
    year: s.year,
    type: "war",
    title: `${stateLabel(a)} goes to war with ${stateLabel(b)}`,
    text: `${stateLabel(a)} goes to war with ${stateLabel(b)} over ${cause}.`,
    cell: battle,
    states: [a.idx, b.idx],
    importance: 2,
  });
  a.lastWar = s.year;
  b.lastWar = s.year;
  s.warLog.set(Math.min(a.idx, b.idx) * 256 + Math.max(a.idx, b.idx), s.year);
  const bYear = s.year + Math.round(1 + 5 * rng.next());
  // The way the army came: along the cheapest road from the aggressor's capital to the border.
  const loseSet = settlementsOf(s, lose);
  const winSet = settlementsOf(s, win);
  emit(s, {
    year: bYear,
    type: "battle",
    kind: "battle",
    title: `Battle between ${stateLabel(a)} and ${stateLabel(b)}`,
    text: `${stateLabel(win)} beats ${stateLabel(lose)} at the border${
      hard > 1.6 ? ", in difficult ground" : ""
    }.`,
    cell: battle,
    states: [win.idx, lose.idx],
    importance: 2,
  });
  // The dead of the battle.
  s.pop[battle] = s.pop[battle]! * 0.9;
  const ns = loseSet.length;
  const loserCap = s.settlements[lose.capital]!;
  const annex = ns <= 2 ? margin > 0.62 && rng.next() < 0.7 : margin > 0.9 && rng.next() < 0.5;
  if (annex) {
    endState(s, lose, `conquered by ${stateLabel(win)}`, win.idx);
    for (const x of loseSet) {
      if (rng.next() < 0.4)
        x.religion = winSet.length ? s.settlements[win.capital]!.religion : x.religion;
      if (x.pop < TOWN_POP && rng.next() < 0.2 && x !== loserCap)
        destroySettlement(s, x, "is sacked");
      else x.pop *= 0.75;
    }
    emit(s, {
      year: bYear,
      type: "conquest",
      title: `${stateLabel(lose)} falls to ${stateLabel(win)}`,
      text: `${stateLabel(win)} conquers ${stateLabel(lose)} and takes all its lands, including ${loserCap.name}.`,
      cell: loserCap.cell,
      states: [win.idx, lose.idx],
      settlements: [loserCap.idx],
      importance: 3,
    });
    return;
  }
  // Small places near the fighting may be burnt and never rebuilt.
  for (const x of loseSet) {
    if (x === loserCap || x.pop >= RAZE_BELOW || kmBetween(s, x.cell, battle) > RAZE_KM) continue;
    if (rng.next() < 0.3) destroySettlement(s, x, "is burnt");
  }
  if (rng.next() < 0.2 && ns >= 2) {
    lose.suzerain = win.idx;
    emit(s, {
      year: bYear,
      type: "vassalage",
      title: `${stateLabel(lose)} bows to ${stateLabel(win)}`,
      text: `${stateLabel(lose)} keeps its own rulers but pays tribute to ${stateLabel(win)}.`,
      cell: loserCap.cell,
      states: [win.idx, lose.idx],
      importance: 2,
    });
    return;
  }
  const give = clamp(Math.round(1 + (margin - 0.5) * ns * 0.8), 1, Math.max(1, ns - 1));
  const candidates = loseSet
    .filter((x) => x !== loserCap && x.died === null)
    .sort((x, y) => kmBetween(s, x.cell, battle) - kmBetween(s, y.cell, battle) || x.idx - y.idx);
  const taken = candidates.slice(0, give);
  for (const x of taken) {
    x.state = win.idx;
    if (rng.next() < 0.5) x.religion = s.settlements[win.capital]!.religion;
    x.pop *= 0.8;
  }
  if (taken.length === 0) {
    loserCap.pop *= 0.7;
    return;
  }
  emit(s, {
    year: bYear,
    type: "treaty",
    title: `${stateLabel(win)} takes land from ${stateLabel(lose)}`,
    text: `After the war ${stateLabel(win)} holds ${taken.map((x) => x.name).join(", ")}.`,
    cell: taken[0]!.cell,
    states: [win.idx, lose.idx],
    settlements: taken.map((x) => x.idx),
    importance: 2,
  });
}

function splitState(s: Sim, st: SimState): void {
  const mine = settlementsOf(s, st);
  const capCell = s.settlements[st.capital]!.cell;
  const far = mine
    .filter((x) => x.idx !== st.capital)
    .sort((x, y) => kmBetween(s, y.cell, capCell) - kmBetween(s, x.cell, capCell) || x.idx - y.idx);
  const out = far.slice(0, Math.max(1, Math.floor(mine.length * 0.4)));
  if (out.length === 0) return;
  const newCap = out.reduce((a, b) => (b.pop > a.pop ? b : a), out[0]!);
  const ns = createState(s, newCap, {
    parent: st.idx,
    title: `${stateLabel(st)} breaks apart`,
    text: `Far provinces of ${stateLabel(st)} rise in revolt and form a new state around ${newCap.name}.`,
  });
  for (const x of out) x.state = ns.idx;
}

/** War, revolt, secession and collapse, once a tick. */
export function diplomacy(s: Sim): void {
  const cfg = s.inp.settings;
  const aggr = cfg.aggressiveness;
  const tickYears = s.years / s.ticks;
  const alive = aliveStates(s);
  const warChance = (0.02 + 0.45 * aggr * aggr) * (tickYears / 60);
  const warred = new Set<number>();
  // Rotate who gets to move first, so no state is always first.
  const start = alive.length ? s.tickIndex % alive.length : 0;
  const order = [...alive.slice(start), ...alive.slice(0, start)];
  for (const a of order) {
    if (a.fell !== null || warred.has(a.idx)) continue;
    if (s.year - a.born < 60) continue;
    if (keyed(s, "war-roll", a.name).next() > warChance) continue;
    // Neighbours.
    let best: { b: SimState; w: number; cells: number[] } | null = null;
    for (const [key, rec] of s.borders) {
      const x = (key >> 8) - 1;
      const y = (key & 255) - 1;
      if (x !== a.idx && y !== a.idx) continue;
      const other = s.states[x === a.idx ? y : x]!;
      if (other.fell !== null || warred.has(other.idx)) continue;
      if (a.suzerain === other.idx || other.suzerain === a.idx) continue;
      const last = s.warLog.get(Math.min(a.idx, other.idx) * 256 + Math.max(a.idx, other.idx));
      if (last !== undefined && s.year - last < 140) continue;
      const ratio = power(s, a) / Math.max(1, power(s, other));
      const w =
        clamp(ratio, 0.25, 3) *
        (1 +
          0.4 *
            (s.settlements[a.capital]!.religion !== s.settlements[other.capital]!.religion
              ? 1
              : 0)) *
        (1 + Math.log10(1 + rec.count));
      if (!best || w > best.w) best = { b: other, w, cells: rec.cells };
    }
    if (!best) continue;
    warred.add(a.idx);
    warred.add(best.b.idx);
    war(s, a, best.b, best.cells);
  }
  // Revolt, secession and collapse.
  for (const st of aliveStates(s)) {
    if (s.year - st.born < 100) continue;
    const mine = settlementsOf(s, st);
    if (mine.length === 0) {
      endState(s, st, "emptied", -1);
      emit(s, {
        year: s.year,
        type: "fall",
        title: `${stateLabel(st)} vanishes`,
        text: `${stateLabel(st)} has lost its last settlement.`,
        states: [st.idx],
        importance: 2,
      });
      continue;
    }
    const cap = s.settlements[st.capital]!;
    if (cap.died !== null || cap.state !== st.idx) {
      const next = mine.reduce((a, b) => (b.pop > a.pop ? b : a), mine[0]!);
      st.capital = next.idx;
      st.capitalName = next.name;
    }
    const rng = keyed(s, "revolt", st.name);
    const fill = s.statePop[st.idx + 1]! / Math.max(1, s.stateCap[st.idx + 1]!);
    const over = clamp(s.stateArea[st.idx + 1]! / (0.1 * s.t.landAreaKm2) - 1, 0, 2);
    const unrest = 0.3 + clamp(fill - 0.8, 0, 1) * 1.2 + over * 0.6;
    const p = (0.012 + 0.07 * aggr) * unrest * (tickYears / 60);
    if (st.suzerain >= 0 && rng.next() < (0.03 + 0.08 * aggr) * (tickYears / 60)) {
      const lord = st.suzerain;
      st.suzerain = -1;
      emit(s, {
        year: s.year,
        type: "independence",
        title: `${stateLabel(st)} throws off ${s.states[lord]!.fell === null ? stateLabel(s.states[lord]!) : "its overlord"}`,
        text: `${stateLabel(st)} stops paying tribute and is free again.`,
        states: [st.idx, lord],
        cell: s.settlements[st.capital]!.cell,
        importance: 2,
      });
    }
    if (rng.next() < p) {
      if (mine.length >= 4 && rng.next() < 0.7) splitState(s, st);
      else if (rng.next() < 0.5) {
        endState(s, st, "collapse", -1);
        emit(s, {
          year: s.year,
          type: "fall",
          title: `${stateLabel(st)} collapses`,
          text: `Famine and revolt bring down ${stateLabel(st)}; its towns go their own ways.`,
          cell: s.settlements[st.capital]!.cell,
          states: [st.idx],
          importance: 3,
        });
      }
    }
  }
  // Type, official religion.
  for (const st of aliveStates(s)) {
    const cap = s.settlements[st.capital]!;
    if (cap.religion >= 0 && cap.religion !== st.religion) {
      if (st.religion >= 0) {
        emit(s, {
          year: s.year,
          type: "state-religion",
          title: `${stateLabel(st)} adopts ${s.religions[cap.religion]!.name}`,
          text: `${stateLabel(st)} takes up ${s.religions[cap.religion]!.name} as its faith.`,
          cell: cap.cell,
          states: [st.idx],
          religions: [cap.religion],
          importance: 2,
        });
      }
      st.religion = cap.religion;
    }
    const type = stateTypeFor(s, st);
    if (type !== st.type) {
      if (
        type === "empire" &&
        !s.events.some((e) => e.type === "empire" && e.states[0] === st.idx)
      ) {
        emit(s, {
          year: s.year,
          type: "empire",
          title: `${stateLabel(st)} becomes an empire`,
          text: `${stateLabel(st)} now rules many lands and peoples.`,
          cell: cap.cell,
          states: [st.idx],
          importance: 2,
        });
      }
      st.type = type;
      st.leaderTitle = leaderTitle(type, false);
    }
  }
}

/** The author's events as facts: an invasion arrives, a plague or a famine strikes at a given year. */
export function manualEvents(s: Sim): void {
  const events = s.inp.worldEvents ?? [];
  events.forEach((ev, k) => {
    if (s.manualDone.has(k) || ev.time > s.year) return;
    if (ev.kind !== "invasion" && ev.kind !== "plague" && ev.kind !== "famine") return;
    if (!ev.position) return;
    s.manualDone.add(k);
    const g = s.g;
    let cell = 0;
    let best = -2;
    for (let i = 0; i < g.count; i++) {
      if (!s.t.land[i]) continue;
      if (ev.kind === "invasion" && s.inp.score[i]! < 0.12) continue;
      const d = g.x[i]! * ev.position[0] + g.y[i]! * ev.position[1] + g.z[i]! * ev.position[2];
      if (d > best) {
        best = d;
        cell = i;
      }
    }
    if (best === -2) return;
    const payload = ev.payload;
    if (ev.kind === "invasion") {
      const strongest = Math.max(0.1, ...s.peoples.map((p) => p.tech));
      const p = newPeople(s, cell, s.peoples.length, s.year);
      p.tech = Math.min(s.techCap, Math.max(strongest, 0.12));
      const name =
        typeof payload["name"] === "string" && payload["name"]
          ? (payload["name"] as string)
          : p.name;
      p.name = name;
      s.cultures[p.culture]!.name = name;
      const amount =
        typeof payload["strength"] === "number" ? clamp(payload["strength"] as number, 0.2, 3) : 1;
      populate(s, cell, p.idx, p.culture, Math.max(300, 3000 * amount));
      for (let m = 0; m < 8; m++) {
        const j = g.nbr8[cell * 8 + m]!;
        if (j !== cell && s.t.land[j] && s.pop[j]! <= 0)
          populate(s, j, p.idx, p.culture, Math.max(50, 600 * amount));
      }
      s.cp[cell] = p.idx + 1;
      s.cc[cell] = p.culture + 1;
      const founded = addSettlement(s, cell);
      founded.pop = Math.max(founded.pop, 1800 * amount);
      createState(s, founded, {
        title: `${name} invade`,
        text: `The ${name} arrive and take ${founded.name}, founding ${name} rule there.`,
      });
      const evt = emit(s, {
        year: s.year,
        type: "invasion",
        title: `Invasion of the ${name}`,
        text: `The ${name} invade and settle at ${founded.name}.`,
        cell,
        peoples: [p.idx],
        settlements: [founded.idx],
        importance: 3,
        pinned: true,
        source: "manual",
      });
      evt.states = [founded.state];
    } else {
      const radius = typeof payload["radius"] === "number" ? (payload["radius"] as number) : 0.12;
      const share = clamp(
        typeof payload["share"] === "number" ? (payload["share"] as number) : 0.35,
        0.05,
        0.9,
      );
      const km = radius * s.inp.radiusKm;
      let lost = 0;
      for (const c of cellsWithinKm(s, cell, km)) {
        const l = s.pop[c]! * share;
        s.pop[c] = s.pop[c]! - l;
        lost += l;
      }
      emit(s, {
        year: s.year,
        type: ev.kind,
        title: ev.kind === "plague" ? "Plague" : "Famine",
        text: `${ev.kind === "plague" ? "A plague" : "A famine"} strikes: about ${roundSig(lost, 2).toLocaleString("en")} people die.`,
        cell,
        importance: 3,
        pinned: true,
        source: "manual",
      });
    }
  });
}

function cellsWithinKm(s: Sim, centre: number, km: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.g.count; i++) if (kmBetween(s, centre, i) <= km) out.push(i);
  return out;
}

export { cellCapacity };
