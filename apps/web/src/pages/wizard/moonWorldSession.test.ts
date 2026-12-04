import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it } from "vitest";
import { FULL_N } from "../../wizard/core/index.ts";
import { createEngine, type WizardEngine } from "../../wizard/engine/index.ts";
import { defaultInputs, serialiseInputs, updateInputs } from "../../wizard/index.ts";
import { defaultMoonWorld } from "../../wizard/moon/surface.ts";
import { editSystem } from "../../wizard/system/link.ts";
import { addMoon, patchMoon } from "../../wizard/system/moons.ts";
import { WizardSession, changedBody, recordOf, savedMoonParts } from "./session.ts";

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

/** An engine whose full-size runs wait for a gate, so a build can be kept in flight. */
function slowFull(real: WizardEngine, gate: Promise<void>): WizardEngine {
  return new Proxy(real, {
    get(t, k) {
      if (k === "run")
        return (req: { n: number }, cb?: never) => {
          const job = t.run(req as never, cb);
          if (req.n !== FULL_N) return job;
          return { cancel: () => job.cancel(), done: gate.then(() => job.done) };
        };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  }) as WizardEngine;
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

  it("a planet's full-size build that ends while a moon is being opened never lands on the moon", async () => {
    const real = createEngine({ mode: "inline" });
    let moonRelease: () => void = () => undefined;
    const moonGate = new Promise<void>((r) => (moonRelease = r));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let reached: () => void = () => undefined;
    const atFull = new Promise<void>((r) => (reached = r));
    const engine = new Proxy(real, {
      get(t, k) {
        if (k === "frame")
          return async (n: number) => {
            if (n === FULL_N) {
              reached();
              await gate;
            }
            return t.frame(n);
          };
        const v = (t as unknown as Record<string | symbol, unknown>)[k];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    }) as WizardEngine;
    const api = fakeApi(recordOf(base, false));
    session = new WizardSession({
      worldId: "abcd1234",
      api,
      engine,
      moonEngine: () => slowFull(createEngine({ mode: "inline", body: "moon" }), moonGate),
      saveDelay: 5,
    });
    const s = session;
    await s.load();
    await s.runAll();
    await atFull;
    // The planet's full build is at its last step; now the moon is opened.
    const opened = s.openMoonWorld(moonId);
    const seen: (string | undefined)[] = [];
    s.subscribe(() => {
      if (s.state.body === moonId && s.state.frame) seen.push(s.state.frame.body);
    });
    // Wait until the moon is built (its own full-size build is then running) and then let the
    // planet's build finish.
    for (let i = 0; i < 200 && !(s.state.body === moonId && s.state.refining); i++)
      await new Promise((r) => setTimeout(r, 50));
    expect(s.state.refining).not.toBeNull();
    release();
    await opened;
    await new Promise((r) => setTimeout(r, 400));
    // The moon's own full-size build is still going: the planet's ending did not stop or finish it.
    expect(s.state.refining).not.toBeNull();
    expect(s.state.fullPending).toBe(true);
    moonRelease();
    await new Promise((r) => setTimeout(r, 1500));
    expect(s.state.body).toBe(moonId);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((b) => b === "moon")).toBe(true);
  });

  it("on a moon, undo gives back a run that was replaced (statuses are read under the moon's view)", async () => {
    const { s } = await open();
    await s.openMoonWorld(moonId);
    expect(row(s, "crust").status).toBe("generated");
    await s.edit("Craters", (d) => void (d.stages.crust.craters = "many"));
    expect(row(s, "crust").status).toBe("stale");
    await s.runStage("crust");
    await s.confirmCompare();
    expect(row(s, "crust").status).toBe("generated");
    await s.undo();
    expect(row(s, "crust").status).toBe("generated");
    expect(s.state.inputs.stages.crust.craters).toBe("normal");
  });

  it("keeps a margin under the server's limit, which measures the whole record", async () => {
    const { s, api } = await open();
    await s.openMoonWorld(moonId);
    const before = api.saves.length;
    await s.edit("Nearly too big", (d) => {
      d.userFeatures.push({
        id: "u1",
        kind: "crater",
        position: [1, 0, 0],
        props: { note: "x".repeat(3 * 1024 * 1024 - 6000) },
      });
    });
    await s.flushSave();
    expect(api.saves.length).toBe(before);
    expect(s.state.save.message).toMatch(/too big/);
  });

  it("names the step in the notice, and says when it was on the other body", async () => {
    const { s } = await open();
    await s.openMoonWorld(moonId);
    await s.edit("Craters", (d) => void (d.stages.crust.craters = "many"));
    await s.undo();
    expect(s.state.notice).toBe("Undone: Selene: Craters.");
    await s.redo();
    expect(s.state.notice).toBe("Redone: Selene: Craters.");
    await s.setBody(null);
    await s.undo();
    expect(s.state.notice).toMatch(/^Undone: Selene: Craters\. That step was on a moon/);
  });

  it("tells which body a step changed", () => {
    const a = base;
    const b = updateInputs(a, (d) => {
      (d.moonWorlds ??= {})[moonId] = defaultMoonWorld();
    });
    const c = updateInputs(a, (d) => {
      d.seed += 1;
    });
    expect(changedBody(a, b)).toBe(moonId);
    expect(changedBody(a, c)).toBeNull();
  });
});
