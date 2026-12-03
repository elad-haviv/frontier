import { describe, expect, it } from "vitest";
import {
  type MoonBody,
  type PlanetBody,
  type SystemInputs,
  bestSight,
  calendarMonths,
  dateOf,
  deriveClock,
  discOverlap,
  eclipseAt,
  eclipseSeasonWords,
  eclipseZones,
  eventsBetween,
  findAlignments,
  findEclipses,
  hoursOf,
  moonAt,
  nextEclipseFrom,
  nextEvent,
  seasonsOf,
  skyAt,
  sunAt,
  sunDeclinationDeg,
  sunDiameterDeg,
  systemSchema,
  yearCalendar,
  daySummary,
  monthRows,
  phaseName,
  seasonDayTags,
  seasonLengths,
  yearDayCount,
  yearLength,
  yearLengthWords,
} from "./index.ts";

const earthBody = (over: Partial<PlanetBody> = {}): PlanetBody => ({
  id: "world",
  name: "Earth",
  type: "rocky",
  semiMajorAU: 1,
  eccentricity: 0,
  massEarth: 1,
  radiusEarth: null,
  axialTiltDeg: 23.4,
  dayHours: 24,
  spin: "prograde",
  lock: "free",
  periapsisDeg: 0,
  phaseDeg: 0,
  color: null,
  ...over,
});
const moon = (over: Partial<MoonBody> = {}): MoonBody => ({
  id: "m1",
  hostId: "world",
  name: "Luna",
  type: "rocky",
  radiusKm: 1737.4,
  massLunar: 1,
  semiMajorKm: 384400,
  eccentricity: 0,
  inclinationDeg: 5.145,
  phaseDeg: 0,
  nodeDeg: 0,
  color: null,
  locked: false,
  ...over,
});
function sys(
  planet = earthBody(),
  moons: MoonBody[] = [moon()],
  extra: Partial<SystemInputs> = {},
) {
  return systemSchema.parse({ planets: [planet], hostId: planet.id, moons, ...extra });
}
const clockOf = (s: SystemInputs) => deriveClock(s, s.hostId, 1)!;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

describe("day and year", () => {
  it("a 24-hour spin on a one-year orbit gives a solar day a little over 24 hours and a year of 364 days", () => {
    const c = clockOf(sys());
    expect(c.dayHours).toBeGreaterThan(24.05);
    expect(c.dayHours).toBeLessThan(24.08);
    expect(c.yearDays).toBeCloseTo(364.25, 1);
    expect(c.yearHours).toBeCloseTo(8766, 0);
  });

  it("spinning the other way shortens the solar day", () => {
    const c = clockOf(sys(earthBody({ spin: "retrograde" })));
    expect(c.dayHours).toBeLessThan(23.95);
  });

  it("a tidally locked world has no days: its day is its year and the sun stays put", () => {
    const s = sys(earthBody({ semiMajorAU: 0.05, lock: "locked" }), []);
    s.star.massSolar = 0.2;
    const c = clockOf(s);
    expect(c.sunFixed).toBe(true);
    expect(c.dayHours).toBeCloseTo(c.yearHours, 6);
    const a = skyAt(c, s, 10, 0, 0);
    const b = skyAt(c, s, 10, 0, c.yearHours * 0.37);
    expect(b.suns[0]!.alt).toBeCloseTo(a.suns[0]!.alt, 1);
    expect(b.suns[0]!.az).toBeCloseTo(a.suns[0]!.az, 1);
  });

  it("dates count from year 1, day 1, and come back to the same hours", () => {
    const c = clockOf(sys());
    expect(dateOf(c, 0)).toEqual({ year: 1, day: 1, hour: 0, minute: 0 });
    const h = hoursOf(c, 3, 45, 13, 20);
    expect(dateOf(c, h + 0.01)).toEqual({ year: 3, day: 45, hour: 13, minute: 20 });
  });
});

describe("the sun and the seasons agree with the climate stage", () => {
  it("on a round orbit the sun's declination is the climate stage's, sin d = sin(tilt) sin(2 pi (f - 0.22))", () => {
    const c = clockOf(sys());
    for (const f of [0, 0.1, 0.22, 0.47, 0.7, 0.95]) {
      const want =
        (Math.asin(Math.sin((23.4 * Math.PI) / 180) * Math.sin(2 * Math.PI * (f - 0.22))) * 180) /
        Math.PI;
      expect(sunDeclinationDeg(c, f * c.yearHours)).toBeCloseTo(want, 6);
    }
  });

  it("with the real orbit's shape the difference stays under two degrees at Earth's eccentricity", () => {
    const c = clockOf(sys(earthBody({ eccentricity: 0.0167 })));
    for (let f = 0; f < 1; f += 0.05) {
      const want =
        (Math.asin(Math.sin((23.4 * Math.PI) / 180) * Math.sin(2 * Math.PI * (f - 0.22))) * 180) /
        Math.PI;
      expect(Math.abs(sunDeclinationDeg(c, f * c.yearHours) - want)).toBeLessThan(0.8);
    }
  });

  it("closest to the star at 1% of the year, as the climate stage has it", () => {
    const c = clockOf(sys(earthBody({ eccentricity: 0.2 })));
    const d = (f: number) => sunAt(c, f * c.yearHours).distAU;
    expect(d(0.01)).toBeLessThan(d(0.0));
    expect(d(0.01)).toBeLessThan(d(0.02));
    expect(d(0.01)).toBeCloseTo(0.8, 3);
    expect(d(0.51)).toBeCloseTo(1.2, 3);
  });

  it("seasons: the four add up to the year, an eccentric orbit makes them unequal, no tilt means no seasons", () => {
    const c = clockOf(sys(earthBody({ eccentricity: 0.1 })));
    const seasons = seasonsOf(c);
    expect(seasons.reduce((a, b) => a + b.lengthDays, 0)).toBeCloseTo(c.yearDays, 6);
    const lengths = seasons.map((x) => x.lengthDays);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeGreaterThan(5);
    const flat = clockOf(sys(earthBody({ axialTiltDeg: 0 })));
    expect(
      eventsBetween(
        flat,
        sys(earthBody({ axialTiltDeg: 0 })),
        0,
        flat.yearHours * 2,
        new Set(["season"]),
      ),
    ).toEqual([]);
  });

  it("a month row for each of the surface map's twelve months, with the sun north in the middle of the year", () => {
    const rows = monthRows(clockOf(sys()), 45);
    expect(rows).toHaveLength(12);
    expect(rows[6]!.declinationDeg).toBeGreaterThan(15);
    expect(rows[0]!.declinationDeg).toBeLessThan(-15);
    expect(rows[6]!.daylightHours).toBeGreaterThan(rows[0]!.daylightHours);
  });
});

describe("moon phases", () => {
  it("the cycle repeats after the synodic month: 29.5 days for our Moon", () => {
    const c = clockOf(sys());
    const mc = c.moons[0]!;
    expect(mc.synodicHours / 24).toBeGreaterThan(29.3);
    expect(mc.synodicHours / 24).toBeLessThan(29.8);
    for (const t0 of [0, 1000, 5000]) {
      const a = moonAt(c, mc, t0).cycle;
      const b = moonAt(c, mc, t0 + mc.synodicHours).cycle;
      expect(Math.abs(wrap((a - b) * 360))).toBeLessThan(0.5);
    }
  });

  it("it is full half a month after new, and the lit share follows", () => {
    const c = clockOf(sys());
    const mc = c.moons[0]!;
    // Find a new moon by walking the cycle.
    let t = 0;
    while (Math.abs(wrap(moonAt(c, mc, t).cycle * 360)) > 0.3)
      t += 0.05 + (Math.abs(wrap(moonAt(c, mc, t).cycle * 360)) / 360) * mc.synodicHours * 0.9;
    const n = moonAt(c, mc, t);
    expect(n.illuminated).toBeLessThan(0.01);
    const f = moonAt(c, mc, t + mc.synodicHours / 2);
    expect(f.illuminated).toBeGreaterThan(0.99);
    expect(f.phase).toBe("Full");
    expect(phaseName(0.25)).toBe("First quarter");
    expect(moonAt(c, mc, t + mc.synodicHours / 4).illuminated).toBeCloseTo(0.5, 1);
  });

  it("a moon going the other way has a different month from the same orbit", () => {
    const back = clockOf(sys(earthBody(), [moon({ inclinationDeg: 175 })])).moons[0]!;
    const fwd = clockOf(sys()).moons[0]!;
    expect(back.synodicHours).toBeLessThan(fwd.synodicHours);
  });

  it("a moon's nodes slide back in about 18.6 years (our Moon's)", () => {
    const mc = clockOf(sys()).moons[0]!;
    const years = 360 / mc.nodeRateDegPerHour / 8766;
    expect(years).toBeGreaterThan(16);
    expect(years).toBeLessThan(21);
    expect(mc.eclipseYearHours / 24).toBeGreaterThan(343);
    expect(mc.eclipseYearHours / 24).toBeLessThan(349);
  });
});

describe("apparent sizes", () => {
  it("the Sun from Earth is 0.53 degrees across, the Moon 0.52", () => {
    const c = clockOf(sys());
    expect(sunDiameterDeg(695700, 1)).toBeCloseTo(0.533, 2);
    expect(moonAt(c, c.moons[0]!, 0).angularDiameterDeg).toBeCloseTo(0.518, 2);
  });

  it("a moon twice as far looks half as wide", () => {
    const c = clockOf(sys(earthBody(), [moon({ semiMajorKm: 768800 })]));
    expect(moonAt(c, c.moons[0]!, 0).angularDiameterDeg).toBeCloseTo(0.259, 2);
  });

  it("two discs: nothing covered when apart, all when the bigger sits on the smaller", () => {
    expect(discOverlap(1, 1, 5)).toBe(0);
    expect(discOverlap(1, 2, 0)).toBe(1);
    expect(discOverlap(2, 1, 0)).toBeCloseTo(0.25, 6);
    expect(discOverlap(1, 1, 1)).toBeGreaterThan(0.3);
    expect(discOverlap(1, 1, 1)).toBeLessThan(0.45);
  });
});

describe("eclipses", () => {
  const years = 20;
  it("happen only near the nodes: the moon is within a degree and a half of the orbit plane, and not at every new moon", () => {
    const s = sys(earthBody(), [moon({ inclinationDeg: 5.145 })]);
    const c = clockOf(s);
    const mc = c.moons[0]!;
    const ev = findEclipses(c, mc, 0, years * c.yearHours);
    expect(ev.length).toBeGreaterThan(10);
    for (const e of ev) {
      const lat = Math.abs(moonAt(c, mc, e.hours).latDeg);
      expect(lat, e.title).toBeLessThan(1.7);
    }
    const months = (years * c.yearHours) / mc.synodicHours;
    const perMonth = ev.length / (2 * months);
    expect(perMonth).toBeGreaterThan(0.08);
    expect(perMonth).toBeLessThan(0.4);
  });

  it("come in seasons about half an eclipse year apart (173 days)", () => {
    const s = sys(earthBody(), [moon()]);
    const c = clockOf(s);
    const ev = findEclipses(c, c.moons[0]!, 0, 12 * c.yearHours).filter(
      (e) => e.kind === "solar-eclipse",
    );
    // Group solar eclipses within 40 days of each other into seasons.
    const seasons: number[] = [];
    for (const e of ev) {
      if (seasons.length === 0 || e.hours - seasons[seasons.length - 1]! > 40 * 24)
        seasons.push(e.hours);
    }
    const gaps = seasons.slice(1).map((h, i) => (h - seasons[i]!) / 24);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    expect(gaps.length).toBeGreaterThan(8);
    expect(Math.abs(mean - 173.3)).toBeLessThan(12);
  });

  it("a moon in the orbit plane eclipses at every new and full moon", () => {
    const s = sys(earthBody(), [moon({ inclinationDeg: 0 })]);
    const c = clockOf(s);
    const ev = findEclipses(c, c.moons[0]!, 0, 2 * c.yearHours);
    const months = (2 * c.yearHours) / c.moons[0]!.synodicHours;
    expect(ev.length).toBeGreaterThan(2 * months - 3);
  });

  it("total when the moon looks bigger than the sun, annular when smaller", () => {
    const near = clockOf(sys(earthBody(), [moon({ semiMajorKm: 340000, inclinationDeg: 0 })]));
    const far = clockOf(sys(earthBody(), [moon({ semiMajorKm: 430000, inclinationDeg: 0 })]));
    const solar = (c: ReturnType<typeof clockOf>) =>
      findEclipses(c, c.moons[0]!, 0, 2 * c.yearHours).filter((e) => e.kind === "solar-eclipse");
    expect(solar(near).every((e) => e.type === "total")).toBe(true);
    expect(solar(far).every((e) => e.type === "annular")).toBe(true);
  });

  it("a solar eclipse seen from somewhere really shows the moon on the sun; a lunar one the moon in shadow", () => {
    const s = sys(earthBody(), [moon({ semiMajorKm: 340000, inclinationDeg: 0 })]);
    const c = clockOf(s);
    const ev = findEclipses(c, c.moons[0]!, 0, 0.5 * c.yearHours);
    const solar = ev.find((e) => e.kind === "solar-eclipse")!;
    const zones = eclipseZones(c, s, solar);
    expect(Math.max(...zones.data)).toBeGreaterThan(0.9);
    // Wherever the map says it is seen, the sky agrees.
    let checked = 0;
    for (let r = 0; r < zones.rows && checked < 5; r++) {
      for (let k = 0; k < zones.cols && checked < 5; k++) {
        if (zones.data[r * zones.cols + k]! > 0.9) {
          const lat = 90 - ((r + 0.5) / zones.rows) * 180;
          const lon = -180 + ((k + 0.5) / zones.cols) * 360;
          let best = 0;
          for (let i = -12; i <= 12; i++)
            best = Math.max(best, eclipseAt(c, s, solar, lat, lon, solar.hours + i * 0.25));
          expect(best).toBeGreaterThan(0.85);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    const lunar = ev.find((e) => e.kind === "lunar-eclipse")!;
    expect(lunar.type).toBeTruthy();
    // On the night side, the moon is in shadow at the event time.
    const night = eclipseZones(c, s, lunar);
    expect(Math.max(...night.data)).toBeGreaterThan(0.5);
  });

  it("is repeatable", () => {
    const s = sys();
    const a = eventsBetween(clockOf(s), s, 0, 3 * 8766);
    const b = eventsBetween(clockOf(s), s, 0, 3 * 8766);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("meetings of moons", () => {
  const two = () =>
    sys(earthBody(), [
      moon({ id: "a", name: "A", semiMajorKm: 200000, inclinationDeg: 1, phaseDeg: 10 }),
      moon({
        id: "b",
        name: "B",
        semiMajorKm: 500000,
        inclinationDeg: 2,
        phaseDeg: 200,
        radiusKm: 900,
      }),
    ]);

  it("finds the nights when every moon is full, with each within the tolerance", () => {
    const s = two();
    const c = clockOf(s);
    const ev = findAlignments(c, 0, 60 * c.yearHours).filter((e) => e.kind === "all-full");
    expect(ev.length).toBeGreaterThan(0);
    for (const e of ev) {
      for (const mc of c.moons) {
        const d = Math.abs(wrap(moonAt(c, mc, e.hours).cycle * 360 - 180));
        expect(d).toBeLessThan(16);
      }
    }
  });

  it("Next and then Previous comes back to the same event, and events stay inside the span asked for", () => {
    const s = sys(earthBody(), [moon({ inclinationDeg: 0, semiMajorKm: 191000 })]);
    const c = clockOf(s);
    const kinds = new Set<"solar-eclipse">(["solar-eclipse"]);
    const a = nextEvent(c, s, 0, 1, kinds)!;
    const b = nextEvent(c, s, a.hours, 1, kinds)!;
    expect(b.hours).toBeGreaterThan(a.hours);
    const back = nextEvent(c, s, b.hours, -1, kinds)!;
    expect(back.id).toBe(a.id);
    for (const e of eventsBetween(c, s, 100, 900)) {
      expect(e.hours).toBeGreaterThanOrEqual(100);
      expect(e.hours).toBeLessThanOrEqual(900);
    }
  });

  it("one moon has no meetings", () => {
    const s = sys();
    expect(findAlignments(clockOf(s), 0, 10 * 8766)).toEqual([]);
  });

  it("the next event is later than now, the previous one earlier, and they are in order", () => {
    const s = two();
    const c = clockOf(s);
    const n = nextEvent(c, s, 1000, 1)!;
    expect(n.hours).toBeGreaterThan(1000);
    const p = nextEvent(c, s, 50000, -1)!;
    expect(p.hours).toBeLessThan(50000);
    const list = eventsBetween(c, s, 0, 4 * c.yearHours);
    for (let i = 1; i < list.length; i++)
      expect(list[i]!.hours).toBeGreaterThanOrEqual(list[i - 1]!.hours);
  });
});

describe("the sky from the ground", () => {
  it("the sun is up at noon and down at midnight on the equator, and it rises in the east on a world that turns the usual way", () => {
    const s = sys(earthBody({ axialTiltDeg: 0 }), []);
    const c = clockOf(s);
    const mid = skyAt(c, s, 0, 0, 0);
    expect(mid.sunAlt).toBeLessThan(-80);
    expect(mid.solarTime).toBeLessThan(0.3);
    const noon = skyAt(c, s, 0, 0, c.dayHours / 2);
    expect(noon.sunAlt).toBeGreaterThan(80);
    expect(Math.abs(noon.solarTime - 12)).toBeLessThan(0.3);
    // Shortly after sunrise: east. Shortly before sunset: west.
    const morning = skyAt(c, s, 0, 0, c.dayHours * 0.26);
    const evening = skyAt(c, s, 0, 0, c.dayHours * 0.74);
    expect(morning.suns[0]!.alt).toBeGreaterThan(0);
    expect(morning.suns[0]!.az).toBeGreaterThan(45);
    expect(morning.suns[0]!.az).toBeLessThan(135);
    expect(evening.suns[0]!.az).toBeGreaterThan(225);
    expect(evening.suns[0]!.az).toBeLessThan(315);
  });

  it("on a world that turns the other way it rises in the west", () => {
    const s = sys(earthBody({ axialTiltDeg: 0, spin: "retrograde" }), []);
    const c = clockOf(s);
    const morning = skyAt(c, s, 0, 0, c.dayHours * 0.26);
    expect(morning.suns[0]!.alt).toBeGreaterThan(0);
    expect(morning.suns[0]!.az).toBeGreaterThan(225);
  });

  it("the moon is high at midnight when it is full, and the planet's far longitude has a different time", () => {
    const s = sys(earthBody({ axialTiltDeg: 0 }), [moon({ inclinationDeg: 0 })]);
    const c = clockOf(s);
    const mc = c.moons[0]!;
    let t = 0;
    // Walk to a full moon, then to the next midnight at longitude 0.
    while (Math.abs(wrap(moonAt(c, mc, t).cycle * 360 - 180)) > 1) t += 0.1;
    const midnight = Math.round(t / c.dayHours) * c.dayHours;
    const sky = skyAt(c, s, 0, 0, midnight);
    const m = sky.moons[0]!;
    expect(m.illuminated).toBeGreaterThan(0.9);
    expect(m.alt).toBeGreaterThan(60);
    // Opposite side of the planet at that time: the sun is up.
    expect(skyAt(c, s, 0, 180, midnight).sunAlt).toBeGreaterThan(60);
    expect(m.diameterDeg).toBeGreaterThan(0.5);
    expect(sky.stars.length).toBeGreaterThan(50);
  });

  it("stars show at night and not at noon", () => {
    const s = sys();
    const c = clockOf(s);
    expect(skyAt(c, s, 40, 0, c.dayHours / 2).stars.length).toBe(0);
    expect(skyAt(c, s, 40, 0, 0).stars.length).toBeGreaterThan(50);
  });

  it("other planets appear as moving points; the nearest bright one has a magnitude", () => {
    const inner = earthBody({ id: "v", name: "V", semiMajorAU: 0.7, massEarth: 0.8 });
    const s = systemSchema.parse({ planets: [inner, earthBody()], hostId: "world", moons: [] });
    const c = clockOf(s);
    const a = skyAt(c, s, 0, 0, 0).planets;
    expect(a).toHaveLength(1);
    expect(a[0]!.magnitude).toBeLessThan(2);
    const b = skyAt(c, s, 0, 0, 30 * 24).planets[0]!;
    expect(Math.abs(b.az - a[0]!.az) + Math.abs(b.alt - a[0]!.alt)).toBeGreaterThan(0.1);
  });

  it("rings show as a band above the horizon for an observer near the equator, and not at the poles", () => {
    const planet = earthBody({ type: "gas-giant", massEarth: 95, semiMajorAU: 9, axialTiltDeg: 3 });
    const s = systemSchema.parse({
      planets: [planet],
      hostId: "world",
      rings: [{ id: "r1", hostId: "world", innerRadii: 1.3, outerRadii: 2.2, density: 0.7 }],
    });
    const c = clockOf(s);
    const visible = (lat: number) => skyAt(c, s, lat, 0, 0).rings[0]!.outer.filter(Boolean).length;
    expect(visible(0)).toBeGreaterThan(10);
    expect(visible(89)).toBe(0);
  });

  it("jumping to the next eclipse seen from a place always moves on, in both directions", () => {
    const s = sys(earthBody({ axialTiltDeg: 5 }), [
      moon({ semiMajorKm: 340000, inclinationDeg: 0 }),
    ]);
    const c = clockOf(s);
    let t = 0;
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      const hit = nextEclipseFrom(c, s, 30, 0, t, 1, 5)!;
      expect(hit.hours).toBeGreaterThan(t);
      seen.push(hit.hours);
      t = hit.hours;
    }
    const back = nextEclipseFrom(c, s, 30, 0, t, -1, 5)!;
    expect(back.hours).toBeLessThan(t);
    expect(back.hours).toBeCloseTo(seen[seen.length - 2]!, 1);
  });

  it("an eclipse reaches the sky: a total solar eclipse covers the sun from the right place", () => {
    const s = sys(earthBody({ axialTiltDeg: 5 }), [
      moon({ semiMajorKm: 340000, inclinationDeg: 0 }),
    ]);
    const c = clockOf(s);
    const hit = nextEclipseFrom(c, s, 0, 0, 0, 1, 30);
    // From the equator at longitude 0, some eclipse is seen within thirty years.
    expect(hit).not.toBeNull();
    expect(hit!.coverage).toBeGreaterThan(0.01);
    const sky = skyAt(c, s, 0, 0, hit!.hours);
    expect(sky.moons.length).toBe(1);
  });
});

describe("the calendar", () => {
  it("has a day for each of the year's days, each with the phase of every moon", () => {
    const s = sys();
    const c = clockOf(s);
    const cal = yearCalendar(c, s, 1);
    expect(cal.length).toBe(Math.ceil(c.yearDays));
    expect(cal[0]!.moons).toHaveLength(1);
    const full = cal.filter((d) => d.moons[0]!.phase === "Full").length;
    expect(full).toBeGreaterThan(5);
    expect(full).toBeLessThan(40);
  });

  it("says what the sky does on a day: the phase of each moon, the season and the events, the same as the calendar", () => {
    const s = sys();
    const c = clockOf(s);
    const cal = yearCalendar(c, s, 2);
    for (const d of [1, 40, 200, 333]) {
      const sum = daySummary(c, s, 2, d);
      expect(sum.date.year).toBe(2);
      expect(sum.date.day).toBe(d);
      expect(sum.moons).toHaveLength(1);
      expect(sum.moons[0]!.phase).toBe(cal[d - 1]!.moons[0]!.phase);
      expect(sum.events.map((e) => e.id)).toEqual(cal[d - 1]!.events.map((e) => e.id));
    }
    // Midsummer in the north has more daylight than midwinter.
    expect(daySummary(c, s, 1, 190, 50).daylightHours).toBeGreaterThan(
      daySummary(c, s, 1, 10, 50).daylightHours + 4,
    );
    expect(daySummary(c, s, 1, 190, 50).season).toBe("Northern summer");
  });

  it("comets that return are in the calendar", () => {
    const s = sys(earthBody(), [], {
      comets: [
        {
          id: "c1",
          name: "Halley",
          semiMajorAU: 17.8,
          eccentricity: 0.967,
          periapsisDeg: 0,
          sincePerihelionYears: 70,
          radiusKm: 5,
          locked: false,
        },
      ],
    });
    const c = clockOf(s);
    const ev = eventsBetween(c, s, 0, 200 * 8766, new Set(["comet"]));
    expect(ev.length).toBeGreaterThanOrEqual(2);
    const gap = (ev[1]!.hours - ev[0]!.hours) / 8766;
    expect(gap).toBeGreaterThan(70);
    expect(gap).toBeLessThan(80);
  });
});

describe("fifth review: eclipse wording, the length of the year, the month calendar, rings by light", () => {
  it("eclipse wording follows the moon's tilt: flat says nearly every month, tilted says seasons with a window", () => {
    const flatS = sys(earthBody(), [moon({ inclinationDeg: 0.6 })]);
    const flatC = clockOf(flatS);
    const flat = eclipseSeasonWords(flatC, flatC.moons[0]!, flatS);
    expect(flat.flat).toBe(true);
    expect(flat.head).toBe("Eclipses");
    expect(flat.text).toContain("almost flat");
    expect(flat.text).not.toContain("seasons");
    const tiltS = sys(earthBody(), [moon({ inclinationDeg: 5.1 })]);
    const tiltC = clockOf(tiltS);
    const tilted = eclipseSeasonWords(tiltC, tiltC.moons[0]!, tiltS);
    expect(tilted.flat).toBe(false);
    expect(tilted.head).toBe("Eclipse seasons");
    expect(tilted.text).toMatch(/about every \d+ days/);
    expect(tilted.text).toMatch(/a window of about \d+ days/);
    expect(tilted.windowDays).toBeGreaterThan(5);
    expect(tilted.windowDays).toBeLessThan(80);
  });

  it("a flat path really does eclipse at nearly every new moon, which is what the words promise", () => {
    const s = sys(earthBody(), [moon({ inclinationDeg: 0.6 })]);
    const c = clockOf(s);
    const solar = findEclipses(c, c.moons[0]!, 0, c.yearHours).filter(
      (e) => e.kind === "solar-eclipse",
    );
    expect(solar.length).toBeGreaterThanOrEqual(Math.floor(c.moons[0]!.monthsPerYear) - 2);
  });

  it("the year is whole days plus the hours left over, and says so", () => {
    const c = clockOf(sys());
    const y = yearLength(c);
    expect(y.days).toBe(364);
    expect(y.hours).toBe(6);
    expect(yearLengthWords(c)).toBe("364 days and 6 hours");
    expect(yearDayCount(c)).toBe(365);
    // A year that is a whole number of days says exactly.
    const exact = { ...c, yearDays: 400 };
    expect(yearLengthWords(exact)).toBe("exactly 400 days");
    expect(yearDayCount(exact)).toBe(400);
    expect(yearLengthWords({ ...c, yearDays: 100.015 })).toBe("exactly 100 days");
    expect(yearLengthWords({ ...c, yearDays: 100.03 })).toBe("100 days and 1 hour");
  });

  it("the calendar has the whole days and one short last day, which says how long it is", () => {
    const s = sys();
    const c = clockOf(s);
    const cal = yearCalendar(c, s, 1);
    expect(cal.length).toBe(yearDayCount(c));
    expect(cal[cal.length - 1]!.shortHours).toBe(6);
    expect(cal[cal.length - 2]!.shortHours).toBeUndefined();
    const exact = { ...c, yearDays: 365, yearHours: 365 * c.dayHours };
    const calExact = yearCalendar(exact, s, 1);
    expect(calExact.length).toBe(365);
    expect(calExact.some((d) => d.shortHours !== undefined)).toBe(false);
  });

  it("season lengths are whole days that add up to the year", () => {
    for (const ecc of [0, 0.1, 0.3]) {
      const c = clockOf(sys(earthBody({ eccentricity: ecc, semiMajorAU: 1.3 }), []));
      const lengths = seasonLengths(c);
      expect(lengths).toHaveLength(4);
      expect(lengths.reduce((a, b) => a + b, 0)).toBe(Math.round(c.yearDays));
      for (const l of lengths) expect(Number.isInteger(l)).toBe(true);
    }
  });

  it("the calendar groups its days into the surface map's twelve months, with no day lost or repeated", () => {
    const s = sys();
    const c = clockOf(s);
    const cal = yearCalendar(c, s, 1);
    const months = calendarMonths(c, cal, 45);
    expect(months).toHaveLength(12);
    expect(months.flatMap((m) => m.days.map((d) => d.day))).toEqual(cal.map((d) => d.day));
    expect(months[0]!.startDay).toBe(1);
    expect(months[11]!.endDay).toBe(cal.length);
    for (const m of months) {
      expect(m.days[0]!.day).toBe(m.startDay);
      expect(["spring", "summer", "autumn", "winter"]).toContain(m.seasonId);
    }
    // A world with no tilt has no seasons to colour.
    const flat = clockOf(sys(earthBody({ axialTiltDeg: 0 }), []));
    expect(calendarMonths(flat, yearCalendar(flat, s, 1))[0]!.seasonId).toBe("none");
  });

  it("an equinox or a solstice is tagged on its day", () => {
    const c = clockOf(sys());
    const tags = seasonDayTags(c);
    expect([...tags.values()].sort()).toEqual(["Equinox", "Equinox", "Solstice", "Solstice"]);
    for (const sp of seasonsOf(c)) expect(tags.has(sp.day)).toBe(true);
    expect(seasonDayTags(clockOf(sys(earthBody({ axialTiltDeg: 0 }), []))).size).toBe(0);
  });

  it("how an eclipse looks from a place: the best moment agrees with the next-eclipse search", () => {
    const s = sys(earthBody({ axialTiltDeg: 5 }), [
      moon({ semiMajorKm: 340000, inclinationDeg: 0 }),
    ]);
    const c = clockOf(s);
    const hit = nextEclipseFrom(c, s, 30, 0, 0, 1, 5)!;
    const again = bestSight(c, s, hit.event, 30, 0);
    expect(again.hours).toBeCloseTo(hit.hours, 6);
    expect(again.coverage).toBeCloseTo(hit.coverage, 6);
  });

  const ringed = (gaps: number) => {
    const planet = earthBody({ type: "gas-giant", massEarth: 95, semiMajorAU: 9, axialTiltDeg: 3 });
    const s = systemSchema.parse({
      planets: [planet],
      hostId: "world",
      rings: [{ id: "r1", hostId: "world", innerRadii: 1.3, outerRadii: 2.2, density: 0.7, gaps }],
    });
    return { s, c: clockOf(s) };
  };

  it("a ring is cut into strips that leave its gaps out, and the sky says where it is seen from", () => {
    const { s, c } = ringed(2);
    const sky = skyAt(c, s, 28, 0, 0);
    expect(sky.latDeg).toBe(28);
    const ring = sky.rings[0]!;
    // Three lanes, each cut in two for shading.
    expect(ring.bands).toHaveLength(6);
    expect(ring.bands[0]!.from).toBe(0);
    expect(ring.bands[5]!.to).toBe(1);
    // The gaps are the spaces between the lanes.
    expect(ring.bands[1]!.to).toBeLessThan(ring.bands[2]!.from);
    expect(ring.bands[3]!.to).toBeLessThan(ring.bands[4]!.from);
    expect(ring.bands[0]!.to).toBeCloseTo(ring.bands[1]!.from, 9);
    for (const b of ring.bands) expect(b.inner).toHaveLength(97);
    expect(ring.shadow).toHaveLength(96);
    expect(ring.material).toBe("ice");
  });

  it("the part of the ring in the planet's shadow is dark, and only on the night side", () => {
    const { s, c } = ringed(0);
    // Around the year the shadow pieces come and go, but there is always some of the ring in shadow on a world whose tilt is small,
    // and pieces in shadow are always on the side away from the sun.
    let anyShadow = false;
    for (let h = 0; h < 24; h += 6) {
      const sky = skyAt(c, s, 10, 0, h);
      const dark = sky.rings[0]!.shadow.filter(Boolean).length;
      if (dark > 0) anyShadow = true;
      expect(dark).toBeLessThan(96);
    }
    expect(anyShadow).toBe(true);
  });

  it("each strip of the ring has its own shadow: wider on the inner strips, with a soft edge", () => {
    const { s, c } = ringed(0);
    let soft = 0;
    let wider = false;
    for (let h = 0; h < 24; h += 3) {
      const bands = skyAt(c, s, 28, 0, h).rings[0]!.bands;
      for (const b of bands) {
        expect(b.shadowInner).toHaveLength(97);
        expect(b.shadowOuter).toHaveLength(97);
        // One more for the middle of each of the 96 pieces.
        expect(b.shadowMid).toHaveLength(96);
        for (const k of [...b.shadowInner, ...b.shadowOuter, ...b.shadowMid]) {
          expect(k).toBeGreaterThanOrEqual(0);
          expect(k).toBeLessThanOrEqual(1);
          if (k > 0 && k < 1) soft++;
        }
        // The ring is a closed loop: the last sample is the first again.
        expect(b.shadowInner[96]).toBeCloseTo(b.shadowInner[0]!, 9);
      }
      // The shadow is a column as wide as the planet, so it covers more of a small circle than of
      // a big one: the edge runs slantwise across the ring.
      const sum = (a: number[]) => a.slice(0, 96).reduce((n, k) => n + k, 0);
      const inner = sum(bands[0]!.shadowInner);
      const outer = sum(bands[bands.length - 1]!.shadowOuter);
      expect(inner).toBeGreaterThanOrEqual(outer);
      if (inner > outer + 1) wider = true;
    }
    expect(wider).toBe(true);
    expect(soft).toBeGreaterThan(0);
  });

  it("at the equator the ring is seen edge-on: every point lies east or west of the zenith line", () => {
    const { s, c } = ringed(0);
    const sky = skyAt(c, s, 0, 0, 0);
    const up = sky.rings[0]!.outer.filter((p) => p && p.alt > 0.5) as { az: number }[];
    expect(up.length).toBeGreaterThan(5);
    for (const p of up) {
      const d = Math.min(Math.abs(wrap(p.az - 90)), Math.abs(wrap(p.az - 270)));
      expect(d).toBeLessThan(2);
    }
  });
});
