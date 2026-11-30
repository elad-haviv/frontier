import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, makeMapsButton, runBar } from "./wizardHelpers.ts";

/**
 * Fixes from the UX review of the World Wizard: a reopened world keeps what was out of date out
 * of date, one before/after for a run of several stages, a click while adding a place adds one,
 * switching to "My own stack" changes nothing, dialogs keep their buttons in view, and a second
 * Make maps proposes another title. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Review world"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name, inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const BUILT = [
  "Land and sea",
  "Heights",
  "Climate",
  "Water",
  "Erosion",
  "Biomes",
  "Resources",
  "Landmarks",
  "Life",
  "Civilisations",
];
const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** Builds the world and waits for the ten built stages to read Generated, then for the full build. */
async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of BUILT) await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
}

async function canvasBytes(page: Page): Promise<string> {
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

const panel = (page: Page): Locator => page.locator("details.wf");
const group = (page: Page, title: string): Locator =>
  panel(page).locator(".wf-group", { has: page.locator("summary", { hasText: title }) });

test("a reopened world keeps what was out of date out of date, and Run what's out of date shows one before and after that Cancel takes back", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Review reopen", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  const sea = page.getByRole("slider", { name: "Sea level" });
  await sea.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowUp");
  await expect(sea).toHaveAttribute("aria-valuenow", "60");
  const stale = ["Climate", "Water", "Biomes", "Landmarks", "Life", "Civilisations"];
  for (const t of stale) await expect(chip(page, t)).toHaveText("Out of date");
  await expect(page.locator(".ww-save")).toHaveText(/^Saved/, { timeout: 15_000 });

  await page.reload();
  await expect(page.getByLabel("World name")).toBeVisible();
  for (const t of ["Land and sea", "Heights"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
  }
  for (const t of stale) await expect(chip(page, t)).toHaveText("Out of date");
  await expect(page.getByRole("slider", { name: "Sea level" })).toHaveAttribute(
    "aria-valuenow",
    "60",
  );
  await noSidewaysScroll(page);

  // The full-size world is built in the background after opening, stale stages included.
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  // One before/after for the stages that follow; Cancel leaves the world as it was opened.
  const before = await canvasBytes(page);
  await (await runBar(page, /Run what.s out of date/)).click();
  const compare = page.getByRole("region", { name: "Before and after" });
  await expect(compare).toBeVisible({ timeout: 60_000 });
  for (const t of ["Climate", "Water", "Biomes"]) await expect(compare).toContainText(`${t}:`);
  await compareButton(page, "Cancel").click();
  await expect(compare).toHaveCount(0);
  for (const t of stale) await expect(chip(page, t)).toHaveText("Out of date");
  await expect.poll(() => canvasBytes(page), { timeout: 15_000 }).toBe(before);

  // Again, and keep it.
  await (await runBar(page, /Run what.s out of date/)).click();
  await expect(compare).toBeVisible({ timeout: 60_000 });
  await compareButton(page, "Confirm").click();
  for (const t of BUILT) await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
});

test("while adding a place, a click on the picked place adds one too", async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = await ownProject(page, "Review add", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.getByRole("button", { name: "9 Landmarks" }).click();
  await expect(panel(page)).toHaveJSProperty("open", true);

  // Pick a settlement: the map turns to centre it, so it is under the middle of the map.
  const settlements = group(page, "Settlements");
  if (!(await settlements.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await settlements.locator("summary").click();
  }
  await settlements.locator(".wf-row").first().click();
  await expect(panel(page).locator(".wf-detail")).toBeVisible();
  const total = await panel(page).locator(".wf-row").count();

  await panel(page)
    .getByRole("group", { name: "Add a place" })
    .getByRole("button", { name: "Landmark" })
    .click();
  await page.locator(".ww-map").click();
  await expect(panel(page).locator(".wf-row")).toHaveCount(total + 1);
  await expect(panel(page).locator(".wf-detail h3")).toHaveText("Unnamed landmark");
});

test("switching to My own stack leaves the stages generated", async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = await ownProject(page, "Review stack", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  await page.getByRole("button", { name: "1 Land and sea" }).click();
  await page.getByRole("radio", { name: "My own stack" }).check();
  await expect(page.getByRole("radio", { name: "My own stack" })).toBeChecked();
  for (const t of BUILT) await expect(chip(page, t)).toHaveText("Generated");
});

test("the Import and Make maps dialogs keep their buttons in view on a phone", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const project = await ownProject(page, "Review dialogs", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.setViewportSize({ width: 390, height: 664 });

  await (await makeMapsButton(page)).click();
  const maps = page.getByRole("dialog", { name: "Make maps from this world" });
  await expect(maps).toBeVisible();
  await expect(maps.getByRole("button", { name: "Make the map" })).toBeInViewport();
  await expect(maps.getByRole("button", { name: "Cancel" })).toBeInViewport();
  await maps.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "1 Land and sea" }).click();
  await page.getByRole("button", { name: "Import a mask…" }).click();
  const importing = page.getByRole("dialog", { name: "Import a picture" });
  await expect(importing).toBeVisible();
  await expect(importing.getByRole("button", { name: /Use this land mask/ })).toBeInViewport();
  await expect(importing.getByRole("button", { name: "Cancel" })).toBeInViewport();
});

test("a second Make maps proposes another title", async ({ page }, info) => {
  test.setTimeout(240_000);
  const project = await ownProject(page, "Review titles", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  const dialogOf = () => page.getByRole("dialog", { name: "Make maps from this world" });
  await (await makeMapsButton(page)).click();
  await expect(dialogOf()).toContainText(/Will hold/, { timeout: 30_000 });
  const first = await dialogOf().getByLabel("Map title").inputValue();
  await dialogOf().getByLabel("Picture size").selectOption("2048");
  await dialogOf().getByRole("button", { name: "Make the map" }).click();
  const done = page.getByRole("dialog", { name: "The map is made" });
  await expect(done).toBeVisible({ timeout: 150_000 });
  // The files it made wait among the unsaved changes, and the header says so.
  await expect(page.getByRole("link", { name: /new files? wait/ })).toBeVisible();
  await done.getByRole("button", { name: "Close" }).click();

  await (await makeMapsButton(page)).click();
  await expect(dialogOf()).toBeVisible();
  await expect(dialogOf().getByLabel("Map title")).not.toHaveValue(first);
});
