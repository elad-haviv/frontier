import type { MapFeature, MapFile, MapImage, MapLayer } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { coversWhole, imageAt, splitImages } from "./imageLayers.ts";
import { applyDrop, dropFor, layerRows, moveImage, removeLayer, type Row } from "./layerRows.ts";
import { movedImage, resizedImage } from "../components/map/ImageFrame.tsx";

const layer = (id: string): MapLayer => ({ id, name: id, visible: true, color: "#333333" });
const image = (id: string, layer: string, extent: MapImage["extent"], more = {}): MapImage => ({
  id,
  name: id,
  path: `${id}.png`,
  extent,
  visible: true,
  layer,
  ...more,
});
const zone = (id: string, layer: string): MapFeature => ({
  id,
  kind: "zone",
  layer,
  points: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
  entry: null,
  label: id,
  child: null,
});
const space = { kind: "flat" as const, width: 100, height: 100, scale: null, unit: "" };
const mapOf = (images: MapImage[], features: MapFeature[] = []): MapFile => ({
  version: 1,
  id: "m0000000",
  title: "Test",
  space,
  images,
  markerSets: [],
  layers: [layer("base"), layer("mid"), layer("top")],
  features,
});
const none = { collapsed: new Set<string>(), showAll: new Set<string>() };

describe("images in layers (stage 48)", () => {
  const map = mapOf(
    [
      image("whole", "base", [0, 0, 100, 100]),
      image("plan", "top", [10, 10, 30, 30]),
      image("note", "mid", [50, 50, 60, 60]),
    ],
    [zone("z", "mid")],
  );
  const all = new Set(["whole", "plan", "note"]);

  it("draws images under every zone on their own canvas, the rest between zones", () => {
    const { under, between } = splitImages(map, all, new Set());
    expect(under.map((i) => i.id)).toEqual(["whole", "note"]);
    expect(between.map((b) => b.image.id)).toEqual(["plan"]);
    // With the zone's layer hidden, nothing lies between.
    expect(splitImages(map, all, new Set(["mid"])).between).toEqual([]);
  });

  it("draws every image between zones once one blends or is masked (stage 56)", () => {
    const blended = mapOf(
      [
        image("whole", "base", [0, 0, 100, 100]),
        image("wash", "base", [0, 0, 100, 100], { blend: "multiply" }),
      ],
      [zone("z", "mid")],
    );
    const { under, between } = splitImages(blended, new Set(["whole", "wash"]), new Set());
    expect(under).toEqual([]);
    expect(between.map((b) => b.image.id)).toEqual(["whole", "wash"]);
  });

  it("lists an image first in its layer, and counts it", () => {
    const rows = layerRows(map, none);
    expect(rows.map((r) => r.key)).toEqual([
      "l:base",
      "i:whole",
      "l:mid",
      "i:note",
      "f:z",
      "l:top",
      "i:plan",
    ]);
    expect((rows[2] as Extract<Row, { type: "layer" }>).count).toBe(2);
  });

  it("moves an image into another layer by a drop, and beside another image", () => {
    const rows = layerRows(map, none);
    const onLayer = dropFor(map, { kind: "image", id: "plan" }, rows[0]!, 0.5)!;
    const moved = applyDrop(map, onLayer);
    expect(moved.images.find((i) => i.id === "plan")?.layer).toBe("base");
    expect(moved.images.map((i) => i.id)).toEqual(["whole", "plan", "note"]);
    const before = dropFor(map, { kind: "image", id: "note" }, rows[1]!, 0.1)!;
    expect(applyDrop(map, before).images.map((i) => `${i.id}@${i.layer}`)).toEqual([
      "note@base",
      "whole@base",
      "plan@top",
    ]);
    expect(moveImage(map, "plan", "top")).toBe(map);
  });

  it("keeps a deleted layer's images", () => {
    const gone = removeLayer(map, "top", null);
    expect(gone.images.find((i) => i.id === "plan")?.layer).toBe("base");
  });

  it("picks the topmost image under a tap, never one that covers the whole map", () => {
    expect(coversWhole(space, map.images[0]!)).toBe(true);
    const seen = new Set<string>();
    expect(imageAt(map, space, all, seen, seen, [20, 20])?.id).toBe("plan");
    expect(imageAt(map, space, all, seen, seen, [80, 20])).toBeNull();
    expect(imageAt(map, space, all, seen, new Set(["top"]), [20, 20])).toBeNull();
    const turned = image("t", "top", [0, 40, 20, 60], { rotate: 90 });
    // Turned a quarter, it reaches from 0 to 20 down, at x 0 to 20... about its middle (10, 50).
    expect(imageAt(mapOf([turned]), space, new Set(["t"]), seen, seen, [12, 41])?.id).toBe("t");
    expect(imageAt(mapOf([turned]), space, new Set(["t"]), seen, seen, [12, 61])).toBeNull();
  });

  it("moves and resizes an image by its frame, keeping its proportions at a corner", () => {
    const plan = map.images[1]!;
    expect(movedImage(space, plan, [0, 0], [5, -5]).extent).toEqual([15, 5, 35, 25]);
    const bigger = resizedImage(space, plan, [1, 1], [50, 40], false);
    // The top left corner stays; the larger of the two stretches wins for both.
    expect(bigger.extent.map((n) => Math.round(n))).toEqual([10, 10, 50, 50]);
    const free = resizedImage(space, plan, [1, 1], [50, 40], true);
    expect(free.extent.map((n) => Math.round(n))).toEqual([10, 10, 50, 40]);
    const side = resizedImage(space, plan, [0, 1], [99, 20], false);
    expect(side.extent.map((n) => Math.round(n))).toEqual([10, 10, 30, 20]);
  });
});
