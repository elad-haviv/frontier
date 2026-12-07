import { describe, expect, it } from "vitest";
import type { Px } from "../findAreas/contour.ts";
import { Engine } from "../findPaths/engine.ts";
import { Painter, rgb } from "../findPaths/paint.ts";
import { type BuildPlace, buildHeights, smoothFill } from "./build.ts";
import { findHints, type HintPicture, LIKELY } from "./find.ts";
import { hillMark, ISLAND, island, ticksAlong } from "./synthetic.ts";
import { DEFAULT_SETTINGS, type FoundHint, type PxHint } from "./types.ts";

// Stage 40: cliffs from hachures, hills from hill marks, and the thin-plate fill.
// See docs/designs/stage-40-height-map-cliffs-and-peaks.md.

function look(p: Painter): { src: HintPicture; place: BuildPlace } {
  const { pic, ink } = p.looked();
  const engine = new Engine(pic, ink);
  const ground = engine.pictureGround!;
  return {
    src: {
      pic,
      ground,
      trace: (at) => engine.trace({ at, end: null, eps: 1, curved: false, branches: true }),
    },
    place: { w: pic.w, h: pic.h, water: ground.water, ww: ground.grid.w, wh: ground.grid.h },
  };
}
const { src, place } = look(island());
const found = findHints(src);
const of = (kind: string, hints: readonly FoundHint[] = found.hints) =>
  hints.filter((h) => h.kind === kind);
const dist = (a: Px, b: Px) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middle = (ring: readonly Px[]): Px => [
  ring.reduce((s, p) => s + p[0], 0) / ring.length,
  ring.reduce((s, p) => s + p[1], 0) / ring.length,
];
/** A small island of its own, with only what a test paints on it. */
function plainIsland(paint: (p: Painter) => void): FoundHint[] {
  const p = new Painter(320, 220, rgb("#aac5c4"));
  p.where((x, y) => ((x - 160) / 140) ** 2 + ((y - 110) / 90) ** 2 < 1, rgb("#ded2a2"));
  const ring: [number, number][] = [];
  for (let k = 0; k <= 120; k++) {
    const a = (k / 120) * Math.PI * 2;
    ring.push([160 + 140 * Math.cos(a), 110 + 90 * Math.sin(a)]);
  }
  p.line(ring, 2, rgb("#3c2f21"));
  paint(p);
  return findHints(look(p).src).hints;
}
const brown = rgb("#4a3a2a");

describe("cliffs from hachures", () => {
  it("finds the hachured line as a cliff, high on the side its ticks hang from", () => {
    const cliffs = of("cliff");
    expect(cliffs).toHaveLength(1);
    const cliff = cliffs[0]!;
    const line = cliff.points!;
    // Along the painted edge, end to end.
    for (const p of line) {
      const nearest = Math.min(
        ...ISLAND.cliff.slice(1).map((b, i) => {
          const a = ISLAND.cliff[i]!;
          const t = Math.max(
            0,
            Math.min(
              1,
              ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / dist(a, b) ** 2,
            ),
          );
          return dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }),
      );
      expect(nearest).toBeLessThan(3);
    }
    expect(dist(line[0]!, ISLAND.cliff[0]!)).toBeLessThan(12);
    expect(dist(line.at(-1)!, ISLAND.cliff.at(-1)!)).toBeLessThan(12);
    // The ticks hang south, on its right as it runs west to east: high on its left, the north.
    expect(line[0]![0]).toBeLessThan(line.at(-1)![0]);
    expect(cliff.flip).toBeUndefined();
    expect(cliff.why).toMatch(/^\d+ short ticks in a row along a line, all on its south side/);
    expect(cliff.why).toMatch(/high on its north side\.$/);
  });

  it("always waits for review (decision 3)", () => {
    expect(of("cliff")[0]!.conf).toBeLessThan(LIKELY);
  });

  it("finds it drawn the other way, and turns the line so its ticks are on the right", () => {
    const hints = plainIsland((p) => {
      const line: Px[] = [
        [220, 100],
        [100, 104],
      ];
      p.line(line as [number, number][], 1.6, brown);
      // Drawn east to west, ticks on its right: north.
      for (const t of ticksAlong(line, 4.5, 6)) p.line(t as [number, number][], 1, brown);
    });
    const cliff = of("cliff", hints)[0]!;
    expect(cliff).toBeDefined();
    expect(cliff.points![0]![0]).toBeGreaterThan(cliff.points!.at(-1)![0]);
    expect(cliff.why).toMatch(/all on its north side: hachures\. A cliff, high on its south side/);
  });

  it("takes neither shore ripples nor crossed hatching nor a bare line for a cliff", () => {
    // The island's own ripples off the south-west coast are not one.
    expect(of("cliff").every((c) => c.points!.every((p) => p[1] < 262))).toBe(true);
    const hints = plainIsland((p) => {
      // A bare line.
      p.line(
        [
          [90, 70],
          [200, 76],
        ],
        1.6,
        brown,
      );
      // Ticks on both sides: crossed hatching.
      const line: Px[] = [
        [100, 150],
        [210, 146],
      ];
      p.line(line as [number, number][], 1.6, brown);
      for (const t of ticksAlong(line, 4.5, 6)) p.line(t as [number, number][], 1, brown);
      for (const t of ticksAlong([...line].reverse(), 4.5, 6))
        p.line(t as [number, number][], 1, brown);
      // A hachured row along the shore, inside the coast: painted surf, not a cliff.
      const shore: Px[] = [];
      for (let k = 0; k <= 16; k++) {
        const a = Math.PI * (1.15 + (k / 16) * 0.3);
        shore.push([160 + 136 * Math.cos(a), 110 + 86 * Math.sin(a)]);
      }
      p.line(shore as [number, number][], 1.4, brown);
      for (const t of ticksAlong(shore, 4.5, 5)) p.line(t as [number, number][], 1, brown);
    });
    expect(of("cliff", hints)).toEqual([]);
  });

  it("leaves the cliff out of the mountain symbols", () => {
    // 14 symbols are painted in the chain; the cliff's ticks and the hill marks are not among them.
    expect(of("highland")[0]!.why).toMatch(/^14 mountain symbols/);
  });
});

describe("hills from hill marks", () => {
  it("finds the hill marks as one zone of rolling ground, in use", () => {
    const hills = of("hills");
    expect(hills).toHaveLength(1);
    const z = hills[0]!;
    expect(dist(middle(z.points!), ISLAND.hills.at)).toBeLessThan(20);
    expect(z.h!).toBeLessThan(z.h2!);
    expect(z.h2!).toBeLessThan(of("highland")[0]!.h!);
    expect(z.conf).toBeGreaterThanOrEqual(LIKELY);
    expect(z.why).toMatch(/^15 hill marks \(⌒, wider than tall, no point\)/);
  });

  it("does not take mountain symbols for hill marks, nor a few marks for hills", () => {
    const hints = plainIsland((p) => {
      for (let k = 0; k < 4; k++) {
        p.line(hillMark(120 + k * 20, 100, 7) as [number, number][], 1.3, brown);
      }
      for (let k = 0; k < 10; k++) {
        const x = 110 + (k % 5) * 22;
        const y = 140 + Math.floor(k / 5) * 18;
        p.line(
          [
            [x - 7, y + 4],
            [x, y - 4],
            [x + 7, y + 4],
          ],
          1.6,
          brown,
        );
      }
    });
    expect(of("hills", hints)).toEqual([]);
  });
});

describe("building with cliffs and hills", () => {
  const hints: PxHint[] = found.hints.map((h, i) => {
    const { conf, why, ...shape } = h;
    void conf;
    void why;
    return { ...shape, id: `h${i}` };
  });
  const built = buildHeights(place, hints, DEFAULT_SETTINGS);
  const at = (b: typeof built, p: Px) =>
    b.heights[
      Math.min(b.h - 1, Math.floor(p[1] / b.cell)) * b.w +
        Math.min(b.w - 1, Math.floor(p[0] / b.cell))
    ]!;

  it("makes the cliff a step along its whole length, and says so", () => {
    expect(built.checks.cliffs).toBe(1);
    expect(built.checks.cliffsStand).toBe(1);
    for (const x of [200, 230, 260]) {
      expect(at(built, [x, 244])).toBeGreaterThan(at(built, [x, 262]) + 0.03);
    }
  });

  it("says when a peak pulls against the cliff", () => {
    const against: PxHint = { id: "pk", kind: "peak", at: [235, 262], h: 0.9, strength: 1 };
    const b = buildHeights(place, [...hints, against], DEFAULT_SETTINGS, 40_000);
    expect(b.checks.cliffs).toBe(1);
    expect(b.checks.cliffsStand).toBe(0);
  });

  it("raises the hills above the plain round them and below the mountains", () => {
    const hills = at(built, ISLAND.hills.at);
    expect(hills).toBeGreaterThan(at(built, [200, 120]));
    expect(hills).toBeLessThan(at(built, ISLAND.summit) - 0.2);
  });

  it("fills by smooth curvature at Normal and Fine, by smooth slope at Draft", () => {
    expect(built.solve).toBe("thin-plate");
    expect(buildHeights(place, hints, { ...DEFAULT_SETTINGS, detail: 1 }, 40_000).solve).toBe(
      "laplace",
    );
  });

  it("builds at Normal inside the time it is given", () => {
    // Under 0.8 s on a desktop for a full picture; the test island is smaller, and the limit only
    // has to catch a change that makes it many times slower on a busy runner.
    expect(built.checks.ms).toBeLessThan(6000);
  });
});

describe("the thin-plate fill", () => {
  // One peak pinned in the middle of a plain held loosely at 0.
  const W = 81;
  const H = 61;
  const c = 30 * W + 40;
  const fillOf = (fill: "laplace" | "thin-plate") =>
    smoothFill(
      W,
      H,
      new Map([[c, 1]]),
      new Float32Array(W * H),
      new Float32Array(W * H).fill(0.002),
      fill,
    );
  /** How sharply the land bends at the summit: the summit above the mean of the cells round it. */
  const bend = (f: Float32Array) => f[c]! - (f[c - 1]! + f[c + 1]! + f[c - W]! + f[c + W]!) / 4;

  it("rounds a peak where the smooth slope makes a cone", () => {
    const laplace = fillOf("laplace");
    const thin = fillOf("thin-plate");
    // The cone's summit is a cusp; the thin plate's is rounded, its bend far smaller.
    expect(bend(thin)).toBeLessThan(0.05);
    expect(bend(laplace)).toBeGreaterThan(bend(thin) * 4);
    // Its shoulders are fuller: the land a little way off is higher.
    expect(thin[c + 4]!).toBeGreaterThan(laplace[c + 4]!);
  });

  it("falls away from the peak without rings", () => {
    const thin = fillOf("thin-plate");
    for (let x = 41; x < W; x++) {
      expect(thin[30 * W + x]!).toBeLessThanOrEqual(thin[30 * W + x - 1]! + 1e-4);
    }
  });
});
