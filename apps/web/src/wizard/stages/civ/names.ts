/**
 * Names for the things stage 11 makes: settlements, states, cultures, peoples, religions, routes
 * and rulers. Each culture speaks in one flavour of the name generator, and a daughter culture's
 * names carry the sound changes that set it apart from its mother (so a culture tree sounds like a
 * tree of languages). Deterministic from the seed and the entity's own key.
 */
import { makeRng } from "../../core/util.ts";
import { NAME_FLAVOURS, type NameFlavour, isUnfortunate, word } from "../../features/names.ts";
import { type StateType } from "./types.ts";

export const flavourOf = (i: number): NameFlavour =>
  NAME_FLAVOURS[((i % NAME_FLAVOURS.length) + NAME_FLAVOURS.length) % NAME_FLAVOURS.length]!;

/** Sound changes a daughter language can have. */
const SHIFTS: [string, string][] = [
  ["k", "ch"],
  ["th", "s"],
  ["v", "w"],
  ["a", "o"],
  ["r", "l"],
  ["s", "sh"],
  ["d", "t"],
  ["f", "h"],
  ["ei", "ai"],
  ["g", "k"],
  ["m", "n"],
  ["o", "u"],
];

/** One new sound change for a daughter culture, not already in its mother's. */
export function newShift(
  seed: number,
  key: string,
  have: readonly [string, string][],
): [string, string] {
  const rng = makeRng(seed, "shift", key);
  for (let k = 0; k < 12; k++) {
    const s = rng.pick(SHIFTS);
    if (!have.some((h) => h[0] === s[0])) return s;
  }
  return rng.pick(SHIFTS);
}

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** A word of a culture's language: its flavour with its sound changes applied. */
export function cultureWord(
  seed: number,
  key: string,
  flavour: number,
  shifts: readonly [string, string][],
  roll = 0,
): string {
  let out = "";
  for (let attempt = 0; attempt < 8; attempt++) {
    // The first try is the plain word; only a word that came out unfortunate is made again.
    const rng =
      attempt === 0
        ? makeRng(seed, "civword", key, roll)
        : makeRng(seed, "civword", key, roll, attempt);
    out = word(rng, flavourOf(flavour)).toLowerCase();
    for (const [a, b] of shifts) out = out.split(a).join(b);
    out = out.replace(/(.)\1{2,}/g, "$1$1");
    if (!isUnfortunate(out)) break;
  }
  return cap(out);
}

/** A name not in `taken` (lower case); the used name is added to it. */
export function uniqueName(
  taken: Set<string>,
  make: (attempt: number) => string,
  attempts = 14,
): string {
  let name = "";
  for (let a = 0; a < attempts; a++) {
    name = make(a);
    if (!taken.has(name.toLowerCase())) break;
  }
  taken.add(name.toLowerCase());
  return name;
}

export function stateName(base: string, type: StateType, pick: number): string {
  switch (type) {
    case "tribe":
      return ["The {n} Clan", "The {n} Tribe", "The {n} Band"][pick % 3]!.replace("{n}", base);
    case "city-state":
      return ["{n}", "Free City of {n}", "The {n} League"][pick % 3]!.replace("{n}", base);
    case "empire":
      return ["{n} Empire", "The {n} Imperium", "The Empire of {n}"][pick % 3]!.replace(
        "{n}",
        base,
      );
    case "theocracy":
      return ["Holy See of {n}", "The {n} Convocation", "{n} Sanctuary"][pick % 3]!.replace(
        "{n}",
        base,
      );
    default:
      return ["Kingdom of {n}", "{n}", "The {n} Realm"][pick % 3]!.replace("{n}", base);
  }
}

export const leaderTitle = (type: StateType, female: boolean): string => {
  switch (type) {
    case "tribe":
      return "chief";
    case "city-state":
      return "magistrate";
    case "empire":
      return female ? "empress" : "emperor";
    case "theocracy":
      return "high priest";
    default:
      return female ? "queen" : "king";
  }
};

export function routeName(base: string, kind: "road" | "sea-lane" | "portal", good: string | null) {
  if (kind === "sea-lane") return `${base} Sea Road`;
  if (kind === "portal") return `The ${base} Gate`;
  if (good) {
    const g = good.charAt(0).toUpperCase() + good.slice(1);
    return `The ${g} Road`;
  }
  return `${base} Way`;
}
