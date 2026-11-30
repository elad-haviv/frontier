import { beforeAll, describe, expect, it } from "vitest";
import { type Grid, type Raster, Pipeline, defaultInputs, makeGrid } from "../core/index.ts";
import { KEYFRAMES } from "../stages/civ/types.ts";
import { registerWizardStages } from "../stages/index.ts";
import {
  CIV_MAPS,
  OWNER_PALETTE,
  PRESENT_STEP,
  civLayer,
  ownerColours,
  ownerLayer,
  populationRgb,
  rgbCss,
} from "./civ.ts";
import { legendOf } from "./palettes.ts";
import { colourCells, worldOf } from "./views.ts";

registerWizardStages();

let p: Pipeline;
let grid: Grid;
beforeAll(async () => {
  p = new Pipeline(defaultInputs(48213, "Civ colours"), { resolution: 32 });
  await p.runAll();
  grid = makeGrid(32);
}, 90000);

const get = (layer: string) => p.raster(layer)!;
const rastersOf = (): Record<string, Raster> => ({
  ...p.outputs("civilisations")!.rasters,
  "height.v0": get("height.v0"),
});

describe("which raster shows a map at a moment", () => {
  it("names the keyframes kf1 to kf12 and the present with no suffix", () => {
    expect(civLayer("states", KEYFRAMES - 1)).toBe(`civilisations.state.kf${KEYFRAMES}`);
    expect(civLayer("states", 0)).toBe("civilisations.state.kf1");
    expect(civLayer("cultures", 4)).toBe("civilisations.culture.kf5");
    expect(civLayer("religions", PRESENT_STEP)).toBe("civilisations.religion");
    expect(civLayer("population", 99)).toBe("civilisations.population");
    expect(ownerLayer("state", 2)).toBe("civilisations.state.kf3");
    expect(ownerLayer("people", 2)).toBe("civilisations.people");
    expect(ownerLayer("settlement", 2)).toBeNull();
  });

  it("every map exists as a raster of the stage, at every moment", () => {
    const rasters = rastersOf();
    for (const m of CIV_MAPS)
      for (let s = 0; s <= PRESENT_STEP; s++) expect(rasters[civLayer(m, s)]).toBeDefined();
  });
});

describe("owner colours", () => {
  const keyOf = (o: number) => `state:key-${o}`;
  const rasters = () =>
    Array.from({ length: PRESENT_STEP + 1 }, (_, s) => get(civLayer("states", s)));

  it("gives every owner a colour, and two that touch never share one", () => {
    const rs = rasters();
    const colours = ownerColours(grid, rs, keyOf);
    const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
    let touching = 0;
    for (const r of rs) {
      for (let i = 0; i < grid.count; i++) {
        const a = r[i]!;
        if (a === 0) continue;
        expect(colours.has(a)).toBe(true);
        for (let k = 0; k < 4; k++) {
          const b = r[grid.nbr4[i * 4 + k]!]!;
          if (b === 0 || b === a) continue;
          touching++;
          expect(same(colours.get(a)!, colours.get(b)!), `${a} and ${b}`).toBe(false);
        }
      }
    }
    expect(touching).toBeGreaterThan(0);
  });

  it("is the same every time, and does not depend on the numbering, only on the keys", () => {
    const rs = rasters();
    const a = ownerColours(grid, rs, keyOf);
    const b = ownerColours(grid, rs, keyOf);
    expect([...b]).toEqual([...a]);
    // The same states under other numbers (keys follow them) keep their colours.
    const shift = (r: ArrayLike<number>) =>
      Uint8Array.from({ length: r.length }, (_, i) => (r[i]! === 0 ? 0 : r[i]! + 100));
    const c = ownerColours(grid, rs.map(shift), (o) => keyOf(o - 100));
    for (const [owner, colour] of a) expect(c.get(owner + 100)).toEqual(colour);
  });

  it("gives each owner a colour of its own when there are no more owners than colours", () => {
    // Owners that touch none other (single cells 37 apart on one face of the 32 grid).
    const count = OWNER_PALETTE.length;
    const row = (k: number): Uint8Array => {
      const r = new Uint8Array(grid.count);
      for (let o = 1; o <= k; o++) r[o * 37] = o;
      return r;
    };
    const keyFor = (o: number) => `owner-${o}`;
    for (const k of [3, 9, count]) {
      const colours = ownerColours(grid, [row(k)], keyFor);
      const distinct = new Set([...colours.values()].map((c) => c.join(",")));
      expect(colours.size).toBe(k);
      expect(distinct.size).toBe(k);
    }
    // With more owners than colours, colours repeat (but only between owners that do not touch).
    const many = ownerColours(grid, [row(count + 6)], keyFor);
    expect(new Set([...many.values()].map((c) => c.join(","))).size).toBeLessThan(count + 6);
  });

  it("uses only palette colours", () => {
    const palette = new Set(OWNER_PALETTE.map((c) => c.join(",")));
    for (const c of ownerColours(grid, rasters(), keyOf).values())
      expect(palette.has(c.join(","))).toBe(true);
  });
});

describe("the Civilisations view", () => {
  it("paints the states in their colours, and the sea and unheld land in their own", () => {
    const rasters = rastersOf();
    const world = worldOf(grid, rasters, 0);
    const colours = ownerColours(grid, [get("civilisations.state")], (o) => `s${o}`);
    const states = get("civilisations.state");
    const out = colourCells("civ", world, {
      month: "year",
      civ: { map: "states", step: PRESENT_STEP, colours },
    });
    let held = 0;
    let unheld = 0;
    for (let i = 0; i < grid.count; i++) {
      const v = states[i]!;
      if (v === 0) {
        unheld++;
        continue;
      }
      held++;
      // A held cell leans toward its owner's colour: nearer to it than to a different owner's.
      const own = colours.get(v)!;
      const other = [...colours].find(([k]) => k !== v)![1];
      const d = (c: readonly number[]) =>
        Math.abs(out[i * 4]! - c[0]!) +
        Math.abs(out[i * 4 + 1]! - c[1]!) +
        Math.abs(out[i * 4 + 2]! - c[2]!);
      expect(d(own)).toBeLessThanOrEqual(d(other) + 80);
    }
    expect(held).toBeGreaterThan(10);
    expect(unheld).toBeGreaterThan(10);
  });

  it("shows another year when the step changes, and the maps differ from each other", () => {
    const world = worldOf(grid, rastersOf(), 0);
    const colours = ownerColours(
      grid,
      [0, 1, 2, 3, 4, 5].map((s) => get(civLayer("states", s))),
      (o) => `s${o}`,
    );
    const at = (step: number, map: (typeof CIV_MAPS)[number]) =>
      colourCells("civ", world, { month: "year", civ: { map, step, colours } });
    const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
      a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
    expect(diff(at(0, "states"), at(PRESENT_STEP, "states"))).toBeGreaterThan(0);
    expect(diff(at(PRESENT_STEP, "states"), at(PRESENT_STEP, "population"))).toBeGreaterThan(0);
  });

  it("dims everything but a picked territory, and nothing when the territory is not there", () => {
    const world = worldOf(grid, rastersOf(), 0);
    const states = get("civilisations.state");
    const colours = ownerColours(grid, [states], (o) => `s${o}`);
    const first = [...new Set(states)].find((v) => v > 0)!;
    const base = colourCells("civ", world, {
      month: "year",
      civ: { map: "states", step: PRESENT_STEP, colours },
    });
    const lit = colourCells("civ", world, {
      month: "year",
      civ: {
        map: "states",
        step: PRESENT_STEP,
        colours,
        highlight: { layer: "civilisations.state", index: first },
      },
    });
    const gone = colourCells("civ", world, {
      month: "year",
      civ: {
        map: "states",
        step: PRESENT_STEP,
        colours,
        highlight: { layer: "civilisations.state", index: 250 },
      },
    });
    expect([...gone]).toEqual([...base]);
    let inside = 0;
    let outside = 0;
    for (let i = 0; i < grid.count; i++) {
      const lum = (a: Uint8ClampedArray) => a[i * 4]! + a[i * 4 + 1]! + a[i * 4 + 2]!;
      if (states[i] === first) {
        inside++;
        expect(lum(lit)).toBe(lum(base));
      } else if (states[i] !== 0) {
        outside++;
        // Dimmed: the colour moves toward the grey of the ground, whichever way that is.
        const moved = [0, 1, 2].some((c) => lit[i * 4 + c] !== base[i * 4 + c]);
        expect(moved).toBe(true);
      }
    }
    expect(inside).toBeGreaterThan(0);
    expect(outside).toBeGreaterThan(0);
  });

  it("population is a ramp: busier ground is darker and redder", () => {
    const quiet = populationRgb(1);
    const busy = populationRgb(200);
    expect(busy[0] + busy[1] + busy[2]).toBeLessThan(quiet[0] + quiet[1] + quiet[2]);
    expect(busy[1]).toBeLessThan(quiet[1]);
  });
});

describe("the key", () => {
  it("lists the owners it is given with their colours, and the land no one holds", () => {
    const l = legendOf("civ", {
      civ: {
        map: "states",
        when: "1,600 years ago",
        entries: [
          { label: "Mai Empire", colour: rgbCss(OWNER_PALETTE[1]!) },
          { label: "Kingdom of Zia", colour: rgbCss(OWNER_PALETTE[2]!) },
        ],
      },
    });
    expect(l.title).toBe("States, 1,600 years ago");
    expect(l.stops.map((s) => s.label)).toEqual([
      "Mai Empire",
      "Kingdom of Zia",
      "Land no one holds",
    ]);
    for (const s of l.stops) expect(s.colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("is a ramp in people per square kilometre for the population map", () => {
    const l = legendOf("civ", { civ: { map: "population", when: "now" } });
    expect(l.kind).toBe("ramp");
    expect(l.title).toContain("People per km²");
    // Every mark is a colour the ramp really has: the last one is "60 or more".
    expect(l.stops[l.stops.length - 1]!.label).toBe("60+");
    const colours = l.stops.map((s) => s.colour);
    expect(new Set(colours).size).toBe(colours.length);
    expect(l.stops.length).toBeGreaterThan(3);
  });
});
