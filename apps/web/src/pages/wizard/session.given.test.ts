import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it } from "vitest";
import { type ImportPicture, createEngine } from "../../wizard/engine/index.ts";
import {
  type WorldInputs,
  defaultInputs,
  isStageLocked,
  lockStage,
  updateInputs,
} from "../../wizard/index.ts";
import { WizardSession, importRefs, recordOf } from "./session.ts";
import { makeRef, pictureHash } from "./tools/importModel.ts";

type World = WorldResponse["world"];

function api(inputs: Record<string, unknown>) {
  let world: World = {
    id: "abcd1234",
    name: "Given",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs,
  };
  return {
    world: async () => ({ world }),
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

const WORLD = { latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 };
const east: ImportPicture = {
  width: 8,
  height: 4,
  pixels: Float32Array.from({ length: 32 }, (_, i) => (i % 8 < 4 ? 0 : 1)),
};
const west: ImportPicture = { ...east, pixels: Float32Array.from(east.pixels, (v) => 1 - v) };
const refOf = (assetId: string, p: ImportPicture) =>
  makeRef({
    kind: "landmask",
    assetId,
    name: assetId,
    hash: pictureHash(p),
    box: WORLD,
    threshold: 0.5,
    blackM: -8000,
    whiteM: 8000,
    seaGrey: 0.5,
    smooth: false,
  });
const pictures: Record<string, ImportPicture> = {
  "uploads/east.png": east,
  "uploads/west.png": west,
};

async function openGiven(refine = false) {
  const inputs = recordOf(
    updateInputs(defaultInputs(5, "Given"), (d) => {
      d.stages.crust.source = "import";
      d.stages.crust.import = refOf("uploads/east.png", east);
      d.locks.push(lockStage("crust"));
    }),
    true,
  );
  session = new WizardSession({
    worldId: "abcd1234",
    api: api(inputs),
    engine: createEngine({ mode: "inline" }),
    refine,
    saveDelay: 5,
    loadImport: async (r: ReturnType<typeof importRefs>[number]) => pictures[r.assetId] ?? null,
  });
  await session.load();
  await session.runAll();
  return session;
}

const status = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!.status;
const crustRef = (s: WizardSession) => s.state.inputs.stages.crust.import!.assetId;
const swap = (d: WorldInputs) => {
  d.stages.crust.import = refOf("uploads/west.png", west);
};
const mask = (s: WizardSession) => Array.from(s.state.frame!.rasters["crust.mask"]!);

describe("replacing a Given picture", () => {
  it("shows before and after, keeps the stage locked, records one undo step and runs nothing after it", async () => {
    const s = await openGiven();
    expect(status(s, "crust")).toBe("locked");
    const oldMask = mask(s);
    const steps = s.state.undoLabel;
    await s.registerImport("uploads/west.png", west);

    await s.replaceGiven("Replace the land picture", ["crust"], swap);
    // The comparison is open, the inputs are as they were, and the stage was made again.
    expect(s.state.compare?.given?.stages).toEqual(["crust"]);
    expect(s.state.compare!.words.lines[0]).toMatch(/stays locked/);
    expect(crustRef(s)).toBe("uploads/east.png");
    expect(s.state.undoLabel).toBe(steps);
    expect(Array.from(s.state.compare!.after.rasters["crust.mask"]!)).not.toEqual(
      Array.from(s.state.compare!.before.rasters["crust.mask"]!),
    );

    await s.confirmCompare();
    expect(s.state.compare).toBeNull();
    expect(crustRef(s)).toBe("uploads/west.png");
    expect(isStageLocked(s.state.inputs.locks, "crust")).toBe(true);
    expect(status(s, "crust")).toBe("locked");
    expect(s.state.undoLabel).toBe("Replace the land picture");
    expect(mask(s)).not.toEqual(oldMask);
    // Nothing later was run by itself: it just went out of date.
    expect(status(s, "height")).toBe("stale");

    // One Undo puts the old picture and its land back; the lock is untouched.
    await s.undo();
    expect(crustRef(s)).toBe("uploads/east.png");
    expect(isStageLocked(s.state.inputs.locks, "crust")).toBe(true);
    expect(mask(s)).toEqual(oldMask);
    expect(s.state.undoLabel).toBe(steps);
    // And Redo brings the new one.
    await s.redo();
    expect(crustRef(s)).toBe("uploads/west.png");
    expect(mask(s)).not.toEqual(oldMask);
  });

  it("cancel leaves the picture, the lock, the map and the history as they were", async () => {
    const s = await openGiven();
    const oldMask = mask(s);
    const label = s.state.undoLabel;
    await s.registerImport("uploads/west.png", west);
    await s.replaceGiven("Replace the land picture", ["crust"], swap);
    await s.cancelCompare();
    expect(s.state.compare).toBeNull();
    expect(crustRef(s)).toBe("uploads/east.png");
    expect(isStageLocked(s.state.inputs.locks, "crust")).toBe(true);
    expect(status(s, "crust")).toBe("locked");
    expect(s.state.undoLabel).toBe(label);
    expect(s.state.canRedo).toBe(false);
    expect(mask(s)).toEqual(oldMask);
    // The stage still holds the old land: running everything leaves it alone.
    await s.runAll();
    expect(mask(s)).toEqual(oldMask);
  });

  it("never runs a stage that comes after the replaced one", async () => {
    const s = await openGiven();
    const heightBefore = Array.from(s.state.frame!.rasters["height.v0"]!);
    await s.registerImport("uploads/west.png", west);
    await s.replaceGiven("Replace the land picture", ["crust"], swap);
    await s.confirmCompare();
    expect(Array.from(s.state.frame!.rasters["height.v0"]!)).toEqual(heightBefore);
  });
});

describe("a replacement being compared is not built at full size", () => {
  it("a catch-up during the comparison starts nothing, and Cancel leaves the full-size Given land as it was", async () => {
    const s = await openGiven(true);
    // Wait for the full-size build of the opened world.
    await s.fullFrame();
    const full = Array.from((await s.fullFrame())!.rasters["crust.mask"]!);
    await s.registerImport("uploads/west.png", west);
    await s.replaceGiven("Replace the land picture", ["crust"], swap);
    // The things that used to start a build of the rejected picture.
    await s.catchUp();
    await new Promise((r) => setTimeout(r, 400));
    expect(s.state.refining).toBeNull();
    await s.cancelCompare();
    const after = Array.from((await s.fullFrame())!.rasters["crust.mask"]!);
    expect(after).toEqual(full);
    expect(status(s, "crust")).toBe("locked");
  });
});
