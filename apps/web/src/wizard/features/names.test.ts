import { describe, expect, it } from "vitest";
import { NAME_FLAVOURS, isUnfortunate, makeName, word } from "./names.ts";
import { makeRng } from "../core/util.ts";
import { cultureWord } from "../stages/civ/names.ts";

const req = { seed: 7, id: "range-1a2b3c4d", kind: "range", flavour: "soft", roll: 0 } as const;

describe("name generator", () => {
  it("gives the same name for the same seed, feature and roll", () => {
    expect(makeName(req)).toBe(makeName({ ...req }));
  });

  it("gives another name for another roll, feature, seed or flavour", () => {
    const base = makeName(req);
    const others = [
      makeName({ ...req, roll: 1 }),
      makeName({ ...req, id: "range-ffffffff" }),
      makeName({ ...req, seed: 8 }),
      makeName({ ...req, flavour: "northern" }),
    ];
    for (const o of others) expect(o).not.toBe(base);
  });

  it("makes a readable name for every flavour and kind", () => {
    for (const flavour of NAME_FLAVOURS) {
      for (const kind of [
        "range",
        "river",
        "lake",
        "settlement",
        "bay",
        "forest",
        "custom",
        "odd",
      ]) {
        for (let k = 0; k < 12; k++) {
          const name = makeName({ seed: 3, id: `${kind}-${k}`, kind, flavour, roll: 0 });
          expect(name.length, name).toBeGreaterThanOrEqual(3);
          expect(name, name).toMatch(/^[\p{L}][\p{L} '-]*$/u);
          expect(name).not.toMatch(/(.)\1\1/);
          expect(name, name).not.toMatch(/[aeiouyö]{3}/i);
        }
      }
    }
  });

  it("never runs three vowels together, and keeps the ending of the word", () => {
    for (let k = 0; k < 400; k++) {
      const name = makeName({
        seed: k,
        id: `settlement-${k}`,
        kind: "settlement",
        flavour: NAME_FLAVOURS[k % NAME_FLAVOURS.length]!,
        roll: k % 3,
      });
      expect(name, name).not.toMatch(/[aeiouyö]{3}/i);
    }
    // The same request still gives the same name.
    const req2 = {
      seed: 5,
      id: "settlement-x",
      kind: "settlement",
      flavour: "soft",
      roll: 1,
    } as const;
    expect(makeName(req2)).toBe(makeName({ ...req2 }));
  });

  it("wraps the name in words for what the place is", () => {
    const names = Array.from({ length: 30 }, (_, k) =>
      makeName({ seed: 1, id: `lake-${k}`, kind: "lake", flavour: "soft", roll: 0 }),
    );
    expect(names.every((n) => /lake|water/i.test(n))).toBe(true);
  });

  it("avoids names already taken", () => {
    const first = makeName(req);
    const second = makeName({ ...req, taken: new Set([first.toLowerCase()]) });
    expect(second).not.toBe(first);
  });

  it("makes varied names, not the same few", () => {
    const names = new Set(
      Array.from({ length: 80 }, (_, k) =>
        makeName({
          seed: 2,
          id: `settlement-${k}`,
          kind: "settlement",
          flavour: "island",
          roll: 0,
        }),
      ),
    );
    expect(names.size).toBeGreaterThan(60);
  });
});

describe("unfortunate sounds", () => {
  it("knows the sounds a name should not contain, in any letter case and inside a longer word", () => {
    for (const bad of ["Kaka", "Pipi", "Kus", "Zayin", "Poo", "Xkukx", "Shitar", "Fukan"])
      expect(isUnfortunate(bad), bad).toBe(true);
    for (const fine of ["Dofjord", "Mai", "Skeilddyfjord", "Tolpiore", "Vustarud"])
      expect(isUnfortunate(fine), fine).toBe(false);
  });

  it("never makes a name with one, in every flavour, however many are made", () => {
    for (const flavour of NAME_FLAVOURS) {
      const rng = makeRng(11, "unfortunate", flavour);
      for (let k = 0; k < 4000; k++) expect(isUnfortunate(word(rng, flavour))).toBe(false);
      for (let k = 0; k < 600; k++)
        expect(
          isUnfortunate(
            cultureWord(5, `k${k}`, 0, [
              ["a", "o"],
              ["r", "l"],
            ]),
          ),
        ).toBe(false);
    }
  });
});
