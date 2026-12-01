import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultInputs } from "../../../wizard/index.ts";
import {
  addMoon,
  deriveClock,
  deriveSources,
  generateSystem,
} from "../../../wizard/system/index.ts";
import { ClockPanel } from "./ClockPanel.tsx";
import { MoonDiagram } from "./MoonDiagram.tsx";
import { MoonsPanel } from "./MoonsPanel.tsx";
import { SkyBlock, type SkyState } from "./SkyBlock.tsx";
import { SmallPanel } from "./SmallPanel.tsx";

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
          expect(out).toContain('data-testid="tides"');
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
    expect(out).toContain("Roche limit");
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
    expect(out).toContain('data-testid="calendar"');
    expect((out.match(/data-day=/g) ?? []).length).toBe(Math.ceil(clock.yearDays));
    expect(out).toContain('data-testid="clock-later"');
    expect(out).toContain("Month of");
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
