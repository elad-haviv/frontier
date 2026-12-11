import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RelationsResponse } from "@frontier/schema";
import { yearOf } from "../src/relations/collect.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

const ALDRIC = "02 People/Aldric Vane.md";
const CORIN = "02 People/Corin Vane.md";
const WREN = "02 People/Wren Vane.md";
const NESSA = "02 People/Nessa Pike.md";
const GARROW = "02 People/Garrow Pike.md";

const NOTES: Record<string, string> = {
  [ALDRIC]:
    '---\ntype: person\ntime:\n  - what: born\n    when: "212"\n  - what: died\n    when: "c. 281 EM"\n' +
    'relations:\n  - what: child\n    who: "[[Corin Vane]]"\n---\n# Aldric Vane\n',
  // Corin says the same as Aldric, the other way round, and adds an adoption Wren does not mention.
  [CORIN]:
    '---\nrelations:\n  - what: father\n    who: "[[Aldric Vane]]"\n  - what: child\n    who: "[[Wren Vane]]"\n    how: adopted\n---\n# Corin Vane\n',
  [WREN]:
    '---\nrelations:\n  - what: parent\n    who: "[[Corin Vane]]"\n  - what: partner\n    who: "[[Garrow Pike]]"\n    when: from 288\n' +
    '  - what: child\n    who: "[[Nessa Pike]]"\n    with: "[[Garrow Pike]]"\n  - what: friend\n    who: "[[Odo]]"\n  - what: rival\n    who: "[[Unwritten One]]"\n---\n# Wren Vane\n',
  [NESSA]: "# Nessa Pike\n",
  [GARROW]: "# Garrow Pike\n",
};

beforeEach(async () => {
  t = await makeTestApp();
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
});

const relations = async () => {
  const res = await t.get("/api/relations");
  expect(res.statusCode, res.body).toBe(200);
  return RelationsResponse.parse(res.json());
};
const textOf = async (path: string) =>
  ((await t.get(`/api/entries?path=${encodeURIComponent(path)}`)).json() as { text: string }).text;

describe("reading relations", () => {
  it("merges a fact written on both entries, whichever word and way round", async () => {
    const r = await relations();
    const parents = r.written.filter((f) => f.kind === "parent");
    const aldric = parents.find((f) => f.a === ALDRIC)!;
    expect(aldric.b).toBe(CORIN);
    expect(aldric.sources.map((s) => s.path).sort()).toEqual([ALDRIC, CORIN]);
    expect(aldric.disagree).toBeNull();
  });

  it("says when the two entries disagree", async () => {
    const r = await relations();
    const wren = r.written.find((f) => f.kind === "parent" && f.b === WREN)!;
    expect(wren.how).toBe("adopted");
    expect(wren.disagree).toBe("Only one of Corin Vane and Wren Vane says it is adopted.");
  });

  it("keeps the other parent, the time, names with no entry and unknown words", async () => {
    const r = await relations();
    const nessa = r.written.find((f) => f.b === NESSA)!;
    expect(nessa).toMatchObject({ kind: "parent", a: WREN, with: GARROW });
    expect(r.written.find((f) => f.kind === "partner")).toMatchObject({ when: "from 288" });
    const rival = r.written.find((f) => f.kind === "rival")!;
    expect([rival.a, rival.b]).toContain("?Unwritten One");
    expect(r.people.find((p) => p.key === "?Unwritten One")).toMatchObject({ path: null });
    expect(r.unknown).toEqual([{ path: WREN, index: 3, word: "friend" }]);
  });

  it("reads years from the dates for the cards", async () => {
    const r = await relations();
    expect(r.people.find((p) => p.key === ALDRIC)).toMatchObject({
      born: 212,
      died: 281,
      dates: "212 – c. 281 EM",
    });
    expect(yearOf("after the flood")).toBeNull();
    expect(yearOf("-50")).toBe(-50);
    expect(yearOf("3rd age")).toBeNull();
  });
});

describe("trees keep their own ties (stage 63)", () => {
  const trees = async () =>
    (await t.get("/api/library-files/trees")).json() as {
      file: {
        trees: {
          id: string;
          ties?: { kind: string; a: string; b: string; id: string }[];
          copied?: number;
        }[];
      };
      revision: number;
      blob: string;
    };

  it("reads a tree from before with the relations it drew, the same each time", async () => {
    t.repo.pushFromOutside({
      ".frontier/trees.json": `{"version":1,"trees":[\n{"id":"vane0001","name":"Vane","kind":"parent","look":"family","start":"${ALDRIC}","dir":"down"}\n]}\n`,
    });
    await t.services.sync();
    const first = await trees();
    const vane = first.file.trees[0]!;
    expect(vane.copied).toBe(4);
    expect(vane.ties!.map((x) => `${x.kind}|${x.a}|${x.b}`).sort()).toEqual(
      [
        `parent|${ALDRIC}|${CORIN}`,
        `parent|${CORIN}|${WREN}`,
        `parent|${WREN}|${NESSA}`,
        `partner|${GARROW}|${WREN}`,
      ].sort(),
    );
    // Read again, the same ties with the same ids, so a device's save merges cleanly.
    expect((await trees()).file).toEqual(first.file);
    // Nothing was written: no unpublished change.
    expect(t.services.drafts.list().length).toBe(0);
  });

  it("names everyone a tree's ties name, with their dates", async () => {
    t.repo.pushFromOutside({
      ".frontier/trees.json": `{"version":1,"trees":[\n{"id":"b0ard001","name":"B","kind":"tie","look":"board","start":"${NESSA}","dir":"down","ties":[{"id":"tie00001","kind":"allied with","a":"${ALDRIC}","b":"?Someone New"}]}\n]}\n`,
    });
    await t.services.sync();
    const r = await relations();
    expect(r.people.find((p) => p.key === ALDRIC)).toMatchObject({ born: 212 });
    expect(r.people.find((p) => p.key === "?Someone New")).toMatchObject({ path: null });
  });

  it("no longer writes relations on entries", async () => {
    const res = await t.post("/api/relations", { path: NESSA, what: "partner", who: "Odo Vane" });
    expect(res.statusCode).toBe(404);
    expect(await textOf(NESSA)).toBe("# Nessa Pike\n");
  });

  it("takes the old lists out of entries, as drafts, when asked", async () => {
    const res = await t.post("/api/relations/clear", { paths: [WREN, CORIN, NESSA] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ cleared: 3, skipped: [] });
    expect(await textOf(WREN)).toBe("# Wren Vane\n");
    expect(await textOf(CORIN)).toBe("# Corin Vane\n");
    expect(await textOf(NESSA)).toBe("# Nessa Pike\n");
    expect(
      t.services.drafts
        .list()
        .map((d) => d.path)
        .sort(),
    ).toEqual([CORIN, WREN].sort());
  });
});
