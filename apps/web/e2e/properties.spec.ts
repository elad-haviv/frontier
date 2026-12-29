import { expect, type Page, test } from "./test.ts";
import { api, discardDraft, edit, entry, rightPanel, saved } from "./helpers.ts";

/** The text the server holds for an entry: its draft once one is saved. */
async function serverText(page: Page, path: string): Promise<string> {
  const res = await page.request.get(api(`/entries?path=${encodeURIComponent(path)}`));
  return ((await res.json()) as { text: string }).text;
}

test("adds, changes, renames and removes properties of the author's own", async ({
  page,
}, info) => {
  // A new entry for each kind of device, so the two runs do not meet.
  const name = `Wellhouse ${info.project.name}`;
  const path = `03 Things/${name}.md`;
  await page.goto(`${edit(path)}?new=1`);
  await expect(page.locator(".cm-content")).toBeVisible();
  const panel = await rightPanel(page, "Properties");
  // The fields with places of their own come first; the author's own are a group below.
  await expect(panel.getByRole("heading", { name: "More properties" })).toBeVisible();
  await expect(panel.getByText("None yet.")).toBeVisible();

  const add = async (prop: string, kind: string) => {
    await panel.getByRole("button", { name: "Add a property" }).click();
    await panel.getByLabel("Name", { exact: true }).fill(prop);
    await panel.getByLabel("Kind").selectOption({ label: kind });
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(panel.getByLabel(`Name of ${prop}`)).toHaveValue(prop);
  };

  await add("Population", "Number");
  // The new property's value is the next thing to fill in.
  await expect(panel.getByLabel("Value of Population")).toBeFocused();
  await page.keyboard.type("1200");
  await page.keyboard.press("Enter");
  await add("Walled", "Checkbox");
  await panel.getByLabel("Value of Walled").check();
  await add("Founded", "Date");
  await panel.getByLabel("Value of Founded").fill("2026-03-01");
  await add("Rulers", "List of text");
  await panel.getByLabel("Value of Rulers").fill("Mira, Oren");
  await panel.getByLabel("Value of Rulers").press("Enter");
  await add("Capital", "Link to an entry");
  await panel.getByRole("combobox", { name: "Value of Capital" }).click();
  await page.getByPlaceholder("Find an entry").fill("Mir");
  await page.getByRole("option", { name: "Mira", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Value of Capital" })).toHaveText("Mira");

  // A name the entry has already, or one with a field of its own, is refused in place.
  await add("Motto", "Text");
  await panel.getByRole("button", { name: "Add a property" }).click();
  await panel.getByLabel("Name", { exact: true }).fill("tags");
  await panel.getByRole("button", { name: "Add", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("has a field of its own");
  await panel.getByLabel("Name", { exact: true }).fill("motto");
  await panel.getByRole("button", { name: "Add", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("already a property called");
  await panel.getByRole("button", { name: "Cancel" }).click();

  // Renamed in place, and removed.
  await panel.getByLabel("Name of Population").fill("People");
  await panel.getByLabel("Name of Population").press("Enter");
  await expect(panel.getByLabel("Name of People")).toHaveValue("People");
  await panel.getByRole("button", { name: "Remove Motto" }).click();
  await expect(panel.getByLabel("Name of Motto")).toHaveCount(0);

  // Each change went into the entry's frontmatter and was saved as typing is.
  await saved(page);
  await expect
    .poll(() => serverText(page, path))
    .toContain(
      [
        "People: 1200",
        "Walled: true",
        "Founded: 2026-03-01",
        "Rulers:",
        "  - Mira",
        "  - Oren",
        'Capital: "[[Mira]]"',
        "---",
        `# ${name}`,
      ].join("\n"),
    );
  expect(await serverText(page, path)).not.toContain("Motto");

  // The entry's page shows them under its title, the link going to its entry.
  await page.goto(entry(path));
  const fields = page.locator(".custom-fields");
  await expect(fields.locator("dt")).toHaveText([
    "People",
    "Walled",
    "Founded",
    "Rulers",
    "Capital",
  ]);
  await expect(fields.locator("dd")).toHaveText([
    "1200",
    "Yes",
    "2026-03-01",
    "Mira, Oren",
    "Mira",
  ]);
  await fields.getByRole("link", { name: "Mira" }).click();
  await expect(page.locator(".entry h1").first()).toHaveText("Mira");

  // Back in the editor they read back with their kinds; then the new entry goes.
  await page.goto(edit(path));
  // The panel is declared once the text is in; on a desktop it opens again by itself.
  await expect(page.locator(".cm-content")).toBeVisible();
  const again = await rightPanel(page, "Properties");
  await expect(again.getByLabel("Value of Walled")).toBeChecked();
  await expect(again.getByLabel("Value of Founded")).toHaveValue("2026-03-01");
  await expect(again.getByLabel("Value of People")).toHaveValue("1200");
  await discardDraft(page);
});

test("keeps an entry's names in other languages, and lists them on the language's page", async ({
  page,
}, info) => {
  const name = `Tidehouse ${info.project.name}`;
  const path = `03 Things/${name}.md`;
  await page.goto(`${edit(path)}?new=1`);
  await expect(page.locator(".cm-content")).toBeVisible();
  const panel = await rightPanel(page, "Properties");
  const names = panel.getByRole("group", { name: "In other languages" });

  // A language that is an entry: Enter takes the match, and the name is the next thing to write.
  await names.getByRole("button", { name: "Add a name" }).click();
  await names.getByRole("combobox").click();
  await page.getByPlaceholder("Find or type a language").fill("Mir");
  await expect(page.getByRole("option", { name: "Mira", exact: true })).toHaveAttribute(
    "data-selected",
    "true",
  );
  await page.keyboard.press("Enter");
  await expect(names.getByLabel("Name in this language")).toBeFocused();
  await page.keyboard.type("Zethru");
  await names.getByLabel("Meaning, or how it is said").fill("house of tides");
  await names.getByLabel("Meaning, or how it is said").press("Enter");

  // A language with no entry is used as it is typed.
  await names.getByRole("button", { name: "Add a name" }).click();
  await names.getByRole("combobox").nth(1).click();
  await page.getByPlaceholder("Find or type a language").fill("Hebrew");
  await page.getByRole("option", { name: "Use “Hebrew”, with no entry" }).click();
  await expect(names.getByLabel("Name in this language").nth(1)).toBeFocused();
  await page.keyboard.type("בית הגאות");
  await page.keyboard.press("Enter");
  await info.attach("editing", { body: await page.screenshot(), contentType: "image/png" });

  await saved(page);
  await expect
    .poll(() => serverText(page, path))
    .toContain(
      [
        "translations:",
        '  - in: "[[Mira]]"',
        "    name: Zethru",
        "    means: house of tides",
        "  - in: Hebrew",
        "    name: בית הגאות",
        "---",
      ].join("\n"),
    );

  // A reader sees a row for each, and the language's own page lists the name.
  await page.goto(entry(path));
  const rows = page.locator(".language-names");
  await expect(rows.locator("dt")).toHaveText(["Mira", "Hebrew"]);
  await expect(rows.locator("dd")).toHaveText(["Zethru “house of tides”", "בית הגאות"]);
  await info.attach("reading", { body: await page.screenshot(), contentType: "image/png" });
  await rows.getByRole("link", { name: "Mira" }).click();
  const list = page.getByRole("region", { name: "Names in this language" });
  await expect(list.getByRole("listitem").filter({ hasText: "Zethru" })).toContainText(name);
  await list.scrollIntoViewIfNeeded();
  await info.attach("language", { body: await page.screenshot(), contentType: "image/png" });

  // Back in the editor they are there to change; the last one removed takes the key with it.
  await page.goto(edit(path));
  await expect(page.locator(".cm-content")).toBeVisible();
  const again = await rightPanel(page, "Properties");
  await expect(again.getByLabel("Name in this language").first()).toHaveValue("Zethru");
  for (let left = 2; left > 0; left--) {
    await again.getByRole("button", { name: "Remove this name" }).first().click();
    await expect(again.getByLabel("Name in this language")).toHaveCount(left - 1);
  }
  await expect.poll(() => serverText(page, path)).not.toContain("translations");
  await discardDraft(page);
});

test("offers only entries of the type language once there is one", async ({ page }, info) => {
  const name = `Tongue house ${info.project.name}`;
  const path = `03 Things/${name}.md`;
  const tongue = `Zethi ${info.project.name}`;
  const id = Math.random().toString(36).slice(2, 14).padEnd(12, "0");
  const made = await page.request.put(api("/drafts"), {
    data: {
      id,
      path: `03 Things/${tongue}.md`,
      kind: "create",
      text: "---\ntype: language\n---\n",
      revision: 0,
    },
  });
  expect(made.ok()).toBe(true);
  await page.goto(`${edit(path)}?new=1`);
  await expect(page.locator(".cm-content")).toBeVisible();
  const panel = await rightPanel(page, "Properties");
  const names = panel.getByRole("group", { name: "In other languages" });
  await names.getByRole("button", { name: "Add a name" }).click();
  await names.getByRole("combobox").click();
  // The languages are listed before anything is typed; an entry of another type is not offered.
  await expect(page.getByRole("option", { name: tongue })).toBeVisible();
  await page.getByPlaceholder("Find or type a language").fill("Mira");
  await expect(page.locator(".ui-combobox-item")).toHaveText(["Use “Mira”, with no entry"]);
  await page.getByPlaceholder("Find or type a language").fill("Zeth");
  await page.keyboard.press("Enter");
  await expect(names.getByRole("combobox")).toHaveText(tongue);
  await discardDraft(page);
  expect((await page.request.delete(api(`/drafts/${id}`))).ok()).toBe(true);
});
