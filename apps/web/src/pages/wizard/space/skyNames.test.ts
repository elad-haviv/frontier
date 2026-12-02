import { describe, expect, it } from "vitest";
import { placeNames } from "./SkyChart.tsx";
import { type Rect, dotBox, rectsOverlap } from "./labelPlace.ts";

const fig = (id: string, name: string, pts: [number, number][], first = false) => ({
  id,
  name,
  pts,
  first,
});

describe("sky chart names", () => {
  it("keeps every placed name off the others", () => {
    const names = placeNames(
      [
        fig("a", "The Hunter", [
          [100, 60],
          [120, 70],
        ]),
        fig("b", "The Stag", [
          [110, 62],
          [125, 72],
        ]),
        fig("c", "The Lamp", [
          [105, 66],
          [118, 75],
        ]),
      ],
      8,
    );
    const rs = [...names.values()].map((n) => ({
      x: n.x - n.w / 2,
      y: n.y - n.h + 1,
      w: n.w,
      h: n.h,
    }));
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) expect(rectsOverlap(rs[i]!, rs[j]!)).toBe(false);
  });

  it("puts a name clear of the galaxy band and the dots when a clear place exists", () => {
    const band: Rect = { x: 0, y: 70, w: 360, h: 40 };
    const dots = [dotBox(180, 60, 2.2)];
    const n = placeNames([fig("a", "The Heron", [[180, 120]])], 8, 360, { dots, band }).get("a")!;
    const box: Rect = { x: n.x - n.w / 2, y: n.y - n.h + 1, w: n.w, h: n.h };
    expect(rectsOverlap(box, band)).toBe(false);
    expect(rectsOverlap(box, dots[0]!)).toBe(false);
  });

  it("always places the picked figure's name, even when it is crowded", () => {
    const band: Rect = { x: 0, y: 0, w: 360, h: 180 };
    const names = placeNames([fig("a", "The Heron", [[180, 90]], true)], 8, 360, { band });
    expect(names.has("a")).toBe(true);
  });
});
