/**
 * What follows from the space level, as plain sentences and numbers: travel times and message
 * delays between two stars, how a plane's clock runs against home's, the portals of a plane and
 * whether every plane can be reached, when a portal is open, and what a cosmic event means for
 * home. All pure; nothing here blocks anything (the physical checks are sentences, as in the
 * solar-system level).
 */
import { type Clock, type SkyEvent, eventsBetween, dateOf } from "../system/clock.ts";
import type { SystemInputs } from "../system/schema.ts";
import {
  PRIME_PLANE,
  type CosmicEvent,
  type Plane,
  type Portal,
  type SpaceInputs,
} from "./schema.ts";
import type { NeighbourStar } from "./neighbourhood.ts";

const nf = (v: number, d = 1): string => {
  const r = Number(v.toFixed(d));
  return r.toLocaleString("en-US", { maximumFractionDigits: d });
};

/** "3 hours", "12 days", "4.5 years", "2,300 years", "1.2 million years". */
export function durationWords(years: number): string {
  const y = Math.abs(years);
  if (y < 1 / 365.25 / 2) return `${nf(y * 365.25 * 24, 0)} hours`;
  if (y < 1) {
    const d = y * 365.25;
    return `${nf(d, d < 10 ? 1 : 0)} days`;
  }
  if (y < 10) return `${nf(y, 1)} years`;
  if (y < 1e5) return `${nf(y, 0)} years`;
  if (y < 1e9) return `${nf(y / 1e6, 1)} million years`;
  return `${nf(y / 1e9, 1)} billion years`;
}

export const lyWords = (ly: number): string =>
  ly < 10 ? `${nf(ly, 1)} light-years` : `${nf(ly, 0)} light-years`;

export const dist3 = (
  a: Pick<NeighbourStar, "x" | "y" | "z">,
  b: Pick<NeighbourStar, "x" | "y" | "z">,
): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// ---- Travel -------------------------------------------------------------------------------------------------------------------

export interface Travel {
  distLy: number;
  /** Years the trip takes (null: it cannot be made as the world's travel works). */
  years: number | null;
  words: string;
  /** Years a message takes: light speed, whatever the ship does. */
  delayYears: number;
  delayWords: string;
  /** The stars the route passes, when it follows lanes. */
  path: string[];
}

/** The shortest chain of lanes between two stars (fewest jumps), or null. */
export function lanePath(
  space: SpaceInputs,
  from: string,
  to: string,
  kind?: "gate",
): string[] | null {
  if (from === to) return [from];
  const adj = new Map<string, string[]>();
  for (const l of space.routes.lanes) {
    if (kind && l.kind !== kind) continue;
    (adj.get(l.a) ?? adj.set(l.a, []).get(l.a)!).push(l.b);
    (adj.get(l.b) ?? adj.set(l.b, []).get(l.b)!).push(l.a);
  }
  const prev = new Map<string, string>([[from, ""]]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift()!;
    for (const n of adj.get(at) ?? []) {
      if (prev.has(n)) continue;
      prev.set(n, at);
      if (n === to) {
        const path = [to];
        let c = at;
        while (c) {
          path.unshift(c);
          c = prev.get(c) ?? "";
        }
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}

/** "1 lane", "3 lanes". */
export const countOf = (n: number, one: string, many = `${one}s`): string =>
  `${nf(n, 0)} ${n === 1 ? one : many}`;

/**
 * The time between two stars by the way the world travels, in plain sentences: how far, the trip,
 * and what a message takes (a signal at the speed of light, and a message carried by the ship, which
 * can be quicker). `nameOf` names the stars of a path.
 */
export function travelBetween(
  space: SpaceInputs,
  a: Pick<NeighbourStar, "id" | "x" | "y" | "z">,
  b: Pick<NeighbourStar, "id" | "x" | "y" | "z">,
  nameOf: (id: string) => string = (id) => id,
): Travel {
  const r = space.routes;
  const distLy = dist3(a, b);
  const signal = `A radio or light signal takes ${durationWords(distLy)}`;
  /** The message sentence: a signal is limited by light, a message that rides the ship is not. */
  const messages = (shipYears: number | null, carrier: string): string => {
    if (shipYears === null) return `${signal}.`;
    if (shipYears > distLy * 1.0001)
      return `${signal}, faster than any ship (which takes ${durationWords(shipYears)}).`;
    return `${signal}. A message carried by ${carrier} takes ${durationWords(shipYears)}.`;
  };
  const base = { distLy, path: [a.id, b.id], delayYears: distLy };
  const named = (path: string[]): string => path.map(nameOf).join(" \u2192 ");
  switch (r.mode) {
    case "sublight": {
      const years = distLy / r.speedC;
      return {
        ...base,
        years,
        words: `By ship: ${durationWords(years)} at ${nf(r.speedC * 100, r.speedC < 0.1 ? 1 : 0)}% of the speed of light.`,
        delayWords: messages(years, "ship"),
      };
    }
    case "magic": {
      const years = r.ritualDays / 365.25;
      return {
        ...base,
        years,
        words: `By ritual: ${nf(r.ritualDays, 1)} days, whatever the distance.`,
        delayWords: messages(years, "ritual"),
      };
    }
    case "jump": {
      const path = lanePath(space, a.id, b.id);
      if (path && space.routes.lanes.length > 0) {
        const jumps = path.length - 1;
        const years = (jumps * r.jumpDays) / 365.25;
        return {
          ...base,
          path,
          years,
          words: `By ship: ${durationWords(years)}, along ${countOf(jumps, "lane")} (${named(path)}).`,
          delayWords: messages(years, "ship"),
        };
      }
      const jumps = Math.max(1, Math.ceil(distLy / r.jumpLy));
      const years = (jumps * r.jumpDays) / 365.25;
      return {
        ...base,
        years,
        words: `By ship: ${durationWords(years)} (${jumps === 1 ? "one jump" : countOf(jumps, "jump")}; jumps reach up to ${lyWords(r.jumpLy)}). No lane joins these two stars yet.`,
        delayWords: messages(years, "ship"),
      };
    }
    case "gates": {
      const path = lanePath(space, a.id, b.id, "gate");
      if (!path)
        return {
          ...base,
          years: null,
          words: "No chain of gates joins these two stars.",
          delayWords: messages(null, "ship"),
        };
      const hops = path.length - 1;
      const years = (hops * r.jumpDays) / 365.25;
      return {
        ...base,
        path,
        years,
        words: `By ship: ${durationWords(years)}, through ${countOf(hops, "gate")} (${named(path)}).`,
        delayWords: messages(years, "ship"),
      };
    }
  }
}

/** Sentences that say what is odd about a route. Never blocks. */
export function travelWarnings(space: SpaceInputs, t: Travel): string[] {
  const out: string[] = [];
  const r = space.routes;
  if (r.mode === "sublight" && r.speedC > 0.3)
    out.push(
      "A ship this fast is far beyond any engine we can imagine; fine for a story, not for physics.",
    );
  if (r.mode === "sublight" && t.years !== null && t.years > 10000)
    out.push(
      "A trip longer than a civilisation lasts: only ships that sleep or live for ever could make it.",
    );
  if (r.mode === "jump" && r.jumpLy > 50)
    out.push("Jumps this long make the neighbourhood one place; lanes will hardly matter.");
  return out;
}

// ---- Planes ---------------------------------------------------------------------------------------------------------------------

/** How time runs on a plane against home, in words. */
export function timeFlowWords(f: number): string {
  if (Math.abs(f - 1) < 0.005) return "Time runs at the same pace as at home.";
  if (f < 1) {
    const k = 1 / f;
    return `Time runs ${nf(k, k < 10 ? 1 : 0)} times slower: a year there is ${nf(k, k < 10 ? 1 : 0)} years at home.`;
  }
  return `Time runs ${nf(f, f < 10 ? 1 : 0)} times faster: a year there is ${durationWords(1 / f)} at home.`;
}

export const portalsOf = (space: SpaceInputs, planeId: string): Portal[] =>
  space.portals.filter((p) => p.a.plane === planeId || p.b.plane === planeId);

/** The planes that cannot be reached from this universe by any chain of portals. */
export function unreachablePlanes(space: SpaceInputs): Plane[] {
  const seen = new Set<string>([PRIME_PLANE]);
  const queue = [PRIME_PLANE];
  while (queue.length) {
    const at = queue.shift()!;
    for (const p of space.portals) {
      const other = p.a.plane === at ? p.b.plane : p.twoWay && p.b.plane === at ? p.a.plane : null;
      if (other && !seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return space.planes.filter((p) => !seen.has(p.id));
}

/** How a portal is open, in words. */
export function portalOpenWords(p: Portal): string {
  const days = (d: number) =>
    d >= 365 ? durationWords(d / 365.25) : `${nf(d, d < 10 ? 1 : 0)} day${d === 1 ? "" : "s"}`;
  const window =
    p.fromYear !== null || p.untilYear !== null
      ? ` ${p.fromYear !== null ? `From year ${nf(p.fromYear, 0)}` : "From the start"}${p.untilYear !== null ? ` to year ${nf(p.untilYear, 0)}` : " for ever"}.`
      : "";
  if (p.kind === "permanent") return `Always open.${window}`;
  if (p.kind === "once")
    return `Opens once${p.fromYear !== null ? `, in year ${nf(p.fromYear, 0)}` : ""}, for ${days(p.openDays)}.${p.untilYear !== null ? ` Gone after year ${nf(p.untilYear, 0)}.` : ""}`;
  const when =
    p.trigger === "eclipse"
      ? "at every eclipse of the sun"
      : p.trigger === "full-moon"
        ? "at every full moon"
        : `every ${nf(p.everyYears, p.everyYears < 10 ? 1 : 0)} years`;
  return `Opens ${when}, for ${days(p.openDays)} each time.${window}`;
}

/**
 * The next times a portal is open, by the world's celestial clock: its eclipses and full moons
 * (counted from the clock's year 1) or its years. Empty when the clock has nothing to say.
 */
export function portalOpenings(
  p: Portal,
  clock: Clock | null,
  system: SystemInputs,
  count = 4,
  fromYear = 1,
): string[] {
  if (p.kind !== "cyclic") return [];
  if (p.trigger === "year") {
    return Array.from({ length: count }, (_, i) => `Year ${nf(fromYear + i * p.everyYears, 0)}`);
  }
  if (!clock) return [];
  const kinds = new Set<SkyEvent["kind"]>(
    p.trigger === "eclipse" ? ["solar-eclipse"] : ["all-full"],
  );
  const from = (fromYear - 1) * clock.yearHours;
  const to = from + clock.yearHours * 25;
  const events = eventsBetween(clock, system, from, to, kinds).slice(0, count);
  return events.map((e) => {
    const d = dateOf(clock, e.hours);
    return `Year ${d.year}, day ${d.day}`;
  });
}

/** Sentences for a plane that need the author's eye. */
export function planeWarnings(space: SpaceInputs, plane: Plane): string[] {
  const out: string[] = [];
  if (plane.id !== PRIME_PLANE && portalsOf(space, plane.id).length === 0)
    out.push("No portal leads here, so no one can reach it, unless by magic of their own.");
  if (plane.timeFlow < 0.01 || plane.timeFlow > 100)
    out.push(
      "Time runs very differently here: a short stay would cost or gain many lifetimes at home.",
    );
  if (plane.physics === "own" && space.universe.forces.length === 0)
    out.push(
      "Its own laws are only a note until the universe has a force, such as magic, to set differently.",
    );
  return out;
}

// ---- Cosmic events --------------------------------------------------------------------------------------------------------

export interface EventFacts {
  distLy: number;
  /** Years ago the light reaches home: negative when it has not yet. */
  seenYearsAgo: number;
  sentences: string[];
}

/** How far an event was and when its light reaches home, and what it means for the home world. */
export function eventFacts(e: CosmicEvent, stars: readonly NeighbourStar[]): EventFacts {
  const star = e.starId ? stars.find((s) => s.id === e.starId) : undefined;
  const distLy = star ? star.distLy : e.ly;
  const seenYearsAgo = e.yearsAgo - distLy;
  const sentences: string[] = [];
  const when =
    e.yearsAgo >= 0 ? `${durationWords(e.yearsAgo)} ago` : `${durationWords(-e.yearsAgo)} from now`;
  sentences.push(`It happens ${lyWords(distLy)} from home, ${when}.`);
  if (seenYearsAgo > 0)
    sentences.push(
      `Its light reached home ${durationWords(seenYearsAgo)} ago: it was seen in the sky.`,
    );
  else if (seenYearsAgo === 0) sentences.push("Its light reaches home this very year.");
  else
    sentences.push(
      `Its light has not reached home yet: it will be seen ${durationWords(-seenYearsAgo)} from now.`,
    );
  if (e.kind === "supernova") {
    if (distLy < 25)
      sentences.push(
        "Closer than 25 light-years a supernova can strip the ozone from the air and end most life.",
      );
    else if (distLy < 100)
      sentences.push(
        "At this distance a supernova is a brilliant new star for months and a small risk to the air; cosmic rays rise for a while.",
      );
    else
      sentences.push(
        "Too far to do harm; a new star in the sky for a while, bright as the moon if it is near the 100 light-years.",
      );
  } else if (e.kind === "burst") {
    sentences.push(
      distLy < 6000
        ? "A burst inside a few thousand light-years can harm the ozone layer if it points at home."
        : "Too far to harm anything.",
    );
  } else if (e.kind === "collision") {
    sentences.push(
      "Slow: a collision of galaxies takes hundreds of millions of years, and stars hardly ever hit each other.",
    );
  } else if (e.kind === "cloud") {
    sentences.push(
      "A dense cloud can dim the sun a little and cool the world for a few thousand years.",
    );
  }
  return { distLy, seenYearsAgo, sentences };
}

// ---- Stars ------------------------------------------------------------------------------------------------------------------------

/** A plain sentence about a neighbour star for its card. */
export function starSentence(s: NeighbourStar): string {
  const life =
    s.lifeStage === "young"
      ? "young"
      : s.lifeStage === "late"
        ? "old, nearing its end"
        : "in its prime";
  const cand = s.candidate
    ? "A calm star with time enough: a place where life could grow."
    : s.massSolar < 0.45
      ? "A small, dim star with fierce flares: a hard place for life."
      : s.massSolar > 1.5
        ? "A bright star that burns out too fast for life to grow."
        : "Too young or too near its end for life to be likely.";
  return `${s.typeName} (${s.spectral}), ${life}, ${nf(s.ageGyr, 1)} billion years old. ${cand}`;
}

// ---- Special objects ---------------------------------------------------------------------------------------------------------

/** How far a special object is from home (light-years) and what that means, in plain sentences. */
export function objectFacts(
  o: Pick<import("./schema.ts").SpaceObject, "kind" | "x" | "y" | "size" | "force">,
  home: { x: number; y: number },
  forceNames: ReadonlyMap<string, string>,
): { distLy: number; sentences: string[] } {
  const d = Math.hypot(o.x - home.x, o.y - home.y);
  const out: string[] = [`${lyWords(d)} from home.`];
  const inside = d < o.size / 2;
  switch (o.kind) {
    case "nebula":
      out.push(
        inside
          ? "Home lies inside it: the sky glows at night."
          : d < 3000
            ? "Near enough to be a glowing cloud in the night sky."
            : "Too far to see without a telescope.",
      );
      break;
    case "dust":
      out.push(
        inside
          ? "Home lies inside it: the stars behind are dimmed."
          : d < o.size * 3
            ? "It hides part of the galaxy's band from home."
            : "Too far to hide anything from home.",
      );
      break;
    case "remnant":
      out.push(
        d < 150
          ? "Close enough that its explosion could have harmed the air and the life of home when it blew up."
          : d < 1000
            ? "A faint ring in the sky, far from harm."
            : "Too far to be seen or to matter.",
      );
      break;
    case "pulsar":
      out.push(
        "A beam of radio waves and light sweeps past with every turn; no one sees it without instruments.",
      );
      break;
    case "black-hole":
      out.push(
        o.size < 1
          ? "At the centre, millions of times the mass of the Sun. No danger at home."
          : "Far too distant to pull on home.",
      );
      break;
    case "open-cluster":
      out.push(
        d < 2000
          ? "Close enough for its young blue stars to shine in the sky."
          : "Too far to make a show.",
      );
      break;
    case "globular":
      out.push(
        "A ball of the oldest stars in the galaxy; faint to the eye, a smudge in a telescope.",
      );
      break;
    case "fantasy":
      out.push(
        o.force && forceNames.get(o.force)
          ? `A source of ${forceNames.get(o.force)}.`
          : "Not yet the source of any force: choose one to make it matter.",
      );
      break;
  }
  return { distLy: d, sentences: out };
}
