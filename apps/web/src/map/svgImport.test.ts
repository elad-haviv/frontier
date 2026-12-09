import type { MapFile, MapLayer } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { fitBox, importShapes, layerNameOf, placePoints } from "./svgImport.ts";
import type { SvgShape } from "./svgShapes.ts";

const layer: MapLayer = { id: "l0000001", name: "Places", visible: true, color: "#333333" };
const mapOf = (space: MapFile["space"]): MapFile => ({
  version: 1,
  id: "m0000000",
  title: "Test",
  space,
  images: [],
  markerSets: [],
  layers: [layer],
  features: [],
});
const flat = mapOf({ kind: "flat", width: 1000, height: 500, scale: null, unit: "" });
const globe = mapOf({ kind: "sphere", radius: null, unit: "km" });
const shapes: SvgShape[] = [
  {
    name: "Vey",
    closed: true,
    points: [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
  },
  {
    name: null,
    closed: false,
    points: [
      [0, 1],
      [1, 1],
    ],
  },
];

describe("placing an SVG file's shapes (stage 52)", () => {
  it("fits the box in the middle of the map, in the file's proportions", () => {
    expect(fitBox(flat.space as never, 1).extent).toEqual([250, 0, 750, 500]);
    expect(fitBox(flat.space as never, 4).extent).toEqual([0, 125, 1000, 375]);
    expect(fitBox(globe.space as never, 2).extent).toEqual([-180, -90, 180, 90]);
  });

  it("fits what is on screen when the map is zoomed in, kept on the map", () => {
    const seen = { centre: [100, 100] as [number, number], width: 200, height: 100 };
    expect(fitBox(flat.space as never, 1, seen).extent).toEqual([50, 50, 150, 150]);
    // Near the edge it slides back onto the map.
    const edge = { centre: [10, 10] as [number, number], width: 200, height: 100 };
    expect(fitBox(flat.space as never, 1, edge).extent).toEqual([0, 0, 100, 100]);
  });

  it("puts a globe's shapes north up, with the file's top at the box's north", () => {
    const box = { extent: [0, 0, 40, 20] as [number, number, number, number] };
    expect(placePoints(globe.space as never, box, shapes[0]!)).toEqual([
      [0, 20],
      [40, 20],
      [40, 0],
    ]);
  });

  it("makes zones and paths in a new layer named after the file, with the chosen styles", () => {
    const {
      map,
      ids,
      layer: made,
    } = importShapes(flat, shapes, fitBox(flat.space as never, 1), {
      layer: "new",
      layerName: "kingdoms",
      zoneStyle: "realm",
      pathStyle: null,
    });
    expect(map.layers.find((l) => l.id === made)?.name).toBe("kingdoms");
    expect(ids).toHaveLength(2);
    const [zone, path] = map.features;
    expect(zone).toMatchObject({ kind: "zone", label: "Vey", style: "realm", layer: made });
    expect(path).toMatchObject({ kind: "path", label: null, layer: made });
    expect(path).not.toHaveProperty("style");
  });

  it("can put them in a layer that is there", () => {
    const { map } = importShapes(flat, shapes, fitBox(flat.space as never, 1), {
      layer: layer.id,
      layerName: "",
      zoneStyle: null,
      pathStyle: null,
    });
    expect(map.layers).toHaveLength(1);
    expect(map.features.every((f) => f.layer === layer.id)).toBe(true);
  });

  it("names the layer after the file", () => {
    expect(layerNameOf("C:\\maps\\old_kingdoms.svg")).toBe("old kingdoms");
  });
});
