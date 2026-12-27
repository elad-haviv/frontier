import { expect, type Page, test } from "./test.ts";
import { api, noSidewaysScroll, proj, resetPerson, setUpAi } from "./helpers.ts";

// Look sheets (stage 81b): one per entry beside the library, and a picture prompt in named parts.
test.describe.configure({ mode: "serial" });

const RUUN = "02 People/Ruun.md";
const sheetUrl = `/studio/looks/sheet?entry=${encodeURIComponent(RUUN)}`;

async function removeSheets(page: Page): Promise<void> {
  const res = await page.request.get(api("/studio/looks"));
  expect(res.ok(), await res.text()).toBe(true);
  const { looks } = (await res.json()) as { looks: { path: string }[] };
  for (const l of looks) {
    await page.request.delete(api(`/studio/looks/sheet?path=${encodeURIComponent(l.path)}`));
  }
}
test.beforeEach(async ({ page }) => removeSheets(page));
test.afterEach(async ({ page }) => removeSheets(page));

test("a look sheet is written by hand and shows on the wall", async ({ page }) => {
  await page.goto(proj("/studio"));
  await page
    .getByRole("navigation", { name: "Studio" })
    .getByRole("link", { name: "Look book" })
    .click();
  await expect(page.getByRole("heading", { name: "No look sheets yet" })).toBeVisible();
  await page.getByRole("button", { name: "New look sheet" }).first().click();
  await page.getByRole("dialog").getByLabel("Find an entry").fill("Ruun");
  await page.getByRole("dialog").getByRole("button", { name: /Ruun/ }).first().click();

  await expect(page.getByRole("heading", { level: 1, name: "Ruun" })).toBeVisible();
  await expect(page.getByText("No look sheet yet")).toBeVisible();
  await page.getByLabel("Add a line").fill("A grey braid to the waist");
  await page.getByRole("button", { name: "Add as my choice" }).click();
  const lines = page.locator(".lk-lines li");
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText("My choice");
  await expect(page.getByText("Look sheet, version 1")).toBeVisible();

  await page.getByLabel("Add to Never show").fill("shoes");
  await page.getByLabel("Add to Never show").press("Enter");
  await page.getByLabel("Add to Variants").fill("Young");
  await page.getByLabel("Add to Variants").press("Enter");
  await expect(page.getByText("Look sheet, version 3")).toBeVisible();
  await noSidewaysScroll(page);

  // The prompt takes the sheet word for word, and what never to show.
  await page.getByRole("link", { name: "Make a prompt from this" }).click();
  // The usual art style arrives with the picture settings; this prompt goes without one.
  await expect(page.getByLabel(/^Style/)).not.toHaveValue("");
  await page.getByLabel(/^Style/).selectOption("none");
  await expect(page.locator(".lk-whole")).toHaveText(
    "Ruun: A grey braid to the waist. Avoid: shoes.",
  );
  await page.getByPlaceholder("Where and when").fill("the salt flats at low tide");
  await expect(page.locator(".lk-whole")).toContainText(
    "A grey braid to the waist. the salt flats at low tide. Avoid: shoes.",
  );
  await noSidewaysScroll(page);

  // It is on the wall, and the library knows nothing of it.
  await page.goto(proj("/studio/looks"));
  const card = page.locator(".lk-card", { hasText: "Ruun" });
  await expect(card).toContainText("1 line");
  const found = await page.request.get(api("/search?q=braid"));
  expect(JSON.stringify(await found.json())).not.toContain("grey braid");
});

test("a draft quotes the entry, and what it made up waits to be accepted", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "This changes the person's AI settings.");
  await resetPerson(page);
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(proj(sheetUrl));
  await page.getByRole("button", { name: "Draft from the entry" }).click();
  const lines = page.locator(".lk-lines li");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Ruun sings the tide in at Salt Flats");
  await expect(lines.nth(0)).toContainText("From the lore");
  await expect(lines.nth(1)).toContainText("Improvised");
  await expect(page.getByText("the colour of the eyes")).toBeVisible();

  // An improvised line stays out of the prompt until it is accepted.
  await page.getByRole("link", { name: "Prompt", exact: true }).click();
  await expect(page.locator(".lk-whole")).not.toContainText("silver brooch");
  await expect(page.getByText("1 improvised line on the sheet is left out")).toBeVisible();
  await page.getByRole("link", { name: "Sheet", exact: true }).click();
  await lines.nth(1).getByRole("button", { name: "Accept as my choice" }).click();
  await expect(lines.nth(1)).toContainText("My choice");
  await page.getByRole("button", { name: "Leave open" }).click();
  await expect(page.locator(".lk-gaps li")).toContainText("Left open");

  // A passage fills the parts no sheet holds, marked as improvised.
  await page.getByRole("link", { name: "Prompt", exact: true }).click();
  await expect(page.locator(".lk-whole")).toContainText("silver brooch");
  await page.getByText("Start from a passage").click();
  await page.getByLabel("Passage").fill("Ruun lit the lamp as the tide came in.");
  await page.getByRole("button", { name: "Fill the parts from it" }).click();
  await expect(page.getByPlaceholder("Where and when")).toHaveValue("The harbor at dusk");
  await expect(page.locator(".lk-improvised")).toHaveCount(3);
  await expect(page.locator(".lk-whole")).toContainText("A lamp is lit. The harbor at dusk.");
  await resetPerson(page);
});
