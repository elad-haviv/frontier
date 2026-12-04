import { expect, type Page, test } from "./test.ts";
import { api, edit, entry, proj, rightPanel, saved, setUpAi } from "./helpers.ts";

// Stage 38: the AI proposes values for a type's properties from the text. The stand-in model reads
// "Her <property> was <value>." for each property it is asked about; "perhaps" makes it unclear.

const TYPE = "heroine";
const WREN = "Zz Heroines/Wren Hale.md";
const ILSA = "Zz Heroines/Ilsa Varn.md";
const ODO = "Zz Heroines/Odo Fenn.md";

const TEXTS: Record<string, string> = {
  [WREN]:
    `---\ntype: ${TYPE}\nhouse: Varn\n---\n# Wren Hale\n\n` +
    "Her title was Lady of the Marches. Her age was thirty-two. Her rank was Marshal. " +
    "Her mother was Ilsa Thorne. Her father was Bram Stone. Her house was Hale.\n",
  [ILSA]: `---\ntype: ${TYPE}\n---\n# Ilsa Varn\n\nA weaver. Her title was perhaps Mistress of Looms.\n`,
  [ODO]: `---\ntype: ${TYPE}\n---\n# Odo Fenn\n\nHis title was Warden of the Fens. His age was forty.\n`,
};

/** Gives the type its properties, through the same call the types page saves with. */
async function makeType(page: Page) {
  const res = await page.request.get(api("/library-files/types"));
  expect(res.ok(), await res.text()).toBe(true);
  const { file, revision } = (await res.json()) as {
    file: { types: { name: string }[] };
    revision: number;
  };
  const line = {
    name: TYPE,
    props: [
      { key: "title", kind: "text" },
      { key: "age", kind: "number" },
      { key: "rank", kind: "choice", options: ["Captain", "Field Marshal"] },
      { key: "mother", kind: "link", to: TYPE },
      { key: "father", kind: "link", to: TYPE },
      { key: "house", kind: "text" },
    ],
    dates: [],
  };
  const put = await page.request.put(api("/library-files/types"), {
    data: {
      file: { ...file, types: [...file.types.filter((t) => t.name !== TYPE), line] },
      revision,
    },
  });
  expect(put.ok(), await put.text()).toBe(true);
}

/** Makes the three entries and publishes only them, so no other test's drafts are published. */
async function publishHeroines(page: Page) {
  const ids: string[] = [];
  let n = 0;
  for (const [path, text] of Object.entries(TEXTS)) {
    const id = `heroine${n++}`.padEnd(12, "0");
    const res = await page.request.put(api("/drafts"), {
      data: { id, path, kind: "create", text, revision: 0, baseBlob: "" },
    });
    expect(res.ok(), await res.text()).toBe(true);
    ids.push(id);
  }
  const plan = await page.request.post(api("/publish/plan"), {
    data: { draftIds: ids, renameIds: [] },
  });
  expect(plan.ok(), await plan.text()).toBe(true);
  const { planId, merges } = (await plan.json()) as { planId: string; merges: { id: string }[] };
  const done = await page.request.post(api("/publish/confirm"), {
    data: { planId, confirmedMergeIds: merges.map((m) => m.id), message: "Add the heroines" },
  });
  expect(done.ok(), await done.text()).toBe(true);
}

const textOf = async (page: Page, path: string) =>
  (
    (await (await page.request.get(api(`/entries?path=${encodeURIComponent(path)}`))).json()) as {
      text: string;
    }
  ).text;

test("a type's properties proposed from the text: fill, decide inline and in the inbox", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "The AI settings are one per server.");
  await page.goto(proj("/"));
  await makeType(page);
  await publishHeroines(page);
  await setUpAi(page, { extraction: "openrouter:sample/reader" });

  // The type's page: how many entries, how many were never read, and the cost, then the run.
  await page.goto(proj("/settings/types"));
  await page.getByRole("button", { name: new RegExp(`^${TYPE}`) }).click();
  const fill = page.getByRole("region", { name: "Fill from the text" });
  await expect(fill).toContainText("3 entries");
  await expect(fill).toContainText(`to read of 3 ${TYPE}s; 3 not read for title`);
  await expect(fill).toContainText("with sample/reader, on this device’s key");
  await expect(fill).toContainText("Dates and relations come too.");
  await fill.getByRole("button", { name: "Fill from the text" }).click();
  // Wren: title, age, rank, mother, father (never house, which she sets); Ilsa: title; Odo: two.
  await expect(fill.getByRole("status")).toContainText("8 values proposed for 3 entries.");

  // The entry's page: a proposed value in italics, which opens the editor at that field.
  await page.goto(entry(ODO));
  const proposed = page.locator(".field-proposed", { hasText: "Warden of the Fens" });
  await expect(proposed).toContainText("proposed");
  await proposed.getByRole("link", { name: "proposed" }).click();
  await expect(page).toHaveURL(/\/edit\/.*\?props=title$/);
  // The Properties panel opens by itself, at that field.
  const odoPanel = page.getByRole("tabpanel");
  await expect(odoPanel).toBeVisible();
  await expect(odoPanel.locator('.given-prop[data-key="title"] .pv-value')).toBeFocused();

  // The inbox, opened on the type's properties.
  await page.goto(proj(`/inbox?show=properties&type=${TYPE}`));
  await expect(page.getByRole("button", { name: "Properties · 8" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Type")).toHaveValue(TYPE);
  const wren = page.locator(".proposal", { hasText: "Wren Hale" });
  await expect(wren.locator(".pv-tag").first()).toHaveText("Property");
  await expect(wren).not.toContainText("house");
  // "Marshal" is not a choice: the nearest is offered, and an owner can add the word instead.
  const rank = wren.locator('.pv[data-key="rank"]');
  await expect(rank).toContainText("Not a choice. Nearest: Field Marshal.");
  await expect(rank.getByRole("button", { name: "Accept Field Marshal" })).toBeVisible();
  await rank.getByRole("button", { name: "Add “Marshal” to the choices" }).click();
  await expect(page.getByText("Saved on Wren Hale's entry: rank Marshal.")).toBeVisible();
  await expect.poll(() => textOf(page, WREN)).toContain("rank: Marshal");

  // Keys: the first is Ilsa's unclear title; r rejects it.
  const section = (name: string) =>
    page.locator(".proposal").filter({ has: page.getByRole("heading", { name }) });
  const ilsa = section("Ilsa Varn");
  await expect(ilsa.locator(".pv")).toContainText("Not said directly");
  await page.locator("body").press("r");
  await expect(page.getByText("Rejected. It is not proposed again")).toBeVisible();
  await expect(section("Ilsa Varn")).toHaveCount(0);

  // Odo's two clear ones, together, with Undo.
  const odo = section("Odo Fenn");
  await odo.getByRole("button", { name: "Accept the 2 clear ones" }).click();
  await expect.poll(() => textOf(page, ODO)).toContain("title: Warden of the Fens");
  expect(await textOf(page, ODO)).toContain("age: 40");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textOf(page, ODO)).not.toContain("title:");
  await expect(odo.locator(".pv")).toHaveCount(2);

  // The editor's Properties panel: proposals in the empty fields, decided where they are.
  await page.goto(edit(WREN));
  await expect(page.locator(".cm-content")).toBeVisible();
  const panel = await rightPanel(page, "Properties");
  await expect(panel.getByRole("heading", { name: `As a ${TYPE}` })).toBeVisible();
  // A value the author set is never proposed.
  await expect(panel.getByLabel("Value of house")).toHaveValue("Varn");
  await expect(panel.locator('.given-prop[data-key="house"] .pv')).toHaveCount(0);
  const title = panel.locator('.given-prop[data-key="title"]');
  await expect(title.locator(".pv-value")).toContainText("Lady of the Marches");
  await panel.getByRole("button", { name: "Accept the 2 clear ones" }).click();
  await expect(panel.getByLabel("Value of title")).toHaveValue("Lady of the Marches");
  await expect(panel.getByLabel("Value of age")).toHaveValue("32");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(title.locator(".pv-value")).toContainText("Lady of the Marches");

  // One at a time: accept, edit, the closest entry, and a name with no entry yet.
  await title.getByRole("button", { name: "Accept" }).click();
  await expect(panel.getByLabel("Value of title")).toHaveValue("Lady of the Marches");
  const age = panel.locator('.given-prop[data-key="age"]');
  await age.getByRole("button", { name: "Edit" }).click();
  await age.getByLabel("age", { exact: true }).fill("33");
  await age.getByRole("button", { name: "Accept as edited" }).click();
  await expect(panel.getByLabel("Value of age")).toHaveValue("33");
  const mother = panel.locator('.given-prop[data-key="mother"]');
  await expect(mother).toContainText("no entry yet");
  await mother.getByRole("button", { name: "Is this Ilsa Varn?" }).click();
  await expect(mother.locator(".rp-match")).toHaveText("→ entry");
  await mother.getByRole("button", { name: "Accept" }).click();
  await expect(panel.getByRole("combobox", { name: "Value of mother" })).toHaveText("Ilsa Varn");
  const father = panel.locator('.given-prop[data-key="father"]');
  await expect(father).toContainText("no entry yet");
  await father.getByRole("button", { name: "Accept" }).click();
  await saved(page);
  await expect
    .poll(() => textOf(page, WREN))
    .toMatch(/title: Lady of the Marches[\s\S]*age: 33[\s\S]*mother: "\[\[Ilsa Varn\]\]"/);
  expect(await textOf(page, WREN)).toContain('father: "[[Bram Stone]]"');
  expect(await textOf(page, WREN)).toContain("house: Varn");
});
