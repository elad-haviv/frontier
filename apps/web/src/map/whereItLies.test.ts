import { describe, expect, it } from "vitest";
import type { PlacedOn } from "../api.ts";
import { kmPerDegree, latText, spanText, whereItLies } from "./whereItLies.ts";

const GLOBE = { kind: "sphere" as const, radius: null, unit: "km" };
const box = (s: number, n: number): [number, number][] => [
  [5, s],
  [20, s],
  [20, n],
  [5, n],
];
const onGlobe = (title: string, points: [number, number][], kind = "zone"): PlacedOn => ({
  map: { id: `g-${title}`, title, space: GLOBE },
  feature: { id: "f", kind: kind as "zone", name: "Ostmark" },
  shapes: [{ points, curve: false, closed: kind === "zone" }],
});
const noKm = () => null;

describe("where a map lies on a globe", () => {
  it("reads a zone's middle and span from its north and south edges", () => {
    const [w] = whereItLies([onGlobe("Sample world", box(36, 46))], 1080, noKm);
    expect(w!.lat).toBeCloseTo(41, 0);
    expect(w!.span!).toBeGreaterThan(10);
    expect(w!.span!).toBeLessThan(10.6);
    expect(w!.globe.title).toBe("Sample world");
    expect(w!.via).toBeNull();
  });

  it("gives a marker its latitude, and the span from the map's scale and the globe's degree", () => {
    const [w] = whereItLies([onGlobe("Sample world", [[13, 19]], "marker")], 1080, noKm);
    expect(w!.lat).toBe(19);
    expect(w!.span).toBeCloseTo(1080 / 111, 6);
    expect(w!.south).toBeCloseTo(19 - 1080 / 222, 6);
    const big = { kind: "sphere" as const, radius: 12_742, unit: "km" };
    expect(kmPerDegree(big)).toBeCloseTo(222.4, 1);
    const unscaled = whereItLies([onGlobe("Sample world", [[13, 19]], "marker")], null, noKm);
    expect(unscaled[0]!.span).toBeNull();
  });

  it("follows a map inside a flat map that lies on a globe, to its share of that band", () => {
    const region: PlacedOn = {
      map: {
        id: "ostmark",
        title: "Ostmark",
        space: { kind: "flat", width: 1600, height: 1000, scale: 1, unit: "km" },
      },
      feature: { id: "town", kind: "zone", name: null },
      // The top quarter of Ostmark.
      shapes: [
        {
          points: [
            [100, 0],
            [300, 0],
            [300, 250],
            [100, 250],
          ],
          curve: false,
          closed: true,
        },
      ],
      placedOn: [onGlobe("Sample world", box(36, 46))],
    };
    const [w] = whereItLies([region], 250, () => 1000);
    const band = whereItLies([onGlobe("Sample world", box(36, 46))], null, noKm)[0]!;
    expect(w!.via).toEqual({ id: "ostmark", title: "Ostmark", place: "Ostmark" });
    expect(w!.north).toBeCloseTo(band.north, 6);
    expect(w!.span!).toBeCloseTo(band.span! / 4, 6);
  });

  it("lists globes by title before places through a flat map, and skips what can't be read", () => {
    const list = whereItLies(
      [
        onGlobe("Zed", box(0, 10)),
        onGlobe("Alpha", box(-20, -10)),
        { ...onGlobe("Empty", []), shapes: [] },
      ],
      null,
      noKm,
    );
    expect(list.map((w) => w.globe.title)).toEqual(["Alpha", "Zed"]);
    expect(latText(list[0]!.lat)).toBe("15° S");
  });

  it("writes latitudes and spans as the bar shows them", () => {
    expect(latText(41.2)).toBe("41° N");
    expect(latText(-2.6)).toBe("3° S");
    expect(latText(0.2)).toBe("0°");
    expect(spanText(10)).toBe("10°");
    expect(spanText(9.73)).toBe("9.7°");
  });
});
