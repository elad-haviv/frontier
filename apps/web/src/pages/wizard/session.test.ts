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
  it("says the full size is pending while it is built in the background, then that it landed", async () => {
    const s = (session = new WizardSession({
      worldId: "abcd1234",
      api: fakeApi(),
      engine: createEngine({ mode: "inline" }),
      saveDelay: 5,
    }));
    await s.load();
    expect(s.state.fullPending).toBe(false);
    await s.runAll();
    // The coarse world is drawn and the full size is on its way: the screen shows a sketch.
    expect(s.state.frame?.n).toBe(32);
    expect(s.state.fullPending).toBe(true);
    expect(s.state.refining).not.toBeNull();
    await vi.waitFor(() => expect(s.state.fullPending).toBe(false), { timeout: 100_000 });
    expect(s.state.frame?.n).toBe(96);
  }, 120_000);

  it("never says it is pending when the full size is not being built", async () => {
    const { s } = await open();
    await s.runAll();
    expect(s.state.frame?.n).toBe(32);
    expect(s.state.fullPending).toBe(false);
  });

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
    expect(s.state.compare?.batch).toBeDefined();
    await s.confirmCompare();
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

describe("running several stages at once", () => {
  it("shows one comparison for what follows, with a line per stage, and Cancel puts the old world back", async () => {
    const { s } = await open();
    await s.runAll();
    const old = Array.from(s.state.frame!.rasters["biomes.class"]!);
    const oldFrame = s.state.frame;
    await s.commitSea(900);
    const before = s.state.stages.map((r) => `${r.id}:${r.status}`);
    expect(await s.rerunDownstream()).toBe(true);
    const c = s.state.compare!;
    expect(c.batch!.parts.map((p) => p.stage)).toEqual(
      expect.arrayContaining(["climate", "water", "biomes", "landmarks", "civilisations"]),
    );
    expect(c.words.lines.some((l) => l.startsWith("Climate: "))).toBe(true);
    expect(Array.from(c.before.rasters["biomes.class"]!)).toEqual(old);
    expect(Array.from(c.after.rasters["biomes.class"]!)).not.toEqual(old);
    // Nothing is kept until it is confirmed: the screen still shows the old world, out of date.
    expect(s.state.frame).toBe(oldFrame);
    expect(s.state.stages.map((r) => `${r.id}:${r.status}`)).toEqual(before);

    await s.cancelCompare();
    expect(s.state.compare).toBeNull();
    expect(s.state.stages.map((r) => `${r.id}:${r.status}`)).toEqual(before);
    expect(s.state.frame).toBe(oldFrame);
    // The old results are really back in the engine, not just on the screen.
    const frame = await s.fullFrame();
    expect(Array.from(frame!.rasters["biomes.class"]!)).toEqual(old);

    // Again, and keep it.
    await s.rerunDownstream();
    await s.confirmCompare();
    expect(status(s, "biomes")).toBe("generated");
    expect(Array.from(s.state.frame!.rasters["biomes.class"]!)).not.toEqual(old);
  });

  it("Run everything compares too when stages have results, and the first build does not", async () => {
    const { s } = await open();
    await s.runEverything();
    expect(s.state.compare).toBeNull();
    expect(status(s, "biomes")).toBe("generated");
    await s.edit("Seed", (d) => void (d.seed = 99));
    await s.runEverything();
    expect(s.state.compare?.batch).toBeDefined();
    expect(s.state.compare!.batch!.parts.length).toBeGreaterThanOrEqual(7);
    await s.confirmCompare();
    expect(status(s, "crust")).toBe("generated");
    expect(s.state.compare).toBeNull();
  });

  it("an edit while comparing takes the new results back", async () => {
    const { s } = await open();
    await s.runAll();
    await s.commitSea(900);
    await s.rerunDownstream();
    expect(s.state.compare).not.toBeNull();
    await s.edit("Mountains", (d) => void (d.stages.height.mountainScale = 2));
    expect(s.state.compare).toBeNull();
    expect(status(s, "height")).toBe("stale");
  });
});

describe("reopening a world", () => {
  /** Saves what the session has, as the server would keep it, and opens that in a new session. */
  async function reopen(from: WizardSession, api: ReturnType<typeof fakeApi>) {
    await from.flushSave();
    const saved = api.saves.at(-1)!;
    const again = await open(
      fakeApi({ name: saved.name ?? "Aldmere", inputs: saved.inputs as World["inputs"] }),
    );
    return { second: again.s, saved };
  }
  const layer = (s: WizardSession, id: string) => Array.from(s.state.frame!.rasters[id]!);

  it("keeps the stages that were out of date after a sea level change out of date, with their old results", async () => {
    const { s, api } = await open();
    await s.runAll();
    const old = layer(s, "biomes.class");
    const oldRivers = layer(s, "water.flow");
    await s.commitSea(900);
    for (const id of ["climate", "water", "biomes", "landmarks", "civilisations"]) {
      expect(status(s, id)).toBe("stale");
    }
    const { second, saved } = await reopen(s, api);
    for (const id of ["crust", "height"]) expect(status(second, id)).toBe("generated");
    for (const id of ["climate", "water", "biomes", "landmarks", "civilisations"]) {
      expect(status(second, id)).toBe("stale");
    }
    expect(second.state.inputs.planet.seaLevelM).toBe(900);
    // The map still shows the results of the sea level they were made with.
    expect(layer(second, "biomes.class")).toEqual(old);
    expect(layer(second, "water.flow")).toEqual(oldRivers);
    expect(second.state.stages.find((r) => r.id === "biomes")!.reason).toMatch(/sea level/i);
    // And it is small: a few values, not a copy of the inputs for every stage.
    const wizard = (saved.inputs as { wizard: { ran: unknown } }).wizard;
    expect(JSON.stringify(wizard).length).toBeLessThan(1500);

    // Re-running what is out of date brings the map to the new sea level.
    expect(await second.rerunDownstream()).toBe(true);
    await second.confirmCompare();
    for (const id of ["climate", "water", "biomes"]) expect(status(second, id)).toBe("generated");
    expect(layer(second, "biomes.class")).not.toEqual(old);
  });

  it("a world with nothing out of date reopens with nothing out of date and saves nothing extra", async () => {
    const { s, api } = await open();
    await s.runAll();
    const { second, saved } = await reopen(s, api);
    for (const r of second.state.stages.filter((r) => r.built && !r.off))
      expect(r.status).toBe("generated");
    expect((saved.inputs as { wizard: { ran?: unknown } }).wizard.ran).toBeUndefined();
  });

  it("a stage that was run later than the one it reads stays out of date with the reason", async () => {
    const { s, api } = await open();
    await s.runAll();
    await s.edit("Mountains", (d) => void (d.stages.height.mountainScale = 1.6));
    expect(status(s, "height")).toBe("stale");
    await s.runStage("height");
    await s.confirmCompare();
    expect(status(s, "height")).toBe("generated");
    expect(status(s, "climate")).toBe("stale");
    const { second } = await reopen(s, api);
    expect(status(second, "height")).toBe("generated");
    expect(status(second, "climate")).toBe("stale");
    expect(status(second, "water")).toBe("stale");
    expect(second.state.stages.find((r) => r.id === "climate")!.reason).toContain("Heights");
  });

  it("a stage that was never run stays empty", async () => {
    const { s, api } = await open();
    await s.runStage("crust");
    const { second } = await reopen(s, api);
    expect(status(second, "crust")).toBe("generated");
    expect(status(second, "height")).toBe("empty");
  });

  it("a world saved before this record existed is built from its inputs as before", async () => {
    const { s } = await open(fakeApi({ inputs: recordOf(defaultInputs(7, "Old"), true) }));
    expect(status(s, "biomes")).toBe("generated");
  });
});
