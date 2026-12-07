import { type MapStyle, STARTER_STYLES } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import {
  type Box,
  letterBoxes,
  letteringOf,
  type Measured,
  nameLook,
  nameNote,
  onScreenRuns,
  placeAlong,
  placeInZone,
} from "./featureNames.ts";

type Point = [number, number];

/** A name of `n` letters, each 8 pixels wide, at 12 pixels. */
const word = (n: number, size = 12): Measured => ({
  letters: Array.from({ length: n }, (_, i) => String.fromCharCode(65 + (i % 26))),
  widths: Array.from({ length: n }, () => 8),
  gap: 0,
  size,
});
const screen = { width: 800, height: 500, lift: 5 };
const middleOf = (letters: { x: number }[]) => (letters[0]!.x + letters[letters.length - 1]!.x) / 2;

describe("how a style's names are lettered", () => {
  const style = (over: Partial<MapStyle>): MapStyle => ({
    id: "abcdefgh",
    name: "Mine",
    for: "path",
    color: null,
    width: 2,
    dash: "solid",
    ...over,
  });

  it("follows the style's own lettering first", () => {
    expect(letteringOf("path", style({ lettering: "caps" }))).toBe("caps");
  });

  it("gives a usual style added before the field its usual lettering, by its id", () => {
    const river = { ...STARTER_STYLES.find((s) => s.id === "strriver")! };
    delete river.lettering;
    expect(letteringOf("path", river)).toBe("italic");
    const realm = { ...STARTER_STYLES.find((s) => s.id === "strrealm")! };
    delete realm.lettering;
    expect(letteringOf("zone", realm)).toBe("caps");
    expect(letteringOf("zone", { ...realm, id: "biodsand" })).toBe("italic");
  });

  it("writes a biome zone in italics, an author's style upright, and no style by kind", () => {
    expect(letteringOf("zone", style({ for: "zone" }), true)).toBe("italic");
    expect(letteringOf("zone", style({ for: "zone" }))).toBe("upright");
    expect(letteringOf("path", null)).toBe("upright");
    expect(letteringOf("zone", null)).toBe("caps");
  });

  it("sizes names as the design's table says", () => {
    expect(nameLook("path", "italic").size).toBe(13);
    expect(nameLook("zone", "italic").size).toBe(14);
    expect(nameLook("path", "upright").size).toBe(12);
    expect(nameLook("zone", "caps")).toMatchObject({ size: 15, caps: true });
  });
});

describe("the part of a line on the screen", () => {
  it("is cut at the edge, and knows how far along the whole line it starts", () => {
    const { runs, length } = onScreenRuns(
      [
        [-100, 50],
        [300, 50],
      ],
      200,
      100,
    );
    expect(length).toBe(400);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.xs[0]).toBeCloseTo(4);
    expect(runs[0]!.s[0]).toBeCloseTo(104);
    expect(runs[0]!.xs.at(-1)).toBeCloseTo(196);
  });

  it("is split where the line leaves the screen and comes back", () => {
    const { runs } = onScreenRuns(
      [
        [10, 50],
        [100, 50],
        [100, 300],
        [150, 300],
        [150, 50],
        [190, 50],
      ],
      200,
      100,
    );
    expect(runs.length).toBe(2);
  });
});

describe("a path's name along its line", () => {
  it("is written at the middle of a straight line, above it, left to right", () => {
    const line: Point[] = [
      [100, 200],
      [700, 200],
    ];
    const done = placeAlong([line], word(6), { ...screen, taken: [] });
    expect(done.state).toBe("shown");
    if (done.state !== "shown") return;
    const letters = done.names[0]!;
    expect(middleOf(letters)).toBeCloseTo(400, 0);
    for (const l of letters) expect(l.y).toBeCloseTo(195);
    expect(letters.map((l) => l.x)).toEqual([...letters.map((l) => l.x)].sort((a, b) => a - b));
  });

  it("is never upside down on a line drawn east to west", () => {
    const line: Point[] = [
      [700, 300],
      [100, 200],
    ];
    const done = placeAlong([line], word(6), { ...screen, taken: [] });
    if (done.state !== "shown") throw new Error(done.state);
    const letters = done.names[0]!;
    expect(letters[0]!.x).toBeLessThan(letters.at(-1)!.x);
    for (const l of letters) expect(Math.abs(l.angle)).toBeLessThan(Math.PI / 2);
    // Above the line as it is read: the letters' feet are higher on the screen than the line.
    const lineY = (x: number) => 300 - ((700 - x) / 600) * 100;
    for (const l of letters) expect(l.y).toBeLessThan(lineY(l.x));
  });

  it("is hidden on a line too steep or too winding, and on one too short", () => {
    const steep: Point[] = [
      [400, 20],
      [410, 480],
    ];
    expect(placeAlong([steep], word(6), { ...screen, taken: [] }).state).toBe("small");
    const zigzag: Point[] = Array.from({ length: 40 }, (_, i): Point => [
      100 + i * 15,
      i % 2 ? 180 : 220,
    ]);
    expect(placeAlong([zigzag], word(6), { ...screen, taken: [] }).state).toBe("small");
    const short: Point[] = [
      [100, 200],
      [130, 200],
    ];
    expect(placeAlong([short], word(6), { ...screen, taken: [] }).state).toBe("small");
  });

  it("slides along its line to clear what is written, and gives up when nothing is clear", () => {
    const line: Point[] = [
      [100, 200],
      [700, 200],
    ];
    const marker: Box = [380, 150, 420, 210];
    const done = placeAlong([line], word(6), { ...screen, taken: [marker] });
    if (done.state !== "shown") throw new Error(done.state);
    const middle = middleOf(done.names[0]!);
    expect(Math.abs(middle - 400)).toBeGreaterThan(30);
    expect(Math.abs(middle - 400)).toBeLessThan(80);

    const wall: Box = [0, 0, 800, 500];
    expect(placeAlong([line], word(6), { ...screen, taken: [wall] }).state).toBe("crowded");
    // The selected path is written whatever is in the way.
    expect(placeAlong([line], word(6), { ...screen, taken: [wall], force: true }).state).toBe(
      "shown",
    );
  });

  it("adds its letters' boxes to what is taken, so the next name keeps clear", () => {
    const taken: Box[] = [];
    const line: Point[] = [
      [100, 200],
      [700, 200],
    ];
    placeAlong([line], word(6), { ...screen, taken });
    expect(taken.length).toBe(6);
    const again = placeAlong([line], word(6), { ...screen, taken });
    if (again.state !== "shown") throw new Error(again.state);
    const boxes = letterBoxes(again.names[0]!, word(6));
    for (const b of boxes)
      for (const t of taken.slice(0, 6)) expect(b[0] < t[2] && b[2] > t[0]).toBe(false);
  });

  it("names a long river about every screen width, at places that pan with it", () => {
    const river = (shift: number): Point[] => [
      [-2000 + shift, 250],
      [3000 + shift, 250],
    ];
    const at = (shift: number) => {
      const done = placeAlong([river(shift)], word(6), { ...screen, taken: [] });
      if (done.state !== "shown") throw new Error(done.state);
      return done.names.map(middleOf);
    };
    // Its middle is at 500; the next places are a screen width either side, off screen.
    expect(at(0)).toHaveLength(1);
    expect(at(0)[0]).toBeCloseTo(500, 0);
    // Panned, the name stays at the same place on the river.
    expect(at(-120)[0]).toBeCloseTo(380, 0);
    // Panned further, the next place along comes on screen.
    expect(at(-600).map(Math.round)).toEqual([700]);
  });

  it("is off screen when no part of its line is", () => {
    const line: Point[] = [
      [-500, -50],
      [-100, -50],
    ];
    expect(placeAlong([line], word(6), { ...screen, taken: [] }).state).toBe("away");
  });
});

describe("a zone's name at its visual centre", () => {
  const square = (x: number, y: number, side: number): Point[] => [
    [x, y],
    [x + side, y],
    [x + side, y + side],
    [x, y + side],
  ];

  it("is written in the middle while the zone is wide enough to hold it", () => {
    const done = placeInZone([square(300, 200, 200)], word(10), { ...screen, taken: [] });
    if (done.state !== "shown") throw new Error(done.state);
    expect(middleOf(done.letters)).toBeCloseTo(400, 0);
    expect(placeInZone([square(300, 200, 40)], word(10), { ...screen, taken: [] }).state).toBe(
      "small",
    );
    expect(
      placeInZone([square(300, 200, 40)], word(10), { ...screen, taken: [], force: true }).state,
    ).toBe("shown");
  });

  it("is named inside an L-shaped realm, not in its box", () => {
    const l: Point[] = [
      [100, 100],
      [400, 100],
      [400, 160],
      [160, 160],
      [160, 450],
      [100, 450],
    ];
    const done = placeInZone([l], word(4), { ...screen, taken: [], force: true });
    if (done.state !== "shown") throw new Error(done.state);
    const x = middleOf(done.letters);
    const y = done.letters[0]!.y;
    const inArm = (x >= 100 && x <= 160) || (y >= 100 && y <= 170);
    expect(inArm).toBe(true);
  });

  it("moves a line up or down to clear a marker, and is hidden when it cannot", () => {
    const marker: Box = [380, 290, 420, 310];
    const done = placeInZone([square(300, 200, 200)], word(10), { ...screen, taken: [marker] });
    if (done.state !== "shown") throw new Error(done.state);
    expect(Math.abs(done.letters[0]!.y - 305)).toBeGreaterThan(10);
    const wall: Box = [0, 0, 800, 500];
    expect(placeInZone([square(300, 200, 200)], word(10), { ...screen, taken: [wall] }).state).toBe(
      "crowded",
    );
  });

  it("is not written when its centre is off screen", () => {
    expect(placeInZone([square(700, 200, 400)], word(10), { ...screen, taken: [] }).state).toBe(
      "away",
    );
    expect(placeInZone([square(-900, 200, 200)], word(10), { ...screen, taken: [] }).state).toBe(
      "away",
    );
  });
});

describe("the side bar's note", () => {
  it("says what the name does now", () => {
    expect(nameNote("shown")).toBe("Written at this zoom.");
    expect(nameNote("small")).toBe("Hidden at this zoom: zoom in.");
    expect(nameNote("crowded")).toBe("Hidden here: other names are in the way.");
    expect(nameNote("off")).toBe("Names of paths and zones are off in Layers.");
  });
});
