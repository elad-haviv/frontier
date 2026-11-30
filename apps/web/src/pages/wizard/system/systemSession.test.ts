import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "../../../wizard/engine/index.ts";
import { defaultInputs } from "../../../wizard/index.ts";
import { editSystem, patchPlanet, patchStar } from "../../../wizard/system/index.ts";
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
const row = (s: WizardSession, id: string) => s.state.stages.find((r) => r.id === id)!;
const status = (s: WizardSession, id: string) => row(s, id).status;

describe("the solar system and the surface stages", () => {
  it("a new star mass makes climate and what follows it out of date, not the land", async () => {
    const { s } = await open();
    await s.runAll();
    expect(status(s, "climate")).toBe("generated");
    await s.edit("Star mass", (d) => editSystem(d, (sys) => patchStar(sys, { massSolar: 0.7 })));
    expect(status(s, "crust")).toBe("generated");
    expect(status(s, "height")).toBe("generated");
    expect(status(s, "climate")).toBe("stale");
    expect(status(s, "water")).toBe("stale");
    expect(status(s, "biomes")).toBe("stale");
    expect(row(s, "climate").reason).toBe("The star changed");
    expect(s.state.inputs.planet.fluxEarth).toBeLessThan(0.5);
  });

  it("moving the planet says the orbit changed; undo brings the statuses back", async () => {
    const { s } = await open();
    await s.runAll();
    await s.edit("Distance", (d) =>
      editSystem(d, (sys) => patchPlanet(sys, sys.hostId, { semiMajorAU: 1.3 })),
    );
    expect(status(s, "climate")).toBe("stale");
    expect(row(s, "climate").reason).toBe("This world's orbit changed");
    expect(status(s, "height")).toBe("generated");
    await s.undo();
    expect(status(s, "climate")).toBe("generated");
    expect(s.state.inputs.planet.fluxEarth).toBeCloseTo(1, 6);
  });

  it("says the same cause the same way before and after an undo and a redo", async () => {
    const { s } = await open();
    await s.runAll();
    await s.edit("Star mass", (d) => editSystem(d, (sys) => patchStar(sys, { massSolar: 0.7 })));
    expect(row(s, "climate").reason).toBe("The star changed");
    await s.undo();
    expect(status(s, "climate")).toBe("generated");
    await s.redo();
    expect(status(s, "climate")).toBe("stale");
    expect(row(s, "climate").reason).toBe("The star changed");
    expect(row(s, "water").status).toBe("stale");
    // Undo, then move the planet instead: the orbit, never "starlight".
    await s.undo();
    await s.edit("Distance", (d) =>
      editSystem(d, (sys) => patchPlanet(sys, sys.hostId, { semiMajorAU: 1.3 })),
    );
    expect(row(s, "climate").reason).toBe("This world's orbit changed");
    await s.undo();
    await s.redo();
    expect(row(s, "climate").reason).toBe("This world's orbit changed");
  });

  it("says the same after the world is saved and opened again", async () => {
    const { s, api } = await open();
    await s.runAll();
    await s.edit("Star mass", (d) => editSystem(d, (sys) => patchStar(sys, { massSolar: 0.7 })));
    await vi.waitFor(() => expect(api.saves.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    session?.dispose();
    const again = await open(api);
    await vi.waitFor(() => expect(status(again.s, "height")).toBe("generated"), { timeout: 20000 });
    expect(row(again.s, "climate").reason).toBe("The star changed");
    await again.s.undo();
    await again.s.redo();
    expect(row(again.s, "climate").reason).toBe("The star changed");
  }, 60_000);

  it("a tilt alone is named as the tilt, and the planet's mass reaches the land through gravity", async () => {
    const { s } = await open();
    await s.runAll();
    await s.edit("Tilt", (d) =>
      editSystem(d, (sys) => patchPlanet(sys, sys.hostId, { axialTiltDeg: 5 })),
    );
    expect(row(s, "climate").reason).toBe("Axial tilt changed");
    expect(status(s, "height")).toBe("generated");
    await s.edit("Mass", (d) =>
      editSystem(d, (sys) => patchPlanet(sys, sys.hostId, { massEarth: 1.5, radiusEarth: null })),
    );
    expect(status(s, "height")).toBe("stale");
  });

  it("the system is saved with the world and comes back", async () => {
    const { s, api } = await open();
    await s.edit("Star mass", (d) => editSystem(d, (sys) => patchStar(sys, { massSolar: 0.6 })));
    await vi.waitFor(() => expect(api.saves.length).toBeGreaterThan(0));
    const saved = api.saves.at(-1)!.inputs as { system: { star: { massSolar: number } } };
    expect(saved.system.star.massSolar).toBe(0.6);
    session?.dispose();
    const again = await open(api);
    expect(again.s.state.inputs.system?.star.massSolar).toBe(0.6);
    expect(again.s.state.inputs.planet.fluxEarth).toBeLessThan(0.5);
  });

  it("an old world without a system opens with the same planet card", async () => {
    const old = recordOf(defaultInputs(5, "Old"), false);
    delete (old as { system?: unknown }).system;
    const { s } = await open(fakeApi({ inputs: old }));
    expect(s.state.inputs.system?.planets).toHaveLength(1);
    expect(s.state.inputs.planet.fluxEarth).toBe(1);
  });
});
