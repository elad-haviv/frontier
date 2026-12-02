import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "../../wizard/engine/index.ts";
import { defaultInputs, serialiseInputs } from "../../wizard/index.ts";
import { SHAPES } from "../../wizard/markers/sets.ts";
import { WizardSession, lastMarkers, recordOf, savedMarkers } from "./session.ts";

type World = WorldResponse["world"];

function fakeApi(inputs: World["inputs"]) {
  let world: World = {
    id: "abcd1234",
    name: "Aldmere",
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

const sessions: WizardSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose();
  vi.unstubAllGlobals();
});

async function open(api: ReturnType<typeof fakeApi>): Promise<WizardSession> {
  const s = new WizardSession({
    worldId: "abcd1234",
    api,
    engine: createEngine({ mode: "inline" }),
    refine: false,
    saveDelay: 5,
  });
  sessions.push(s);
  await s.load();
  return s;
}

describe("the marker set of a world", () => {
  it("is Shapes for a world saved before there was a choice", async () => {
    // What an older version saved: the inputs and that it was built, nothing about markers.
    const old = recordOf(defaultInputs(7, "Old"), false);
    expect((old["wizard"] as Record<string, unknown>)["markers"]).toBeUndefined();
    expect(savedMarkers(old)).toBe(SHAPES);
    expect(savedMarkers({})).toBe(SHAPES);
    expect(savedMarkers({ wizard: { markers: { set: 3 } } })).toBe(SHAPES);
    const s = await open(fakeApi(old));
    expect(s.state.markers).toBe(SHAPES);
  });

  it("is kept beside the inputs, never in them", () => {
    const inputs = defaultInputs(7, "Aldmere");
    const record = recordOf(inputs, true, undefined, "Skyrim");
    expect((record["wizard"] as { markers: unknown }).markers).toEqual({ set: "Skyrim" });
    // The inputs themselves are the same text with any marker set.
    const bare = (r: Record<string, unknown>) => ({ ...r, wizard: null });
    expect(bare(record)).toEqual(bare(recordOf(inputs, true)));
    expect(serialiseInputs(inputs)).not.toContain("Skyrim");
  });

  it("is saved with the world and read back when it is opened again", async () => {
    const api = fakeApi(recordOf(defaultInputs(7, "Aldmere"), false));
    const s = await open(api);
    s.setMarkers("Skyrim");
    expect(s.state.markers).toBe("Skyrim");
    await vi.waitFor(() => expect(api.saves.length).toBe(1));
    expect(savedMarkers(api.saves[0]!.inputs)).toBe("Skyrim");
    const again = await open(api);
    expect(again.state.markers).toBe("Skyrim");
    // Back to shapes: the record says nothing again.
    again.setMarkers(SHAPES);
    await vi.waitFor(() => expect(api.saves.length).toBe(2));
    expect((api.saves[1]!.inputs as { wizard: object }).wizard).not.toHaveProperty("markers");
  });

  it("never marks a stage out of date, runs nothing and is not a step of undo", async () => {
    const api = fakeApi(recordOf(defaultInputs(7, "Aldmere"), false));
    const s = await open(api);
    await s.runAll();
    await vi.waitFor(() => expect(s.state.save.state).toBe("saved"));
    const before = {
      stages: s.state.stages.map((r) => [r.id, r.status]),
      frame: s.state.frame,
      inputs: s.state.inputs,
      ran: s.state.ran,
      canUndo: s.state.canUndo,
    };
    s.setMarkers("ESO");
    await vi.waitFor(() => expect(savedMarkers(api.saves.at(-1)!.inputs)).toBe("ESO"));
    expect(s.state.stages.map((r) => [r.id, r.status])).toEqual(before.stages);
    expect(s.state.stages.every((r) => r.status !== "stale")).toBe(true);
    // The same world is drawn: nothing was built again.
    expect(s.state.frame).toBe(before.frame);
    expect(s.state.inputs).toBe(before.inputs);
    expect(s.state.ran).toBe(before.ran);
    expect(s.state.busy).toBeNull();
    expect(s.state.canUndo).toBe(before.canUndo);
    // Opened again, every stage is as it was saved: still none out of date.
    const again = await open(api);
    expect(again.state.markers).toBe("ESO");
    expect(again.state.stages.every((r) => r.status !== "stale")).toBe(true);
  });

  it("is remembered in the browser, so a new world starts with the set chosen last", async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    // No history yet: shapes.
    expect(lastMarkers()).toBe(SHAPES);
    const s = await open(fakeApi(recordOf(defaultInputs(7, "Aldmere"), false)));
    s.setMarkers("Skyrim");
    expect(lastMarkers()).toBe("Skyrim");
    expect(savedMarkers(recordOf(defaultInputs(8, "New"), false, undefined, lastMarkers()))).toBe(
      "Skyrim",
    );
  });
});
