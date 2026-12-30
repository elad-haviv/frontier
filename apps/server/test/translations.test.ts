import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EntryResponse,
  GraphResponse,
  LanguagesResponse,
  NamesInResponse,
  SwitcherResponse,
} from "@frontier/schema";
import { bodyForAi } from "../src/ai/openOnPurpose.js";
import { lookUp } from "../src/ai/lore.js";
import { VaultIndex } from "../src/index/build.js";
import { SearchIndex } from "../src/index/search.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

const NIRANI = "Languages/Common Nirani.md";
const CITY = "Places/Frostglent.md";
const CITY_TEXT = `---
aliases: [Silent City]
translations:
  - in: "[[Common Nirani]]"
    name: Iskerath
    means: where breath stops
  - in: Hebrew
    name: קרחון הדממה
---
A city in the south.
`;

describe("names in other languages in the saved library", () => {
  const root = mkdtempSync(join(tmpdir(), "frontier-names-"));
  const index = new VaultIndex(root);
  const search = new SearchIndex(index);
  beforeAll(() => {
    const files = {
      [NIRANI]: "Spoken on Ezob. See [[Frostglent]].\n",
      [CITY]: CITY_TEXT,
      "Places/Road.md": "Goes to [[Common Nirani]] country.\n",
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    index.build("one");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("counts them among the entry's names, and finds the entry by them", () => {
    expect(index.note(CITY)!.aliases).toEqual(["Silent City", "Iskerath", "קרחון הדממה"]);
    expect(search.search("Iskerath").map((h) => h.path)).toEqual([CITY]);
  });

  it("does not count a language as a link of the entry's prose", () => {
    expect(index.backlinks(NIRANI).map((b) => b.path)).toEqual(["Places/Road.md"]);
  });

  it("gives them to the AI with the entry, and not the language's own entry", () => {
    const given = lookUp(index, search, "Who lives in Iskerath?");
    expect(given.map((g) => g.path)).toEqual([CITY]);
    expect(given[0]!.open).toContain("Iskerath in Common Nirani (where breath stops)");
    expect(bodyForAi(CITY_TEXT)).toContain("קרחון הדממה in Hebrew");
    expect(bodyForAi("Plain.\n")).toBe("Plain.");
  });
});

describe("names in other languages over the API", () => {
  let t: TestApp;
  const HARBOR = "01 Places/Harbor/Harbor.md";
  const MIRA = "02 People/Mira.md";
  const translations = (rows: string) => `---\ntranslations:\n${rows}---\n# Harbor\n`;
  beforeAll(async () => {
    t = await makeTestApp();
    await t.login();
    const res = await t.put("/api/drafts", {
      id: "translate001",
      path: HARBOR,
      kind: "edit",
      text: translations(
        `  - in: "[[Mira]]"\n    name: Zeth\n    means: grey\n  - in: "[[Mira]]"\n    name: Aru\n  - in: Hebrew\n    name: נמל\n`,
      ),
      revision: 0,
    });
    expect(res.statusCode, res.body).toBe(200);
  });
  afterAll(() => t.close());

  it("lists a language's names, the person's own unsaved changes included", async () => {
    const read = async (path: string) =>
      NamesInResponse.parse(
        (await t.get(`/api/entries/names-in?path=${encodeURIComponent(path)}`)).json(),
      ).names;
    expect(await read(MIRA)).toEqual([
      { path: HARBOR, title: "Harbor", name: "Aru" },
      { path: HARBOR, title: "Harbor", name: "Zeth", means: "grey" },
    ]);
    expect(await read(HARBOR)).toEqual([]);
  });

  it("lists the languages in use, the most used first", async () => {
    const { languages, entries } = LanguagesResponse.parse((await t.get("/api/languages")).json());
    expect(languages).toEqual(["[[Mira]]", "Hebrew"]);
    expect(entries).toEqual([]);
  });

  it("gives the entries of the type language, by their own type or their folder's", async () => {
    const create = async (id: string, path: string, text: string) => {
      const res = await t.put("/api/drafts", { id, path, kind: "create", text, revision: 0 });
      expect(res.statusCode, res.body).toBe(200);
    };
    await create("translate003", "03 Things/Zethi.md", "---\ntype: language\n---\n");
    await create("translate004", "05 Society & Culture/Languages/Aruan.md", "Spoken.\n");
    const { entries } = LanguagesResponse.parse((await t.get("/api/languages")).json());
    expect(entries.map((e) => e.title)).toEqual(["Aruan", "Zethi"]);
  });

  it("gives the names to the graph's find field and the device's copy", async () => {
    const g = GraphResponse.parse((await t.get("/api/graph")).json());
    expect(g.nodes.find((n) => n.path === HARBOR)!.aliases).toEqual(["Zeth", "Aru", "נמל"]);
    expect(SwitcherResponse.safeParse((await t.get("/api/switcher?q=har")).json()).success).toBe(
      true,
    );
  });

  it("tells the author what cannot be read", async () => {
    const res = await t.put("/api/drafts", {
      id: "translate002",
      path: MIRA,
      kind: "edit",
      text: translations("  - in: Hebrew\n"),
      revision: 0,
    });
    expect(res.statusCode, res.body).toBe(200);
    const entry = EntryResponse.parse(
      (await t.get(`/api/entries?path=${encodeURIComponent(MIRA)}`)).json(),
    );
    expect(entry.fields.problems).toEqual(["Item 1 of `translations` has no `name`."]);
  });
});
