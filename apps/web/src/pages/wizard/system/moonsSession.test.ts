import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "../../../wizard/engine/index.ts";
import { defaultInputs } from "../../../wizard/index.ts";
import {
  addMoon,
  editSystem,
  generateSystem,
  patchMoon,
  patchStar,
  removeMoon,
} from "../../../wizard/system/index.ts";
import { WizardSession, recordOf } from "../session.ts";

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

async function open(api = fakeApi()) {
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
const row = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!;
const status = (s: WizardSession, id: string) => row(s, id).status;

describe("moons and the surface stages", () => {
  it("a world with no moons gets no tide, and opening the moons stage does not touch its surface", async () => {
    const { s } = await open();
    await s.runAll();
    expect(s.state.inputs.planet.tideRangeM).toBeUndefined();
    expect(status(s, "erosion")).toBe("generated");
    // Changes the clock reads only (a moon's phase) are not surface inputs... but adding a moon is.
  });

  it("adding a moon gives tides: erosion and what follows it are out of date, the land and climate are not", async () => {
    const { s } = await open();
    await s.runAll();
    await s.edit("Add a moon", (d) =>
      editSystem(d, (sys) => void addMoon(sys, d.seed, sys.hostId)),
    );
    expect(s.state.inputs.planet.tideRangeM).toBeGreaterThan(0);
    expect(status(s, "crust")).toBe("generated");
    expect(status(s, "height")).toBe("generated");
    expect(status(s, "climate")).toBe("generated");
    expect(status(s, "water")).toBe("generated");
    expect(status(s, "erosion")).toBe("stale");
    expect(row(s, "erosion").reason).toBe("Tides changed");
    // Undo puts it all back; so does redo, with the same reason.
    await s.undo();
    expect(status(s, "erosion")).toBe("generated");
    expect(s.state.inputs.planet.tideRangeM).toBeUndefined();
    await s.redo();
    expect(row(s, "erosion").reason).toBe("Tides changed");
  });

  it("a moon's size or distance changes the tide; its phase, name and colour do not touch the surface", async () => {
    const { s } = await open();
    await s.edit("Add a moon", (d) =>
      editSystem(d, (sys) => void addMoon(sys, d.seed, sys.hostId)),
    );
    await s.runAll();
    const id = s.state.inputs.system!.moons[0]!.id;
    await s.edit("Phase", (d) =>
      editSystem(d, (sys) =>
        patchMoon(sys, id, { phaseDeg: 123, name: "Luna", inclinationDeg: 9 }),
      ),
    );
    expect(status(s, "erosion")).toBe("generated");
    const before = s.state.inputs.planet.tideRangeM!;
    await s.edit("Distance", (d) =>
      editSystem(d, (sys) => patchMoon(sys, id, { semiMajorKm: sys.moons[0]!.semiMajorKm / 2 })),
    );
    expect(s.state.inputs.planet.tideRangeM!).toBeGreaterThan(before);
    expect(status(s, "erosion")).toBe("stale");
    expect(status(s, "climate")).toBe("generated");
  });

  it("removing the moon returns to the star's tide alone", async () => {
    const { s } = await open();
    await s.edit("Add a moon", (d) =>
      editSystem(d, (sys) => void addMoon(sys, d.seed, sys.hostId)),
    );
    const id = s.state.inputs.system!.moons[0]!.id;
    const withMoon = s.state.inputs.planet.tideRangeM!;
    await s.edit("Remove", (d) => editSystem(d, (sys) => removeMoon(sys, id)));
    expect(s.state.inputs.system!.moons).toHaveLength(0);
    expect(s.state.inputs.planet.tideRangeM!).toBeLessThan(withMoon);
  });

  it("Generate system makes moons and small bodies too, and they are saved and come back", async () => {
    const { s, api } = await open();
    await s.edit("Generate", (d) => {
      d.system = generateSystem(d.seed, d.system!, d.mythMode);
      editSystem(d, () => undefined);
    });
    const made = s.state.inputs.system!;
    expect(made.made.moons).toBe(true);
    expect(made.made.small).toBe(true);
    expect(made.belts.length + made.comets.length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(api.saves.length).toBeGreaterThan(0));
    session?.dispose();
    const again = await open(api);
    expect(JSON.stringify(again.s.state.inputs.system!.moons)).toBe(JSON.stringify(made.moons));
    expect(JSON.stringify(again.s.state.inputs.system!.comets)).toBe(JSON.stringify(made.comets));
  });

  it("a world saved before moons existed opens the same: no moons, no tide, nothing out of date", async () => {
    const old = JSON.parse(JSON.stringify(recordOf(defaultInputs(48213, "Old"), false)));
    delete old.system.moons;
    delete old.system.rings;
    delete old.system.belts;
    delete old.system.comets;
    delete old.system.made;
    delete old.planet.tideRangeM;
    const { s } = await open(fakeApi({ inputs: old }));
    expect(s.state.inputs.system!.moons).toEqual([]);
    expect(s.state.inputs.planet.tideRangeM).toBeUndefined();
    await s.runAll();
    expect(s.state.stages.every((r) => r.status !== "stale")).toBe(true);
    // The star still explains itself as before.
    await s.edit("Star", (d) => editSystem(d, (sys) => patchStar(sys, { massSolar: 0.7 })));
    expect(row(s, "climate").reason).toBe("The star changed");
  });
});
