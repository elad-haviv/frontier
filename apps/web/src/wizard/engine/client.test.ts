import { afterEach, describe, expect, it } from "vitest";
import { PREVIEW_N, defaultInputs, updateInputs } from "../core/index.ts";
import { type WizardEngine, EngineCancelled, createEngine } from "./client.ts";
import type { Snapshot } from "./protocol.ts";

// No Worker exists under Node, so these also check the main-thread fallback.
let engine: WizardEngine | null = null;
afterEach(() => {
  engine?.dispose();
  engine = null;
});

const status = (s: Snapshot, id: string) => s.stages.find((r) => r.id === id)!.status;
const world = () => defaultInputs(48213, "Test");
const BUILT = ["crust", "height", "climate", "water", "biomes", "landmarks", "civilisations"];

async function built(): Promise<WizardEngine> {
  engine = createEngine();
  await engine.setInputs(world());
  await engine.run({ scope: "all", n: PREVIEW_N }).done;
  return engine;
}

describe("the engine client on the main thread", () => {
  it("falls back to the main thread without Workers", () => {
    engine = createEngine();
    expect(engine.mode).toBe("inline");
  });

  it("lists all eleven stages, and only seven of them can run", async () => {
    engine = createEngine();
    const s = await engine.setInputs(world());
    expect(s.stages.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(s.stages.filter((r) => r.built).map((r) => r.id)).toEqual(BUILT);
    expect(s.stages.every((r) => r.status === "empty")).toBe(true);
  });

  it("run all makes the seven built stages generated and leaves the later ones empty", async () => {
    const e = await built();
    const s = await e.snapshot();
    for (const id of BUILT) expect(status(s, id)).toBe("generated");
    for (const id of ["plates", "erosion", "resources", "life"]) {
      expect(status(s, id)).toBe("empty");
    }
    const frame = await e.frame(PREVIEW_N);
    expect(Object.keys(frame.rasters)).toEqual(
      expect.arrayContaining([
        "crust.mask",
        "height.v0",
        "climate.temp.01",
        "water.river",
        "biomes.class",
      ]),
    );
    expect(frame.rasters["height.v0"]!.length).toBe(6 * PREVIEW_N * PREVIEW_N);
  });

  it("reports progress while it runs", async () => {
    engine = createEngine();
    await engine.setInputs(world());
    const seen: number[] = [];
    await engine.run({ scope: "all", n: PREVIEW_N }, (p) => seen.push(p.overall)).done;
    expect(seen.length).toBeGreaterThan(4);
    expect(Math.max(...seen)).toBe(1);
  });

  it("a new sea level makes climate, water and biomes stale, and crust and height not", async () => {
    const e = await built();
    const s = await e.setInputs(
      updateInputs(world(), (d) => {
        d.planet.seaLevelM = 150;
      }),
    );
    expect(status(s, "crust")).toBe("generated");
    expect(status(s, "height")).toBe("generated");
    for (const id of ["climate", "water", "biomes"]) expect(status(s, id)).toBe("stale");
    expect(s.stages.find((r) => r.id === "climate")!.reason).toBe("Sea level changed");
  });

  it("running from the first stale stage clears the stale marks", async () => {
    const e = await built();
    await e.setInputs(
      updateInputs(world(), (d) => {
        d.planet.seaLevelM = 150;
      }),
    );
    const { snapshot } = await e.run({ scope: "from", stage: "climate", n: PREVIEW_N }).done;
    for (const id of BUILT) expect(status(snapshot, id)).toBe("generated");
  });

  it("a locked stage keeps its results through a run of everything", async () => {
    const e = await built();
    const before = (await e.frame(PREVIEW_N)).rasters["crust.mask"]!;
    const locked = updateInputs(world(), (d) => {
      d.locks.push({ kind: "stage", id: "lock-crust", stage: "crust" });
      d.stages.crust.presetId = "archipelago";
    });
    await e.setInputs(locked);
    const { report, snapshot } = await e.run({ scope: "all", n: PREVIEW_N }).done;
    expect(report.skipped).toContainEqual({ stage: "crust", reason: "locked" });
    expect(status(snapshot, "crust")).toBe("locked");
    const after = (await e.frame(PREVIEW_N)).rasters["crust.mask"]!;
    expect(Array.from(after)).toEqual(Array.from(before));
  });

  it("a preview is a comparison until it is committed or discarded", async () => {
    const e = await built();
    const old = Array.from((await e.frame(PREVIEW_N)).rasters["crust.mask"]!);
    await e.setInputs(
      updateInputs(world(), (d) => {
        d.stages.crust.presetId = "archipelago";
        d.stages.crust.landFraction = 0.2;
      }),
    );
    const pv = await e.preview("crust", PREVIEW_N).done;
    expect(pv.summary.stage).toBe("crust");
    expect(
      pv.summary.layers.find((l) => l.layer === "crust.mask")!.changedFraction,
    ).toBeGreaterThan(0);
    expect(Array.from(pv.before.rasters["crust.mask"]!)).toEqual(old);
    expect(Array.from(pv.after.rasters["crust.mask"]!)).not.toEqual(old);
    // Nothing else is touched in the "after" world.
    expect(pv.after.rasters["height.v0"]).toBeDefined();

    // Discard: the committed world is as it was.
    await e.discard("crust", PREVIEW_N);
    expect(Array.from((await e.frame(PREVIEW_N)).rasters["crust.mask"]!)).toEqual(old);

    // Preview again and commit: the world changes, and what is built on it goes stale.
    await e.preview("crust", PREVIEW_N).done;
    const snap = await e.commit("crust", PREVIEW_N);
    expect(Array.from((await e.frame(PREVIEW_N)).rasters["crust.mask"]!)).not.toEqual(old);
    expect(status(snap, "crust")).toBe("generated");
    expect(status(snap, "height")).toBe("stale");
    expect(snap.stages.find((r) => r.id === "height")!.reason).toBe(
      "Upstream changed: Land and sea",
    );
  });

  it("a snapshot's version changes when data does, and not when only a status does", async () => {
    const e = await built();
    const v1 = (await e.snapshot()).version;
    const s = await e.setInputs(
      updateInputs(world(), (d) => {
        d.planet.seaLevelM = 50;
      }),
    );
    expect(s.version).toBe(v1);
    const { snapshot } = await e.run({ scope: "from", stage: "climate", n: PREVIEW_N }).done;
    expect(snapshot.version).not.toBe(v1);
  });

  it("a cancelled run settles as cancelled and leaves the pipeline usable", async () => {
    engine = createEngine();
    await engine.setInputs(world());
    const job = engine.run({ scope: "all", n: PREVIEW_N });
    job.cancel();
    await expect(job.done).rejects.toBeInstanceOf(EngineCancelled);
    const { snapshot } = await engine.run({ scope: "stage", stage: "crust", n: PREVIEW_N }).done;
    expect(status(snapshot, "crust")).toBe("generated");
  });

  it("runs requests one after another, in the order they were sent", async () => {
    engine = createEngine();
    const first = engine.setInputs(world());
    const run = engine.run({ scope: "stage", stage: "crust", n: PREVIEW_N }).done;
    const after = engine.snapshot();
    await first;
    await run;
    expect(status(await after, "crust")).toBe("generated");
  });
});
