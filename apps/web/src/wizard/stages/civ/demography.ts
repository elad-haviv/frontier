/**
 * People, growing and spreading. Population lives on the grid: each cell has a number of people,
 * a carrying capacity set by the food it grows and the technology of whoever lives there, and it
 * follows logistic growth (so it responds to food) and spreads to neighbours that have room
 * (a Fisher wave: the front moves at a speed set by growth and by how free the way is). Technology
 * advances with the size of a people and with contact. Plague and famine thin the cells. Seafaring
 * peoples cross narrow seas to other landmasses.
 */
import { clamp, makeRng, roundSig } from "../../core/util.ts";
import { ICE } from "../biomes.ts";
import { capacityDensity } from "./terrain.ts";
import { type Sim, aliveSettlements, emit, keyed, kmBetween, techOf } from "./world.ts";
import { type SimPeople } from "./types.ts";
import { cultureWord, flavourOf, uniqueName } from "./names.ts";

const GROWTH_PER_YEAR = 0.011;
/** The grid size the spread was tuned at (the full build). */
const REFERENCE_N = 96;

/** The carrying capacity (people) of a cell at a technology level. */
export function cellCapacity(s: Sim, i: number, tech: number): number {
  if (!s.t.land[i]) return 0;
  const f = s.inp.food;
  const d = capacityDensity(f.crops[i]!, f.pasture[i]!, f.habit[i]!, tech, s.inp.settings.magic);
  return d * s.t.bonus.river[i]! * s.t.bonus.coast[i]! * s.t.areaKm2[i]!;
}

/** Marks a cell as lived in by a people and culture, with a number of people. */
export function populate(s: Sim, i: number, people: number, culture: number, n: number): void {
  if (s.pop[i]! <= 0) {
    s.cp[i] = people + 1;
    s.cc[i] = culture + 1;
  }
  s.pop[i] = s.pop[i]! + n;
  if (!s.inList[i]) {
    s.inList[i] = 1;
    s.popList.push(i);
  }
}

/** Creates a people with a first culture around a home cell. */
export function newPeople(s: Sim, home: number, index: number, year: number): SimPeople {
  const seed = s.inp.seed;
  const flavour = (index * 2 + Math.floor(s.rng.next() * 5)) % 5;
  const cIdx = s.cultures.length;
  const pIdx = s.peoples.length;
  const baseWord = uniqueName(s.taken, (a) =>
    cultureWord(seed, `people-${pIdx}`, flavour, [], a).replace(/^(.)/, (m) => m.toUpperCase()),
  );
  const people: SimPeople = {
    idx: pIdx,
    name: baseWord,
    flavour,
    home,
    tech: clamp(0.045 + 0.03 * s.rng.next(), 0.02, s.techCap),
    race: "human",
    culture: cIdx,
    pop: 0,
  };
  s.peoples.push(people);
  s.cultures.push({
    idx: cIdx,
    name: baseWord,
    parent: -1,
    born: year,
    ended: null,
    people: pIdx,
    flavour,
    shifts: [],
    core: -1,
    traits: [],
    lastSplit: year,
  });
  return people;
}

/** How many points of the sphere the homelands are drawn from (the same at every grid size). */
const HOMELAND_DRAWS = 160;
/** A homeland's country is the ground within this angle (radians) of its drawn point. */
const HOMELAND_REACH = 0.15;
/** The homeland is the best ground within this angle of the drawn point. */
const HOMELAND_NEAR = 0.1;

/**
 * Picks the homelands of the peoples. They are drawn as points of the sphere from the world seed
 * alone (the same points at every grid size). A draw is judged by the average suitability of the
 * country round it, which barely changes with the grid, and the best countries are kept first, as
 * far as they leave room for each other. So the preview and the full size start the same peoples in
 * the same places, to within a few cells, unless two countries are nearly as good as each other.
 * If the draws find too few, the best remaining ground makes up the number.
 */
export function seedPeoples(s: Sim): void {
  const inp = s.inp;
  const g = inp.grid;
  const n = g.count;
  const live: number[] = [];
  const isLive = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (s.t.land[i] && inp.score[i]! >= 0.12 && cellCapacity(s, i, 0.05) > 20) {
      live.push(i);
      isLive[i] = 1;
    }
  }
  const want = Math.min(inp.settings.peoples, live.length);
  if (want === 0) return;
  const rng = makeRng(inp.seed, "civilisations", "homelands");
  const cosReach = Math.cos(HOMELAND_REACH);
  const cosNear = Math.cos(HOMELAND_NEAR);
  const draws: { home: number; country: number }[] = [];
  for (let k = 0; k < HOMELAND_DRAWS; k++) {
    const [x, y, z] = rng.onSphere();
    let area = 0;
    let suit = 0;
    let home = -1;
    for (let i = 0; i < n; i++) {
      const d = g.x[i]! * x + g.y[i]! * y + g.z[i]! * z;
      if (d < cosReach) continue;
      area += g.area[i]!;
      if (!isLive[i]) continue;
      suit += g.area[i]! * inp.score[i]!;
      if (d >= cosNear && (home < 0 || inp.score[i]! > inp.score[home]!)) home = i;
    }
    draws.push({ home, country: home >= 0 ? suit / area : 0 });
  }
  // The best country first, as far as each leaves room for the others.
  const byCountry = draws
    .map((d, k) => ({ ...d, k }))
    .filter((d) => d.home >= 0 && d.country > 0)
    .sort((a, b) => b.country - a.country || a.k - b.k);
  const apart0 = 0.7 * Math.sqrt(s.t.landAreaKm2 / Math.max(1, want));
  let picked: number[] = [];
  for (let shrink = 1; shrink > 0.2; shrink *= 0.6) {
    picked = [];
    for (const d of byCountry) {
      if (picked.length >= want) break;
      if (picked.every((p) => kmBetween(s, p, d.home) >= apart0 * shrink)) picked.push(d.home);
    }
    if (picked.length >= want) break;
  }
  // Too few draws found room (a small or poor world): the best ground left makes up the number.
  live.sort((a, b) => inp.score[b]! - inp.score[a]! || a - b);
  for (const c of live) {
    if (picked.length >= want) break;
    if (!picked.includes(c) && picked.every((p) => kmBetween(s, p, c) >= 0.5 * apart0))
      picked.push(c);
  }
  for (const c of live) {
    if (picked.length >= want) break;
    if (!picked.includes(c)) picked.push(c);
  }
  // The peoples are numbered west to east (by where they begin, not by which draw was kept first),
  // so the same homelands get the same names and numbers at every grid size.
  const lon = (c: number) => Math.atan2(g.x[c]!, g.z[c]!);
  picked.sort((a, b) => lon(a) - lon(b) || a - b);
  picked.forEach((cell, k) => {
    const p = newPeople(s, cell, k, s.year);
    const room = cellCapacity(s, cell, p.tech);
    populate(s, cell, p.idx, p.culture, Math.max(20, Math.min(400, 0.4 * room)));
  });
}

/** One time step of growth, technology and spread. */
export function stepDemography(s: Sim): void {
  const g = s.g;
  const dt = s.dt;
  const cfg = s.inp.settings;
  // Technology: logistic toward the era's ceiling, faster for big peoples and with contact.
  const peoplePop = new Float64Array(s.peoples.length);
  for (const i of s.popList) {
    const c = s.cp[i]!;
    if (c > 0) peoplePop[c - 1]! += s.pop[i]!;
  }
  const k0 = 7 / s.years;
  for (const p of s.peoples) {
    p.pop = peoplePop[p.idx]!;
    if (p.pop <= 0) continue;
    const gf = clamp(0.45 + 0.35 * Math.log10(1 + p.pop / 4000), 0.4, 1.7);
    const x = clamp(p.tech / s.techCap, 0.001, 0.999);
    const nx = x + k0 * x * (1 - x) * gf * dt * (1 + 0.4 * cfg.magic);
    p.tech = Math.min(s.techCap, nx * s.techCap);
  }

  // Carrying capacity of the cells that are lived in and the ring round them.
  const stamp = new Uint8Array(g.count);
  const K = s.K;
  for (const i of s.popList) {
    if (s.pop[i]! <= 0) continue;
    const tech = techOf(s, s.cp[i]! - 1);
    K[i] = cellCapacity(s, i, tech);
    stamp[i] = 1;
  }
  for (const i of s.popList) {
    if (s.pop[i]! <= 0) continue;
    const tech = techOf(s, s.cp[i]! - 1);
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i && !stamp[j] && s.t.land[j]) {
        K[j] = cellCapacity(s, j, tech);
        stamp[j] = 2;
      }
    }
  }

  // Growth.
  const grow = Math.exp(-GROWTH_PER_YEAR * dt);
  for (const i of s.popList) {
    const p = s.pop[i]!;
    if (p <= 0) continue;
    const k = K[i]!;
    if (k < 1e-6) s.pop[i] = p * Math.exp(-0.04 * dt);
    else s.pop[i] = k / (1 + (k / p - 1) * grow);
    if (s.pop[i]! < 0.05) s.pop[i] = 0;
  }

  // Spread: people move toward neighbours that are less full, in proportion to their room.
  const sub = clamp(Math.round(g.n / 24), 1, 4);
  // The spread is the same in kilometres at every grid size: a coarse cell is wider, so the same
  // share of people moving to a neighbour is a faster spread (and a preview a different history).
  const D = (0.2 / sub) * 1.1 * (g.n / REFERENCE_N) ** 2;
  const delta = new Float32Array(g.count);
  const donor = new Int32Array(g.count).fill(-1);
  const donorFlow = new Float32Array(g.count);
  for (let round = 0; round < sub; round++) {
    const touched: number[] = [];
    const L = s.popList.length;
    for (let li = 0; li < L; li++) {
      const i = s.popList[li]!;
      const p = s.pop[i]!;
      if (p < 1) continue;
      const Ki = K[i]!;
      const ui = Ki > 0 ? Math.min(2, p / Ki) : 2;
      let total = 0;
      const w = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j === i || !s.t.land[j] || stamp[j] === 0) continue;
        const Kj = K[j]!;
        if (Kj <= 0) continue;
        const uj = s.pop[j]! / Kj;
        const gr = ui - uj;
        if (gr <= 0) continue;
        const e = s.t.edge[i * 8 + k]!;
        const f = e / Math.max(1, s.t.km[i * 8 + k]!);
        const pass = clamp(1.2 / Math.max(0.3, f), 0.08, 1.2) * (k >= 4 ? 0.7 : 1);
        const wt = pass * gr * Kj * D;
        w[k] = wt;
        total += wt;
      }
      if (total <= 0) continue;
      const scale = Math.min(1, (0.4 * p) / total);
      for (let k = 0; k < 8; k++) {
        if (w[k] === 0) continue;
        const j = g.nbr8[i * 8 + k]!;
        const flow = w[k]! * scale;
        if (delta[j] === 0) touched.push(j);
        delta[j] = delta[j]! + flow;
        delta[i] = delta[i]! - flow;
        if (flow > donorFlow[j]!) {
          donorFlow[j] = flow;
          donor[j] = i;
        }
        if (delta[i] === 0) touched.push(i);
      }
      touched.push(i);
    }
    for (const j of touched) {
      const d = delta[j]!;
      if (d === 0 && donor[j] === -1) continue;
      if (s.pop[j]! <= 0 && d > 0) {
        const from = donor[j]!;
        if (from >= 0) {
          s.cp[j] = s.cp[from]!;
          s.cc[j] = s.cc[from]!;
        }
      }
      s.pop[j] = Math.max(0, s.pop[j]! + d);
      if (s.pop[j]! > 0 && !s.inList[j]) {
        s.inList[j] = 1;
        s.popList.push(j);
      }
      delta[j] = 0;
      donor[j] = -1;
      donorFlow[j] = 0;
    }
  }
}

/** Drops cells that emptied from the list of lived-in cells. */
export function compactPopList(s: Sim): void {
  const keep: number[] = [];
  for (const i of s.popList) {
    if (s.pop[i]! > 0) keep.push(i);
    else {
      s.inList[i] = 0;
      s.cp[i] = 0;
      s.cc[i] = 0;
    }
  }
  s.popList = keep;
}

export function totalPopulation(s: Sim): number {
  let t = 0;
  for (const i of s.popList) t += s.pop[i]!;
  return t;
}

/** Cells within `km` of a cell. */
export function cellsWithin(s: Sim, centre: number, km: number): number[] {
  const out: number[] = [];
  const g = s.g;
  const seen = new Set<number>([centre]);
  let frontier = [centre];
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      out.push(i);
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j === i || seen.has(j)) continue;
        seen.add(j);
        if (kmBetween(s, centre, j) <= km) next.push(j);
      }
    }
    frontier = next;
  }
  return out;
}

/** Plague and famine, now and then: the cells in a region lose a share of their people. */
export function disasters(s: Sim): void {
  const cfg = s.inp.settings;
  const chaos = 0.4 + 1.2 * cfg.aggressiveness;
  const tickYears = s.years / s.ticks;
  // Famine where the land is full and the year is bad.
  const fam = keyed(s, "famine");
  const places = aliveSettlements(s).sort((a, b) => (a.name < b.name ? -1 : 1));
  if (fam.next() < 0.05 * chaos * (tickYears / 60) && places.length > 0) {
    // It strikes round a place (by name, so the place does not depend on the grid).
    const pick = places[fam.int(places.length)]!.cell;
    const full = s.K[pick]! > 0 ? s.pop[pick]! / s.K[pick]! : 0;
    const reachKm = 450 + 250 * fam.next();
    const share = 0.12 + 0.2 * fam.next();
    if (full > 0.6) {
      const cells = cellsWithin(s, pick, reachKm);
      let lost = 0;
      for (const c of cells) {
        const l = s.pop[c]! * share;
        s.pop[c] = s.pop[c]! - l;
        lost += l;
      }
      if (lost >= 5000) {
        emit(s, {
          year: s.year,
          type: "famine",
          title: "Famine",
          text: `A bad harvest starves the land: about ${roundSig(lost, 2).toLocaleString("en")} people die.`,
          cell: pick,
          importance: 2,
        });
      }
    }
  }
  // Plague among the big towns, once cities exist.
  const big = s.settlements.filter((x) => x.died === null && x.pop >= 3000);
  const pl = keyed(s, "plague");
  big.sort((a, b) => (a.name < b.name ? -1 : 1));
  if (big.length > 0 && pl.next() < 0.035 * chaos * (tickYears / 60)) {
    const c = big[pl.int(big.length)]!;
    const cells = cellsWithin(s, c.cell, 700 + 500 * pl.next());
    let lost = 0;
    const share = 0.1 + 0.18 * pl.next();
    for (const cell of cells) {
      const l = s.pop[cell]! * share;
      s.pop[cell] = s.pop[cell]! - l;
      lost += l;
    }
    c.pop *= 0.8;
    emit(s, {
      year: s.year,
      type: "plague",
      title: `Plague at ${c.name}`,
      text: `A sickness spreads from ${c.name} and kills about ${roundSig(lost, 2).toLocaleString("en")} people.`,
      cell: c.cell,
      settlements: [c.idx],
      importance: 2,
    });
  }
}

/**
 * Seafaring peoples cross narrow seas: a populated coast with people to spare sends a colony to
 * an empty shore of another landmass within reach.
 */
export function colonise(s: Sim): void {
  const g = s.g;
  const cfg = s.inp.settings;
  let made = 0;
  const order = [...s.peoples].sort((a, b) => a.idx - b.idx);
  for (const p of order) {
    if (made >= 2) break;
    const range = (250 + 1800 * p.tech) * (1 + cfg.magic);
    if (p.tech < 0.2 || p.pop < 20000) continue;
    const cr = keyed(s, "colonise", p.name);
    if (cr.next() > 0.25) continue;
    // Coastal cells of this people that are full.
    const coasts: number[] = [];
    for (const i of s.popList) {
      if (s.cp[i] !== p.idx + 1 || s.pop[i]! < 800) continue;
      if (s.K[i]! <= 0 || s.pop[i]! / s.K[i]! < 0.5) continue;
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && s.t.sea[j]) {
          coasts.push(i);
          break;
        }
      }
    }
    if (coasts.length === 0) continue;
    const from = coasts[cr.int(coasts.length)]!;
    // Breadth-first over open water for a shore not yet lived in.
    const maxSteps = Math.max(2, Math.round(range / (s.inp.radiusKm * g.cellWidth)));
    const prev = new Map<number, number>();
    let frontier: number[] = [];
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[from * 8 + k]!;
      if (j !== from && s.t.sea[j] && !prev.has(j)) {
        prev.set(j, from);
        frontier.push(j);
      }
    }
    let best = -1;
    let bestScore = 0;
    let bestFrom = -1;
    for (let step = 0; step < maxSteps && frontier.length > 0; step++) {
      const next: number[] = [];
      for (const w of frontier) {
        for (let k = 0; k < 8; k++) {
          const j = g.nbr8[w * 8 + k]!;
          if (j === w) continue;
          if (s.t.sea[j]) {
            if (!prev.has(j)) {
              prev.set(j, w);
              next.push(j);
            }
          } else if (
            s.t.land[j] &&
            s.t.isle[j] !== s.t.isle[from] &&
            s.pop[j]! <= 0 &&
            s.cp[j] === 0
          ) {
            const sc = s.inp.score[j]! * (cellCapacity(s, j, p.tech) > 50 ? 1 : 0.2);
            if (sc > bestScore) {
              bestScore = sc;
              best = j;
              bestFrom = w;
            }
          }
        }
      }
      if (best >= 0 && step >= 1) break;
      frontier = next;
    }
    if (best < 0 || bestScore < 0.12) continue;
    // The sailed path, for the history.
    const path: number[] = [best];
    for (let c = bestFrom; c !== from && c !== undefined; c = prev.get(c)!) path.push(c);
    path.push(from);
    path.reverse();
    const culture = s.cc[from]! - 1;
    populate(s, best, p.idx, culture, Math.min(300, 0.5 * cellCapacity(s, best, p.tech)));
    made++;
    emit(s, {
      year: s.year,
      type: "migration",
      kind: "campaign",
      title: `${p.name} sail to a new shore`,
      text: `Settlers of the ${p.name} cross the sea and land on a distant coast.`,
      cell: best,
      path,
      peoples: [p.idx],
      cultures: culture >= 0 ? [culture] : [],
      importance: 2,
    });
  }
}

export const isIce = (s: Sim, i: number): boolean => s.inp.biome[i] === ICE;
export { flavourOf };
