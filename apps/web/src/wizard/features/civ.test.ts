import { beforeAll, describe, expect, it } from "vitest";
import { type Feature, Pipeline, defaultInputs, makeGrid } from "../core/index.ts";
import { updateInputs } from "../core/worldState.ts";
import { PRESENT_STEP, TIME_STEPS } from "../render/civ.ts";
import { registerWizardStages } from "../stages/index.ts";
import {
  civDescribe,
  civFactLines,
  civFactPairs,
  civSummary,
  existsAt,
  growthPoints,
  historyOf,
  isCivRow,
  labelPoints,
  nearestStep,
  peopleText,
  routesAt,
  settlementsAt,
  statesAt,
  summaryLines,
  timeStops,
  yearLabel,
  yearWords,
} from "./civ.ts";
import { rowsOf, sectionsOf, groupRows, setNameIn } from "./model.ts";

registerWizardStages();

let p: Pipeline;
let features: Feature[];
const YEARS = 2400;

beforeAll(async () => {
  p = new Pipeline(defaultInputs(48213, "Civ test"), { resolution: 32 });
  await p.runAll();
  features = p.outputs("civilisations")!.features;
}, 90000);

describe("the years", () => {
  it("writes the past with a real minus sign and the present as now", () => {
    expect(yearLabel(-1600)).toBe("−1,600");
    expect(yearLabel(0)).toBe("now");
    expect(yearWords(-1600)).toBe("1,600 years ago");
    expect(yearWords(0)).toBe("now");
  });

  it("has the twelve keyframes and then the present as its moments, read from the run", () => {
    const stops = timeStops(features, YEARS);
    expect(stops).toHaveLength(TIME_STEPS);
    expect(stops[PRESENT_STEP]!.year).toBe(0);
    expect(stops[PRESENT_STEP]!.label).toBe("Now");
    for (let k = 1; k < stops.length; k++)
      expect(stops[k]!.year).toBeGreaterThan(stops[k - 1]!.year);
    // With no settlements to read them from, they come from the setting.
    expect(timeStops([], YEARS).map((s) => s.year)).toEqual(stops.map((s) => s.year));
  });

  it("finds the moment nearest a year", () => {
    const stops = timeStops(features, YEARS);
    expect(nearestStep(stops, 0)).toBe(PRESENT_STEP);
    expect(nearestStep(stops, -YEARS)).toBe(0);
    expect(nearestStep(stops, stops[2]!.year + 3)).toBe(2);
  });

  it("says whether something existed at a year, and keeps ruins at the present only", () => {
    expect(existsAt([-500, null], -600)).toBe(false);
    expect(existsAt([-500, null], -400)).toBe(true);
    expect(existsAt([-500, -200], -100)).toBe(false);
    expect(existsAt([-500, -200], -100, true)).toBe(true);
    expect(existsAt([-500, -200], -300)).toBe(true);
    expect(existsAt(undefined, -300)).toBe(true);
  });
});

describe("what existed at each moment", () => {
  it("has fewer settlements and states early, and the present holds every living place", () => {
    const stops = timeStops(features, YEARS);
    const counts = stops.map((s) => settlementsAt(features, s).size);
    expect(counts[0]!).toBeLessThan(counts[PRESENT_STEP]!);
    const present = settlementsAt(features, stops[PRESENT_STEP]!);
    const places = features.filter((f) => f.kind === "settlement");
    expect(present.size).toBe(places.length);
    const ruins = places.filter((f) => f.props["ruin"] === true).length;
    expect([...present.values()].filter((s) => s.ruin)).toHaveLength(ruins);
    const states = stops.map((s) => statesAt(features, s).length);
    expect(states[PRESENT_STEP]).toBe(
      features.filter((f) => f.kind === "state" && f.props["alive"] === true).length,
    );
  });

  it("sizes a settlement by its people then: never a city before it was one", () => {
    const stops = timeStops(features, YEARS);
    for (const stop of stops.slice(0, PRESENT_STEP)) {
      const then = settlementsAt(features, stop);
      for (const f of features) {
        if (f.kind !== "settlement") continue;
        const s = then.get(f.id);
        if (!s) {
          // Not there yet, or gone by then.
          const [from, to] = f.span ?? [null, null];
          expect((from !== null && from > stop.year) || (to !== null && to <= stop.year)).toBe(
            true,
          );
        } else expect(s.ruin).toBe(false);
      }
    }
  });

  it("keeps the routes of a moment: none before the first road, only roads in use now at the present", () => {
    const stops = timeStops(features, YEARS);
    const now = routesAt(features, stops[PRESENT_STEP]!);
    expect(now.length).toBeGreaterThan(0);
    for (const r of now) expect(r.span?.[1] ?? null).toBeNull();
    for (const r of routesAt(features, stops[0]!))
      expect(r.span![0]!).toBeLessThanOrEqual(stops[0]!.year);
  });
});

describe("a ruin", () => {
  const place = (
    id: string,
    span: [number, number | null],
    props: Record<string, unknown>,
  ): Feature => ({
    id,
    kind: "settlement",
    stage: "civilisations",
    geom: "point",
    position: [0, 0, 1],
    span,
    props: { index: 1, growth: [null, 500, 900, null, null, null], size: "hamlet", ...props },
  });
  const stops = timeStops([], YEARS);

  it("is a place that stood and was destroyed: there while it stood, a ruin at the present, never before it was founded", () => {
    // Founded before the second moment, destroyed before the fourth.
    const ruin = place("r", [stops[1]!.year - 10, stops[3]!.year - 10], {
      ruin: true,
      pop: 0,
      peak: 900,
    });
    const features = [ruin];
    expect(settlementsAt(features, stops[0]!).has("r")).toBe(false);
    expect(settlementsAt(features, stops[1]!).get("r")).toMatchObject({ ruin: false, pop: 500 });
    expect(settlementsAt(features, stops[2]!).get("r")).toMatchObject({ ruin: false, pop: 900 });
    // Gone by the fourth moment, but still there at the present, as a ruin with no people.
    expect(settlementsAt(features, stops[3]!).has("r")).toBe(false);
    expect(settlementsAt(features, stops[PRESENT_STEP]!).get("r")).toMatchObject({
      ruin: true,
      pop: null,
    });
    expect(civDescribe("settlement", ruin.props)).toMatch(
      /^Ruin of a hamlet, once about 900 people$/,
    );
  });

  it("says so in its facts", () => {
    const row = {
      kind: "settlement",
      name: "Old Keep",
      props: { index: 1, size: "city", ruin: true, pop: 0, peak: 12000, founded: -1800 },
    };
    const lines = civFactLines(row, [row]);
    expect(lines).toContain("Population: none (it once held 12,000)");
    expect(lines.some((l) => l.startsWith("Size: City"))).toBe(true);
  });
});

describe("the history", () => {
  it("lists the events in date order with the importance filter", () => {
    const all = historyOf(features, 1);
    expect(all.length).toBeGreaterThan(20);
    for (let k = 1; k < all.length; k++)
      expect(all[k]!.year).toBeGreaterThanOrEqual(all[k - 1]!.year);
    const notable = historyOf(features, 2);
    const major = historyOf(features, 3);
    expect(notable.length).toBeLessThanOrEqual(all.length);
    expect(major.length).toBeLessThanOrEqual(notable.length);
    expect(notable.every((e) => e.importance >= 2)).toBe(true);
    expect(major.every((e) => e.importance === 3)).toBe(true);
    for (const e of all) {
      expect(e.title.length).toBeGreaterThan(0);
      expect(["event", "battle", "campaign"]).toContain(e.kind);
      expect(Math.hypot(...e.position)).toBeCloseTo(1, 3);
    }
  });

  it("is not part of the places: events, battles and voyages are no rows", () => {
    const rows = rowsOf(features, p.inputs);
    expect(rows.some((r) => ["event", "battle", "campaign"].includes(r.kind))).toBe(false);
    expect(rows.some((r) => r.kind === "state")).toBe(true);
    expect(rows.some((r) => r.kind === "settlement")).toBe(true);
  });
});

describe("the summary of a run", () => {
  it("counts what the run made, and says it", () => {
    const s = civSummary(features)!;
    expect(s.statesEver).toBe(features.filter((f) => f.kind === "state").length);
    expect(s.statesNow).toBeLessThanOrEqual(s.statesEver);
    expect(s.peoples).toBe(features.filter((f) => f.kind === "people").length);
    expect(s.wars).toBe(
      features.filter((f) => f.kind === "event" && f.props["type"] === "war").length,
    );
    expect(s.population).toBeGreaterThan(0);
    expect(s.cities).toBeLessThanOrEqual(s.settlements);
    const lines = summaryLines(s).join(" ");
    expect(lines).toMatch(/states?/);
    expect(lines).toMatch(/wars?/);
    expect(lines).toMatch(/cities|city/);
    expect(civSummary([])).toBeNull();
  });

  it("writes numbers of people the way a person would", () => {
    expect(peopleText(1_206_207)).toBe("1.2 million");
    expect(peopleText(45_321)).toBe("45,000");
    expect(peopleText(685_200)).toBe("690,000");
    expect(peopleText(326_200)).toBe("330,000");
    expect(peopleText(1_834)).toBe("1,800");
    expect(peopleText(850)).toBe("850");
    expect(peopleText(24_000_000)).toBe("24 million");
  });
});

describe("where a name is written", () => {
  it("is on the land the owner holds, nearest the middle of it", () => {
    const grid = makeGrid(32);
    const raster = p.raster("civilisations.state")!;
    const points = labelPoints(grid, raster);
    expect(points.length).toBeGreaterThan(2);
    for (const pt of points) {
      const cell = grid.x.findIndex(
        (x, i) =>
          x === pt.position[0] && grid.y[i] === pt.position[1] && grid.z[i] === pt.position[2],
      );
      expect(cell).toBeGreaterThanOrEqual(0);
      expect(raster[cell]).toBe(pt.owner);
    }
  });
});

describe("the facts of a place", () => {
  it("describes each kind in a line", () => {
    const rows = rowsOf(features, p.inputs);
    for (const r of rows.filter(isCivRow)) {
      expect(civDescribe(r.kind, r.props), r.kind).toBeTruthy();
    }
    const city = rows.find((r) => r.kind === "settlement" && r.props["size"] === "city");
    if (city) expect(civDescribe("settlement", city.props)).toMatch(/^City, .* people$/);
  });

  it("gives a settlement its size, people, founding, state, culture, religion, goods and reasons", () => {
    const rows = rowsOf(features, p.inputs);
    const row = rows.find((r) => r.kind === "settlement" && r.props["ruin"] !== true)!;
    const labels = civFactPairs(row, rows).map(([k]) => k);
    for (const k of ["Size", "Population", "Founded", "Culture", "Trade goods", "Sited for"])
      expect(labels, k).toContain(k);
    const g = growthPoints(row.props);
    expect(g.length).toBeGreaterThanOrEqual(2);
    expect(g[g.length - 1]!.year).toBe(0);
  });

  it("names the state, culture and religion as the author has them now", () => {
    const first = features.find(
      (f) =>
        f.kind === "settlement" &&
        f.props["ruin"] !== true &&
        f.props["state"] !== 0 &&
        typeof f.props["state"] === "number" &&
        (f.props["state"] as number) > 0,
    )!;
    const stateIndex = first.props["state"] as number;
    const state = features.find((f) => f.kind === "state" && f.props["index"] === stateIndex)!;
    const renamed = updateInputs(p.inputs, (d) => setNameIn(d, state.id, "The Renamed Realm"));
    const rows = rowsOf(features, renamed);
    const row = rows.find((r) => r.id === first.id)!;
    expect(civFactLines(row, rows)).toContain("State: The Renamed Realm");
    // And the state's own row carries the new name, not the stage's.
    expect(rows.find((r) => r.id === state.id)!.name).toBe("The Renamed Realm");
    expect(rowsOf(features, p.inputs).find((r) => r.id === state.id)!.name).toBe(
      state.props["name"],
    );
  });

  it("gives states, cultures and religions their facts", () => {
    const rows = rowsOf(features, p.inputs);
    const state = rows.find((r) => r.kind === "state" && r.props["alive"] === true)!;
    const lines = civFactLines(state, rows);
    expect(lines.some((l) => l.startsWith("Type: "))).toBe(true);
    expect(lines.some((l) => l.startsWith("Capital: "))).toBe(true);
    expect(lines.some((l) => l.startsWith("Ruler: "))).toBe(true);
    const religion = rows.find((r) => r.kind === "religion")!;
    expect(civFactLines(religion, rows).some((l) => l.startsWith("Chief god: "))).toBe(true);
    const culture = rows.find((r) => r.kind === "culture")!;
    expect(civFactLines(culture, rows).some((l) => l.startsWith("Language: "))).toBe(true);
    const road = rows.find((r) => r.kind === "road")!;
    expect(civFactLines(road, rows).some((l) => l.startsWith("From: "))).toBe(true);
  });
});

describe("the Places sections", () => {
  it("lists States, Peoples and cultures, Religions, Settlements and Routes, in that order", () => {
    const rows = rowsOf(features, p.inputs);
    const sections = sectionsOf(groupRows(rows, ""));
    const titles = sections.map((s) => s.title);
    const wanted = ["States", "Peoples and cultures", "Religions", "Settlements", "Routes"];
    expect(titles.filter((t) => wanted.includes(t))).toEqual(wanted);
    expect(titles.indexOf("States")).toBeLessThan(titles.indexOf("Settlements"));
    const states = sections.find((s) => s.title === "States")!;
    expect(states.groups.map((g) => g.kind)).toEqual(["state"]);
    const religions = sections.find((s) => s.title === "Religions")!;
    expect(religions.groups.map((g) => g.kind).sort()).toEqual(["holy-site", "religion"]);
    expect(sections.find((s) => s.title === "Routes")!.groups.length).toBeGreaterThan(0);
  });

  it("names rows from the stage's own names, and an author's name wins", () => {
    const rows = rowsOf(features, p.inputs);
    const place = rows.find((r) => r.kind === "settlement")!;
    expect(place.name).toBe(place.props["name"]);
    const renamed = rowsOf(
      features,
      updateInputs(p.inputs, (d) => setNameIn(d, place.id, "Mine")),
    );
    expect(renamed.find((r) => r.id === place.id)!.name).toBe("Mine");
    // Taking the author's name away brings the stage's back.
    const cleared = rowsOf(
      features,
      updateInputs(
        updateInputs(p.inputs, (d) => setNameIn(d, place.id, "Mine")),
        (d) => setNameIn(d, place.id, ""),
      ),
    );
    expect(cleared.find((r) => r.id === place.id)!.name).toBe(place.props["name"]);
  });
});
