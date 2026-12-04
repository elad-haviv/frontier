import { describe, expect, it } from "vitest";
import {
  DEFAULT_READER,
  GAP,
  LAND,
  type Mark,
  type ReaderSettings,
  SEA,
  findSea,
  maskOf,
  paintDisc,
  readMap,
  readShare,
  positionOf,
  readWords,
  toleranceOf,
} from "./seaReader.ts";
import {
  TITLE_BOX,
  heightMap,
  inLettering,
  landAt,
  lineArtMap,
  paintedMap,
} from "./samplePictures.ts";

const W = 200;
const H = 100;
const painted = paintedMap(W, H);
const lineArt = lineArtMap(W, H);
const at2 = (cls: Uint8Array, w: number, x: number, y: number) => cls[y * w + x]!;
const at = (cls: Uint8Array, x: number, y: number) => cls[y * W + x]!;
/** The click in open sea, bottom left, as shares. */
const SEA_CLICK: [number, number] = [0.03, 0.62];
const read = (extra: Partial<ReaderSettings> = {}): ReaderSettings => ({
  ...DEFAULT_READER,
  seed: SEA_CLICK,
  ...extra,
});

describe("finding the sea", () => {
  it("is all land until the sea is clicked", () => {
    const cls = findSea(painted, DEFAULT_READER);
    expect(cls.every((c) => c === LAND)).toBe(true);
  });

  it("fills the sea from the click and stops at the coast of a coloured map", () => {
    const cls = findSea(painted, read());
    expect(at(cls, 6, 62)).toBe(SEA);
    expect(at(cls, 150, 95)).toBe(SEA);
    expect(at(cls, 60, 50)).toBe(LAND); // the heart of the west continent
    expect(at(cls, 150, 40)).toBe(LAND); // the east continent
    // Almost every sea pixel is found; only the lettering and the compass are not sea.
    let wrong = 0;
    let seaPixels = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (landAt(x, y)) continue;
        seaPixels++;
        if (cls[y * W + x] !== SEA) wrong++;
      }
    expect(wrong / seaPixels).toBeLessThan(0.08);
  });

  it("the tolerance decides how close a colour must be", () => {
    const count = (tolerance: number) =>
      findSea(painted, read({ tolerance })).reduce((n, c) => n + (c === SEA ? 1 : 0), 0);
    expect(count(0.002)).toBeLessThan(count(0.1) / 4);
    expect(count(0.1)).toBeLessThan(count(0.9));
    // Far too loose: the land is taken for sea too.
    expect(at(findSea(painted, read({ tolerance: 0.9 })), 60, 50)).toBe(SEA);
  });

  it("'only what touches' keeps the inside of a coast out of the sea on line art; without it the paper is all sea", () => {
    const touching = findSea(lineArt, read({ touching: true, tolerance: 0.1 }));
    expect(at(touching, 5, 62)).toBe(SEA);
    // Paper inside the coast (between the hatching) is not reached from outside.
    expect(at(touching, 63, 49)).toBe(LAND);
    const all = findSea(lineArt, read({ touching: false, tolerance: 0.1 }));
    expect(at(all, 63, 49)).toBe(SEA);
  });
});

describe("leaving out a box, and brushes", () => {
  it("a box left out is not the map, wherever the sea reader would have put it", () => {
    const box = {
      x0: TITLE_BOX.x0 / 200,
      y0: TITLE_BOX.y0 / 100,
      x1: TITLE_BOX.x1 / 200,
      y1: TITLE_BOX.y1 / 100,
    };
    const without = readMap(painted, read());
    const cls = readMap(painted, read({ marks: [{ kind: "box", rect: box }] }));
    expect(at(cls, 10, 8)).toBe(GAP);
    expect(at(cls, 30, 10)).toBe(GAP);
    expect(at(without, 30, 10)).not.toBe(GAP);
    expect(at(cls, 70, 70)).toBe(without[70 * W + 70]);
    // The title box (cream paper) is not counted as land: the share is closer to the truth without it.
    const truth = readShare(
      Uint8Array.from({ length: W * H }, (_, i) => (landAt(i % W, Math.floor(i / W)) ? LAND : SEA)),
      W,
      H,
    ).land;
    const withBox = readShare(without, W, H).land;
    const left = readShare(cls, W, H).land;
    expect(Math.abs(left - truth)).toBeLessThan(Math.abs(withBox - truth));
  });

  it("brushes paint land, sea and 'not the map' over what the reader got wrong, in order", () => {
    const base = readMap(painted, read());
    // Lettering in the sea was read as land.
    const lx = 24;
    const ly = 90;
    expect(inLettering(lx, ly)).toBe(true);
    expect(at(base, lx, ly)).toBe(LAND);
    const fixed = readMap(
      painted,
      read({
        marks: [
          {
            kind: "stroke",
            stroke: {
              paint: SEA,
              radius: 0.04,
              points: [
                [0.1, 0.9],
                [0.4, 0.9],
              ],
            },
          },
        ],
      }),
    );
    expect(at(fixed, lx, ly)).toBe(SEA);
    expect(at(fixed, 60, 50)).toBe(LAND);
    const order = readMap(
      painted,
      read({
        marks: [
          { kind: "stroke", stroke: { paint: SEA, radius: 0.05, points: [[0.3, 0.5]] } },
          { kind: "stroke", stroke: { paint: LAND, radius: 0.02, points: [[0.3, 0.5]] } },
          { kind: "stroke", stroke: { paint: GAP, radius: 0.005, points: [[0.3, 0.5]] } },
        ],
      }),
    );
    expect(at(order, 60, 50)).toBe(GAP);
    expect(at(order, 60, 53)).toBe(LAND);
    expect(at(order, 60, 60)).toBe(SEA);
  });

  it("a dab is round and stays on the picture", () => {
    const cls = new Uint8Array(100);
    paintDisc(cls, 10, 10, 0, 0, 2, SEA);
    expect(cls[0]).toBe(SEA);
    expect(cls[2]).toBe(SEA);
    expect(cls[2 * 10 + 2]).toBe(LAND);
  });
});

describe("pixels that are not the map are never sea", () => {
  it("are left out of the land share, on both sides", () => {
    const cls = new Uint8Array(10 * 10);
    cls.fill(SEA);
    for (let i = 0; i < 20; i++) cls[i] = LAND; // two rows of land at the top
    for (let i = 50; i < 100; i++) cls[i] = GAP; // half the picture is left out
    const s = readShare(cls, 10, 10, {
      latMinDeg: -10,
      latMaxDeg: 10,
      lonMinDeg: 0,
      lonMaxDeg: 20,
    });
    // 20 land of 50 mapped pixels, whatever the rows weigh near the equator.
    expect(s.land).toBeGreaterThan(0.38);
    expect(s.land).toBeLessThan(0.42);
    expect(s.gap).toBeCloseTo(0.5, 1);
    expect(readWords(s)).toMatch(/50\.\d% of the picture is left out/);
  });

  it("take what the nearest pixel of the map has in the mask, and are sea when there is no map", () => {
    const cls = Uint8Array.from([LAND, GAP, GAP, SEA, SEA, GAP]);
    const m = maskOf(cls, 6, 1);
    expect(Array.from(m.pixels)).toEqual([1, 1, 0, 0, 0, 0]);
    const none = maskOf(new Uint8Array(4).fill(GAP), 2, 2);
    expect(Array.from(none.pixels)).toEqual([0, 0, 0, 0]);
  });

  it("the mask of a painted map has the coast where the sea reader put it", () => {
    const m = maskOf(readMap(painted, read()), W, H);
    expect(m.pixels[50 * W + 60]).toBe(1);
    expect(m.pixels[62 * W + 6]).toBe(0);
  });
});

describe("marks are one ordered list", () => {
  it("a box and a brush are painted in the order they were made, the last one on top", () => {
    const box = { x0: 0.25, y0: 0.4, x1: 0.35, y1: 0.6 };
    const brush: Mark = {
      kind: "stroke",
      stroke: { paint: SEA, radius: 0.03, points: [[0.3, 0.5]] },
    };
    const boxFirst = readMap(painted, read({ marks: [{ kind: "box", rect: box }, brush] }));
    const boxLast = readMap(painted, read({ marks: [brush, { kind: "box", rect: box }] }));
    expect(at(boxFirst, 60, 50)).toBe(SEA);
    expect(at(boxLast, 60, 50)).toBe(GAP);
  });
});

describe("transparent pixels", () => {
  it("are not the map: never sea, never land, and the fill does not pass through them", () => {
    // Sea on both sides of a transparent column; the fill from the left must not reach the right.
    const w = 9;
    const data = new Uint8ClampedArray(w * 3 * 4);
    for (let i = 0; i < w * 3; i++) {
      const x = i % w;
      data.set(x === 4 ? [0, 0, 0, 0] : [40, 90, 160, 255], i * 4);
    }
    const p = { width: w, height: 3, data };
    const cls = findSea(p, { seed: [0.05, 0.5], tolerance: 0.05, touching: true });
    expect(at2(cls, w, 4, 1)).toBe(GAP);
    expect(at2(cls, w, 2, 1)).toBe(SEA);
    expect(at2(cls, w, 7, 1)).toBe(LAND);
    const all = findSea(p, { seed: [0.05, 0.5], tolerance: 0.05, touching: false });
    expect(at2(all, w, 4, 1)).toBe(GAP);
    expect(at2(all, w, 7, 1)).toBe(SEA);
    expect(readShare(cls, w, 3).gap).toBeGreaterThan(0.05);
  });
});

describe("the tolerance curve", () => {
  it("has fine steps at the low end, reaches the top, and round-trips", () => {
    expect(toleranceOf(0)).toBe(0);
    expect(toleranceOf(100)).toBeCloseTo(0.4, 6);
    expect(toleranceOf(10)).toBeLessThan(0.01);
    expect(toleranceOf(51) - toleranceOf(50)).toBeLessThan(0.01);
    for (const v of [0, 7, 50, 100]) expect(positionOf(toleranceOf(v))).toBe(v);
  });
});

describe("the made-up maps", () => {
  it("have a matching height map", () => {
    const h = heightMap(W, H);
    expect(h.data[(50 * W + 60) * 4]).toBeGreaterThan(h.data[(62 * W + 6) * 4]!);
  });
});
