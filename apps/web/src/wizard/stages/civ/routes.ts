/**
 * Routes and trade, from the settlements the simulation ended with: land routes by least cost
 * (rivers carry travellers, mountains and swamps cost), sea lanes between ports (the sea is the
 * cheapest way to go), magic gates where magic bypasses the roads, the goods each place has to
 * spare or lacks (from the resource maps), the flow of those goods along the network, and the road
 * classes that flow makes (busy ones become main roads).
 */
import { type Sim, aliveSettlements, emit, kmBetween, techOf } from "./world.ts";
import { type SimRoute, type SimSettlement } from "./types.ts";
import { shortestPath } from "./spatial.ts";
import { seaEdgeCosts, seaNeighbour } from "./terrain.ts";
import { cultureWord, routeName } from "./names.ts";
import { FOREST, JUNGLE, TAIGA } from "../biomes.ts";

export const ALL_GOODS = [
  "grain",
  "timber",
  "fish",
  "salt",
  "metal",
  "stone",
  "coal",
  "wool",
  "furs",
  "spices",
] as const;
const ESSENTIAL = new Set(["grain", "salt", "metal", "timber"]);

/** What a place has to spare. */
export function goodsOf(s: Sim, st: SimSettlement): string[] {
  const g = s.g;
  const res = s.inp.resources;
  const cells = [st.cell];
  for (let k = 0; k < 8; k++) {
    const j = g.nbr8[st.cell * 8 + k]!;
    if (j !== st.cell) cells.push(j);
  }
  const maxOf = (m: Uint8Array | undefined): number =>
    m ? Math.max(...cells.map((c) => m[c]!)) : 0;
  const out = new Set<string>();
  if (res) {
    if (maxOf(res.metals) >= 55) out.add("metal");
    if (maxOf(res.coal) >= 55) out.add("coal");
    if (maxOf(res.salt) >= 55) out.add("salt");
    if (maxOf(res.stone) >= 55) out.add("stone");
    if (maxOf(res.timber) >= 60) out.add("timber");
    if (maxOf(res.fish) >= 60) out.add("fish");
    if (maxOf(res.game) >= 60) out.add("furs");
  }
  const f = s.inp.food;
  if (Math.max(...cells.map((c) => f.crops[c]!)) >= 0.6) out.add("grain");
  if (Math.max(...cells.map((c) => f.pasture[c]!)) >= 0.6) out.add("wool");
  const b = s.inp.biome[st.cell]!;
  if (b === JUNGLE || (s.inp.tempMean[st.cell]! > 22 && s.inp.precip[st.cell]! > 1000))
    out.add("spices");
  if (!res && (b === FOREST || b === TAIGA)) out.add("timber");
  if (!res && st.port) out.add("fish");
  if (!res && s.inp.height[st.cell]! - s.inp.seaLevelM > 1000) out.add("stone");
  return [...out].sort();
}

interface Link {
  a: number;
  b: number;
}

class Dsu {
  private p: number[];
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]!]!;
      x = this.p[x]!;
    }
    return x;
  }
  union(a: number, b: number): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.p[ra] = rb;
    return true;
  }
}

/** Builds the routes of the world as it stands (the settlements alive now). */
export function buildRoutes(s: Sim): SimRoute[] {
  const alive = aliveSettlements(s);
  const n = alive.length;
  const routes: SimRoute[] = [];
  if (n < 2) {
    for (const a of alive) a.goods = goodsOf(s, a);
    return routes;
  }
  const g = s.g;
  const seaEdge = seaEdgeCosts(g, s.t.sea, s.inp.biome, s.t.km);
  const cfg = s.inp.settings;
  const have = new Set<number>();
  const key = (a: number, b: number) => Math.min(a, b) * 4096 + Math.max(a, b);

  const tryLink = (ia: number, ib: number, allowLand = true): boolean => {
    const a = alive[ia]!;
    const b = alive[ib]!;
    if (have.has(key(ia, ib))) return false;
    const direct = kmBetween(s, a.cell, b.cell);
    let best: { kind: "road" | "sea-lane"; path: number[]; cost: number } | null = null;
    if (allowLand && s.t.isle[a.cell] === s.t.isle[b.cell]) {
      const p = shortestPath(g, s.t.edge, a.cell, b.cell, s.scratch, direct * 7);
      if (p) best = { kind: "road", path: p.path, cost: p.cost };
    }
    if (
      a.port &&
      b.port &&
      techOf(s, a.people) >= 0.18 &&
      direct < (400 + 2600 * Math.max(techOf(s, a.people), techOf(s, b.people))) * (1 + cfg.magic)
    ) {
      const sa = seaNeighbour(g, a.cell, s.t.sea);
      const sb = seaNeighbour(g, b.cell, s.t.sea);
      if (sa >= 0 && sb >= 0) {
        const p = shortestPath(g, seaEdge, sa, sb, s.scratch, direct * 3);
        if (p && (!best || p.cost < best.cost * 0.9)) {
          best = {
            kind: "sea-lane",
            path: [a.cell, ...p.path, b.cell],
            cost: p.cost + direct * 0.1,
          };
        }
      }
    }
    if (!best) return false;
    have.add(key(ia, ib));
    routes.push({
      idx: routes.length,
      a: a.idx,
      b: b.idx,
      kind: best.kind,
      path: best.path,
      km: direct,
      cost: best.cost,
      traffic: 0,
      goods: [],
      cls: 1,
      from: 0,
      to: null,
      name: "",
    });
    return true;
  };

  // 1. Each settlement to its few nearest.
  const dist = (i: number, j: number) => kmBetween(s, alive[i]!.cell, alive[j]!.cell);
  const dsu = new Dsu(n);
  const links: Link[] = [];
  for (let i = 0; i < n; i++) {
    const maxKm = 900 + 2200 * techOf(s, alive[i]!.people);
    const near = Array.from({ length: n }, (_, j) => j)
      .filter((j) => j !== i)
      .map((j) => ({ j, d: dist(i, j) }))
      .filter((x) => x.d <= maxKm)
      .sort((x, y) => x.d - y.d || x.j - y.j)
      .slice(0, 2);
    for (const { j } of near) links.push({ a: i, b: j });
  }
  for (const l of links) if (tryLink(l.a, l.b)) dsu.union(l.a, l.b);
  // Links that exist keep the components together.
  routes.forEach((r) => {
    const ia = alive.findIndex((x) => x.idx === r.a);
    const ib = alive.findIndex((x) => x.idx === r.b);
    dsu.union(ia, ib);
  });

  // 2. Join what is still apart, nearest pairs first, over land or sea.
  for (let guard = 0; guard < n * 2; guard++) {
    const pairs: { i: number; j: number; d: number }[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (dsu.find(i) !== dsu.find(j)) pairs.push({ i, j, d: dist(i, j) });
      }
    }
    if (pairs.length === 0) break;
    // Pairs on one landmass first (a road can join them whatever the sea does), then the nearest.
    const sameIsle = (x: { i: number; j: number }) =>
      s.t.isle[alive[x.i]!.cell] === s.t.isle[alive[x.j]!.cell] ? 0 : 1;
    pairs.sort((x, y) => sameIsle(x) - sameIsle(y) || x.d - y.d || x.i - y.i || x.j - y.j);
    let joined = false;
    for (const p of pairs.slice(0, 60)) {
      if (tryLink(p.i, p.j)) {
        dsu.union(p.i, p.j);
        joined = true;
        break;
      }
    }
    if (!joined) break;
  }

  // 3. Magic gates between the capitals of far-apart landmasses that nothing joins.
  if (cfg.magic >= 0.5) {
    const caps = alive.filter((x) => x.state >= 0 && s.states[x.state]!.capital === x.idx);
    let gates = 0;
    for (let i = 0; i < caps.length && gates < 2; i++) {
      for (let j = i + 1; j < caps.length && gates < 2; j++) {
        const a = caps[i]!;
        const b = caps[j]!;
        const ia = alive.indexOf(a);
        const ib = alive.indexOf(b);
        if (dsu.find(ia) === dsu.find(ib) || have.has(key(ia, ib))) continue;
        have.add(key(ia, ib));
        dsu.union(ia, ib);
        gates++;
        routes.push({
          idx: routes.length,
          a: a.idx,
          b: b.idx,
          kind: "portal",
          path: [a.cell, b.cell],
          km: kmBetween(s, a.cell, b.cell),
          cost: 50,
          traffic: 0,
          goods: [],
          cls: 3,
          from: 0,
          to: null,
          name: "",
        });
      }
    }
  }

  // 4. Trade: what each place has and lacks, and the flow of goods along the cheapest way.
  for (const a of alive) a.goods = goodsOf(s, a);
  const produced = new Set(alive.flatMap((a) => a.goods));
  const idxOf = new Map(alive.map((a, i) => [a.idx, i]));
  const adj: { to: number; r: number; w: number }[][] = alive.map(() => []);
  for (const r of routes) {
    const ia = idxOf.get(r.a)!;
    const ib = idxOf.get(r.b)!;
    adj[ia]!.push({ to: ib, r: r.idx, w: r.cost });
    adj[ib]!.push({ to: ia, r: r.idx, w: r.cost });
  }
  const treeFrom = (src: number) => {
    const d = new Float64Array(n).fill(Infinity);
    const pe = new Int32Array(n).fill(-1);
    const pn = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    d[src] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1;
      for (let i = 0; i < n; i++)
        if (!done[i] && d[i]! < Infinity && (u < 0 || d[i]! < d[u]!)) u = i;
      if (u < 0) break;
      done[u] = 1;
      for (const e of adj[u]!) {
        if (d[u]! + e.w < d[e.to]!) {
          d[e.to] = d[u]! + e.w;
          pe[e.to] = e.r;
          pn[e.to] = u;
        }
      }
    }
    return { d, pe, pn };
  };
  const trees = alive.map((_, i) => treeFrom(i));
  const trade = cfg.trade;
  for (let di = 0; di < n; di++) {
    const dem = alive[di]!;
    for (const good of produced) {
      if (dem.goods.includes(good)) continue;
      // The nearest supplier by the network.
      let sup = -1;
      let bestD = Infinity;
      for (let si = 0; si < n; si++) {
        if (si === di || !alive[si]!.goods.includes(good)) continue;
        const d = trees[di]!.d[si]!;
        if (d < bestD) {
          bestD = d;
          sup = si;
        }
      }
      if (sup < 0) continue;
      const flow = Math.sqrt(dem.pop + 100) * (ESSENTIAL.has(good) ? 1 : 0.5) * (0.4 + trade);
      // Walk the path back from the supplier to the demander.
      const tr = trees[di]!;
      for (let at = sup; at !== di && at >= 0; at = tr.pn[at]!) {
        const r = routes[tr.pe[at]!]!;
        r.traffic += flow;
        if (!r.goods.includes(good)) r.goods.push(good);
      }
    }
  }

  // 5. Classes from traffic, names, and dates.
  const traffics = routes
    .filter((r) => r.kind !== "portal")
    .map((r) => r.traffic)
    .sort((a, b) => a - b);
  const q = (f: number) =>
    traffics[Math.min(traffics.length - 1, Math.floor(f * traffics.length))] ?? 0;
  const hi = q(0.75);
  const mid = q(0.35);
  for (const r of routes) {
    if (r.kind === "portal") continue;
    r.cls = r.traffic > 0 && r.traffic >= hi ? 3 : r.traffic > 0 && r.traffic >= mid ? 2 : 1;
    r.goods.sort();
  }
  for (const r of routes) {
    const a = s.settlements[r.a]!;
    const b = s.settlements[r.b]!;
    const cu = s.cultures[a.culture]!;
    const good = r.goods.find((x) => ESSENTIAL.has(x)) ?? r.goods[0] ?? null;
    const base = cultureWord(s.inp.seed, `route-${r.idx}`, cu.flavour, cu.shifts);
    r.name = routeName(base, r.kind, r.kind === "road" ? good : null);
    const delay = 30 + ((a.idx * 7 + b.idx * 13) % 7) * 12;
    r.from = Math.min(0, Math.max(a.born, b.born) + delay);
    if (r.kind === "sea-lane") r.from = Math.min(0, r.from + 40);
  }
  // The great roads are part of history too.
  routes
    .filter((r) => r.cls === 3 && r.kind !== "portal")
    .sort((x, y) => y.traffic - x.traffic)
    .slice(0, 8)
    .forEach((r) => {
      emit(s, {
        year: r.from,
        type: "road",
        title: `${r.name} opens`,
        text: `${r.kind === "sea-lane" ? "Ships begin to sail" : "A road is laid"} between ${s.settlements[r.a]!.name} and ${s.settlements[r.b]!.name}${r.goods.length ? `, carrying ${r.goods.slice(0, 3).join(", ")}` : ""}.`,
        cell: r.path[Math.floor(r.path.length / 2)] ?? null,
        settlements: [r.a, r.b],
        importance: 1,
      });
    });
  return routes;
}
