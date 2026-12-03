import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineCancelled, createEngine } from "../../wizard/engine/client.ts";
import { FULL_N } from "../../wizard/core/grid.ts";
import { defaultInputs } from "../../wizard/index.ts";
import { WizardSession, recordOf } from "./session.ts";

type World = WorldResponse["world"];

function fakeApi(inputs: World["inputs"]) {
  const world: World = {
    id: "abcd1234",
    name: "Aldmere",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    revision: 1,
    inputs,
  };
  return {
    world: async () => ({ world }),
    saveWorld: async (_id: string, body: SaveWorldRequest) => ({
      world: { ...world, inputs: body.inputs },
    }),
  };
}

interface FakeJob {
  cancel: ReturnType<typeof vi.fn>;
  done: Promise<never>;
}

/** An engine whose full-size runs never finish by themselves: they end only when cancelled. */
function engineWithHungFullRuns(jobs: FakeJob[]) {
  const real = createEngine({ mode: "inline" });
  return new Proxy(real, {
    get(target, key) {
      if (key === "run") {
        return (req: { n: number }, ...rest: unknown[]) => {
          if (req.n !== FULL_N)
            return (target.run as (...a: unknown[]) => unknown)(req, ...rest) as never;
          let reject!: (e: unknown) => void;
          const done = new Promise<never>((_, r) => (reject = r));
          const job: FakeJob = { done, cancel: vi.fn(() => reject(new EngineCancelled())) };
          jobs.push(job);
          return job as never;
        };
      }
      const v = Reflect.get(target, key) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

const sessions: WizardSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose();
});

describe("the full-size build in the background", () => {
  it("is never run twice at once: a new one takes the place of the one running, and the old one's end changes nothing", async () => {
    const jobs: FakeJob[] = [];
    const s = new WizardSession({
      worldId: "abcd1234",
      api: fakeApi(recordOf(defaultInputs(7, "Aldmere"), false)),
      engine: engineWithHungFullRuns(jobs),
      saveDelay: 5,
    });
    sessions.push(s);
    await s.load();
    await s.runAll();
    await vi.waitFor(() => expect(jobs.length).toBe(1));
    expect(s.state.fullPending).toBe(true);

    await s.catchUp();
    expect(jobs.length).toBe(2);
    expect(jobs[0]!.cancel).toHaveBeenCalled();
    expect(jobs[1]!.cancel).not.toHaveBeenCalled();
    // Let the first one's cancellation reach its handler: the second is still on its way.
    await new Promise((r) => setTimeout(r, 20));
    expect(s.state.fullPending).toBe(true);
    expect(s.state.refining).not.toBeNull();
  }, 60_000);
});
