import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChronicleFile, MapFile, Spark, SparkResponse } from "@frontier/schema";
import {
  calmCase,
  emptyParts,
  firstLineOf,
  lastSpan,
  patternQuestions,
  sortOf,
  whereIn,
} from "../src/keepGoing/spark.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

// Stage 75: the spark at the top of Home.

describe("the pieces a spark is made of", () => {
  it("knows the broad sort of a type, and asks a question that fits the two", () => {
    expect(sortOf("Person")).toBe("person");
    expect(sortOf("factions")).toBe("group");
    expect(sortOf("Archdemon")).toBe("other");
    expect(sortOf(null)).toBe("other");
    const qs = patternQuestions(
      { title: "Mirefen", sort: "place" },
      { title: "Tamsin", sort: "person" },
    );
    // The person comes first in a person and place question, whichever was drawn first.
    expect(qs[0]).toBe("Has Tamsin ever been to Mirefen? What happened there?");
    const any = patternQuestions({ title: "A", sort: "other" }, { title: "B", sort: "other" });
    expect(any.every((q) => q.includes("A") && q.includes("B"))).toBe(true);
  });

  it("writes capital map labels as names, and leaves others alone", () => {
    expect(calmCase("THE GREYSPINE")).toBe("The Greyspine");
    expect(calmCase("PORT-LUNE")).toBe("Port-Lune");
    expect(calmCase("Port Lune")).toBe("Port Lune");
  });

  it("reads an entry's first line of words, without its marks", () => {
    expect(
      firstLineOf(
        "---\ntype: place\n---\n# Port\n\n![[a.png]]\nThe [[Lune|river]] runs **fast**.\n",
      ),
    ).toBe("The river runs fast.");
    expect(firstLineOf("# Only a heading\n")).toBe("");
  });

  it("says where a part of the map is", () => {
    expect(whereIn(0, 0, 5, 4)).toBe("the north-west");
    expect(whereIn(2, 2, 5, 4)).toBe("the middle");
    expect(whereIn(4, 2, 5, 4)).toBe("the east");
  });

  const map = (features: unknown[]): MapFile =>
    ({
      version: 1,
      id: "mapmap01",
      title: "Test",
      space: { kind: "flat", width: 500, height: 400, scale: null, unit: "km" },
      images: [],
      layers: [],
      features,
    }) as unknown as MapFile;
  const marker = (label: string, at: [number, number]) => ({
    id: `mk${label}`,
    kind: "marker",
    layer: "l",
    at,
    entry: null,
    label,
    child: null,
    icon: null,
  });

  it("finds an empty part with named places around it, but not one out at the edge", () => {
    // A ring of places around the middle cell (2, 1) and (2, 2) of a 5 by 4 grid of 100-unit cells.
    const parts = emptyParts(
      map([
        marker("WEST", [150, 150]),
        marker("East", [350, 150]),
        marker("North", [250, 50]),
        marker("South", [250, 350]),
        marker("Southwest", [150, 250]),
        marker("Southeast", [350, 250]),
      ]),
      (f) => ("label" in f && typeof f.label === "string" ? f.label : null),
    );
    const middle = parts.find((p) => p.col === 2 && p.row === 1);
    expect(middle).toBeDefined();
    expect(middle!.box).toEqual([200, 100, 300, 200]);
    expect(middle!.near).toHaveLength(2);
    // A corner cell has nothing on two of its sides, so it is not between places.
    expect(parts.find((p) => p.col === 0 && p.row === 0)).toBeUndefined();
  });

  it("counts a part a zone covers as not empty, and a map with few names has none", () => {
    const zone = {
      id: "zn1",
      kind: "zone",
      layer: "l",
      points: [
        [205, 105],
        [295, 105],
        [295, 195],
      ],
      entry: null,
      label: null,
      child: null,
    };
    const ring = [
      marker("W", [150, 150]),
      marker("E", [350, 150]),
      marker("N", [250, 50]),
      marker("S", [250, 350]),
    ];
    const parts = emptyParts(map([...ring, zone]), (f) =>
      "label" in f && typeof f.label === "string" ? f.label : null,
    );
    expect(parts.find((p) => p.col === 2 && p.row === 1)).toBeUndefined();
    expect(emptyParts(map(ring.slice(0, 2)), () => "x")).toEqual([]);
  });

  const span = (id: string, start: number, end: number | "open" | null, point = false) => ({
    id,
    lane: "ln",
    name: id,
    point,
    start: { words: String(start), low: start, high: start },
    end: end === null || end === "open" ? end : { words: String(end), low: end, high: end },
    length: null,
    entry: null,
    note: "",
  });
  const chronicle = (spans: unknown[]) => ({ spans }) as unknown as ChronicleFile;

  it("finds a chronicle's loose end, leaving out what still goes on", () => {
    expect(
      lastSpan(chronicle([span("war", 10, 20), span("winter", 15, 30), span("queen", 12, "open")]))
        ?.id,
    ).toBe("winter");
    // An event that starts later means the last end is not loose.
    expect(lastSpan(chronicle([span("war", 10, 20), span("born", 25, null, true)]))?.id).toBe(
      "born",
    );
    expect(lastSpan(chronicle([span("war", 10, 20), span("guild", 30, "open")]))).toBeNull();
  });
});

describe("POST /api/keep-going/spark", () => {
  let t: TestApp;
  afterEach(() => t.close());
  beforeEach(async () => {
    t = await makeTestApp();
    await t.login();
  });

  const spark = async (body: object = {}) => {
    const res = await t.post("/api/keep-going/spark", body);
    expect(res.statusCode).toBe(200);
    return res.json() as SparkResponse;
  };

  it("pairs two entries with no link, never two that link, and says nothing with the spark off", async () => {
    t.repo.pushFromOutside({
      "02 People/Tamsin.md": "---\ntype: person\n---\n# Tamsin\n\nA smuggler of [[Mirefen]].\n",
      "01 Places/Mirefen.md": "---\ntype: place\n---\n# Mirefen\n\nA marsh.\n",
      "01 Places/Highcairn.md": "---\ntype: place\n---\n# Highcairn\n\nA keep.\n",
      "03 Factions/Guild.md": "---\ntype: faction\n---\n# Guild\n\nMapmakers.\n",
      "05 Things/Compass.md": "---\ntype: thing\n---\n# Compass\n\nIt points to salt.\n",
    });
    await t.services.sync();
    // Only What if, so every answer is one.
    await t.put("/api/settings/keep-going", {
      spark: { kinds: { corner: false, voice: false, loose: false, onThisDay: false } },
    });
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const s = (await spark({ not: [...seen] })).spark as Extract<Spark, { kind: "whatIf" }>;
      if (s.kind !== "whatIf") break;
      seen.add(s.id);
      const pair = [s.a.title, s.b.title].sort().join("+");
      expect(pair).not.toBe("Mirefen+Tamsin");
      expect(s.question).toContain(s.a.title);
      expect(s.question).toContain(s.b.title);
      expect([s.a.path, s.b.path]).toContain(s.write);
    }
    expect(seen.size).toBeGreaterThan(3);
    await t.put("/api/settings/keep-going", { spark: { on: false } });
    expect((await spark()).spark).toBeNull();
    const settings = (await t.get("/api/settings")).json() as {
      keepGoing: { spark: { on: boolean; kinds: { whatIf: boolean; corner: boolean } } };
    };
    expect(settings.keepGoing.spark.on).toBe(false);
    expect(settings.keepGoing.spark.kinds).toMatchObject({ whatIf: true, corner: false });
  });

  it("offers a name that is linked and has no page", async () => {
    t.repo.pushFromOutside({
      "01 Places/A.md": "# A\n\nNear [[Lower Town]].\n",
      "01 Places/B.md": "# B\n\nAlso [[Lower Town]].\n",
      "01 Places/C.md": "# C\n\nC.\n",
      "01 Places/D.md": "# D\n\nD.\n",
      "01 Places/E.md": "# E\n\nE.\n",
    });
    await t.services.sync();
    await t.put("/api/settings/keep-going", {
      spark: { kinds: { whatIf: false, corner: false, voice: false, onThisDay: false } },
    });
    // The test world has other names with no page; the pick is random, so skip to this one.
    const skipped: string[] = [];
    let s = (await spark()).spark;
    while (s?.kind === "name" && s.name !== "Lower Town" && skipped.length < 20) {
      skipped.push(s.id);
      s = (await spark({ not: skipped })).spark;
    }
    expect(s?.kind).toBe("name");
    if (s?.kind !== "name") return;
    expect(s.name).toBe("Lower Town");
    expect(s.mentions).toBe(2);
    expect(s.question).toBe(
      "Lower Town is mentioned in 2 entries, but it has no page of its own yet.",
    );
    // Left out once skipped: the next has nothing of this kind, so it is another kind or a starter.
    const next = (await spark({ not: [...skipped, s.id] })).spark;
    expect(next?.id).not.toBe(s.id);
  });
});
