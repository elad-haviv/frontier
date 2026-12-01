import { describe, expect, it } from "vitest";
import { cellAt, makeGrid, sample } from "../core/grid.ts";
import { type Feature, type PointFeature, updateInputs } from "../core/worldState.ts";
import { type Vec3, angleBetween, latLonToVec, normalise } from "../core/util.ts";
import { planRoute } from "../travel/model.ts";
import {
  addInRegion,
  addRegionIn,
  deleteInRegion,
  moveInRegion,
  regionById,
  regionOutline,
  rollStage,
  setPlaceLock,
  setStageLock,
  stageStatus,
} from "./edits.ts";
import { buildRegion, detailAt, detailOctaves } from "./generate.ts";
import { localCellAt, makeLocalGrid } from "./local.ts";
import { parseInputs, serialiseInputs } from "../core/worldState.ts";
import { builtSurface } from "./testSurface.ts";

const sum = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0);

async function setup(widthKm = 500, onRiver = false) {
  const { inputs, surface } = await builtSurface();
  // The middle of the settlement with the most settlements round it: a region with something in it.
  const towns = surface.features.filter(
    (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
  );
  expect(towns.length).toBeGreaterThan(3);
  let centre = towns[0]!.position as Vec3;
  if (onRiver) {
    const rivers = surface.features.filter((f) => f.kind === "river" && f.geom === "path");
    const longest = rivers.reduce((a, b) =>
      a.geom === "path" && b.geom === "path" && b.points.length > a.points.length ? b : a,
    );
    if (longest.geom === "path")
      centre = longest.points[Math.floor(longest.points.length / 2)] as Vec3;
  }
  let id = "";
  const d = updateInputs(inputs, (x) => {
    id = addRegionIn(x, centre, widthKm).id;
  });
  return { inputs: d, surface, id, centre };
}

describe("the grid of a region", () => {
  it("finds the cell of its own centres and nothing outside", () => {
    const g = makeLocalGrid(latLonToVec(0.4, 1.1), 500, 40, 6371);
    for (const i of [0, 39, 780, 1599]) {
      expect(localCellAt(g, [g.x[i]!, g.y[i]!, g.z[i]!])).toBe(i);
    }
    expect(localCellAt(g, latLonToVec(0.4 + 0.2, 1.1))).toBe(-1);
    expect(localCellAt(g, latLonToVec(-0.4, 1.1 + Math.PI))).toBe(-1);
  });
  it("has the area and the width it was asked for", () => {
    const g = makeLocalGrid(latLonToVec(1.2, -2), 600, 50, 6371);
    const km2 = sum(g.area) * 6371 * 6371;
    expect(km2 / (600 * 600)).toBeGreaterThan(0.97);
    expect(km2 / (600 * 600)).toBeLessThan(1.03);
    // The neighbours of a middle cell are its eight; a corner has itself where there is none.
    const c = 25 * 50 + 25;
    expect(Array.from(g.nbr8.slice(c * 8, c * 8 + 8)).every((j) => j !== c)).toBe(true);
    expect(g.nbr8[0 * 8 + 1]).toBe(0);
  });
  it("works at a pole", () => {
    const g = makeLocalGrid([0, 1, 0], 300, 20, 6371);
    expect(localCellAt(g, [g.x[5]!, g.y[5]!, g.z[5]!])).toBe(5);
  });
});

describe("detail from the seed and the place", () => {
  it("is the same at the same place, whoever asks", () => {
    const p = latLonToVec(0.7, 0.2);
    expect(detailAt(5, p, 5)).toBe(detailAt(5, p, 5));
    expect(detailAt(5, p, 5)).not.toBe(detailAt(6, p, 5));
  });
  it("shows more octaves on a finer grid", () => {
    expect(detailOctaves(2 / 6371)).toBeGreaterThan(detailOctaves(10 / 6371));
  });
});

describe("a region is the surface, finer", () => {
  it("keeps the coast, the heights, the borders and the places of the surface", async () => {
    const { inputs, surface, id } = await setup();
    const spec = regionById(inputs, id)!;
    const r = buildRegion(surface, inputs, spec)!;
    expect(r).toBeTruthy();
    const sg = makeGrid(surface.n);
    const sHeight = (surface.rasters["erosion.height"] ??
      surface.rasters["height.v0"]) as Float32Array;
    const sea = inputs.planet.seaLevelM;
    const g = r.grid;
    // Coast: land and sea agree with the surface's nearest cell, except right at the shore.
    let agree = 0;
    let far = 0;
    const meanBy = new Map<number, { s: number; n: number }>();
    for (let i = 0; i < g.count; i++) {
      const c = cellAt(sg, g.x[i]!, g.y[i]!, g.z[i]!);
      const m = meanBy.get(c) ?? { s: 0, n: 0 };
      m.s += r.height[i]!;
      m.n++;
      meanBy.set(c, m);
      if (Math.abs(sHeight[c]! - sea) > 400) {
        far++;
        if (sHeight[c]! > sea === r.height[i]! > sea) agree++;
      }
    }
    expect(far).toBeGreaterThan(100);
    expect(agree / far).toBeGreaterThan(0.93);
    // Heights: the mean of the region inside a surface cell is that cell's height, give or take.
    const errs: number[] = [];
    for (const [c, m] of meanBy) if (m.n >= 30) errs.push(Math.abs(m.s / m.n - sHeight[c]!));
    errs.sort((a, b) => a - b);
    expect(errs.length).toBeGreaterThan(2);
    expect(errs[Math.floor(errs.length / 2)]!).toBeLessThan(120);
    // Detail was added: the region is rougher than a smooth read of the surface would be.
    let rough = 0;
    for (let i = 0; i < g.count; i++) rough += Math.abs(r.height[i]! - r.height[g.nbr8[i * 8]!]!);
    expect(rough / g.count).toBeGreaterThan(0.5);
    // Borders: the owner of a cell is the surface's owner of about the same place.
    const sState = surface.rasters["civilisations.state"] as Uint8Array;
    let same = 0;
    let land = 0;
    for (let i = 0; i < g.count; i++) {
      if (r.height[i]! <= sea) continue;
      land++;
      if (r.state[i] === sState[cellAt(sg, g.x[i]!, g.y[i]!, g.z[i]!)]) same++;
    }
    expect(same / land).toBeGreaterThan(0.8);
    // Places: every surface settlement standing in the patch is there, with the same id.
    const inside = surface.features.filter(
      (f) =>
        f.kind === "settlement" &&
        f.geom === "point" &&
        f.props["ruin"] !== true &&
        localCellAt(g, f.position as Vec3) >= 0,
    );
    expect(inside.length).toBeGreaterThan(0);
    const ids = new Set(r.features.map((f) => f.id));
    let found = 0;
    for (const f of inside) if (ids.has(f.id)) found++;
    expect(found / inside.length).toBeGreaterThan(0.85);
    expect(r.carried).toBeGreaterThan(0);
  });

  it("carries the surface's rivers in", async () => {
    const { inputs, surface, id } = await setup(500, true);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const g = r.grid;
    let pts = 0;
    let hit = 0;
    for (const f of surface.features) {
      if (f.kind !== "river" || f.geom !== "path") continue;
      const dense: Vec3[] = [];
      for (let k = 0; k + 1 < f.points.length; k++) {
        const a = f.points[k] as Vec3;
        const b = f.points[k + 1] as Vec3;
        for (let t = 0; t < 12; t++) {
          const w = t / 12;
          dense.push(
            normalise([
              a[0] + (b[0] - a[0]) * w,
              a[1] + (b[1] - a[1]) * w,
              a[2] + (b[2] - a[2]) * w,
            ]),
          );
        }
      }
      for (const p of dense) {
        const c = localCellAt(g, p);
        if (c < 0 || r.height[c]! <= r.seaLevelM) continue;
        pts++;
        const x = c % g.side;
        const y = Math.floor(c / g.side);
        let near = false;
        for (let dy = -3; dy <= 3 && !near; dy++)
          for (let dx = -3; dx <= 3 && !near; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < g.side && yy < g.side && r.river[yy * g.side + xx])
              near = true;
          }
        if (near) hit++;
      }
    }
    expect(pts).toBeGreaterThan(30);
    expect(hit / pts).toBeGreaterThan(0.7);
    // And the region has rivers of its own: a small share of the land, not all of it.
    let land = 0;
    let riv = 0;
    for (let i = 0; i < g.count; i++) {
      if (r.height[i]! > r.seaLevelM) land++;
      if (r.river[i]) riv++;
    }
    expect(riv / land).toBeLessThan(0.2);
  });

  it("is the same every time, and ids do not move", async () => {
    const { inputs, surface, id } = await setup();
    const spec = regionById(inputs, id)!;
    const a = buildRegion(surface, inputs, spec)!;
    const b = buildRegion(surface, inputs, spec)!;
    expect(Array.from(b.height)).toEqual(Array.from(a.height));
    expect(b.features.map((f) => f.id)).toEqual(a.features.map((f) => f.id));
    // Through a save and a load, too.
    const again = parseInputs(serialiseInputs(inputs));
    const c = buildRegion(surface, again, regionById(again, id)!)!;
    expect(c.features.map((f) => f.id)).toEqual(a.features.map((f) => f.id));
  });

  it("agrees with a region that overlaps it", async () => {
    const { inputs, surface, id, centre } = await setup(400);
    const a = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    // The same size, moved a quarter of the way over.
    const g = a.grid;
    const shifted: Vec3 = [g.x[50 * 96 + 70]!, g.y[50 * 96 + 70]!, g.z[50 * 96 + 70]!];
    const d2 = updateInputs(inputs, (x) => {
      x.regions = [];
      addRegionIn(x, shifted, 400);
    });
    const b = buildRegion(surface, d2, d2.regions[0]!)!;
    expect(angleBetween(centre, shifted)).toBeGreaterThan(0);
    const diffs: number[] = [];
    for (let i = 0; i < b.grid.count; i += 7) {
      const v: Vec3 = [b.grid.x[i]!, b.grid.y[i]!, b.grid.z[i]!];
      const c = localCellAt(a.grid, v);
      if (c >= 0) diffs.push(Math.abs(a.height[c]! - b.height[i]!));
    }
    expect(diffs.length).toBeGreaterThan(200);
    diffs.sort((x, y) => x - y);
    expect(diffs[Math.floor(diffs.length / 2)]!).toBeLessThan(40);
  });
});

describe("what a region adds", () => {
  it("has villages on land, roads that join them, fields beside them and forts on hills", async () => {
    const { inputs, surface, id } = await setup();
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const g = r.grid;
    const villages = r.made.villages as PointFeature[];
    expect(villages.length).toBeGreaterThan(3);
    for (const v of villages) {
      const c = localCellAt(g, v.position as Vec3);
      expect(r.height[c]!).toBeGreaterThan(r.seaLevelM);
      expect(typeof v.props["name"]).toBe("string");
    }
    // Each village is on, or within two cells of, a road.
    let joined = 0;
    for (const v of villages) {
      const c = localCellAt(g, v.position as Vec3);
      const x = c % g.side;
      const y = Math.floor(c / g.side);
      let near = false;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < g.side && yy < g.side && r.road[yy * g.side + xx])
            near = true;
        }
      if (near) joined++;
    }
    expect(joined / villages.length).toBeGreaterThan(0.9);
    const uses = new Set(Array.from(r.landuse));
    expect(uses.has(2)).toBe(true);
    // Fields are close to people: most field cells lie within 35 km of a place or an unnamed village.
    const places: { position: Vec3 }[] = r.features.filter(
      (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
    );
    for (let k = 0; k + 2 < r.hamlets.positions.length; k += 3)
      places.push({
        position: [
          r.hamlets.positions[k]!,
          r.hamlets.positions[k + 1]!,
          r.hamlets.positions[k + 2]!,
        ],
      });
    let fields = 0;
    let close = 0;
    for (let i = 0; i < g.count; i += 3) {
      if (r.landuse[i] !== 2) continue;
      fields++;
      const v: Vec3 = [g.x[i]!, g.y[i]!, g.z[i]!];
      if (places.some((p) => angleBetween(p.position as Vec3, v) * r.radiusKm < 35)) close++;
    }
    if (fields > 0) expect(close / fields).toBeGreaterThan(0.95);
    // Forts stand on rises: higher than the ground three cells round them.
    const forts = r.made.forts as PointFeature[];
    for (const f of forts) {
      const c = localCellAt(g, f.position as Vec3);
      const x = c % g.side;
      const y = Math.floor(c / g.side);
      let s = 0;
      let k = 0;
      for (let dy = -3; dy <= 3; dy += 3)
        for (let dx = -3; dx <= 3; dx += 3) {
          if (dx === 0 && dy === 0) continue;
          s += r.height[(y + dy) * g.side + x + dx]!;
          k++;
        }
      expect(r.height[c]! - s / k).toBeGreaterThanOrEqual(14);
    }
  });

  it("has the amounts the author asks for", async () => {
    const { inputs, surface, id } = await setup();
    const count = (amount: "few" | "many") => {
      const d = updateInputs(inputs, (x) => void (regionById(x, id)!.settings.villages = amount));
      return buildRegion(surface, d, regionById(d, id)!)!.made.villages.length;
    };
    expect(count("many")).toBeGreaterThan(count("few"));
    const none = updateInputs(inputs, (x) => void (regionById(x, id)!.settings.forts = "none"));
    expect(buildRegion(surface, none, regionById(none, id)!)!.made.forts.length).toBe(0);
  });
});

describe("the edit contract in a region", () => {
  it("overrides, locks, keeps ids and rolls again", async () => {
    const { inputs, surface, id } = await setup();
    const base = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const v = base.made.villages[0]! as PointFeature;
    const others = base.made.villages.slice(1).map((f) => f.id);
    expect(stageStatus(regionById(inputs, id)!, "villages")).toBe("generated");

    // Delete: gone, the rest stay, and the status says edited.
    const del = updateInputs(inputs, (d) => deleteInRegion(d, id, v.id));
    const afterDel = buildRegion(surface, del, regionById(del, id)!)!;
    expect(afterDel.features.some((f) => f.id === v.id)).toBe(false);
    expect(afterDel.made.villages.map((f) => f.id)).toEqual(others);
    expect(stageStatus(regionById(del, id)!, "villages")).toBe("edited");

    // Move: same id, new place.
    const to = (base.made.villages[1]! as PointFeature).position as Vec3;
    const mv = updateInputs(inputs, (d) => moveInRegion(d, id, v.id, to));
    const moved = buildRegion(surface, mv, regionById(mv, id)!)!.features.find(
      (f) => f.id === v.id,
    ) as PointFeature;
    expect(moved.position).toEqual(to);

    // Add: a village of the author's own, which the roads then join.
    const g = base.grid;
    const spot: Vec3 = [g.x[10 * g.side + 10]!, g.y[10 * g.side + 10]!, g.z[10 * g.side + 10]!];
    let ownId = "";
    const ad = updateInputs(
      inputs,
      (d) => void (ownId = addInRegion(d, id, "villages", spot, "Mine")),
    );
    const added = buildRegion(surface, ad, regionById(ad, id)!)!;
    expect(added.features.find((f) => f.id === ownId)).toBeTruthy();
    expect(ad.featureMeta[ownId]?.name).toBe("Mine");

    // Roll again: a different layout. Lock the stage: the roll does nothing.
    const roll = updateInputs(inputs, (d) => rollStage(d, id, "villages"));
    const rolled = buildRegion(surface, roll, regionById(roll, id)!)!.made.villages.map(
      (f) => f.id,
    );
    expect(rolled).not.toEqual(base.made.villages.map((f) => f.id));
    const locked = updateInputs(inputs, (d) => setStageLock(d, id, "villages", base.made.villages));
    expect(stageStatus(regionById(locked, id)!, "villages")).toBe("locked");
    const rolledLocked = updateInputs(locked, (d) => rollStage(d, id, "villages"));
    expect(
      buildRegion(surface, rolledLocked, regionById(rolledLocked, id)!)!.made.villages.map(
        (f) => f.id,
      ),
    ).toEqual(base.made.villages.map((f) => f.id));

    // A locked place stays as it was when the surface or the roll moves things.
    const pin = updateInputs(inputs, (d) => setPlaceLock(d, id, v, true));
    const pinRoll = updateInputs(pin, (d) => rollStage(d, id, "villages"));
    const pinned = buildRegion(surface, pinRoll, regionById(pinRoll, id)!)!;
    expect(pinned.features.find((f) => f.id === v.id)).toBeTruthy();
    // It all survives a save.
    const again = parseInputs(serialiseInputs(pinRoll));
    expect(regionById(again, id)!.pinned[v.id]).toBeTruthy();
    expect(regionById(again, id)!.rolls["villages"]).toBe(1);
  });

  it("draws an outline round the patch", async () => {
    const { inputs, id } = await setup();
    const spec = regionById(inputs, id)!;
    const ring = regionOutline(spec, 6371);
    expect(ring.length).toBe(32);
    const d = ring.map((p) => angleBetween(p, spec.centre as Vec3) * 6371);
    expect(Math.min(...d)).toBeGreaterThan(240);
    expect(Math.max(...d)).toBeLessThan(360);
  });
});

describe("travel in a region", () => {
  it("measures a small patch properly (cells of 2 km are not 0 km apart)", async () => {
    const { inputs, surface, id } = await setup(200);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const places = r.travel.places;
    expect(places.length).toBeGreaterThan(3);
    const a = places[0]!;
    const b = places[places.length - 1]!;
    const x = planRoute(r.travel, {
      from: a.position,
      to: b.position,
      mode: "foot",
      season: "summer",
    });
    expect(x.ok).toBe(true);
    if (!x.ok) return;
    expect(x.km).toBeGreaterThan(x.straightKm * 0.98);
    expect(x.km).toBeLessThan(x.straightKm * 2.5 + 5);
  });

  it("is quicker on a horse and follows the region's roads", async () => {
    const { inputs, surface, id } = await setup();
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const places = r.travel.places.filter((p) => p.kind === "settlement");
    expect(places.length).toBeGreaterThan(4);
    const a = places[0]!;
    const b = [...places].sort(
      (x, y) => angleBetween(y.position, a.position) - angleBetween(x.position, a.position),
    )[0]!;
    const foot = planRoute(r.travel, {
      from: a.position,
      to: b.position,
      mode: "foot",
      season: "summer",
      ends: [a.id, b.id],
    });
    const horse = planRoute(r.travel, {
      from: a.position,
      to: b.position,
      mode: "horse",
      season: "summer",
      ends: [a.id, b.id],
    });
    expect(foot.ok && horse.ok).toBe(true);
    if (!foot.ok || !horse.ok) return;
    expect(horse.days).toBeLessThan(foot.days);
    expect(foot.km).toBeGreaterThan(foot.straightKm * 0.98);
    // Riders keep to the roads where they go the same way: some route of a few uses one.
    let onRoad = 0;
    for (const p of places.slice(1, 7)) {
      const x = planRoute(r.travel, {
        from: a.position,
        to: p.position,
        mode: "horse",
        season: "summer",
        ends: [a.id, p.id],
      });
      if (x.ok) onRoad += x.roadKm;
    }
    expect(onRoad).toBeGreaterThan(0);
    // No place is outside the map.
    expect(
      planRoute(r.travel, { from: a.position, to: [0, 0, 1], mode: "foot", season: "summer" }).ok,
    ).toBe(false);
  });
});

void ({} as Feature);

describe("a region is a country, not a handful of dots", () => {
  it("holds about the people the surface says live there, in towns, named villages and hamlets", async () => {
    const { inputs, surface, id } = await setup(200);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    // The surface's own people over the patch, summed on a grid of its own (not the build's).
    const sg = makeGrid(surface.n);
    const pop = surface.rasters["civilisations.population"] as Float32Array;
    const probe = makeLocalGrid(
      regionById(inputs, id)!.centre as Vec3,
      200,
      48,
      6371 * inputs.planet.radiusEarth,
    );
    let surfacePeople = 0;
    for (let i = 0; i < probe.count; i++)
      surfacePeople +=
        sample(sg, pop, [probe.x[i]!, probe.y[i]!, probe.z[i]!]) * probe.cellKm * probe.cellKm;
    expect(surfacePeople).toBeGreaterThan(100000);
    const named = (r.made.villages as PointFeature[]).reduce(
      (s, f) => s + Number(f.props["pop"]),
      0,
    );
    const towns = r.features
      .filter((f): f is PointFeature => f.kind === "settlement" && f.props["scale"] === "surface")
      .reduce((s, f) => s + Number(f.props["pop"] ?? 0), 0);
    const total = towns + named + r.hamlets.count * r.hamlets.each;
    expect(total / surfacePeople).toBeGreaterThan(0.75);
    expect(total / surfacePeople).toBeLessThan(1.25);
    expect(r.people.total / r.people.surface).toBeGreaterThan(0.75);
    expect(r.people.total / r.people.surface).toBeLessThan(1.25);
  });

  it("has a village every few km on farmland, spaced, with a market town to a few hundred km2", async () => {
    const { inputs, surface, id } = await setup(200);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const km2 = 200 * 200;
    // Many unnamed villages, and named ones at the rate of one to a few hundred km2 of good land.
    expect(r.hamlets.count).toBeGreaterThan(km2 / 60);
    expect(r.hamlets.positions.length / 3).toBeGreaterThan(km2 / 90);
    expect(r.made.villages.length).toBeGreaterThanOrEqual(30);
    expect(r.made.villages.length).toBeLessThanOrEqual(100);
    // No two unnamed villages are closer than 2.5 km.
    const p = r.hamlets.positions;
    for (let a = 0; a < Math.min(300, p.length / 3); a++)
      for (let b = a + 1; b < Math.min(300, p.length / 3); b++) {
        const d =
          angleBetween(
            [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!],
            [p[b * 3]!, p[b * 3 + 1]!, p[b * 3 + 2]!],
          ) * r.radiusKm;
        expect(d).toBeGreaterThan(2.4);
      }
  });

  it("builds a province and a kingdom at normal and fine detail in a few seconds", async () => {
    const { inputs, surface } = await builtSurface(48213, 96);
    const town = surface.features.find((f) => f.kind === "settlement" && f.geom === "point")!;
    const centre = (town as PointFeature).position as Vec3;
    const times: string[] = [];
    for (const [km, n] of [
      [200, 96],
      [200, 144],
      [500, 96],
      [500, 144],
      [1000, 144],
    ] as const) {
      const d = updateInputs(inputs, (x) => void addRegionIn(x, centre, km, n));
      const t0 = performance.now();
      const r = buildRegion(surface, d, d.regions[0]!)!;
      const ms = performance.now() - t0;
      times.push(
        `${km} km at ${n}: ${Math.round(ms)} ms (${r.made.villages.length} named, ${r.hamlets.count} hamlets)`,
      );
      expect(ms).toBeLessThan(n === 144 ? 4000 : 2500);
    }
    console.info(`region build times: ${times.join("; ")}`);
  }, 120000);
});

describe("names and edges of a region", () => {
  it("never reuses a name from the surface or from another region", async () => {
    const { inputs, surface, id, centre } = await setup(500);
    // A second region that overlaps the first and reaches beyond it.
    const east = normalise([centre[0] + 0.02, centre[1], centre[2]]);
    let id2 = "";
    const two = updateInputs(inputs, (x) => void (id2 = addRegionIn(x, east, 400).id));
    const a = buildRegion(surface, two, regionById(two, id)!)!;
    const b = buildRegion(surface, two, regionById(two, id2)!)!;
    const surfaceNames = new Set(
      surface.features.flatMap((f) =>
        typeof f.props["name"] === "string" ? [f.props["name"].toLowerCase()] : [],
      ),
    );
    const own = (r: typeof a) =>
      r.features.filter(
        (f): f is PointFeature => f.geom === "point" && f.props["scale"] !== "surface",
      );
    const namesA = new Map(own(a).map((f) => [f.id, String(f.props["name"]).toLowerCase()]));
    const namesB = new Map(own(b).map((f) => [f.id, String(f.props["name"]).toLowerCase()]));
    expect(namesA.size).toBeGreaterThan(20);
    for (const name of [...namesA.values(), ...namesB.values()])
      expect(surfaceNames.has(name), name).toBe(false);
    // Within a region, and between two, a name belongs to one place.
    expect(new Set(namesA.values()).size).toBe(namesA.size);
    expect(new Set(namesB.values()).size).toBe(namesB.size);
    const byName = new Map<string, string>();
    for (const [pid, name] of namesA) byName.set(name, pid);
    for (const [pid, name] of namesB) {
      const other = byName.get(name);
      if (other !== undefined) expect(other, name).toBe(pid);
    }
    // The same place (the same id, where villages of the two happen to stand together) keeps its name.
    for (const [pid, name] of namesA) if (namesB.has(pid)) expect(namesB.get(pid)).toBe(name);
  });

  it("gives a village the author adds a name at once", async () => {
    const { inputs, surface, id, centre } = await setup(500);
    let added = "";
    const d = updateInputs(inputs, (x) => void (added = addInRegion(x, id, "villages", centre)));
    const r = buildRegion(surface, d, regionById(d, id)!)!;
    const f = r.features.find((x) => x.id === added) as PointFeature;
    expect(String(f.props["name"]).length).toBeGreaterThan(1);
  });

  it("does not draw a biome edge as a straight line along a surface cell", async () => {
    const { inputs, surface, id } = await setup(200);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const s = r.grid.side;
    let longest = 0;
    // Runs of boundary between two kinds of ground along a row or a column of cells.
    for (const vertical of [false, true]) {
      for (let line = 0; line < s - 1; line++) {
        let run = 0;
        for (let k = 0; k < s; k++) {
          const a = vertical ? k * s + line : line * s + k;
          const b = vertical ? k * s + line + 1 : (line + 1) * s + k;
          const edge =
            r.height[a]! > r.seaLevelM && r.height[b]! > r.seaLevelM && r.biome[a] !== r.biome[b];
          run = edge ? run + 1 : 0;
          longest = Math.max(longest, run);
        }
      }
    }
    // A surface cell is about 48 cells wide here: a straight edge would run most of that.
    expect(longest).toBeLessThan(s / 5);
  });
});

describe("the way drawn and the way measured agree", () => {
  it("counts a walk along a village track as a walk on a road, in its own words", async () => {
    const { inputs, surface, id } = await setup(200);
    const r = buildRegion(surface, inputs, regionById(inputs, id)!)!;
    const tracks = r.made.roads.filter(
      (f) => f.geom === "path" && f.props["scale"] === "village" && f.points.length >= 4,
    );
    expect(tracks.length).toBeGreaterThan(2);
    let checked = 0;
    for (const f of tracks.slice(0, 12)) {
      if (f.geom !== "path") continue;
      const a = f.points[0] as Vec3;
      const z = f.points[f.points.length - 1] as Vec3;
      const route = planRoute(r.travel, { from: a, to: z, mode: "foot", season: "summer" });
      if (!route.ok || route.km < 6) continue;
      checked++;
      expect(route.roadKm / route.km, String(f.props["name"])).toBeGreaterThan(0.6);
      // The breakdown names the kinds of road, not one "On a road".
      expect(route.breakdown.some((x) => /road|track/i.test(x.label))).toBe(true);
      expect(route.breakdown.some((x) => x.label === "On a road")).toBe(false);
    }
    expect(checked).toBeGreaterThan(1);
  });
});
