/** Space rules: planes, portals, home's place in the galaxy, the age of things, events near home. */
import {
  type CosmicEvent,
  type Plane,
  PRIME_PLANE,
  contextOf,
  durationWords,
  eventFacts,
  galaxyFacts,
  neighbourhoodOf,
  planeWarnings,
  spaceOf,
  unreachablePlanes,
  universeAgeGyr,
} from "../../space/index.ts";
import { deriveSources } from "../../system/derive.ts";
import { systemOf } from "../../system/link.ts";
import { finding } from "../helpers.ts";
import type { AuditRule } from "../types.ts";

const planeName = (p: Plane): string => p.name || p.id;
const eventName = (e: CosmicEvent): string => e.name || e.id;

export const unreachablePlane: AuditRule = {
  id: "space.unreachable-plane",
  level: "space",
  kind: "reach",
  title: "A plane no portal reaches",
  about: "Every plane besides this universe should be reachable through some chain of portals.",
  looksAt: (ctx) => spaceOf(ctx.inputs).planes.length > 1,
  check(ctx) {
    return unreachablePlanes(spaceOf(ctx.inputs)).map((p) =>
      finding(
        unreachablePlane,
        p.id,
        "note",
        { level: "space", label: `Space › Planes › ${planeName(p)}`, stage: "planes", ref: p.id },
        `${planeName(p)} cannot be reached from this universe.`,
        "No chain of portals leads from this universe to it, so no one can arrive unless by magic of their own.",
      ),
    );
  },
};

export const planeNotes: AuditRule = {
  id: "space.plane-notes",
  level: "space",
  kind: "physics",
  title: "Odd time or laws on a plane",
  about:
    "Planes where time runs very differently, or that claim laws of their own with no force to set.",
  looksAt: (ctx) => spaceOf(ctx.inputs).planes.length > 0,
  check(ctx) {
    const space = spaceOf(ctx.inputs);
    const out = [];
    for (const p of space.planes) {
      for (const [i, w] of planeWarnings(space, p).entries()) {
        if (w.startsWith("No portal")) continue;
        out.push(
          finding(
            planeNotes,
            `${p.id}:${i}`,
            "note",
            { level: "space", label: planeName(p), stage: "planes", ref: p.id },
            `${planeName(p)}: ${w}`,
            "The plane's settings make a story promise the universe's own laws do not give for free.",
          ),
        );
      }
    }
    return out;
  },
};

export const portalDangling: AuditRule = {
  id: "space.portal-dangling",
  level: "space",
  kind: "reach",
  title: "A portal to a plane that is gone",
  about: "A portal's ends must be planes that exist.",
  looksAt: (ctx) => spaceOf(ctx.inputs).portals.length > 0,
  check(ctx) {
    const space = spaceOf(ctx.inputs);
    const ids = new Set(space.planes.map((p) => p.id));
    ids.add(PRIME_PLANE);
    return space.portals
      .filter((q) => !ids.has(q.a.plane) || !ids.has(q.b.plane))
      .map((q) =>
        finding(
          portalDangling,
          q.id,
          "problem",
          { level: "space", label: q.name || q.id, stage: "planes", ref: q.id },
          `The portal ${q.name || q.id} leads to a plane that no longer exists.`,
          "One end of the portal names a plane that is not in the list of planes, so it leads nowhere.",
          {
            fix: {
              id: "remove-portal",
              label: "Remove the portal",
              detail: "Takes this portal out of the list.",
            },
            data: { portal: q.id },
          },
        ),
      );
  },
};

export const homeBand: AuditRule = {
  id: "space.home-band",
  level: "space",
  kind: "physics",
  title: "Home outside the calm part of the galaxy",
  about:
    "A world with complex life should lie in the part of the galaxy calm enough for life: enough heavy elements and little radiation.",
  looksAt: (ctx) => !ctx.inputs.mythMode && ctx.inputs.planet.biosphere === "complex",
  check(ctx) {
    const { inputs } = ctx;
    if (inputs.mythMode || inputs.planet.biosphere !== "complex") return [];
    const space = spaceOf(inputs);
    const f = galaxyFacts(space.galaxy, inputs.seed);
    if (f.homeInBand) return [];
    return [
      finding(
        homeBand,
        "",
        "warning",
        { level: "space", label: "Home in the galaxy", stage: "galaxy" },
        "Home lies outside the part of the galaxy calm enough for life, yet the world has complex life.",
        `Home is ${Math.round(f.homeRadiusLy).toLocaleString("en-US")} light-years from the centre; the calm part, where complex life is likely, runs ${Math.round(f.habitable.inner).toLocaleString("en-US")} to ${Math.round(f.habitable.outer).toLocaleString("en-US")}.`,
      ),
    ];
  },
};

export const starOlderThanUniverse: AuditRule = {
  id: "space.star-age",
  level: "space",
  kind: "calendar",
  title: "A star older than the universe",
  about: "The home star cannot be older than the universe it is in.",
  check(ctx) {
    const space = spaceOf(ctx.inputs);
    const star = deriveSources(systemOf(ctx.inputs)).primary.ageGyr;
    const universe = universeAgeGyr(space);
    if (star <= universe + 0.05) return [];
    return [
      finding(
        starOlderThanUniverse,
        "",
        "problem",
        { level: "space", label: "The universe and its laws", stage: "universe" },
        "The home star is older than the universe.",
        `The star is ${star.toFixed(1)} billion years old and the universe only ${universe.toFixed(1)}.`,
      ),
    ];
  },
};

export const nearSupernova: AuditRule = {
  id: "space.near-supernova",
  level: "space",
  kind: "physics",
  title: "A supernova too close to home",
  about:
    "A supernova within 25 light-years in the past would have stripped the air of a world with complex life.",
  check(ctx) {
    const { inputs } = ctx;
    if (inputs.mythMode || inputs.planet.biosphere !== "complex") return [];
    const space = spaceOf(inputs);
    if (space.events.length === 0) return [];
    const stars = neighbourhoodOf(space, contextOf(inputs));
    const out = [];
    for (const e of space.events) {
      if (e.kind !== "supernova" || e.yearsAgo <= 0) continue;
      const f = eventFacts(e, stars);
      if (f.distLy >= 25) continue;
      out.push(
        finding(
          nearSupernova,
          e.id,
          "warning",
          { level: "space", label: eventName(e), stage: "time", ref: e.id },
          `${eventName(e)}, a supernova ${Math.round(f.distLy)} light-years away, would have harmed life at home.`,
          `It happened ${durationWords(e.yearsAgo)} ago, closer than the 25 light-years inside which the ozone is stripped from the air.`,
        ),
      );
    }
    return out;
  },
};

export const SPACE_RULES: AuditRule[] = [
  unreachablePlane,
  planeNotes,
  portalDangling,
  homeBand,
  starOlderThanUniverse,
  nearSupernova,
];
