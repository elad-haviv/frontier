import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultInputs } from "../../../wizard/index.ts";
import {
  type PlanetBody,
  addMoon,
  deriveClock,
  deriveSources,
  generateSystem,
  skyAt,
  systemSchema,
  yearDayCount,
} from "../../../wizard/system/index.ts";
import { ClockLists } from "./ClockLists.tsx";
import { ClockPanel } from "./ClockPanel.tsx";
import { MoonDiagram } from "./MoonDiagram.tsx";
import { MoonsPanel } from "./MoonsPanel.tsx";
import { SkyBlock, type SkyState } from "./SkyBlock.tsx";
import { SmallPanel } from "./SmallPanel.tsx";
import { SkyPanorama, clipAboveHorizon, edgeLabel, placeLabels, ringShapes } from "./SkyView.tsx";

const noop = () => undefined;
function sky(over: Partial<SkyState> = {}): SkyState {
  return {
    hours: 0,
    setHours: noop,
    lat: 45,
    setLat: noop,
    lon: 0,
    setLon: noop,
    face: "south",
    setFace: noop,
    mode: "sky",
    setMode: noop,
    target: "star",
    setTarget: noop,
    playing: false,
    setPlaying: noop,
    speed: "hour",
    setSpeed: noop,
    note: "",
    setNote: noop,
    ...over,
  };
}

function world(seed: number) {
  const w = defaultInputs(seed, "Aldmere");
  const system = generateSystem(seed, w.system!, false);
  // Make sure the world has a moon to show.
  if (!system.moons.some((m) => m.hostId === system.hostId)) addMoon(system, seed, system.hostId);
  return { ...w, system };
}

describe("the moons, small bodies and clock panels render", () => {
  it("the moons panel lists moons, shows tides and the Coming later line, for every planet of several systems", () => {
    for (const seed of [1, 7, 48213]) {
      const w = world(seed);
      const sys = w.system!;
      const sources = deriveSources(sys);
      for (const p of sys.planets) {
        const own = sys.moons.filter((m) => m.hostId === p.id);
        for (const simple of [false, true]) {
          const out = renderToStaticMarkup(
            <MoonsPanel
              inputs={w}
              system={sys}
              sources={sources}
              hostId={p.id}
              planetLabel={p.name || p.id}
              selId={own[0]?.id ?? ""}
              onSelect={noop}
              planetChoices={sys.planets.map((x) => ({ id: x.id, label: x.name || x.id }))}
              onPickPlanet={noop}
              change={noop}
              simple={simple}
            />,
          );
          const giant = p.type === "gas-giant" || p.type === "ice-giant";
          if (giant) {
            // No sea, no coast: no tide box, and nothing styled as an alert.
            expect(out).not.toContain('data-testid="tides"');
            expect(out).not.toContain("is-alert");
            expect(out.includes('data-testid="tidal-stretch"')).toBe(
              sys.moons.some((m) => m.hostId === p.id),
            );
          } else {
            expect(out).toContain('data-testid="tides"');
          }
          expect(out).toContain("Coming later");
          if (own.length > 0) {
            expect(out).toContain('data-testid="moon-list"');
            expect(out).toContain('data-testid="moon-edit"');
            expect(out).toContain("Tidal locking");
          } else if (sys.rings.some((r) => r.hostId === p.id)) {
            expect(out).toContain('data-testid="moon-list"');
          } else expect(out).toContain('data-testid="no-moons"');
        }
      }
    }
  });

  it("the moon diagram draws a moon on each orbit and a Roche limit", () => {
    const w = world(5);
    const sys = w.system!;
    const host = sys.planets.find((p) => p.id === sys.hostId)!;
    const out = renderToStaticMarkup(
      <MoonDiagram
        system={sys}
        sources={deriveSources(sys)}
        planet={host}
        planetLabel="Aldmere"
        hours={0}
        selected=""
        onSelect={noop}
        onDistance={noop}
      />,
    );
    expect(out).toContain('data-testid="moon-diagram"');
    // Two limits, drawn as two circles: rings stay rings inside the outer one, solid moons break up inside the inner one.
    expect(out).toContain("Solid moons break up inside here");
    expect(out).toContain("Rings stay rings inside here");
    const radius = (kind: string) =>
      Number(new RegExp(`r="([\\d.]+)" data-roche="${kind}"`).exec(out)?.[1]);
    expect(radius("rings")).toBeGreaterThan(radius("solid"));
    // The planet is drawn at its true radius on the distance scale.
    expect(out).toContain('<circle r="9" fill=');
    expect((out.match(/data-moon=/g) ?? []).length).toBe(
      sys.moons.filter((m) => m.hostId === host.id).length,
    );
  });

  it("the small-bodies panel shows belts, comets, the meteor line and what is still to come", () => {
    const w = world(3);
    const sys = w.system!;
    const out = renderToStaticMarkup(
      <SmallPanel
        inputs={w}
        system={sys}
        sources={deriveSources(sys)}
        clock={deriveClock(sys, sys.hostId, w.seed)}
        selId={sys.comets[0]?.id ?? ""}
        onSelect={noop}
        change={noop}
        simple={false}
        hostLabel="Aldmere"
      />,
    );
    expect(out).toContain('data-testid="small-list"');
    expect(out).toContain('data-testid="meteor-rate"');
    expect(out).toContain('data-testid="small-later"');
    expect(out).toContain('data-testid="comet-edit"');
  });

  it("the clock panel has cycles, seasons, events and a calendar with a day for each day of the year", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const out = renderToStaticMarkup(
      <ClockPanel system={sys} clock={clock} st={sky()} hostLabel="Aldmere" />,
    );
    expect(out).toContain('aria-label="Cycles"');
    expect(out).toContain('data-testid="clock-later"');
    expect(out).toContain("Month of");
    // The year in whole days and hours, and the eclipse wording from the moon's tilt.
    expect(out).toMatch(/Year<\/dt><dd>\d+ days (and \d+ hours? )?\(/);
    expect(out).toContain('data-testid="eclipse-words"');
  });

  it("the calendar is grouped by months, every day is a button, and there is a day for each day of the year", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const out = renderToStaticMarkup(
      <ClockLists system={sys} clock={clock} st={sky()} hostLabel="Aldmere" />,
    );
    expect(out).toContain('data-testid="calendar"');
    expect((out.match(/<section[^>]*data-month=/g) ?? []).length).toBe(12);
    expect((out.match(/data-day=/g) ?? []).length).toBe(yearDayCount(clock));
    // Days are buttons that say what they are; one is the single tab stop.
    const buttons = out.match(/<button[^>]*data-day-btn="\d+"[^>]*>/g) ?? [];
    expect(buttons.length).toBe(yearDayCount(clock));
    expect(buttons.filter((b) => b.includes('tabindex="0"')).length).toBe(1);
    expect(buttons[0]).toMatch(/aria-label="Day 1/);
    expect(out).not.toContain('<li data-day="1" title=');
    // The headings carry the month, its days and the season; the legend names the marks.
    expect(out).toMatch(/Month 1<\/b>[^<]*<span[^>]*> · days 1–\d+ · northern/);
    expect(out).toContain("Marks on the calendar");
    expect(out).toContain("season begins");
    // The last day is short, and says so in its label.
    expect(out).toMatch(/aria-label="Day \d+ \(a short day, \d+ h\)/);
    // The list of day numbers is gone; a line counts the moons instead.
    expect(out).not.toContain("New moons fall on days");
    expect(out).toMatch(/Full moons: \d+ this year, the next on day \d+/);
    // Both tabs are in the page; the one not shown is hidden.
    expect(out).toContain('data-tab="events"');
    expect(out).toMatch(/data-tab="calendar"/);
  });

  it("with no moons the clock panel says so and offers to add some", () => {
    const w = world(11);
    const sys = { ...w.system!, moons: [] };
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const out = renderToStaticMarkup(
      <ClockPanel system={sys} clock={clock} st={sky()} hostLabel="Aldmere" onAddMoons={noop} />,
    );
    expect(out).toContain("No moons: there are no months, phases or eclipses.");
    expect(out).toContain("Add moons");
    expect(out).not.toContain('data-testid="eclipse-words"');
  });

  it("an empty moons stage says what it would be and the diagram says it too", () => {
    const w = world(11);
    const sys = { ...w.system!, moons: [], rings: [], made: { ...w.system!.made, moons: false } };
    const host = sys.planets.find((p) => p.id === sys.hostId)!;
    const panel = renderToStaticMarkup(
      <MoonsPanel
        inputs={w}
        system={sys}
        sources={deriveSources(sys)}
        hostId={host.id}
        planetLabel="Aldmere"
        selId=""
        onSelect={noop}
        planetChoices={[{ id: host.id, label: "Aldmere" }]}
        onPickPlanet={noop}
        change={noop}
        simple={false}
      />,
    );
    expect(panel).toContain("No moons yet.");
    expect(panel).toContain("usually gets one to three");
    expect(panel).not.toContain("Aldmere has no moons or rings yet");
    const picture = renderToStaticMarkup(
      <MoonDiagram
        system={sys}
        sources={deriveSources(sys)}
        planet={host}
        planetLabel="Aldmere"
        hours={0}
        selected=""
        onSelect={noop}
        onDistance={noop}
      />,
    );
    expect(picture).toContain("No moons yet");
    expect(picture).toContain("Make moons from the seed, or add one by hand");
  });

  it("the sky block draws a whole sky and a close-up, with a list in words and the time control", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    for (const mode of ["sky", "close"] as const) {
      const out = renderToStaticMarkup(
        <SkyBlock
          clock={clock}
          system={sys}
          st={sky({ mode })}
          reduced={false}
          hostLabel="Aldmere"
        />,
      );
      expect(out).toContain(
        mode === "sky" ? 'data-testid="sky-view"' : 'data-testid="sky-closeup"',
      );
      expect(out).toContain('data-testid="sky-list"');
      expect(out).toContain('data-testid="sky-date"');
      expect(out).toContain("Jump to");
    }
  });
});

const ringed = () => {
  const planet = {
    id: "world",
    name: "Aldmere",
    type: "gas-giant",
    semiMajorAU: 9,
    eccentricity: 0,
    massEarth: 95,
    radiusEarth: null,
    axialTiltDeg: 3,
    dayHours: 24,
    spin: "prograde",
    lock: "free",
    periapsisDeg: 0,
    phaseDeg: 0,
    color: null,
  } as PlanetBody;
  const s = systemSchema.parse({
    planets: [planet],
    hostId: "world",
    rings: [{ id: "r1", hostId: "world", innerRadii: 1.3, outerRadii: 2.2, density: 0.7, gaps: 1 }],
  });
  return { s, c: deriveClock(s, "world", 1)! };
};

describe("the sky picture (fifth review)", () => {
  it("the ring is a strip that runs down into the horizon, not a block cut off above it", () => {
    const poly: [number, number][] = [
      [10, 150],
      [30, 150],
      [30, 190],
      [10, 190],
    ];
    const clipped = clipAboveHorizon(poly, 180);
    expect(clipped.every((p) => p[1] <= 180)).toBe(true);
    expect(clipped.some((p) => p[1] === 180)).toBe(true);
    expect(
      clipAboveHorizon(
        [
          [1, 200],
          [2, 200],
          [2, 210],
        ],
        180,
      ),
    ).toEqual([]);
    const above: [number, number][] = [
      [1, 10],
      [2, 10],
      [2, 20],
    ];
    expect(clipAboveHorizon(above, 180)).toEqual(above);
    const { s, c } = ringed();
    const sky = skyAt(c, s, 28, 0, 0);
    const shapes = ringShapes(sky.rings[0]!, 180);
    expect(shapes.length).toBe(sky.rings[0]!.bands.length);
    // Every drawn point is on or above the horizon (y 180).
    const ys = shapes.flatMap((b) =>
      [
        ...(b.lit + b.dark + b.soft.map((p) => p.d).join("")).matchAll(/(-?[\d.]+) (-?[\d.]+)/g),
      ].map((m) => Number(m[2])),
    );
    expect(ys.length).toBeGreaterThan(20);
    expect(Math.max(...ys)).toBeLessThanOrEqual(180.05);
  });

  it("the shadow on the ring has a soft edge that slants across it, not one straight cut", () => {
    const { s, c } = ringed();
    // An evening hour: the shadow's edge is in the southern sky.
    let found = false;
    for (let h = 18; h <= 30 && !found; h += 1) {
      const sky = skyAt(c, s, 28, 0, h % 24);
      const shapes = ringShapes(sky.rings[0]!, 180);
      if (!shapes.some((b) => b.soft.length > 0 && b.dark && b.lit)) continue;
      found = true;
      for (const b of shapes) {
        // The steps between light and dark are in order and strictly between the two.
        const ks = b.soft.map((p) => p.k);
        expect([...ks].sort((p, q) => p - q)).toEqual(ks);
        for (const k of ks) {
          expect(k).toBeGreaterThan(0);
          expect(k).toBeLessThan(1);
        }
      }
      // The edge is not at one place for every strip: the left end of the dark part differs
      // between the innermost and the outermost strip.
      const leftOfDark = (d: string) =>
        Math.min(...[...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1])));
      const strips = shapes.filter((b) => b.dark);
      const first = leftOfDark(strips[0]!.dark);
      const last = leftOfDark(strips[strips.length - 1]!.dark);
      expect(Math.abs(first - last)).toBeGreaterThan(1);
      // And the picture draws the in-between steps, each fainter than the lit strip.
      const out = renderToStaticMarkup(<SkyPanorama sky={sky} face="south" />);
      const ring = out.slice(out.indexOf('data-sky="ring"'));
      expect((ring.match(/<path /g) ?? []).length).toBeGreaterThan(shapes.length * 2);
    }
    expect(found).toBe(true);
  });

  it("keeps a moon's name inside the picture at its edges, and drops it when the moon is outside", () => {
    // In the middle the name is centred under the moon.
    expect(edgeLabel(180, 5, "Aldmere I")).toEqual({ dx: 0, anchor: "middle" });
    // At the right edge it ends 3 units inside the picture, wherever the moon is.
    for (const x of [345, 356, 362]) {
      const at = edgeLabel(x, 5, "Aldmere I")!;
      expect(at.anchor).toBe("end");
      expect(x + at.dx).toBe(357);
    }
    // At the left edge it starts 3 units inside.
    for (const x of [-3, 2, 20]) {
      const at = edgeLabel(x, 5, "Aldmere I")!;
      expect(at.anchor).toBe("start");
      expect(x + at.dx).toBe(3);
    }
    // A longer name turns sooner; a moon wholly outside has no name.
    expect(edgeLabel(300, 5, "A very long name of a moon")!.anchor).toBe("end");
    expect(edgeLabel(300, 5, "Io")!.anchor).toBe("middle");
    expect(edgeLabel(366, 5, "Aldmere I")).toBeNull();
    expect(edgeLabel(-6, 5, "Aldmere I")).toBeNull();
    // The close-up is the same picture size and uses the same rule.
    expect(edgeLabel(359, 40, "Aldmere I")!.anchor).toBe("end");
  });

  it("at the equator the ring is drawn as a thin line, with no filled strip", () => {
    const { s, c } = ringed();
    const sky = skyAt(c, s, 0, 0, 0);
    const out = renderToStaticMarkup(<SkyPanorama sky={sky} face="east" />);
    expect(out).toContain('data-edge-on="true"');
    expect(out).toMatch(/<line [^>]*stroke="rgb\(/);
    const north = skyAt(c, s, 28, 0, 0);
    const arch = renderToStaticMarkup(<SkyPanorama sky={north} face="south" />);
    expect(arch).not.toContain("data-edge-on");
    expect(arch).toContain("<path");
  });

  it("an eclipse shows in the whole sky: the moon is a dark disc on the sun, drawn after it", () => {
    const w = world(48213);
    const sys = w.system!;
    sys.moons = sys.moons.filter((m) => m.hostId === sys.hostId);
    const moon = sys.moons[0]!;
    moon.inclinationDeg = 0;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    let found = "";
    for (let h = 0; h < clock.yearHours && !found; h += 0.5) {
      const sky = skyAt(clock, sys, 0, 0, h, { light: true });
      if (sky.sunHidden < 0.5 || sky.suns[0]!.alt < 5) continue;
      const full = skyAt(clock, sys, 0, 0, h);
      const face = (["south", "east", "west", "north"] as const).find((f) => {
        const out = renderToStaticMarkup(<SkyPanorama sky={full} face={f} />);
        return out.includes('data-sky="moon"');
      });
      if (!face) continue;
      found = renderToStaticMarkup(<SkyPanorama sky={full} face={face} />);
    }
    expect(found).not.toBe("");
    expect(found).toContain('fill="#05060a"');
    expect(found.indexOf('data-sky="sun"')).toBeLessThan(found.indexOf('data-sky="moon"'));
  });

  it("planet labels sit to the right of the dot and keep clear of each other", () => {
    const laid = placeLabels([
      { x: 100, y: 50, w: 4 },
      { x: 101, y: 52, w: 4 },
      { x: 300, y: 52, w: 4 },
    ]);
    expect(laid[0]!.lx).toBe(104);
    expect(laid[0]!.moved).toBe(false);
    // The second would sit on the first: it moves down and gets a leader line.
    expect(laid[1]!.moved).toBe(true);
    expect(laid[1]!.ly - laid[0]!.ly).toBeGreaterThanOrEqual(9);
    // A far-away planet stays where it is.
    expect(laid[2]!.moved).toBe(false);
  });
});

describe("the time control and the sky list (fifth review)", () => {
  it("steps are two rows of four, back above forward; at the start nothing can step back, and the picture comes before the list", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const out = renderToStaticMarkup(
      <SkyBlock clock={clock} system={sys} st={sky()} reduced={false} hostLabel="Aldmere" />,
    );
    expect(out).toContain('aria-label="Step back"');
    expect(out).toContain('aria-label="Step forward"');
    const back = out.slice(
      out.indexOf('aria-label="Step back"'),
      out.indexOf('aria-label="Step forward"'),
    );
    expect((back.match(/<button/g) ?? []).length).toBe(4);
    expect((back.match(/disabled=""/g) ?? []).length).toBe(4);
    expect(back).toContain("Time starts at year 1, day 1");
    expect(back.indexOf("−1 year")).toBeLessThan(back.indexOf("−1 hour"));
    const forward = out.slice(out.indexOf('aria-label="Step forward"'));
    expect(forward.indexOf("+1 hour")).toBeLessThan(forward.indexOf("+1 year"));
    expect(out).toContain("Earlier");
    expect(out).toContain("Later");
    expect(out).not.toContain(">Previous<");
    // The month step names the first moon's month.
    expect(out).toMatch(/title="One month of [^"]*\(\d+\.\d+ days\)"/);
    // Order: the picture, the time control, then the list, then the place.
    const at = (t: string) => out.indexOf(t);
    expect(at('data-testid="sky-view"')).toBeLessThan(at('aria-label="Time"'));
    expect(at('aria-label="Time"')).toBeLessThan(at('data-testid="sky-list"'));
    expect(at('data-testid="sky-list"')).toBeLessThan(at('data-testid="sky-place"'));
    // The picture is tied to the list, and a live line sits under it.
    expect(out).toContain('aria-describedby="ws-sky-list"');
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain("Sky over 45°N, 0.0°E");
  });

  it("step buttons work later in time: only the steps that would go below the start are blocked", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const out = renderToStaticMarkup(
      <SkyBlock
        clock={clock}
        system={sys}
        st={sky({ hours: clock.dayHours * 3 })}
        reduced={false}
        hostLabel="Aldmere"
      />,
    );
    const back = out.slice(
      out.indexOf('aria-label="Step back"'),
      out.indexOf('aria-label="Step forward"'),
    );
    // Three days in: a year and a month back would go below zero; a day and an hour would not.
    expect((back.match(/disabled=""/g) ?? []).length).toBe(2);
  });

  it("the whole sky and the close-up each describe themselves to a screen reader", () => {
    const w = world(48213);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed)!;
    const closeUp = renderToStaticMarkup(
      <SkyBlock
        clock={clock}
        system={sys}
        st={sky({ mode: "close" })}
        reduced={false}
        hostLabel="Aldmere"
      />,
    );
    expect(closeUp).toMatch(/aria-label="Close-up at true size on the star/);
  });
});
