import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it } from "vitest";
import { createEngine } from "../../../wizard/engine/index.ts";
import { defaultInputs } from "../../../wizard/index.ts";
import {
  defineSystem,
  editSpace,
  editStarSystem,
  makeContextOf,
  makeStage,
  neighbourhoodOf,
  starStepLabel,
} from "../../../wizard/space/index.ts";
import { addPlanet, patchPlanet, patchStar } from "../../../wizard/system/index.ts";
import { WizardSession, recordOf } from "../session.ts";

type World = WorldResponse["world"];

function fakeApi() {
  let world: World = {
    id: "abcd1234",
    name: "Aldmere",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs: recordOf(defaultInputs(48213, "Aldmere"), false),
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

describe("editing another star's system in a world", () => {
  it("puts no surface stage out of date and leaves the planet card as it was; undo gives the step's name and goes back", async () => {
    session = new WizardSession({
      worldId: "abcd1234",
      api: fakeApi(),
      engine: createEngine({ mode: "inline" }),
      refine: false,
      saveDelay: 5,
    });
    const s = session;
    await s.load();
    await s.edit("Make space", (d) =>
      editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))),
    );
    const star = neighbourhoodOf(s.state.inputs.space!, makeContextOf(s.state.inputs))[4]!;
    await s.edit("Make a system", (d) =>
      editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)),
    );
    await s.runAll();
    const statuses = () => s.state.stages.map((r) => `${r.id}:${r.status}`).join(" ");
    const before = statuses();
    const card = JSON.stringify(s.state.inputs.planet);
    const homeSystem = JSON.stringify(s.state.inputs.system);
    const first = s.state.inputs.space!.systems[star.id]!.planets[0]!.id;

    await s.edit(
      starStepLabel("Nadaae", "Planet d distance"),
      (d) =>
        void editStarSystem(d, star.id, (sys) => patchPlanet(sys, first, { semiMajorAU: 0.4 })),
    );
    await s.edit(
      starStepLabel("Nadaae", "Star mass"),
      (d) => void editStarSystem(d, star.id, (sys) => patchStar(sys, { massSolar: 0.3 })),
    );
    await s.edit(
      starStepLabel("Nadaae", "Add a planet"),
      (d) => void editStarSystem(d, star.id, (sys) => void addPlanet(sys, d.seed)),
    );

    expect(statuses()).toBe(before);
    expect(JSON.stringify(s.state.inputs.planet)).toBe(card);
    expect(JSON.stringify(s.state.inputs.system)).toBe(homeSystem);
    expect(s.state.undoLabel).toBe("Nadaae: add a planet");
    const n = s.state.inputs.space!.systems[star.id]!.planets.length;

    await s.undo();
    expect(s.state.undoLabel).toBe("Nadaae: star mass");
    expect(s.state.inputs.space!.systems[star.id]!.planets.length).toBe(n - 1);
    await s.undo();
    await s.undo();
    expect(
      s.state.inputs.space!.systems[star.id]!.planets.find((p) => p.id === first)!.semiMajorAU,
    ).not.toBe(0.4);
    expect(statuses()).toBe(before);
    expect(JSON.stringify(s.state.inputs.planet)).toBe(card);
  }, 60_000);
});
