import { describe, expect, it } from "vitest";
import { makeGrid, worldOf } from "../../wizard/index.ts";
import type { Frame } from "../../wizard/engine/index.ts";
import type { StageRow } from "../../wizard/engine/index.ts";
import {
  LAYER_GROUPS,
  PICK_VIEW,
  chainLabel,
  groupLayers,
  iceFigures,
  iceHoldsM,
  STATUS_HELP,
  STATUS_WORDS,
  layerChoices,
  layerKeyText,
  staleChain,
  type LayerChoice,
} from "./viewModel.ts";
import { VIEW_IDS } from "../../wizard/index.ts";

describe("what the ice holds back", () => {
  const n = 12;
  const g = makeGrid(n);
  const frame = (thick: number): Frame => {
    const h = new Float32Array(g.count);
    const ice = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) {
      // Land on the north half, sea on the south half, with ice on the land.
      if (g.y[i]! > 0) {
        h[i] = 200;
        ice[i] = thick;
      } else h[i] = -2000;
    }
    return {
      n,
      version: "v",
      rasters: { "height.v0": h, "climate.ice.thickness": ice },
      features: [],
    };
  };

  it("is the ice's volume as water spread over the sea, and null before the climate is built", () => {
    expect(iceHoldsM(null, 0)).toBeNull();
    expect(iceHoldsM({ n, version: "v", rasters: {}, features: [] }, 0)).toBeNull();
    // 1,000 m of ice on half the globe over the other half: about 917 m of sea level.
    expect(iceHoldsM(frame(1000), 0)).toBeGreaterThan(850);
    expect(iceHoldsM(frame(1000), 0)).toBeLessThan(980);
    expect(iceHoldsM(frame(0), 0)).toBe(0);
  });

  it("counts a higher sea as a bigger sea, so the ice holds back less of it", () => {
    const f = frame(1000);
    expect(iceHoldsM(f, 500)).toBeLessThanOrEqual(iceHoldsM(f, 0)!);
  });
});

describe("the layers in groups", () => {
  const choices: LayerChoice[] = VIEW_IDS.map((id) => ({ id, title: id, disabled: null }));
  it("puts all fourteen in three groups: ground, air and water, life and use", () => {
    const g = groupLayers(choices);
    expect(g.map((x) => x.title)).toEqual(["Ground", "Air and water", "Life and use"]);
    expect(g[0]!.items.map((c) => c.id)).toEqual([
      "satellite",
      "crust",
      "plates",
      "height",
      "erosion",
    ]);
    expect(g[1]!.items.map((c) => c.id)).toEqual([
      "temperature",
      "precipitation",
      "wind",
      "water",
      "ice",
    ]);
    expect(g[2]!.items.map((c) => c.id)).toEqual(["biomes", "resources", "life", "civ"]);
    expect(g.flatMap((x) => x.items)).toHaveLength(VIEW_IDS.length);
    expect(LAYER_GROUPS.flatMap((x) => x.ids).sort()).toEqual([...VIEW_IDS].sort());
  });
  it("keys the first ten 1 to 9 and 0, then Shift+1, Shift+2 and Shift+3", () => {
    expect([0, 1, 8, 9, 10, 11, 12].map(layerKeyText)).toEqual([
      "1",
      "2",
      "9",
      "0",
      "Shift+1",
      "Shift+2",
      "Shift+3",
    ]);
  });
  it("shows what each stage made when it is picked", () => {
    expect(PICK_VIEW.erosion).toBe("erosion");
    expect(PICK_VIEW.climate).toBe("temperature");
    expect(PICK_VIEW.height).toBe("height");
    expect(PICK_VIEW.resources).toBe("resources");
    expect(PICK_VIEW.life).toBe("life");
    expect(PICK_VIEW.landmarks).toBe("satellite");
    expect(PICK_VIEW.civilisations).toBe("civ");
  });
});

describe("running a stage whose upstream is out of date", () => {
  const row = (
    id: StageRow["id"],
    deps: StageRow["deps"],
    status: StageRow["status"],
  ): StageRow => ({
    id,
    number: 1,
    title: id[0]!.toUpperCase() + id.slice(1),
    deps,
    built: true,
    status,
    locked: false,
    hasOutputs: true,
    reason: null,
  });
  const rows = [
    row("crust", [], "generated"),
    row("height", ["crust"], "generated"),
    row("climate", ["height"], "stale"),
    row("water", ["height", "climate"], "stale"),
    row("erosion", ["height", "climate", "water"], "stale"),
    row("biomes", ["height", "climate", "water"], "stale"),
  ];
  it("lists the out-of-date stages above it, in order, and names the chain", () => {
    const chain = staleChain(rows, "erosion");
    expect(chain.map((r) => r.id)).toEqual(["climate", "water"]);
    expect(chainLabel(chain, rows[4]!)).toBe("Run Climate \u2192 Erosion (3)");
    // Stages beside it are not above it.
    expect(staleChain(rows, "climate")).toEqual([]);
    expect(chainLabel([], rows[4]!)).toBe("Run Erosion");
  });
  it("lists the stages above it that were never run: on an empty world they run first", () => {
    const empty = rows.map((r) => ({ ...r, status: "empty" as const, hasOutputs: false }));
    const chain = staleChain(empty, "climate");
    expect(chain.map((r) => r.id)).toEqual(["crust", "height"]);
    expect(chainLabel(chain, empty[2]!)).toBe("Run Crust \u2192 Climate (3)");
    expect(staleChain(empty, "crust")).toEqual([]);
  });
  it("leaves a locked stage alone", () => {
    const locked = rows.map((r) => (r.id === "climate" ? { ...r, locked: true } : r));
    expect(staleChain(locked, "erosion").map((r) => r.id)).toEqual(["water"]);
  });
});

describe("what the ice age adds to what the ice holds", () => {
  const n = 12;
  const g = makeGrid(n);
  // A land world with a cold polar cap: months of temperature and rain, so the ice can be worked
  // out again with the ice age's cooling taken off.
  const frame = (cool: number): Frame => {
    const h = new Float32Array(g.count);
    const rasters: Record<string, Float32Array> = { "height.v0": h };
    for (let i = 0; i < g.count; i++) h[i] = g.y[i]! > -0.2 ? 200 : -2000;
    for (let m = 1; m <= 12; m++) {
      const t = new Float32Array(g.count);
      const p = new Float32Array(g.count);
      for (let i = 0; i < g.count; i++) {
        // Warm at the equator, below freezing toward the north pole; the ice age cools it more.
        t[i] = 22 - 40 * Math.abs(g.lat[i]!) - cool;
        p[i] = 40;
      }
      const mm = String(m).padStart(2, "0");
      rasters[`climate.temp.${mm}`] = t;
      rasters[`climate.precip.${mm}`] = p;
    }
    return { n, version: "v", rasters, features: [] };
  };
  it("needs the ice and the months, and is nothing where there is no ice and no ice age", () => {
    expect(iceFigures(null, 0, 1)).toBeNull();
    // No ice layer yet: nothing to say.
    expect(iceFigures(frame(0), 0, 0)).toBeNull();
    const none: Frame = {
      ...frame(0),
      rasters: { ...frame(0).rasters, "climate.ice.thickness": new Float32Array(g.count) },
    };
    expect(iceFigures(none, 0, 0)).toEqual({ holds: 0, extra: 0 });
  });
  it("reports the ice an ice age adds, from the same months", () => {
    const f = frame(6);
    // The climate stage's own ice, worked out from those months: here, from the frame itself.
    const warm = frame(0);
    const thick = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++)
      if (g.y[i]! > 0.55 && warm.rasters["height.v0"]![i]! > 0) thick[i] = 600;
    const withIce: Frame = { ...f, rasters: { ...f.rasters, "climate.ice.thickness": thick } };
    const figs = iceFigures(withIce, 0, 1)!;
    expect(figs.holds).toBeGreaterThan(0);
    expect(figs.extra).toBeGreaterThanOrEqual(0);
    expect(figs.extra).toBeLessThanOrEqual(figs.holds);
  });
});

describe("the optional stage that is off (review 6)", () => {
  it("is a status of its own, in words, with a help line", () => {
    expect(STATUS_WORDS.off).toBe("Off (optional)");
    expect(STATUS_HELP.off).toMatch(/left out/);
  });

  it("makes the Plates layer unavailable with the right reason: off is not the same as not run", () => {
    const world = worldOf(makeGrid(8), {}, 0);
    const stages = [{ id: "plates", title: "Tectonic plates" }] as StageRow[];
    const run = layerChoices(world, stages, false).find((c) => c.id === "plates")!;
    expect(run.disabled).toMatch(/Run Tectonic plates first/);
    const off = layerChoices(world, stages, true).find((c) => c.id === "plates")!;
    expect(off.disabled).toBe("Tectonic plates are off. Turn them on in stage 2.");
    // No other layer is touched.
    expect(
      layerChoices(world, stages, true).filter((c) => c.disabled?.includes("off")),
    ).toHaveLength(1);
  });
});
