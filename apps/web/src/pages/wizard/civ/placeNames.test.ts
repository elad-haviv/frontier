import { describe, expect, it } from "vitest";
import { latLonToVec } from "../../../wizard/index.ts";
import type { Camera } from "../mapDraw.ts";
import { type LabelBox, type PinPoint, pinMarkBoxes } from "../features/mapPins.ts";
import { placeNames } from "./draw.ts";

const clash = (a: LabelBox, b: LabelBox): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const name = (id: string, x: number, y: number, rank = 0, w = 90, h = 14): LabelBox => ({
  id,
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
  rank,
});
const pin = (x: number, y: number, r = 8): LabelBox => ({
  id: `mark:${x}:${y}`,
  x: x - r,
  y: y - r,
  w: 2 * r,
  h: 2 * r,
  rank: -2,
});

describe("the names of states and the pins", () => {
  it("leaves a name where it is when no pin is under it", () => {
    const got = placeNames([name("a", 200, 100)], [pin(400, 300)], []);
    expect(got.get("a")).toMatchObject({ dx: 0, dy: 0 });
  });

  it("moves a name off a pin that lies under it, never leaving a pin over any part of it", () => {
    // A pin under the middle of the name, and one under its right end.
    const marks = [pin(200, 100), pin(235, 104)];
    const got = placeNames([name("a", 200, 100)], marks, []);
    const at = got.get("a")!;
    expect(at).toBeDefined();
    expect(at.dx !== 0 || at.dy !== 0).toBe(true);
    for (const m of marks) expect(clash(at.box, m)).toBe(false);
  });

  it("keeps every written name clear of every pin, of the map's furniture and of each other", () => {
    // A field of pins, as a busy map has, and several names among them.
    const marks: LabelBox[] = [];
    for (let x = 20; x < 480; x += 37) for (let y = 15; y < 200; y += 41) marks.push(pin(x, y, 7));
    const names = [
      name("a", 120, 60, 0),
      name("b", 240, 100, 1),
      name("c", 330, 140, 2),
      name("d", 130, 62, 3),
    ];
    const key: LabelBox = { id: "key", x: 0, y: 160, w: 120, h: 50, rank: -9 };
    const got = placeNames(names, marks, [key]);
    const boxes = [...got.values()].map((g) => g.box);
    expect(boxes.length).toBeGreaterThan(1);
    for (const b of boxes) {
      for (const m of marks) expect(clash(b, m)).toBe(false);
      expect(clash(b, key)).toBe(false);
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(clash(boxes[i]!, boxes[j]!)).toBe(false);
    // The better name is the one that keeps its place: "d" is nearly on top of "a" and loses.
    expect(got.has("a")).toBe(true);
  });

  it("leaves a name out only when there is no spot near it", () => {
    const wall = [{ x: -500, y: -500, w: 2000, h: 2000, id: "w", rank: 0 }];
    expect(placeNames([name("a", 200, 100)], wall, []).size).toBe(0);
  });

  it("works from the pins the map draws: no pin on the globe's flat map is under a written name", () => {
    const w = 800;
    const h = 500;
    const cam: Camera = {
      globe: { lon: 0, lat: 0, zoom: 1 },
      flat: { centreLon: 0, centreLat: 0, zoom: 4 },
    };
    const points: PinPoint[] = [];
    for (let i = 0; i < 60; i++)
      points.push({
        id: `p${i}`,
        kind: "settlement",
        label: `P${i}`,
        position: latLonToVec((((i * 7) % 11) - 5) * 0.02, (((i * 5) % 13) - 6) * 0.02),
        named: false,
        user: false,
        locked: false,
        movable: false,
        rank: 3,
      });
    const marks = pinMarkBoxes("flat", w, h, cam, { points, selected: null }, 1, null);
    expect(marks.length).toBeGreaterThan(20);
    const got = placeNames(
      [name("s1", 400, 250, 0, 120), name("s2", 300, 200, 1, 120), name("s3", 500, 300, 2, 120)],
      marks,
      [],
    );
    for (const { box } of got.values()) for (const m of marks) expect(clash(box, m)).toBe(false);
  });
});
