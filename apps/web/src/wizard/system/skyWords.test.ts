import { describe, expect, it } from "vitest";
import {
  type CalendarDay,
  type SkyPlanet,
  type SkyView,
  brightnessWords,
  compassWord,
  markOf,
  marksOf,
  moonDayStats,
  placeWords,
  planetSight,
  planetSkyName,
  ringWords,
  skySummary,
} from "./index.ts";

const planet = (over: Partial<SkyPlanet> = {}): SkyPlanet => ({
  id: "p1",
  label: "f",
  alt: 10,
  az: 100,
  magnitude: 0,
  diameterDeg: 0.01,
  color: "#fff",
  ...over,
});
const ringSky = (latDeg: number, up: boolean): Pick<SkyView, "rings" | "latDeg"> => ({
  latDeg,
  rings: [
    {
      id: "r",
      color: "#fff",
      opacity: 0.5,
      inner: [],
      outer: up ? [{ alt: 20, az: 90 }] : [null],
      gaps: 0,
      material: "ice",
      density: 0.5,
      bands: [],
      shadow: [],
    },
  ],
});

describe("words for the sky (fifth review)", () => {
  it("names eight compass points", () => {
    expect(compassWord(0)).toBe("north");
    expect(compassWord(95)).toBe("east");
    expect(compassWord(130)).toBe("south-east");
    expect(compassWord(359)).toBe("north");
    expect(compassWord(-90)).toBe("west");
  });

  it("brightness is a word from the magnitude, smaller being brighter", () => {
    expect(brightnessWords(-4.2)).toContain("brilliant");
    expect(brightnessWords(-1.5)).toBe("brighter than any star");
    expect(brightnessWords(0.2)).toBe("as bright as the brightest stars");
    expect(brightnessWords(2)).toBe("an ordinary star");
    expect(brightnessWords(4)).toBe("faint");
  });

  it("a planet with only a letter is 'planet f'", () => {
    expect(planetSkyName("f")).toBe("planet f");
    expect(planetSkyName("g2")).toBe("planet g2");
    expect(planetSkyName("Aldmere")).toBe("Aldmere");
  });

  it("by day only a very bright planet shows; the others are up but lost; at night magnitude 3 and brighter show", () => {
    const day = { sunAlt: 30 };
    const night = { sunAlt: -30 };
    expect(planetSight(day, planet({ magnitude: -4 }))).toBe("daylight");
    expect(planetSight(day, planet({ magnitude: 0 }))).toBe("lost");
    expect(planetSight(day, planet({ magnitude: 5 }))).toBe("faint");
    expect(planetSight(night, planet({ magnitude: 2.9 }))).toBe("visible");
    expect(planetSight(night, planet({ magnitude: 3.2 }))).toBe("faint");
    expect(planetSight(night, planet({ alt: -3 }))).toBe("down");
    // Twilight (sun between -6 and 0) still counts as light.
    expect(planetSight({ sunAlt: -3 }, planet({ magnitude: 1 }))).toBe("lost");
  });

  it("the rings read differently at the equator, in the north, in the south and when out of sight", () => {
    expect(ringWords(ringSky(0, true))).toContain("edge-on");
    expect(ringWords(ringSky(0.4, true))).toContain("from east to west straight overhead");
    expect(ringWords(ringSky(28, true))).toBe("an arch across the southern sky");
    expect(ringWords(ringSky(-28, true))).toBe("an arch across the northern sky");
    expect(ringWords(ringSky(80, false))).toBe("not visible from this latitude");
    expect(ringWords(ringSky(0, false))).toBe("not visible from this latitude");
  });

  it("the live line gives the day, the sun, the first moon in sight and an eclipse", () => {
    const sky = {
      sunAlt: 12.4,
      sunHidden: 0.84,
      moons: [
        { label: "Aldmere I", phase: "New moon", diameterDeg: 0.44, alt: 14 },
        { label: "Aldmere II", phase: "Full moon", diameterDeg: 1, alt: -5 },
      ],
    } as unknown as SkyView;
    const line = skySummary({ year: 1, day: 5, hour: 17, minute: 10 }, sky);
    expect(line).toBe("Day 5, 17:10 · sun 12° up · Aldmere I new moon, 0.44° wide · 84% eclipse");
    const night = skySummary({ year: 2, day: 1, hour: 3, minute: 5 }, {
      sunAlt: -20,
      sunHidden: 0,
      moons: [],
    } as unknown as SkyView);
    expect(night).toBe("Day 1, 03:05 · sun below the horizon");
  });

  it("a place in words", () => {
    expect(placeWords(28, 14)).toBe("28°N, 14°E");
    expect(placeWords(-45.5, -120)).toBe("46°S, 120°W");
    expect(placeWords(0, 0)).toBe("0.0°N, 0.0°E");
  });
});

const day = (n: number, cycle: number, events: CalendarDay["events"] = []): CalendarDay => ({
  day: n,
  startHours: n * 24,
  moons: [{ id: "m", cycle, phase: "x", illuminated: 0.5 }],
  events,
});
const ev = (kind: CalendarDay["events"][number]["kind"]): CalendarDay["events"][number] => ({
  id: kind,
  kind,
  hours: 0,
  title: kind,
  detail: "",
});

describe("marks on calendar days (fifth review)", () => {
  it("each kind of event leaves its own mark", () => {
    expect(markOf("solar-eclipse")).toBe("eclipse");
    expect(markOf("lunar-eclipse")).toBe("eclipse");
    expect(markOf("comet")).toBe("comet");
    expect(markOf("conjunction")).toBe("meet");
    expect(markOf("all-full")).toBe("meet");
    expect(markOf("season")).toBe("season");
    expect(markOf("perihelion")).toBeNull();
  });

  it("a day lists each mark once, in a fixed order", () => {
    const d = day(3, 0.1, [ev("season"), ev("lunar-eclipse"), ev("solar-eclipse"), ev("comet")]);
    expect(marksOf(d)).toEqual(["eclipse", "comet", "season"]);
    expect(marksOf(day(4, 0.2))).toEqual([]);
  });

  it("counts new and full moons, and finds the next full moon after a day (wrapping to the first)", () => {
    // A cycle of 10 days: new at 1, 11, 21; full at 6, 16.
    const cal = Array.from({ length: 24 }, (_, i) => day(i + 1, (i % 10) / 10));
    const s = moonDayStats(cal, 0, 8);
    expect(s.newDays).toEqual([11, 21]);
    expect(s.fullDays).toEqual([6, 16]);
    expect(s.nextFull).toBe(16);
    expect(moonDayStats(cal, 0, 20).nextFull).toBe(6);
    expect(moonDayStats([], 0, 1).nextFull).toBeNull();
    expect(moonDayStats(cal, -1, 1).fullDays).toEqual([]);
  });
});
