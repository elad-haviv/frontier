import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "../../wizard/engine/index.ts";
import { defaultInputs } from "../../wizard/index.ts";
import { WizardSession, hasManualWork, recordOf } from "./session.ts";

type World = WorldResponse["world"];

function fakeApi(initial: Partial<World> = {}) {
  let world: World = {
    id: "abcd1234",
    name: "Aldmere",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs: recordOf(defaultInputs(48213, "Aldmere"), false),
    ...initial,
  };
  const saves: SaveWorldRequest[] = [];
  return {
    saves,
    set: (w: Partial<World>) => (world = { ...world, ...w }),
    world: async () => ({ world }),
    saveWorld: async (_id: string, body: SaveWorldRequest) => {
      if (body.revision !== world.revision) {
        throw Object.assign(new Error("stale"), { code: "stale_revision" });
      }
      saves.push(body);
      world = {
        ...world,
        name: body.name ?? world.name,
        inputs: body.inputs,
        revision: world.revision + 1,
      };
      return { world };
    },
  };
}

let session: WizardSession | null = null;
afterEach(() => {
  session?.dispose();
  session = null;
  vi.useRealTimers();
});

async function open(
  api = fakeApi(),
): Promise<{ s: WizardSession; api: ReturnType<typeof fakeApi> }> {
  session = new WizardSession({
    worldId: "abcd1234",
    api,
    engine: createEngine({ mode: "inline" }),
    refine: false,
    saveDelay: 5,
  });
  await session.load();
  return { s: session, api };
}
const status = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!.status;

describe("the wizard session", () => {
  it("opens an unbuilt world empty, then builds it all", async () => {
    const { s } = await open();
    expect(s.state.phase).toBe("ready");
    expect(s.state.frame).toBeNull();
    expect(s.state.built).toBe(false);
    await s.runAll();
    expect(s.state.built).toBe(true);
    expect(s.state.frame?.rasters["height.v0"]).toBeDefined();
    expect(status(s, "biomes")).toBe("generated");
  });

  it("saves the inputs and that the world was built, with the revision", async () => {
    const { s, api } = await open();
    await s.runAll();
    await vi.waitFor(() => expect(api.saves.length).toBe(1));
    expect((api.saves[0]!.inputs as { wizard: { built: boolean } }).wizard.built).toBe(true);
    expect(api.saves[0]!.revision).toBe(1);
    await vi.waitFor(() => expect(s.state.save.state).toBe("saved"));
  });

  it("opens a world that was built by building it again", async () => {
    const { s } = await open(fakeApi({ inputs: recordOf(defaultInputs(7, "Built"), true) }));
    expect(s.state.built).toBe(true);
    expect(s.state.frame).not.toBeNull();
    expect(status(s, "crust")).toBe("generated");
  });

  it("a new sea level makes the stages that read it stale and undo brings them back", async () => {
    const { s } = await open();
    await s.runAll();
    await s.commitSea(120);
    expect(s.state.inputs.planet.seaLevelM).toBe(120);
    expect(status(s, "climate")).toBe("stale");
    expect(status(s, "height")).toBe("generated");
    expect(s.state.canUndo).toBe(true);
    await s.undo();
    expect(s.state.inputs.planet.seaLevelM).toBe(0);
    expect(status(s, "climate")).toBe("generated");
    await s.redo();
    expect(status(s, "climate")).toBe("stale");
    expect(await s.rerunDownstream()).toBe(true);
    expect(status(s, "climate")).toBe("generated");
  });

  it("a slider drag is one undo step", async () => {
    const { s } = await open();
    for (const v of [0.31, 0.32, 0.33]) {
      await s.edit("Land share", (d) => void (d.stages.crust.landFraction = v), "crust.land");
    }
    await s.undo();
    expect(s.state.inputs.stages.crust.landFraction).toBe(0.3);
    expect(s.state.canUndo).toBe(false);
  });

  it("re-running a stage that has results is a comparison; cancel keeps the old, confirm takes the new", async () => {
    const { s } = await open();
    await s.runAll();
    const old = s.state.frame!.rasters["crust.mask"]!;
    await s.edit("Preset", (d) => {
      d.stages.crust.presetId = "archipelago";
      d.stages.crust.landFraction = 0.2;
    });
    await s.runStage("crust");
    expect(s.state.compare?.stage).toBe("crust");
    expect(s.state.compare?.words.nothing).toBe(false);
    await s.cancelCompare();
    expect(s.state.compare).toBeNull();
    expect(s.state.frame!.rasters["crust.mask"]).toBe(old);
    expect(status(s, "crust")).toBe("stale");

    await s.runStage("crust");
    await s.confirmCompare();
    expect(Array.from(s.state.frame!.rasters["crust.mask"]!)).not.toEqual(Array.from(old));
    expect(status(s, "crust")).toBe("generated");
    expect(status(s, "height")).toBe("stale");
  });

  it("the first run of a stage needs no confirmation", async () => {
    const { s } = await open();
    await s.runStage("crust");
    expect(s.state.compare).toBeNull();
    expect(status(s, "crust")).toBe("generated");
  });

  it("a locked stage cannot be run, and the lock is one undo step", async () => {
    const { s } = await open();
    await s.runAll();
    await s.toggleLock("crust");
    expect(status(s, "crust")).toBe("locked");
    expect(await s.runStage("crust")).toBe(false);
    await s.undo();
    expect(status(s, "crust")).toBe("generated");
  });

  it("says another device changed the world on a stale revision, and can take its version", async () => {
    const api = fakeApi();
    const { s } = await open(api);
    api.set({ revision: 5, name: "Elsewhere" });
    await s.rename("Mine");
    await vi.waitFor(() => expect(s.state.save.state).toBe("stale"));
    expect(s.state.save.message).toContain("Another device");
    await s.resolveStale("theirs");
    expect(s.state.name).toBe("Elsewhere");
    expect(s.state.save.state).toBe("saved");
  });

  it("keeps mine on top of the other version when asked", async () => {
    const api = fakeApi();
    const { s } = await open(api);
    api.set({ revision: 5 });
    await s.rename("Mine");
    await vi.waitFor(() => expect(s.state.save.state).toBe("stale"));
    await s.resolveStale("mine");
    await vi.waitFor(() => expect(s.state.save.state).toBe("saved"));
    expect(api.saves.at(-1)!.name).toBe("Mine");
    expect(api.saves.at(-1)!.revision).toBe(5);
  });

  it("a failed save says why and can be tried again", async () => {
    const api = fakeApi();
    const { s } = await open(api);
    const real = api.saveWorld;
    api.saveWorld = async () => {
      throw new Error("offline");
    };
    await s.rename("X");
    await vi.waitFor(() => expect(s.state.save.state).toBe("failed"));
    expect(s.state.save.message).toBe("Not saved: offline");
    api.saveWorld = real;
    s.retrySave();
    await vi.waitFor(() => expect(s.state.save.state).toBe("saved"));
  });

  it("knows when a re-rolled seed would discard manual work", () => {
    const plain = defaultInputs(1, "x");
    expect(hasManualWork(plain)).toBe(false);
    expect(
      hasManualWork({
        ...plain,
        userFeatures: [{ id: "a", kind: "city", position: [0, 1, 0], props: {} }],
      }),
    ).toBe(true);
    expect(hasManualWork({ ...plain, locks: [{ kind: "stage", id: "l", stage: "crust" }] })).toBe(
      false,
    );
  });
});
