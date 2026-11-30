import { describe, expect, it } from "vitest";
import { importRefSchema } from "../../../wizard/index.ts";
import type { ImportPicture } from "../../../wizard/engine/index.ts";
import {
  WORLD_BOX,
  landShare,
  auditImport,
  boxProblem,
  boxShare,
  detectSeaGrey,
  fitSize,
  greyForMetres,
  greyFromRgba,
  makeRef,
  maskFromHeightmap,
  pictureHash,
  previewPixels,
  seaLevelFor,
  settingsOf,
} from "./importModel.ts";

/** A w by h picture from a function of (x, y) in 0..1, snapped to 8 bits as a real file is. */
function pic(w: number, h: number, f: (x: number, y: number) => number): ImportPicture {
  const pixels = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      pixels[y * w + x] = Math.round(f((x + 0.5) / w, (y + 0.5) / h) * 255) / 255;
  return { width: w, height: h, pixels };
}

describe("reading pixels", () => {
  it("makes one grey channel, with transparent pixels black", () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 0, 255, 0, 0, 255]);
    const g = greyFromRgba(rgba, 3, 1);
    expect(g[0]).toBeCloseTo(1, 5);
    expect(g[1]).toBe(0);
    expect(g[2]).toBeCloseTo(0.2126, 3);
  });
  it("scales big pictures down in shape", () => {
    expect(fitSize(4096, 2048)).toEqual({ width: 2048, height: 1024 });
    expect(fitSize(400, 200)).toEqual({ width: 400, height: 200 });
  });
  it("hashes content, not just size", () => {
    const a = pic(8, 4, (x) => x);
    const b = pic(8, 4, (x) => 1 - x);
    expect(pictureHash(a)).toBe(pictureHash(pic(8, 4, (x) => x)));
    expect(pictureHash(a)).not.toBe(pictureHash(b));
  });
});

describe("boxes", () => {
  it("checks the four edges", () => {
    expect(boxProblem(WORLD_BOX)).toBeNull();
    expect(boxProblem({ ...WORLD_BOX, latMinDeg: 20, latMaxDeg: 10 })).toMatch(/south edge/);
    expect(boxProblem({ ...WORLD_BOX, lonMaxDeg: 200 })).toMatch(/Longitude/);
    expect(boxProblem({ ...WORLD_BOX, latMaxDeg: Number.NaN })).toMatch(/all four/);
  });
  it("gives the share of the globe", () => {
    expect(boxShare(WORLD_BOX)).toBeCloseTo(1, 6);
    expect(boxShare({ latMinDeg: 0, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 })).toBeCloseTo(
      0.5,
      6,
    );
    expect(boxShare({ latMinDeg: -90, latMaxDeg: 90, lonMinDeg: 0, lonMaxDeg: 90 })).toBeCloseTo(
      0.25,
      6,
    );
  });
});

describe("the sea", () => {
  it("is found just above a flat ocean", () => {
    // Ocean flat at 0.04 for the left 70%, land rising from 0.3 to 1.
    const p = pic(100, 50, (x) => (x < 0.7 ? 0.04 : 0.3 + (x - 0.7) * 2.3));
    const g = detectSeaGrey(p);
    expect(g).toBeGreaterThan(0.04);
    expect(g).toBeLessThan(0.25);
  });
  it("falls back to the 70th percentile of the area when nothing stands out", () => {
    const p = pic(256, 4, (x) => x);
    expect(detectSeaGrey(p)).toBeCloseTo(0.7, 1);
  });
  it("turns a grey into metres and back", () => {
    expect(seaLevelFor(-8000, 8000, 0.5)).toBe(0);
    expect(seaLevelFor(-10994, 8848, 0.554)).toBeCloseTo(-10994 + 0.554 * 19842, -1);
    expect(greyForMetres(-8000, 8000, 0)).toBe(0.5);
    expect(greyForMetres(0, 100, -50)).toBe(0);
  });
});

describe("the reference", () => {
  const settings = {
    assetId: "uploads/a.png",
    name: "a.png",
    hash: "h",
    box: { latMinDeg: -30, latMaxDeg: 60, lonMinDeg: -20, lonMaxDeg: 100 },
    threshold: 0.4,
    blackM: -5000,
    whiteM: 7000,
    seaGrey: 0.3,
    smooth: false,
  };
  it("a mask keeps its threshold, a height map its metres and sea grey", () => {
    const m = makeRef({ ...settings, kind: "landmask" });
    expect(m).toMatchObject({ kind: "landmask", threshold: 0.4, smooth: false, latMaxDeg: 60 });
    const h = makeRef({ ...settings, kind: "heightmap" });
    expect(h).toMatchObject({
      kind: "heightmap",
      minM: -5000,
      maxM: 7000,
      seaGrey: 0.3,
      threshold: 0.3,
    });
    expect(importRefSchema.safeParse(h).success).toBe(true);
  });
  it("takes a mask from a height map at its sea grey", () => {
    const h = makeRef({ ...settings, kind: "heightmap" });
    expect(maskFromHeightmap(h)).toMatchObject({
      kind: "landmask",
      threshold: 0.3,
      assetId: h.assetId,
    });
  });
  it("gives the settings back for reopening", () => {
    const h = makeRef({ ...settings, kind: "heightmap" });
    expect(settingsOf(h)).toMatchObject({
      blackM: -5000,
      whiteM: 7000,
      seaGrey: 0.3,
      box: settings.box,
    });
  });
});

describe("the audit", () => {
  const find = (items: ReturnType<typeof auditImport>, id: string) =>
    items.find((i) => i.id === id);
  const opts = { box: WORLD_BOX, threshold: 0.5, seaGrey: 0.5, blackM: -8000, whiteM: 8000 };

  it("reports the land share of a mask by area, not by pixels", () => {
    // The top half of the picture (the northern hemisphere) is land: exactly half of the area.
    const p = pic(64, 32, (_x, y) => (y < 0.5 ? 1 : 0));
    const items = auditImport(p, { ...opts, kind: "landmask" });
    expect(find(items, "land")!.text).toMatch(/^Land covers 50\.0% of the world/);
    expect(find(items, "north")!.text).toMatch(/^Near the north pole: mostly land \(100% land\)/);
    expect(find(items, "north")!.level).toBe("note");
    expect(find(items, "south")!.text).toMatch(/^Near the south pole: mostly sea \(0% land\)/);
  });

  it("gives the land share of a picture at a cut, to show beside the slider", () => {
    const p = pic(64, 32, (_x, y) => (y < 0.5 ? 1 : 0));
    expect(landShare(p, WORLD_BOX, 0.5)).toBeCloseTo(0.5, 2);
    expect(landShare(p, WORLD_BOX, 1)).toBe(0);
  });

  it("weights rows by latitude: a land band at the equator counts for more than one at the poles", () => {
    const equator = pic(64, 64, (_x, y) => (Math.abs(y - 0.5) < 0.125 ? 1 : 0));
    const poles = pic(64, 64, (_x, y) => (Math.abs(y - 0.5) > 0.375 ? 1 : 0));
    const share = (p: ImportPicture) =>
      Number(
        find(auditImport(p, { ...opts, kind: "landmask" }), "land")!.text.match(/([\d.]+)%/)![1],
      );
    expect(share(equator)).toBeGreaterThan(share(poles) * 5);
  });

  it("gives the highest and lowest metres of a height map", () => {
    const p = pic(64, 32, (x) => x);
    const items = auditImport(p, { ...opts, kind: "heightmap", blackM: -1000, whiteM: 3000 });
    expect(find(items, "highest")!.text).toBe("Highest point: 2,969 m.");
    expect(find(items, "lowest")!.text).toBe("Lowest point: −969 m.");
  });

  it("warns about 8-bit steps: flat land and a coarse step", () => {
    // Land is a few big plateaus: almost all of it exactly flat.
    const plateaus = pic(64, 32, (x) => (x < 0.5 ? 0 : x < 0.75 ? 0.6 : 0.9));
    const items = auditImport(plateaus, { ...opts, kind: "heightmap" });
    const flat = find(items, "flat")!;
    expect(flat.level).toBe("warn");
    expect(flat.text).toMatch(/exactly flat/);
    expect(flat.text).toMatch(/steps 63 m at a time/);
  });

  it("is quiet about banding for a smooth, fine picture", () => {
    const p = pic(256, 64, (x, y) =>
      x * 0.7 + y * 0.3 > 0.5 ? 0.5 + (x * 0.7 + y * 0.3 - 0.5) * 0.99 : 0.1,
    );
    const items = auditImport(p, { ...opts, kind: "heightmap", blackM: -400, whiteM: 400 });
    expect(find(items, "flat")!.level).toBe("ok");
  });

  it("says when the picture stops short of a pole", () => {
    const p = pic(32, 16, () => 0.8);
    const items = auditImport(p, {
      ...opts,
      kind: "landmask",
      box: { latMinDeg: -60, latMaxDeg: 60, lonMinDeg: -180, lonMaxDeg: 180 },
    });
    expect(find(items, "north")!.text).toMatch(/stops short of the north pole/);
    expect(find(items, "land")!.text).toMatch(/of the part the picture covers/);
  });
});

describe("the preview", () => {
  it("colours land and sea by the cut", () => {
    const p = pic(4, 2, (x) => x);
    const mask = previewPixels(p, "landmask", 0.5, 4);
    expect(mask.width).toBe(4);
    expect(mask.height).toBe(2);
    const blueLeft = mask.data[2]! > mask.data[0]!;
    const blueRight = mask.data[3 * 4 + 2]! > mask.data[3 * 4]!;
    expect(blueLeft).toBe(true);
    expect(blueRight).toBe(false);
    const heights = previewPixels(p, "heightmap", 0.5, 4);
    expect(heights.data[3 * 4]).toBe(heights.data[3 * 4 + 1]);
  });
});
