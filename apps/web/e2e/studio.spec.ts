import { expect, type Page, test } from "./test.ts";
import { api, entry, noSidewaysScroll, proj, resetPerson, setUpAi } from "./helpers.ts";

// Studio (stage 81): works made from the lore, kept beside the library. One server holds the
// works, so each test makes its own and removes it.
test.describe.configure({ mode: "serial" });

async function removeWorks(page: Page): Promise<void> {
  const res = await page.request.get(api("/studio/works"));
  expect(res.ok(), await res.text()).toBe(true);
  const { works } = (await res.json()) as { works: { id: string }[] };
  for (const w of works) await page.request.delete(api(`/studio/works/${w.id}`));
}
test.beforeEach(async ({ page }) => removeWorks(page));
test.afterEach(async ({ page }) => removeWorks(page));

/** The outline and the margin are panels when the work has little room: open one if it is shut. */
async function reveal(page: Page, button: string | RegExp): Promise<void> {
  const open = page.getByRole("button", { name: button }).last();
  if (await open.isVisible()) await open.click();
}

async function start(page: Page, title: string): Promise<void> {
  await page.goto(proj("/studio"));
  await expect(page.getByRole("heading", { level: 1, name: "Studio" })).toBeVisible();
  const field = page.getByLabel("Title", { exact: true });
  if (!(await field.isVisible())) await page.getByRole("button", { name: "New work" }).click();
  await field.fill(title);
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page.getByLabel("Title of this part")).toBeVisible();
}

async function write(page: Page, text: string): Promise<void> {
  await page.locator(".st-paper .cm-content").click();
  await page.keyboard.insertText(text);
  await expect(page.locator(".st-saving")).toHaveText("Saved");
}

async function openMargin(page: Page, tab: "Lore" | "Ledger"): Promise<void> {
  await reveal(page, /^Margin/);
  await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
}

test("a work is written beside the library and quotes the entries it names", async ({ page }) => {
  await start(page, "The Lamp");
  await write(page, "Mira walks by the water at dusk.");
  await noSidewaysScroll(page);

  await openMargin(page, "Lore");
  const margin = page.getByRole("complementary", { name: "Margin" });
  await expect(margin.locator(".st-lore-card", { hasText: "Mira" })).toContainText("Canon");

  // What was written is there after a reload, and the shelf counts it.
  await page.reload();
  await expect(page.locator(".st-paper .cm-content")).toContainText("Mira walks by the water");
  await page.goto(proj("/studio"));
  const row = page.locator(".st-works li", { hasText: "The Lamp" });
  await expect(row).toContainText("Outside canon");
  await expect(row).toContainText("7 words");

  // The entry says where it appears, apart from its backlinks; the library does not hold the work.
  await page.goto(entry("02 People/Mira.md"));
  await expect(page.locator(".st-appears")).toContainText("The Lamp");
  const found = await page.request.get(api("/search?q=dusk"));
  expect(JSON.stringify(await found.json())).not.toContain("The Lamp");
});

test("parts are added, named and deleted", async ({ page }) => {
  await start(page, "Two Parts");
  await page.getByLabel("Title of this part").fill("Opening");
  await page.getByLabel("Title of this part").blur();
  await reveal(page, "Outline");
  const outline = page.getByRole("navigation", { name: "Parts of Two Parts" });
  await expect(outline.getByRole("link", { name: "Opening" })).toBeVisible();
  await outline.getByRole("button", { name: "Add a part" }).click();
  await expect(outline.getByRole("listitem")).toHaveCount(2);
  await expect(outline.getByRole("link", { name: "Part 2" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await outline.getByRole("button", { name: "Move this part up" }).click();
  await expect(outline.getByRole("listitem").first()).toContainText("Part 1");
  await outline.getByRole("button", { name: "Delete this part" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(outline.getByRole("listitem")).toHaveCount(1);
  await expect(outline.getByRole("link", { name: "Opening" })).toBeVisible();
});

test("a continuity read fills the ledger and the author rules", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "This changes the person's AI settings.");
  await resetPerson(page);
  await setUpAi(page, { conversation: "sample/writer" });
  await start(page, "The Bells");
  await write(page, "Mira walks by the harbour. The bells never ring there.");
  await page.getByRole("button", { name: "Read for continuity" }).first().click();
  const margin = page.getByRole("complementary", { name: "Margin" });
  const row = margin.locator(".st-ledger-row", { hasText: "bells never ring" });
  await expect(row).toContainText("Contradicts the lore");
  // An outside-canon work proposes nothing to the lore.
  await expect(row.getByRole("button", { name: "Propose to the lore" })).toHaveCount(0);
  await row.getByRole("button", { name: "Keep here only" }).click();
  await expect(row).toContainText("Answered: Keep here only");

  await margin.getByLabel("Standing").selectOption("canon");
  await expect(row.getByRole("button", { name: "Propose to the lore" })).toBeVisible();
  await margin.getByLabel("A note for the ledger").fill("Ask whether the bells are bronze.");
  await margin.getByRole("button", { name: "Add", exact: true }).click();
  await expect(margin.locator(".st-ledger-row", { hasText: "bronze" })).toContainText("A note");
  await resetPerson(page);
});
