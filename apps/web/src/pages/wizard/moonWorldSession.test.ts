import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it } from "vitest";
import { createEngine } from "../../wizard/engine/index.ts";
import { defaultInputs, serialiseInputs, updateInputs } from "../../wizard/index.ts";
import { editSystem } from "../../wizard/system/link.ts";
import { addMoon, patchMoon } from "../../wizard/system/moons.ts";
import { WizardSession, recordOf, savedMoonParts } from "./session.ts";

type World = WorldResponse["world"];

const base = updateInputs(defaultInputs(31415, "Aldoria"), (d) => {
  editSystem(d, (s) => {
    const a = addMoon(s, d.seed, s.hostId, { semiMajorKm: 384400 })!;
    const b = addMoon(s, d.seed, s.hostId, { semiMajorKm: 900000 })!;
    patchMoon(s, a, { name: "Selene", radiusKm: 1737 });
    patchMoon(s, b, { name: "Pebble", radiusKm: 40, type: "rocky" });
  });
});
const moonId = base.system!.moons.find((m) => m.name === "Selene")!.id;
const pebbleId = base.system!.moons.find((m) => m.name === "Pebble")!.id;

function fakeApi(inputs: Record<string, unknown>) {
  let world: World = {
    id: "abcd1234",
    name: "Aldoria",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs,
  };
  const saves: SaveWorldRequest[] = [];
  return {
    saves,
    world: async () => ({ world }),
    saveWorld: async (_id: string, body: SaveWorldRequest) => {
      saves.push(body);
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

async function open(inputs: Record<string, unknown> = recordOf(base, false)) {
  const api = fakeApi(inputs);
  session = new WizardSession({
    worldId: "abcd1234",
    api,
    engine: createEngine({ mode: "inline" }),
    moonEngine: () => createEngine({ mode: "inline", body: "moon" }),
    refine: false,
    saveDelay: 5,
  });
  await session.load();
  return { s: session, api };
}
const row = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!;

describe("a moon's surface in the session", () => {
  it("opens a moon with its four stages built and the rest shown as not for this world", async () => {
    const { s } = await open();
    await s.runAll();
    expect(await s.openMoonWorld(moonId)).toBe(true);
    expect(s.state.body).toBe(moonId);
    expect(s.state.built).toBe(true);
    for (const id of ["crust", "height", "climate", "landmarks"]) {
      expect(row(s, id).hasOutputs).toBe(true);
    }
    expect(row(s, "water").unavailable).toMatch(/no air/i);
    expect(row(s, "water").built).toBe(false);
    expect(Object.keys(s.state.frame!.rasters)).toContain("height.v0");
  });

  it("editing a moon never changes the planet's surface, and going back finds the planet as it was", async () => {
    const { s } = await open();
    await s.runAll();
    const planetStages = s.state.stages.map((r) => `${r.id}:${r.status}`);
    const planetFrame = s.state.frame;
    const homeJson = serialiseInputs({ ...s.state.home, moonWorlds: undefined, system: null });
    await s.openMoonWorld(moonId);
    await s.edit("Craters", (d) => {
      d.stages.crust.craters = "many";
    });
    await s.edit("Seed", (d) => {
      d.seed += 7;
    });
    expect(s.state.home.moonWorlds?.[moonId]?.stages.crust.craters).toBe("many");
    await s.setBody(null);
    expect(s.state.body).toBeNull();
    expect(s.state.stages.map((r) => `${r.id}:${r.status}`)).toEqual(planetStages);
    expect(s.state.frame).toBe(planetFrame);
    expect(serialiseInputs({ ...s.state.home, moonWorlds: undefined, system: null })).toBe(
      homeJson,
    );
    expect(s.state.home.seed).toBe(31415);
    expect(s.state.home.stages.crust.craters).toBeUndefined();
  });

  it("shares one undo with the planet, and a name is prefixed with the moon", async () => {
    const { s } = await open();
    await s.openMoonWorld(moonId);
    await s.edit("Craters", (d) => {
      d.stages.crust.craters = "few";
    });
    expect(s.state.undoLabel).toMatch(/Craters/);
    expect(s.state.undoLabel).toMatch(/Aldoria|Selene/);
    await s.undo();
    expect(s.state.home.moonWorlds?.[moonId]?.stages.crust.craters).toBe("normal");
    expect(s.state.inputs.stages.crust.craters).toBe("normal");
    await s.redo();
    expect(s.state.inputs.stages.crust.craters).toBe("few");
  });

  it("is saved inside the planet's record and read back, with what each moon had built", async () => {
    const { s, api } = await open();
    await s.openMoonWorld(moonId);
    await s.edit("Craters", (d) => {
      d.stages.crust.craters = "many";
    });
    await s.flushSave();
    const saved = api.saves.at(-1)!.inputs as Record<string, unknown>;
    expect(JSON.stringify(saved)).not.toContain('"body"');
    expect(Object.keys((saved.moonWorlds ?? {}) as object)).toEqual([moonId]);
    expect(savedMoonParts(saved)[moonId]?.built).toBe(true);
    // Reopened: the planet first, the moon as it was.
    const again = await open(saved);
    expect(again.s.state.body).toBeNull();
    expect(again.s.state.home.moonWorlds?.[moonId]?.stages.crust.craters).toBe("many");
    await again.s.setBody(moonId);
    expect(again.s.state.inputs.stages.crust.craters).toBe("many");
    expect(again.s.state.built).toBe(true);
  });

  it("says a moon too small to be round cannot be opened", async () => {
    const { s } = await open();
    expect(await s.openMoonWorld(pebbleId)).toBe(false);
    expect(s.state.body).toBeNull();
    expect(await s.setBody(pebbleId)).toBe(false);
  });

  it("goes back to the planet when the moon it is on stops existing (undo past its adding)", async () => {
    const { s } = await open();
    let id = "";
    await s.edit("Add a moon", (d) =>
      editSystem(d, (sys) => {
        id = addMoon(sys, d.seed, sys.hostId, { semiMajorKm: 500000 })!;
        patchMoon(sys, id, { radiusKm: 1200 });
      }),
    );
    await s.openMoonWorld(id);
    expect(s.state.body).toBe(id);
    await s.undo();
    expect(s.state.body).toBe(id);
    await s.undo();
    expect(s.state.body).toBeNull();
    expect(s.state.inputs).toBe(s.state.home);
  });

  it("refuses to save a world over the size limit, in words", async () => {
    const { s, api } = await open();
    await s.openMoonWorld(moonId);
    await s.edit("Huge", (d) => {
      d.userFeatures.push(
        ...Array.from({ length: 1 }, () => ({
          id: "u1",
          kind: "crater",
          position: [1, 0, 0] as [number, number, number],
          props: { note: "x".repeat(4 * 1024 * 1024) },
        })),
      );
    });
    const before = api.saves.length;
    await s.flushSave();
    expect(api.saves.length).toBe(before);
    expect(s.state.save.state).toBe("failed");
    expect(s.state.save.message).toMatch(/too big/);
  });

  it("keeps a world with two moon surfaces far below the limit (size measured)", async () => {
    const { s, api } = await open();
    await s.runAll();
    let second = "";
    await s.edit("Add a moon", (d) =>
      editSystem(d, (sys) => {
        second = addMoon(sys, d.seed, sys.hostId, { semiMajorKm: 600000 })!;
        patchMoon(sys, second, { name: "Titania", radiusKm: 800 });
      }),
    );
    await s.openMoonWorld(moonId);
    await s.edit("Craters", (d) => void (d.stages.crust.craters = "many"));
    await s.openMoonWorld(second);
    await s.edit("Craters", (d) => void (d.stages.crust.craters = "few"));
    await s.flushSave();
    const bytes = JSON.stringify(api.saves.at(-1)!.inputs).length;
    const one = JSON.stringify(
      (api.saves.at(-1)!.inputs as { moonWorlds: object }).moonWorlds,
    ).length;
    console.log(`saved world with two moon surfaces: ${bytes} bytes (moon surfaces ${one} bytes)`);
    expect(bytes).toBeLessThan(1024 * 1024);
  });
});
