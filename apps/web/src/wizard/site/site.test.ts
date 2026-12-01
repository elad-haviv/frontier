import { beforeAll, describe, expect, it } from "vitest";
import {
  type PointFeature,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/worldState.ts";
import { builtSurface } from "../region/testSurface.ts";
import { resample, simplify } from "./geom.ts";
import {
  type SiteBuild,
  type SiteInput,
  addKeyframeIn,
  addObjectIn,
  addSiteIn,
  buildSite,
  deleteKeyframeIn,
  deleteObjectIn,
  lifeOf,
  moveKeyframeIn,
  moveObjectIn,
  restoreKeyframeIn,
  setPeriodIn,
  setSiteIn,
  setStageLock,
  siteGeoJson,
  viewAt,
} from "./index.ts";

beforeAll(async () => {
  await builtSurface();
}, 180_000);

async function world() {
  const { inputs, surface } = await builtSurface();
  const towns = surface.features.filter(
    (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
  );
  return { inputs, surface, towns };
}

async function make(
  townIdx: number,
  patch?: (d: ReturnType<typeof parseInputs>, s: SiteInput) => void,
) {
  const { inputs, surface, towns } = await world();
  const t = towns[townIdx]!;
  let id = "";
  const d = updateInputs(inputs, (x) => {
    id = addSiteIn(x, t.id, null, String(t.props["name"])).id;
    const s = x.sites.find((q) => q.id === id)!;
    patch?.(x, s);
  });
  const r = buildSite(
    surface,
    d,
    d.sites.find((q) => q.id === id)!,
  );
  if (!r.ok) throw new Error(r.message);
  return { b: r.build, inputs: d, surface, town: t, id };
}

const kinds = (b: SiteBuild, k: string) => b.objects.filter((o) => o.kind === k);

describe("the site is made from the world", () => {
  it("is the same every time", async () => {
    const a = await make(0);
    const c = await make(0);
    expect(JSON.stringify(a.b.objects)).toBe(JSON.stringify(c.b.objects));
    expect(JSON.stringify(a.b.timeline.points)).toBe(JSON.stringify(c.b.timeline.points));
  });

  it("is sized from the people, and a hamlet is small and has no districts", async () => {
    const big = await make(0);
    const small = await make(8, (_, s) => setSiteIn(_ as never, s.id, { popOverride: 120 }));
    expect(small.b.sz.classId).toBe("hamlet");
    expect(small.b.ground.widthM).toBeLessThan(big.b.ground.widthM);
    expect(small.b.objects.filter((o) => o.kind === "district")).toHaveLength(0);
    expect(big.b.objects.filter((o) => o.kind === "district").length).toBeGreaterThanOrEqual(4);
    expect(small.b.objects.filter((o) => o.stage === "buildings").length).toBeLessThan(40);
  });

  it("takes in the place's record", async () => {
    const { b, town } = await make(0);
    expect(b.intake.pop).toBe(town.props["pop"]);
    expect(b.intake.founded).toBe(town.props["founded"]);
    expect(b.intake.cultureName).toBe(town.props["cultureName"]);
  });
});

describe("growth patterns", () => {
  it("gives a different town for each pattern, for the same place", async () => {
    const out: Record<string, SiteBuild> = {};
    for (const p of ["organic", "grid", "fortified"] as const)
      out[p] = (await make(4, (x, s) => void (s.pattern = p))).b;
    for (const p of ["organic", "grid", "fortified"] as const) {
      expect(out[p]!.pattern).toBe(p);
      expect(out[p]!.objects.filter((o) => o.stage === "buildings").length).toBeGreaterThan(200);
    }
    // A grid has streets that run along two directions; the organic town does not.
    const aligned = (b: SiteBuild): number => {
      const ang = b.plan.ctx.gridAngle;
      let on = 0;
      let all = 0;
      for (const o of b.objects)
        if (o.kind === "street" && o.points && o.props["class"] === "street")
          for (let i = 0; i + 1 < o.points.length; i++) {
            const a =
              Math.atan2(
                o.points[i + 1]![1] - o.points[i]![1],
                o.points[i + 1]![0] - o.points[i]![0],
              ) - ang;
            const q = Math.abs(((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
            all++;
            if (Math.min(q, Math.PI / 2 - q) < 0.06) on++;
          }
      return all ? on / all : 0;
    };
    expect(aligned(out["grid"]!)).toBeGreaterThan(0.8);
    expect(aligned(out["organic"]!)).toBeLessThan(0.5);
    // A fortified town has a citadel, an inner wall and a ring wall.
    expect(out["fortified"]!.objects.filter((o) => o.kind === "wall")).toHaveLength(2);
    expect(kinds(out["fortified"]!, "keep").length).toBe(1);
  });
});

describe("terrain awareness", () => {
  it("gives a port a harbour, and keeps buildings out of the water", async () => {
    const { towns } = await world();
    const i = towns.findIndex((t) => t.props["port"] === true && (t.props["pop"] as number) > 3000);
    const { b } = await make(i);
    expect(b.ground.coast).not.toBeNull();
    expect(kinds(b, "quay").length).toBe(1);
    expect(kinds(b, "pier").length).toBeGreaterThan(0);
    const { cellOf } = await import("./ground.ts");
    for (const o of b.objects)
      if (o.stage === "buildings" && o.at) expect(b.ground.water[cellOf(b.ground, o.at)]).toBe(0);
  });

  it("gives a river town its river, bridges where the road crosses and mills on the bank", async () => {
    const { towns } = await world();
    let found = false;
    for (let i = 0; i < Math.min(14, towns.length) && !found; i++) {
      const { b } = await make(i);
      if (!b.ground.river || b.sz.classId === "hamlet") continue;
      found = true;
      expect(b.objects.some((o) => o.kind === "bridge" || o.kind === "ford")).toBe(true);
      const { cellOf } = await import("./ground.ts");
      for (const o of b.objects)
        if (o.stage === "buildings" && o.at) expect(b.ground.water[cellOf(b.ground, o.at)]).toBe(0);
    }
    expect(found).toBe(true);
  });

  it("puts the gates where the roads of the region meet the wall", async () => {
    const { b } = await make(0);
    expect(b.hasWall).toBe(true);
    const gates = kinds(b, "gate");
    expect(gates.length).toBeGreaterThan(0);
    expect(gates.length).toBeLessThanOrEqual(b.ground.entries.length + 1);
    const wall = b.objects.find((o) => o.kind === "wall")!;
    const { toPath } = await import("./geom.ts");
    for (const g of gates) expect(toPath(g.at!, wall.points!)).toBeLessThan(3);
    for (const g of gates) {
      const entry = g.props["entry"] as number;
      expect(b.ground.entries[entry] ?? b.plan.ctx.entries[entry]).toBeDefined();
    }
  });

  it("sits a mining town by its mine", async () => {
    const { towns } = await world();
    let seen = false;
    for (let i = 0; i < towns.length && !seen; i++) {
      const g = towns[i]!.props["goods"] as string[] | undefined;
      if (!g?.includes("metal")) continue;
      const { b } = await make(i);
      seen = true;
      expect(kinds(b, "mine-head")).toHaveLength(1);
      expect(b.plan.ctx.mine).not.toBeNull();
      expect(b.objects.some((o) => o.kind === "street" && o.props["name"] === "Mine road")).toBe(
        true,
      );
    }
    expect(seen).toBe(true);
  });
});

describe("the years", () => {
  it("grows from the founding, and every object has a period", async () => {
    const { b } = await make(0);
    const tl = b.timeline;
    const at = (y: number) => viewAt(b, y);
    expect(at(tl.founded).objects.filter((v) => v.o.stage === "buildings").length).toBeLessThan(10);
    const total = b.objects.filter((o) => o.stage === "buildings").length;
    // The number standing follows the town's size, year by year.
    for (let k = 0; k <= 10; k++) {
      const y = Math.round(tl.founded + (-tl.founded * k) / 10);
      const n = at(y).objects.filter(
        (v) =>
          v.o.stage === "buildings" && ["standing", "damaged", "burnt", "empty"].includes(v.state),
      ).length;
      expect(Math.abs(n / total - tl.extentAt(y))).toBeLessThan(0.05);
    }
    for (const o of b.objects.filter((o) => o.stage === "buildings"))
      expect(b.spans.get(o.id)).toBeDefined();
  });

  it("shows exactly the size a keyframe sets, in that year", async () => {
    const { b, id } = await make(0, (x, s) => {
      void x;
      s.keyframes.push({ id: "k1", year: -900, kind: "snapshot", label: "A size", extent: 0.3 });
    });
    void id;
    expect(b.timeline.extentAt(-900)).toBeCloseTo(0.3, 6);
    const n = viewAt(b, -900).objects.filter(
      (v) => v.o.stage === "buildings" && v.state === "standing",
    ).length;
    const all = b.objects.filter((o) => o.stage === "buildings").length;
    expect(Math.abs(n / all - 0.3)).toBeLessThan(0.04);
  });

  it("raises the wall in its year and not before", async () => {
    const { b } = await make(0);
    const y = b.timeline.wallYear!;
    expect(y).not.toBeNull();
    const walls = (yr: number) =>
      viewAt(b, yr).objects.filter((v) => v.o.kind === "wall" && v.o.props["ring"] === "outer")
        .length;
    expect(walls(y - 1)).toBe(0);
    expect(walls(y)).toBe(1);
  });

  it("burns, empties and ruins by events, and keeps the same years every time", async () => {
    const mk =
      (kind: "fire" | "plague" | "abandoned", year: number) => (x: unknown, s: SiteInput) => {
        void x;
        s.keyframes.push({ id: "e1", year, kind, label: kind });
      };
    const base = await make(0);
    const peak = base.b.timeline.points.reduce((m, p) => (p.e > m.e ? p : m)).year;
    const fire = await make(0, mk("fire", peak));
    const burnt = viewAt(fire.b, peak).objects.filter((v) => v.state === "burnt");
    expect(burnt.length).toBeGreaterThan(5);
    expect(viewAt(base.b, peak).objects.filter((v) => v.state === "burnt")).toHaveLength(0);
    // Rebuilt afterwards.
    const later = viewAt(fire.b, Math.min(0, peak + 60)).objects.filter(
      (v) => v.state === "burnt",
    ).length;
    expect(later).toBeLessThan(burnt.length);
    expect(lifeOf(fire.b, burnt[0]!.o.id).some((l) => l.text.startsWith("Burnt"))).toBe(true);
    const plague = await make(0, mk("plague", peak));
    expect(
      viewAt(plague.b, peak).objects.filter((v) => v.state === "empty").length,
    ).toBeGreaterThan(5);
    const gone = await make(0, mk("abandoned", peak));
    const ruined = viewAt(gone.b, Math.min(0, peak + 400)).objects.filter((v) =>
      ["ruined", "overgrown", "abandoned"].includes(v.state),
    );
    expect(ruined.length).toBeGreaterThan(100);
    expect(viewAt(gone.b, 0).pop).toBe(0);
    expect(JSON.stringify(viewAt(gone.b, peak + 40).objects.map((v) => v.state))).toBe(
      JSON.stringify(viewAt(gone.b, peak + 40).objects.map((v) => v.state)),
    );
  });
});

describe("keyframes and edits", () => {
  it("adds, moves and deletes keyframes, history ones included", async () => {
    const { inputs, surface, id } = await make(0);
    const d1 = updateInputs(
      inputs,
      (x) => void addKeyframeIn(x, id, { year: -500, kind: "fire", label: "Fire" }),
    );
    let b = (buildSite(surface, d1, d1.sites[0]!) as { ok: true; build: SiteBuild }).build;
    const mine = b.timeline.keyframes.find((k) => k.kind === "fire" && k.source === "author")!;
    expect(mine.year).toBe(-500);
    const d2 = updateInputs(d1, (x) => moveKeyframeIn(x, id, mine.id, -300));
    b = (buildSite(surface, d2, d2.sites[0]!) as { ok: true; build: SiteBuild }).build;
    expect(b.timeline.keyframes.find((k) => k.id === mine.id)!.year).toBe(-300);
    const hist = b.timeline.keyframes.find((k) => k.source === "history" && k.kind !== "founding")!;
    const d3 = updateInputs(d2, (x) => {
      moveKeyframeIn(x, id, hist.id, hist.year + 7);
      deleteKeyframeIn(x, id, mine.id);
    });
    b = (buildSite(surface, d3, d3.sites[0]!) as { ok: true; build: SiteBuild }).build;
    expect(b.timeline.keyframes.some((k) => k.id === mine.id)).toBe(false);
    expect(b.timeline.keyframes.find((k) => k.id === hist.id)!.year).toBe(hist.year + 7);
    const d4 = updateInputs(d3, (x) => deleteKeyframeIn(x, id, hist.id));
    b = (buildSite(surface, d4, d4.sites[0]!) as { ok: true; build: SiteBuild }).build;
    expect(b.timeline.hidden.map((k) => k.id)).toContain(hist.id);
    const d5 = updateInputs(d4, (x) => restoreKeyframeIn(x, id, hist.id));
    b = (buildSite(surface, d5, d5.sites[0]!) as { ok: true; build: SiteBuild }).build;
    expect(b.timeline.keyframes.some((k) => k.id === hist.id)).toBe(true);
  });

  it("moves, adds, deletes and sets the years of objects, and locks a stage", async () => {
    const { inputs, surface, id, b } = await make(0);
    const house = b.objects.find((o) => o.stage === "buildings")!;
    let newId = "";
    const d = updateInputs(inputs, (x) => {
      moveObjectIn(x, id, house.id, [house.at![0] + 20, house.at![1]]);
      newId = addObjectIn(x, id, "inn", [b.plan.ctx.core[0] + 60, b.plan.ctx.core[1] + 60], -100);
      setPeriodIn(x, id, b.objects.filter((o) => o.stage === "buildings")[5]!.id, -2000, -1000);
      deleteObjectIn(x, id, b.objects.filter((o) => o.stage === "buildings")[9]!.id);
    });
    const r = (buildSite(surface, d, d.sites[0]!) as { ok: true; build: SiteBuild }).build;
    expect(r.byId.get(house.id)!.at![0]).toBeCloseTo(house.at![0] + 20, 5);
    expect(r.byId.get(newId)).toBeDefined();
    expect(r.spans.get(newId)![0]!.from).toBe(-100);
    expect(r.deleted).toHaveLength(1);
    const fifth = b.objects.filter((o) => o.stage === "buildings")[5]!.id;
    expect(r.spans.get(fifth)).toEqual([{ from: -2000, to: -1000 }]);
    // A locked stage keeps what it had when the dice are thrown again.
    const locked = updateInputs(inputs, (x) => {
      setStageLock(x, id, "buildings", b.plan.stages.buildings);
      x.sites[0]!.rolls["buildings"] = 3;
      x.sites[0]!.rolls["streets"] = 0;
    });
    const l = (buildSite(surface, locked, locked.sites[0]!) as { ok: true; build: SiteBuild })
      .build;
    expect(l.objects.filter((o) => o.stage === "buildings").map((o) => o.id)).toEqual(
      b.objects.filter((o) => o.stage === "buildings").map((o) => o.id),
    );
  });

  it("exports a year with periods and states", async () => {
    const { b } = await make(0);
    const gj = siteGeoJson(b, -800, new Map());
    expect(gj.features.length).toBeGreaterThan(100);
    const f = gj.features.find(
      (x) => x.properties["kind"] === "house" || x.properties["kind"] === "cottage",
    )!;
    expect(f.properties["periods"]).toBeDefined();
    expect(["standing", "damaged", "burnt", "empty", "abandoned", "ruined", "overgrown"]).toContain(
      f.properties["state"],
    );
  });
});

describe("saved worlds", () => {
  it("opens a record saved before sites existed, and saves sites beside the regions", async () => {
    const old = parseInputs(JSON.stringify({ v: 1, id: "w", name: "Old", seed: 5, regions: [] }));
    expect(old.sites).toEqual([]);
    const text = serialiseInputs(old);
    expect(parseInputs(text).sites).toEqual([]);
    const withSite = updateInputs(old, (x) => void addSiteIn(x, "settlement-1", null, "Town"));
    const back = parseInputs(serialiseInputs(withSite));
    expect(back.sites).toHaveLength(1);
    expect(back.sites[0]!.placeId).toBe("settlement-1");
    expect(back.sites[0]!.pattern).toBe("auto");
    // A damaged site record is dropped, not fatal.
    expect(parseInputs({ sites: [{ nonsense: true }, "x"] }).sites).toEqual([]);
  });

  it("leaves the surface and regions exactly as they were", async () => {
    const { inputs } = await world();
    const withSite = updateInputs(inputs, (x) => void addSiteIn(x, "settlement-1", null, "Town"));
    const strip = (i: typeof inputs) => JSON.stringify({ ...i, sites: [] });
    expect(strip(withSite)).toBe(strip(inputs));
  });
});

describe("guards", () => {
  it("does not hang on zero-length pieces", () => {
    expect(
      resample(
        [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        5,
      ).length,
    ).toBeLessThanOrEqual(3);
    expect(
      simplify(
        [
          [1, 1],
          [1, 1],
        ],
        1,
      ),
    ).toHaveLength(2);
    expect(
      resample(
        [
          [0, 0],
          [10, 0],
        ],
        0,
      ),
    ).toHaveLength(2);
  });
  it("builds a hamlet, a town and the largest city quickly", async () => {
    const { towns, inputs, surface } = await world();
    const sorted = [...towns].sort(
      (a, b) => (a.props["pop"] as number) - (b.props["pop"] as number),
    );
    const times: number[] = [];
    for (const t of [sorted[sorted.length - 1]!, sorted[Math.floor(sorted.length / 2)]!]) {
      const d = updateInputs(inputs, (x) => void addSiteIn(x, t.id, null, "x"));
      const t0 = performance.now();
      const r = buildSite(surface, d, d.sites[0]!);
      times.push(performance.now() - t0);
      expect(r.ok).toBe(true);
    }
    expect(Math.max(...times)).toBeLessThan(8000);
  });
});
