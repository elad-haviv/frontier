import type { MapFile, MapImage } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { heightItem, HEIGHT_BLANK, linkTerrain, paintedTerrain } from "./heightPaint.ts";

const item = (path: string, range: [number, number]): MapImage =>
  ({
    id: "h",
    name: "Height map",
    path,
    extent: [0, 0, 100, 100],
    visible: true,
    heat: { unit: "m", range, ramp: "height", source: { kind: "blank" } },
  }) as MapImage;
const mapOf = (terrain: MapFile["terrain"], images: MapImage[]) =>
  ({ terrain, images }) as unknown as MapFile;

describe("painting the height map", () => {
  it("makes a blank terrain in metres, or reads the copy and drops invert and hints", () => {
    const made = paintedTerrain(null, { path: "a.png", extent: [0, 0, 100, 100] });
    expect(made).toMatchObject({ image: "a.png", range: HEIGHT_BLANK, seaLevel: 0.4 });
    const copied = paintedTerrain(
      { image: "old.jpg", invert: true, seaLevel: 0.3, smoothing: 2, guessed: true },
      { path: "b.png", extent: [0, 0, 100, 100] },
    );
    expect(copied).toEqual({
      image: "b.png",
      extent: [0, 0, 100, 100],
      seaLevel: 0.3,
      smoothing: 2,
    });
  });

  it("carries a new picture or range of the height map's item to the terrain", () => {
    const prev = mapOf({ image: "a.png", range: [0, 10] }, [item("a.png", [0, 10])]);
    expect(heightItem(prev)?.id).toBe("h");
    const moved = linkTerrain(prev, mapOf(prev.terrain, [item("b.png", [0, 20])]));
    expect(moved.terrain).toEqual({ image: "b.png", range: [0, 20] });
    const same = mapOf(prev.terrain, [item("a.png", [0, 10])]);
    expect(linkTerrain(prev, same)).toBe(same);
    // A terrain that reads another picture is left alone.
    const other = mapOf({ image: "c.png" }, [item("a.png", [0, 10])]);
    expect(linkTerrain(other, mapOf(other.terrain, [item("b.png", [0, 10])])).terrain).toEqual({
      image: "c.png",
    });
  });
});
