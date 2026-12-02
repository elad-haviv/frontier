/** Solar-system rules: orbits, moons, rings, small bodies, and the planet card against the orbit. */
import { derivePlanet, deriveSources, spacingWarnings } from "../../system/derive.ts";
import { deriveBelt, deriveComet } from "../../system/smallBodies.ts";
import { type MoonWarning, deriveMoon, deriveRing } from "../../system/moons.ts";
import { DERIVED_CARD_KEYS, deriveCard, systemOf } from "../../system/link.ts";
import { finding } from "../helpers.ts";
import type { AuditRule, Where } from "../types.ts";

const at = (stage: string, label: string, ref?: string): Where => ({
  level: "system",
  label,
  stage,
  ...(ref ? { ref } : {}),
});

export const planetNotes: AuditRule = {
  id: "system.planet-notes",
  level: "system",
  kind: "physics",
  title: "Unstable or doomed orbits",
  about: "Orbits too near a second star or the star's surface, as the planets stage says.",
  check(ctx) {
    const system = systemOf(ctx.inputs);
    const sources = deriveSources(system);
    const out = [];
    for (const p of system.planets) {
      for (const [i, w] of derivePlanet(system, p, sources).warnings.entries()) {
        out.push(
          finding(
            planetNotes,
            `${p.id}:${i}`,
            "problem",
            at("planets", p.name || p.id, p.id),
            `${p.name || p.id}: ${w}`,
            "The orbit does not stay stable in this star system, so the planet could not have lasted.",
          ),
        );
      }
    }
    return out;
  },
};

export const orbitSpacing: AuditRule = {
  id: "system.orbit-spacing",
  level: "system",
  kind: "physics",
  title: "Orbits too close together",
  about: "Neighbouring planets need room between their orbits.",
  check(ctx) {
    return spacingWarnings(systemOf(ctx.inputs)).map((w) =>
      finding(
        orbitSpacing,
        w.id,
        "warning",
        at("planets", "The planets' orbits", w.id),
        w.text,
        "Their pull on each other would stir the orbits until one planet is thrown out or they collide.",
      ),
    );
  },
};

const MOON_SEVERE: readonly MoonWarning["code"][] = ["inside-planet", "roche", "hill", "heavy"];

export const moonNotes: AuditRule = {
  id: "system.moon-notes",
  level: "system",
  kind: "physics",
  title: "Moons that cannot last",
  about: "A moon inside the Roche limit, beyond the Hill sphere, too crowded or unheated.",
  check(ctx) {
    const system = systemOf(ctx.inputs);
    const sources = deriveSources(system);
    const out = [];
    for (const m of system.moons) {
      const f = deriveMoon(system, m, sources);
      if (!f) continue;
      for (const w of f.warnings) {
        const fixable = w.code === "inside-planet" || w.code === "roche" || w.code === "hill";
        out.push(
          finding(
            moonNotes,
            `${m.id}:${w.code}`,
            MOON_SEVERE.includes(w.code) ? "problem" : "warning",
            at("moons", m.name || m.id, m.id),
            `${m.name || m.id}: ${w.text}`,
            w.code === "roche" || w.code === "inside-planet"
              ? "The planet's tides would pull a moon this close apart."
              : "A moon only stays in orbit within a band of distances; this one lies outside it.",
            fixable
              ? {
                  fix: {
                    id: "move-moon",
                    label: "Move it to a safe distance",
                    detail:
                      "Puts the moon just outside the break-up line, or inside the stable limit, keeping its shape of orbit.",
                  },
                  data: { moon: m.id },
                }
              : {},
          ),
        );
      }
    }
    return out;
  },
};

export const ringNotes: AuditRule = {
  id: "system.ring-notes",
  level: "system",
  kind: "physics",
  title: "Rings that cannot hold together",
  about: "Rings reaching past the stable edge, or with a moon inside.",
  check(ctx) {
    const system = systemOf(ctx.inputs);
    const sources = deriveSources(system);
    const out = [];
    for (const r of system.rings) {
      const f = deriveRing(system, r, sources);
      if (!f) continue;
      for (const [i, w] of f.warnings.entries())
        out.push(
          finding(
            ringNotes,
            `${r.id}:${i}`,
            "warning",
            at("moons", r.name || r.id, r.id),
            `${r.name || r.id}: ${w}`,
            "A ring is made of loose material; beyond the break-up line it clumps into moons instead.",
          ),
        );
    }
    return out;
  },
};

export const smallBodyNotes: AuditRule = {
  id: "system.small-notes",
  level: "system",
  kind: "physics",
  title: "Belts and comets that cannot last",
  about: "Belts with their edges the wrong way round, comets that graze the star.",
  check(ctx) {
    const system = systemOf(ctx.inputs);
    const sources = deriveSources(system);
    const out = [];
    for (const b of system.belts)
      for (const [i, w] of deriveBelt(system, b, sources).warnings.entries())
        out.push(
          finding(
            smallBodyNotes,
            `${b.id}:${i}`,
            "warning",
            at("small", b.name || b.id, b.id),
            `${b.name || b.id}: ${w}`,
            "The belt's shape does not follow from its edges and the planets that cross it.",
          ),
        );
    for (const c of system.comets)
      for (const [i, w] of deriveComet(system, c, sources).warnings.entries())
        out.push(
          finding(
            smallBodyNotes,
            `${c.id}:${i}`,
            "warning",
            at("small", c.name || c.id, c.id),
            `${c.name || c.id}: ${w}`,
            "A comet's path is fixed by its distance and shape; this one meets the star or a second star.",
          ),
        );
    return out;
  },
};

/** How far the card may drift from the orbit before it is worth saying (a share of the value). */
const CARD_TOLERANCE = 0.01;

export const cardVsOrbit: AuditRule = {
  id: "system.card-vs-orbit",
  level: "system",
  kind: "calendar",
  title: "The planet card disagrees with the orbit",
  about: "The card's day, year, gravity, tilt and starlight are worked out from the solar system.",
  check(ctx) {
    const { inputs } = ctx;
    const system = systemOf(inputs);
    const derived = deriveCard(system);
    const names: Record<string, string> = {
      radiusEarth: "radius",
      gravityG: "gravity",
      axialTiltDeg: "tilt",
      dayHours: "day length",
      fluxEarth: "starlight",
      eccentricity: "orbit shape",
      yearDays: "year length",
    };
    const off: string[] = [];
    for (const k of DERIVED_CARD_KEYS) {
      if (typeof derived[k] !== "number") continue;
      const card = inputs.planet[k];
      if (typeof card !== "number") continue;
      const want = derived[k] as number;
      const scale = Math.max(Math.abs(want), 1e-9);
      // A tiny absolute gap (eccentricity 0.017 against 0.0170) is no gap at all.
      if (Math.abs(card - want) / scale > CARD_TOLERANCE && Math.abs(card - want) > 0.005)
        off.push(`${names[k] ?? k}: the card says ${round(card)}, the orbit gives ${round(want)}`);
    }
    if (off.length === 0) return [];
    const calendar = off.some((x) => x.startsWith("year length") || x.startsWith("day length"));
    return [
      finding(
        cardVsOrbit,
        "",
        calendar ? "warning" : "note",
        at("card", "The planet card"),
        `The planet card disagrees with the orbit: ${off.join("; ")}.`,
        "The card's day and year should follow from the star and orbit, so the calendar, the seasons and the climate may not match the solar system.",
        {
          fix: {
            id: "sync-card",
            label: "Take the card from the orbit",
            detail:
              "Writes the day, year, gravity, tilt and starlight the solar system gives onto the planet card.",
          },
        },
      ),
    ];
  },
};

const round = (v: number): string =>
  Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100);

export const hostZone: AuditRule = {
  id: "system.host-zone",
  level: "system",
  kind: "climate",
  title: "A living world outside the habitable zone",
  about: "A world with complex life should receive starlight a liquid ocean can live on.",
  check(ctx) {
    const { inputs } = ctx;
    if (inputs.mythMode || inputs.planet.biosphere !== "complex") return [];
    const system = systemOf(inputs);
    const host = system.planets.find((p) => p.id === system.hostId);
    if (!host) return [];
    const f = derivePlanet(system, host);
    if (f.zone === "inside") return [];
    return [
      finding(
        hostZone,
        "",
        "warning",
        at("planets", host.name || host.id, host.id),
        `This world has complex life but lies ${f.zone === "too-hot" ? "too close to its star" : "too far from its star"} for liquid water.`,
        `It gets ${f.fluxMean.toFixed(2)} times Earth's starlight; liquid oceans need roughly 0.53 to 1.1.`,
      ),
    ];
  },
};

export const SYSTEM_RULES: AuditRule[] = [
  planetNotes,
  orbitSpacing,
  moonNotes,
  ringNotes,
  smallBodyNotes,
  cardVsOrbit,
  hostZone,
];
