import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SwitcherResponse, type TypesFile, TypeTableResponse } from "@frontier/schema";
import { typeTable } from "../src/types/table.js";
import { addMember, addPerson, makeTestApp, type TestApp } from "./helpers/app.js";

const SCHEMA = {
  ".frontier/schema.yaml":
    'version: 1\ntypes:\n  person: { folders: ["02 People"] }\n  place: { folders: ["01 Places"] }\nwhat:\n  born: { begins: true }\n  died: { ends: true }\n',
};

describe("a type's table, worked out from texts (stage 36)", () => {
  const person = {
    name: "person",
    props: [
      { key: "house", kind: "link" as const, to: "group" },
      { key: "species", kind: "text" as const, value: "human" },
    ],
    dates: ["born"],
  };
  const resolve = (_from: string, link: string) => (link === "Tide Singers" ? "04/Tide.md" : null);

  it("gives the type's properties, its dates, then keys only some entries write", () => {
    const table = typeTable(
      person,
      ["02 People"],
      [
        {
          path: "02 People/Mira.md",
          text: '---\nHouse: "[[Tide Singers]]"\ntitle: Keeper\ntime:\n  - what: born\n    when: "300"\n---\n# Mira\n',
          typeFrom: "folder",
        },
        {
          path: "02 People/Ruun.md",
          text: '---\ntype: person\nspecies: elf\nhouse: "[[Nowhere]]"\n---\n# Ruun\n',
          typeFrom: "field",
          draft: true,
        },
        { path: "05 Odd/Broken.md", text: "---\nkey: : :\n---\n", typeFrom: "field" },
      ],
      resolve,
    );
    expect(table.columns.map((c) => [c.key, c.from, c.kind, c.entries])).toEqual([
      ["house", "type", "link", 2],
      ["species", "type", "text", 1],
      ["born", "date", "when", 1],
      ["title", "own", "text", 1],
    ]);
    expect(table.columns[1]!.value).toBe("human");
    const [mira, ruun, broken] = table.rows;
    // A key is read whatever its letter case, under the type's own spelling.
    expect(mira!.values).toEqual({ house: "[[Tide Singers]]", title: "Keeper", born: "300" });
    expect(mira!.targets).toEqual({ "Tide Singers": "04/Tide.md" });
    expect(mira).toMatchObject({ title: "Mira", folder: "02 People", typeFrom: "folder" });
    // A link to an entry not yet written has no target.
    expect(ruun!.targets).toBeUndefined();
    expect(ruun!.draft).toBe(true);
    expect(broken).toMatchObject({ unreadable: true, values: {} });
  });

  it("leaves out keys no entry fills, and relations", () => {
    const table = typeTable(
      { name: "place", props: [], dates: [] },
      [],
      [
        {
          path: "a.md",
          text: "---\nruler:\nrelations:\n  - with: x\n---\n",
          typeFrom: "field",
        },
      ],
      () => null,
    );
    expect(table.columns).toEqual([]);
  });
});

describe("GET /api/types/:name/entries", () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeTestApp({ LOGIN_ATTEMPTS: "100" });
    await t.login();
  });
  afterEach(() => t.close());

  const table = async (name: string) => {
    const res = await t.get(`/api/types/${encodeURIComponent(name)}/entries`);
    expect(res.statusCode, res.body).toBe(200);
    return TypeTableResponse.parse(res.json());
  };

  async function withPersonProps() {
    t.repo.pushFromOutside(SCHEMA);
    await t.services.sync();
    const now = (await t.get("/api/library-files/types")).json() as {
      file: TypesFile;
      revision: number;
    };
    const file: TypesFile = {
      ...now.file,
      types: now.file.types.map((ty) =>
        ty.name === "person"
          ? { ...ty, props: [{ key: "house", kind: "text" }, ...ty.props], dates: ["born"] }
          : ty,
      ),
    };
    const res = await t.put("/api/library-files/types", { file, revision: now.revision });
    expect(res.statusCode, res.body).toBe(200);
  }

  it("lists the entries of the type, from their folder or their own word, drafts included", async () => {
    await withPersonProps();
    const made = await t.put("/api/drafts", {
      id: "tablenew0001",
      kind: "create",
      path: "03 Things/Golem.md",
      text: "---\ntype: Person\nhouse: Clay\n---\n# Golem\n",
      revision: 1,
      baseBlob: "",
    });
    expect(made.statusCode, made.body).toBe(200);
    const got = await table("PERSON");
    expect(got.type).toBe("person");
    expect(got.folders).toEqual(["02 People"]);
    expect(got.columns.map((c) => c.key)).toEqual(["house", "chattable", "born"]);
    const golem = got.rows.find((r) => r.path === "03 Things/Golem.md");
    expect(golem).toMatchObject({ typeFrom: "field", draft: true, values: { house: "Clay" } });
    expect(got.rows.find((r) => r.path === "02 People/Mira.md")).toMatchObject({
      typeFrom: "folder",
    });
    // A place is not a person.
    expect(got.rows.some((r) => r.path.startsWith("01 Places/"))).toBe(false);
  });

  it("answers not found for a type that is not on the list", async () => {
    const res = await t.get("/api/types/persons/entries");
    expect(res.statusCode).toBe(404);
    expect(res.json().error.message).toContain("persons");
  });

  it("is open to a reader, who sees only what is saved", async () => {
    t.repo.pushFromOutside(SCHEMA);
    await t.services.sync();
    const first = (await t.server.projects.all())[0]!;
    const base = `/api/p/${first.slug}`;
    const reader = await addPerson(t, "Reed Reader", "reader@example.com");
    await addMember(t, first.id, reader.id, "reader");
    await t.put("/api/drafts", {
      id: "tablenew0002",
      kind: "create",
      path: "02 People/Unsaved.md",
      text: "# Unsaved\n",
      revision: 1,
      baseBlob: "",
    });
    const res = await reader.get(`${base}/types/person/entries`);
    expect(res.statusCode, res.body).toBe(200);
    const rows = TypeTableResponse.parse(res.json()).rows.map((r) => r.path);
    expect(rows).toContain("02 People/Mira.md");
    expect(rows).not.toContain("02 People/Unsaved.md");
    expect((await table("person")).rows.map((r) => r.path)).toContain("02 People/Unsaved.md");
  });

  it("the switcher offers a type whose name matches, with its count", async () => {
    t.repo.pushFromOutside(SCHEMA);
    await t.services.sync();
    const res = SwitcherResponse.parse((await t.get("/api/switcher?q=pers")).json());
    expect(res.types).toEqual([{ name: "person", entries: expect.any(Number) }]);
    expect(res.types![0]!.entries).toBeGreaterThan(0);
    expect(SwitcherResponse.parse((await t.get("/api/switcher?q=Mira")).json()).types).toBe(
      undefined,
    );
  });
});
