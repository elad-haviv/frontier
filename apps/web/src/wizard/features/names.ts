/**
 * A small name generator for the places of a world: syllables put together the way one language
 * might, in a few flavours. It is deterministic: the same world seed, feature and roll always
 * give the same name, and a new roll (the Name button pressed again) gives another.
 *
 * Pure, with no storage; the roll lives in `featureMeta[id].nameRoll`.
 */
import { makeRng } from "../core/util.ts";
import { NAME_FLAVOURS, type NameFlavour } from "../core/worldState.ts";

export { NAME_FLAVOURS };
export type { NameFlavour };

interface Sounds {
  /** What a syllable can begin with (weighted by repeating). */
  onset: string[];
  vowel: string[];
  /** What a syllable can end with ("" most of the time). */
  coda: string[];
  /** What the last syllable can end with, which says a lot about the sound of a language. */
  ending: string[];
}

const SETS: Record<NameFlavour, Sounds> = {
  soft: {
    onset: ["l", "m", "n", "r", "v", "s", "th", "el", "f", "c", "h", "y", "al", "i"],
    vowel: ["a", "e", "i", "o", "ae", "ia", "ei", "u"],
    coda: ["", "", "", "n", "r", "l", "s"],
    ending: ["a", "ia", "iel", "ine", "ar", "el", "ion", "wyn", "eth", "is"],
  },
  northern: {
    onset: ["k", "g", "br", "th", "sk", "v", "hr", "t", "d", "bj", "st", "r", "h"],
    vowel: ["a", "o", "u", "i", "ei", "ö", "y"],
    coda: ["", "", "n", "r", "rk", "ld", "g", "st"],
    ending: ["heim", "gard", "vik", "fjord", "dal", "nes", "borg", "sund", "rud", "hald"],
  },
  southern: {
    onset: ["c", "m", "p", "t", "s", "b", "l", "r", "v", "z", "ch", "qu"],
    vowel: ["a", "o", "e", "i", "u", "ia", "io"],
    coda: ["", "", "", "n", "r", "s", "l"],
    ending: ["a", "o", "ano", "ela", "ora", "ita", "ona", "etta", "ia", "ore"],
  },
  eastern: {
    onset: ["sh", "k", "z", "j", "m", "t", "x", "q", "h", "l", "zh", "b", "d"],
    vowel: ["a", "i", "u", "o", "ai", "ou", "e"],
    coda: ["", "", "n", "ng", "m", "k", "ri"],
    ending: ["an", "ai", "ang", "yu", "shan", "ri", "zhou", "dun", "ka", "lan"],
  },
  island: {
    onset: ["k", "m", "n", "l", "h", "p", "t", "w", "v", "r"],
    vowel: ["a", "e", "i", "o", "u", "aa", "ai", "au"],
    coda: ["", "", "", "", "ng"],
    ending: ["a", "u", "i", "ala", "oa", "ani", "ele", "ulu", "aka", "iki"],
  },
};

export const FLAVOUR_LABELS: Record<NameFlavour, string> = {
  soft: "Soft and old",
  northern: "Northern",
  southern: "Southern",
  eastern: "Eastern",
  island: "Island",
};

/** How a kind of place is worded round its name: {n} is the name. The first is the plainest. */
const TEMPLATES: Record<string, readonly string[]> = {
  range: ["{n} Range", "The {n} Mountains", "Mount {n}"],
  peak: ["Mount {n}", "{n} Peak", "{n}"],
  volcano: ["Mount {n}", "{n}", "The {n} Cone"],
  river: ["{n}", "River {n}", "The {n}"],
  "river-mouth": ["{n} Mouth", "{n} Delta", "{n}"],
  "river-source": ["{n} Springs", "{n} Head", "{n}"],
  delta: ["{n} Delta", "{n}"],
  spring: ["{n} Spring", "{n}"],
  lake: ["Lake {n}", "{n} Water", "{n} Lake"],
  waterfall: ["{n} Falls", "The {n} Falls"],
  island: ["{n} Island", "{n}", "Isle of {n}"],
  cape: ["Cape {n}", "{n} Head", "{n} Point"],
  bay: ["{n} Bay", "Bay of {n}", "{n} Gulf"],
  strait: ["{n} Strait", "The {n} Narrows"],
  desert: ["The {n} Waste", "{n} Desert", "The {n} Sands"],
  forest: ["The {n} Wood", "{n} Forest", "The {n} Weald"],
  "ice-cap": ["The {n} Ice", "{n} Icefield"],
  glacier: ["{n} Glacier", "The {n} Ice"],
  canyon: ["{n} Canyon", "The {n} Gorge", "{n} Chasm"],
  badlands: ["The {n} Badlands", "{n} Breaks"],
  floodplain: ["The {n} Plain", "{n} Flats", "The {n} Fens"],
  oasis: ["{n} Oasis", "The {n} Wells"],
  wonder: ["{n}", "The {n}"],
  crater: ["{n} Crater", "{n}"],
  massif: ["Mount {n}", "{n} Massif"],
  plain: ["The {n} Plain", "{n} Plain"],
  "ore-deposit": ["{n} Mines", "The {n} Lode", "{n} Diggings"],
  "coal-field": ["{n} Coalfield", "The {n} Seams"],
  "oil-field": ["{n} Field", "The {n} Wells"],
  "salt-flat": ["The {n} Salt Flats", "{n} Salt Pan"],
  quarry: ["{n} Quarry", "The {n} Cut"],
  "fishing-ground": ["{n} Banks", "The {n} Shoals"],
  // Species: a made-up name and what kind of living thing it is ("Selva grass", "Marn stalker").
  flora: ["{n} {form}", "{n} {form}", "The {n} {form}"],
  grazer: ["{n} {form}", "{n} {form}", "The {n} {form}"],
  predator: ["{n} {form}", "{n} {form}", "The {n} {form}"],
  settlement: ["{n}"],
  landmark: ["{n}"],
  custom: ["{n}"],
};

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/**
 * Sounds that read as a rude or childish word in a language many people speak ("Kaka", "Pipi",
 * "Kus"...): a made-up name that contains one of them is rolled again.
 */
const UNFORTUNATE = [
  "stink",
  "thug",
  "kaka",
  "caka",
  "caca",
  "pipi",
  "poo",
  "shit",
  "fuk",
  "fuck",
  "kuk",
  "zayin",
  "kus",
  "puta",
  "puto",
  "merd",
  "cunt",
  "cock",
  "dick",
  "piss",
  "twat",
  "wank",
  "nigg",
  "gook",
  "kike",
  "spic",
];

/** Whether a made-up word contains a sound from the short list of unfortunate ones. */
export function isUnfortunate(word: string): boolean {
  const w = word.toLowerCase();
  return UNFORTUNATE.some((bad) => w.includes(bad));
}

/** One invented word: two or three syllables ending in the flavour's usual ending. */
export function word(rng: ReturnType<typeof makeRng>, flavour: NameFlavour): string {
  for (let attempt = 0; attempt < 12; attempt++) {
    const w = rawWord(rng, flavour);
    if (!isUnfortunate(w)) return w;
  }
  return rawWord(rng, flavour);
}

function rawWord(rng: ReturnType<typeof makeRng>, flavour: NameFlavour): string {
  const s = SETS[flavour];
  const syllables = rng.next() < 0.45 ? 1 : 2;
  let out = "";
  for (let k = 0; k < syllables; k++) {
    out += rng.pick(s.onset) + rng.pick(s.vowel) + (k < syllables - 1 ? rng.pick(s.coda) : "");
  }
  out += rng.pick(s.ending);
  if (out.length < 3) out += rng.pick(s.ending);
  // Three of the same letter in a row is not a name, nor are three vowels ("Husyiiel"): of a long
  // run the last two stay, so the ending of the word does.
  out = out.replace(/(.)\1{2,}/g, "$1$1");
  out = out.replace(/[aeiouyö]{3,}/g, (run) => run.slice(-2));
  return cap(out);
}

export interface NameRequest {
  seed: number;
  /** The feature's stable id. */
  id: string;
  kind: string;
  flavour: NameFlavour;
  /** 0 for the first name; the Name button counts it up for a new one. */
  roll: number;
  /** Names already in use: a name that is one of these is rolled again. */
  taken?: ReadonlySet<string>;
  /** What a species is ("grass", "stalker"), for the kinds whose names end in one. */
  form?: string;
}

/** The name of a feature for this roll. The same request always gives the same name. */
export function makeName(req: NameRequest): string {
  const templates = TEMPLATES[req.kind] ?? ["{n}"];
  for (let attempt = 0; attempt < 12; attempt++) {
    const rng = makeRng(req.seed, "name", req.id, req.roll, attempt);
    const base = word(rng, req.flavour);
    const name = rng
      .pick(templates)
      .replace("{n}", base)
      .replace("{form}", req.form ?? "")
      .trim();
    if (!req.taken?.has(name.toLowerCase())) return name;
  }
  return word(makeRng(req.seed, "name", req.id, req.roll, "x"), req.flavour);
}
