import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it } from "vitest";
import { type ImportPicture, createEngine } from "../../wizard/engine/index.ts";
import { type BrushOp, defaultInputs, makeGrid, updateInputs } from "../../wizard/index.ts";
import { WizardSession, importRefs, recordOf } from "./session.ts";
import { makeRef, pictureHash } from "./tools/importModel.ts";

type World = WorldResponse["world"];

function api(inputs: Record<string, unknown>) {
  let world: World = {
    id: "abcd1234",
    name: "Aldmere",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs,
  };
  return {
    world: async () => ({ world }),
    saved: () => world.inputs,
    saveWorld: async (_id: string, body: SaveWorldRequest) => {
      world = { ...world, inputs: body.inputs, revision: world.revision + 1 };
      return { world };
    },
  };
}

let session: WizardSession | null = null;
afterEach(() => {
  session?.dispose();
  session = null;
});

let lastApi: ReturnType<typeof api> | null = null;
async function open(
  inputs = recordOf(defaultInputs(48213, "Aldmere"), false),
  loadImport?: (ref: ReturnType<typeof importRefs>[number]) => Promise<ImportPicture | null>,
) {
  lastApi = api(inputs);
  session = new WizardSession({
    worldId: "abcd1234",
    api: lastApi,
    engine: createEngine({ mode: "inline" }),
    refine: false,
    saveDelay: 5,
    ...(loadImport ? { loadImport } : {}),
  });
  await session.load();
  return session;
}
const status = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!.status;

const stamp = (id: string, over: Partial<BrushOp> = {}): BrushOp => ({
  op: "brush",
  id,
  stage: "height",
  layer: "height.v0",
  mode: "raise",
  centre: [0, 0, 1],
  radius: 0.3,
  strength: 1,
  edge: "soft",
  amount: 300,
  ...over,
});

describe("painting through the session", () => {
  it("a stroke of many stamps is one undo step, drawn at once, with the stage edited and downstream stale", async () => {
    const s = await open();
    await s.runAll();
    const before = Float32Array.from(s.state.frame!.rasters["height.v0"]!);
    for (let k = 0; k < 6; k++) {
      void s.edit("Raise", (d) => void d.edits.push(stamp(`a.${k}`)), "stroke:a");
    }
    await s.catchUp();
    await new Promise((r) => setTimeout(r, 20));
    const after = s.state.frame!.rasters["height.v0"]!;
    expect(after.some((v, i) => v !== before[i])).toBe(true);
    expect(status(s, "height")).toBe("edited");
    expect(status(s, "climate")).toBe("stale");
    expect(s.state.inputs.edits).toHaveLength(6);
    // Never run by itself: nothing downstream was rebuilt.
    expect(status(s, "water")).toBe("stale");

    await s.undo();
    expect(s.state.inputs.edits).toHaveLength(0);
    expect(s.state.canUndo).toBe(false);
    expect(status(s, "height")).toBe("generated");
    expect(Array.from(s.state.frame!.rasters["height.v0"]!)).toEqual(Array.from(before));
  });

  it("skips the steps of a stroke that a newer one made unnecessary, losing no stamp", async () => {
    const s = await open();
    await s.runAll();
    const ps: Promise<void>[] = [];
    for (let k = 0; k < 20; k++) {
      ps.push(s.edit("Raise", (d) => void d.edits.push(stamp(`b.${k}`)), "stroke:b"));
    }
    await Promise.all(ps);
    expect(s.state.inputs.edits).toHaveLength(20);
    expect(s.state.frame!.version).toBeTruthy();
  });

  it("a locked area is stored in the inputs and the stage reads edited", async () => {
    const { lockRegion } = await import("../../wizard/index.ts");
    const s = await open();
    await s.runAll();
    const frame = s.state.frame!;
    const grid = makeGrid(frame.n);
    const out = { rasters: { "crust.mask": frame.rasters["crust.mask"]! }, features: [] };
    const lock = lockRegion(grid, out, "crust", ["crust.mask"], [0, 0, 1], 0.4, "l.0");
    await s.edit("Lock an area", (d) => void d.locks.push(lock), "stroke:l");
    expect(status(s, "crust")).toBe("edited");
    expect(s.state.inputs.locks).toHaveLength(1);
    await s.edit("Unlock", (d) => void (d.locks = []));
    expect(status(s, "crust")).toBe("generated");
  });
});

describe("imported pictures", () => {
  const picture: ImportPicture = {
    width: 8,
    height: 4,
    pixels: Float32Array.from({ length: 32 }, (_, i) => (i % 8 < 4 ? 0 : 1)),
  };
  const ref = makeRef({
    kind: "landmask",
    assetId: "uploads/mask.png",
    name: "mask.png",
    hash: pictureHash(picture),
    box: { latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 },
    threshold: 0.5,
    blackM: -8000,
    whiteM: 8000,
    seaGrey: 0.5,
    smooth: false,
  });
  const withImport = () =>
    recordOf(
      updateInputs(defaultInputs(5, "Imported"), (d) => {
        d.stages.crust.source = "import";
        d.stages.crust.import = ref;
      }),
      true,
    );

  it("finds the imports of the inputs once each", () => {
    const i = updateInputs(defaultInputs(1), (d) => {
      d.stages.crust.import = ref;
      d.stages.height.import = { ...ref, kind: "heightmap" };
    });
    expect(importRefs(i)).toHaveLength(1);
  });

  it("fetches the picture again before the first build of a world that was built", async () => {
    const asked: string[] = [];
    const s = await open(withImport(), async (r) => {
      asked.push(r.assetId);
      return picture;
    });
    expect(asked).toEqual(["uploads/mask.png"]);
    expect(s.state.missingImports).toEqual([]);
    expect(s.state.built).toBe(true);
    // The land follows the picture: half the globe, east or west of the meridian.
    const mask = s.state.frame!.rasters["crust.mask"]!;
    const g = makeGrid(s.state.frame!.n);
    let west = 0;
    let east = 0;
    for (let i = 0; i < g.count; i++) {
      if (!mask[i]) continue;
      if (g.lon[i]! < 0) west++;
      else east++;
    }
    expect(east).toBeGreaterThan(west * 4);
  });

  it("says which picture is missing, builds without it, and takes it once it is given again", async () => {
    const s = await open(withImport(), async () => null);
    expect(s.state.missingImports).toEqual(["uploads/mask.png"]);
    expect(s.state.built).toBe(true);
    await s.registerImport("uploads/mask.png", picture);
    expect(s.state.missingImports).toEqual([]);
  });

  it("reopening after the picture was changed keeps the stages out of date and shows the old picture's land", async () => {
    const flipped: ImportPicture = {
      ...picture,
      pixels: Float32Array.from(picture.pixels, (v) => 1 - v),
    };
    const refB = { ...ref, assetId: "uploads/flipped.png", name: "flipped.png", hash: "other" };
    const pictures: Record<string, ImportPicture> = {
      "uploads/mask.png": picture,
      "uploads/flipped.png": flipped,
    };
    const load = async (r: { assetId: string }) => pictures[r.assetId] ?? null;
    const s = await open(withImport(), load);
    const old = Array.from(s.state.frame!.rasters["crust.mask"]!);
    await s.edit("Import", (d) => void (d.stages.crust.import = refB));
    for (const id of ["crust", "height", "climate", "water", "biomes"]) {
      expect(status(s, id)).toBe("stale");
    }
    await s.flushSave();
    const saved = lastApi!.saved() as { wizard: { ran?: unknown } };
    expect(JSON.stringify(saved.wizard).length).toBeLessThan(4000);

    const again = await open(saved as Record<string, unknown>, load);
    for (const id of ["crust", "height", "climate", "water", "biomes", "landmarks"]) {
      expect(status(again, id)).toBe("stale");
    }
    expect(again.state.inputs.stages.crust.import?.assetId).toBe("uploads/flipped.png");
    expect(again.state.missingImports).toEqual([]);
    expect(Array.from(again.state.frame!.rasters["crust.mask"]!)).toEqual(old);
    // Running it takes the new picture.
    await again.rerunDownstream();
    await again.confirmCompare();
    expect(Array.from(again.state.frame!.rasters["crust.mask"]!)).not.toEqual(old);
  });

  it("a picture that is gone: the stage is built without it and reads generated, with the picture named missing", async () => {
    const s = await open(withImport(), async () => null);
    expect(s.state.missingImports).toEqual(["uploads/mask.png"]);
    for (const id of ["crust", "height", "climate", "water", "biomes"]) {
      expect(status(s, id)).toBe("generated");
    }
    // The input is still the picture: Pick it again takes it, no re-run needed to know that.
    expect(s.state.inputs.stages.crust.import?.assetId).toBe("uploads/mask.png");
  });

  it("a picture that is gone and a stage that was out of date when saved: it stays out of date", async () => {
    const pics: Record<string, ImportPicture | null> = { "uploads/mask.png": picture };
    const first = await open(withImport(), async (r) => pics[r.assetId] ?? null);
    await first.edit("Sea", (d) => void (d.planet.seaLevelM = 700));
    await first.flushSave();
    const record = lastApi!.saved();
    pics["uploads/mask.png"] = null;
    const again = await open(record, async (r) => pics[r.assetId] ?? null);
    expect(again.state.missingImports).toEqual(["uploads/mask.png"]);
    expect(status(again, "crust")).toBe("generated");
    expect(status(again, "climate")).toBe("stale");
  });

  it("a thrown fetch counts as missing", async () => {
    const s = await open(withImport(), async () => {
      throw new Error("offline");
    });
    expect(s.state.missingImports).toEqual(["uploads/mask.png"]);
  });
});
