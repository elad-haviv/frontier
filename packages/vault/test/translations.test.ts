import { describe, expect, it } from "vitest";
import {
  customProperties,
  findLinks,
  isLanguageLink,
  languageName,
  languagesByName,
  planRename,
  rankNames,
  readTranslations,
  setTranslations,
  withTranslatedNames,
} from "../src/index.js";

const TEXT = `---
type: place
translations:
  - in: "[[Common Nirani]]"
    name: Iskerath
    means: where breath stops
  - in: Hebrew
    name: קרחון
capital: "[[Common Nirani]]"
---
Prose with [[Common Nirani]].
`;

describe("names in other languages", () => {
  it("reads each name with its language and meaning, and is no property of the author's own", () => {
    expect(readTranslations(TEXT)).toEqual({
      items: [
        { in: "[[Common Nirani]]", name: "Iskerath", means: "where breath stops" },
        { in: "Hebrew", name: "קרחון" },
      ],
      problems: [],
    });
    expect(customProperties(TEXT)!.map((p) => p.key)).toEqual(["capital"]);
    expect(readTranslations("No properties.").items).toEqual([]);
  });

  it("writes them back changing no other line, and removes the key with the last", () => {
    const { items } = readTranslations(TEXT);
    expect(setTranslations(TEXT, items)).toBe(TEXT);
    expect(setTranslations(TEXT, [items[1]!])).toBe(TEXT.replace(/ {2}- in: "[\s\S]*?stops\n/, ""));
    expect(setTranslations(TEXT, [])).not.toContain("translations");
  });

  it("reads an unquoted link, and keeps keys it does not know", () => {
    const text = "---\ntranslations:\n- in: [[Common Nirani]]\n  name: 12\n  since: old\n---\n";
    const { items } = readTranslations(text);
    expect(items).toEqual([{ in: "[[Common Nirani]]", name: "12", extra: { since: "old" } }]);
    expect(readTranslations(setTranslations(text, items)).items).toEqual(items);
  });

  it("says what cannot be read", () => {
    expect(readTranslations("---\ntranslations: Iskerath\n---\n").problems).toHaveLength(1);
    expect(
      readTranslations("---\ntranslations:\n  - name: A\n  - in: Hebrew\n  - x\n---\n").problems,
    ).toEqual([
      "Item 1 of `translations` has no `in`.",
      "Item 2 of `translations` has no `name`.",
      "Item 3 of `translations` has no `in`.",
    ]);
  });

  it("names a language by its link's words", () => {
    expect(languageName("[[Languages/Common Nirani]]")).toBe("Common Nirani");
    expect(languageName("[[Common Nirani|Nirani]]")).toBe("Nirani");
    expect(languageName("Hebrew")).toBe("Hebrew");
  });

  it("tells a language's link from the entry's other links", () => {
    const { items } = readTranslations(TEXT);
    expect(findLinks(TEXT).map((l) => isLanguageLink(TEXT, l, items))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("finds an entry by such a name and says the language", () => {
    const { items } = readTranslations(TEXT);
    const aliases = withTranslatedNames(["iskerath", "Port"], items);
    expect(aliases).toEqual(["iskerath", "Port", "קרחון"]);
    const note = { path: "A.md", title: "A", aliases, languages: languagesByName(items) };
    expect(rankNames([note], "קרח")).toEqual([
      { path: "A.md", title: "A", alias: "קרחון", language: "Hebrew" },
    ]);
    expect(rankNames([note], "port")[0]).not.toHaveProperty("language");
  });

  it("follows the language's entry when it is renamed", () => {
    const plan = planRename(
      "L/Common Nirani.md",
      "L/Low Nirani.md",
      ["A.md", "L/Common Nirani.md"],
      (p) => (p === "A.md" ? TEXT : ""),
    );
    const after = plan.edits.find((e) => e.path === "A.md")!.text;
    expect(readTranslations(after).items[0]!.in).toBe("[[Low Nirani]]");
  });
});
