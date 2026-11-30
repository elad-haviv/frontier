import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, makeMapsButton, runBar } from "./wizardHelpers.ts";

/**
 * The World Wizard's places and export (stages 9 and 11, the Places panel, entries, Make maps…):
 * landmarks and settlements are found, a name survives a re-run, an entry is an unsaved change
 * linked from the place, and Make maps… leaves a globe map with zones, rivers and markers among the
 * unsaved changes. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Export world"): Promise<string> {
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

const panel = (page: Page): Locator => page.locator(".wf");
const group = (page: Page, title: string): Locator =>
  panel(page).locator(".wf-group", { has: page.locator("summary", { hasText: title }) });

/** Opens the Places panel (by picking the Landmarks stage) and a group of it; returns the group. */
async function openGroup(page: Page, title: string): Promise<Locator> {
  await page.getByRole("button", { name: "9 Landmarks" }).click();
  await expect(panel(page).getByRole("tabpanel")).toBeVisible();
  const g = group(page, title);
  await expect(g).toBeVisible();
  if (!(await g.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await g.locator("summary").click();
  }
  return g;
}

const unsaved = async (page: Page, project: string) =>
  (
    (await (await page.request.get(`/api/p/${project}/unpublished`)).json()) as {
      drafts: { path: string; text: string; binary: boolean }[];
    }
  ).drafts;

test("Landmarks and Civilisations are built stages that make places, grouped by kind", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Export stages", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  // Before anything is built, both are listed as ready to run, not as "Coming later".
  for (const t of ["Landmarks", "Civilisations"]) await expect(chip(page, t)).toHaveText("Empty");
  await build(page);

  await page.getByRole("button", { name: "9 Landmarks" }).click();
  await expect(page.getByText("How many landmarks")).toBeVisible();
  await expect(panel(page).getByRole("tabpanel")).toBeVisible();
  for (const title of ["Settlements", "Mountain ranges", "River mouths", "Peaks"]) {
    await expect(group(page, title)).toBeVisible();
  }
  await page.getByRole("button", { name: "11 Civilisations" }).click();
  await expect(page.getByText(/One history, run forward/)).toBeVisible();
  await noSidewaysScroll(page);
  // The card opens on History here; the places are on the Places tab.
  await page.getByRole("tab", { name: /^Places/ }).click();

  // A settlement says why it was sited.
  const settlements = await openGroup(page, "Settlements");
  await settlements.locator(".wf-row").first().click();
  await expect(panel(page).locator(".wf-detail")).toContainText(/Sited for/);
});

test("a name given to a place stays when water is run again and everything after it is re-run", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Export names", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  const ranges = await openGroup(page, "Mountain ranges");
  await ranges.locator(".wf-row").first().click();
  await panel(page).getByLabel("Place name").fill("Karathen Range");
  await panel(page).getByLabel("Place name").press("Enter");
  await expect(ranges.getByRole("button", { name: /Karathen Range/ })).toBeVisible();

  // Make water different (a lower river threshold), run it, and re-run what follows.
  await page.getByRole("button", { name: "5 Water" }).click();
  const threshold = page.getByRole("slider", { name: "River threshold" });
  await threshold.focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
  await expect(chip(page, "Landmarks")).toHaveText("Out of date");
  await (await runBar(page, "Run Water")).click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Landmarks")).toHaveText("Out of date");
  await (await runBar(page, /Run what.s out of date/)).click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 60_000,
  });
  await compareButton(page, "Confirm").click();
  for (const t of BUILT) await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });

  await page.getByRole("button", { name: "9 Landmarks" }).click();
  await expect(
    group(page, "Mountain ranges").getByRole("button", { name: /Karathen Range/ }),
  ).toBeVisible();
  await noSidewaysScroll(page);
});

test("Name everything is one undoable step, and a place can be added by clicking the map", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Export add", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.getByRole("button", { name: "9 Landmarks" }).click();

  const all = page.getByRole("button", { name: /^Name everything/ });
  await expect(all).toBeEnabled();
  await all.click();
  await expect(page.getByRole("button", { name: "Name everything", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Name everything \(/ })).toBeEnabled();

  // Add a landmark: pick the kind, click the middle of the map.
  const before = await group(page, "Landmarks").locator(".wf-row").count();
  await panel(page)
    .getByRole("group", { name: "Add a place" })
    .getByRole("button", { name: "Landmark" })
    .click();
  await expect(panel(page).getByRole("status").filter({ hasText: "Click the map" })).toBeVisible();
  await page.locator(".ww-map").click();
  await expect(panel(page).locator(".wf-detail")).toContainText("Landmark");
  await expect(group(page, "Landmarks").locator(".wf-row")).toHaveCount(before + 1);
  // Delete it for good; undo brings it back.
  await panel(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(group(page, "Landmarks").locator(".wf-row")).toHaveCount(before);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(group(page, "Landmarks").locator(".wf-row")).toHaveCount(before + 1);
});

test("Make an entry puts a skeleton entry among the unsaved changes and links the place to it", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Export entry", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  // A peak has no name until it is given one (the places of the Civilisations stage have theirs).
  const peaks = await openGroup(page, "Peaks");
  await peaks.locator(".wf-row").first().click();
  const detail = panel(page).locator(".wf-detail");
  // No name yet: an entry cannot be made.
  await expect(detail.getByRole("button", { name: "Make an entry" })).toBeDisabled();
  await detail.getByRole("button", { name: "Name", exact: true }).click();
  await expect(detail.getByLabel("Place name")).not.toHaveValue("");
  const name = await detail.getByLabel("Place name").inputValue();
  expect(name.length).toBeGreaterThan(2);
  await detail.getByRole("button", { name: "Make an entry" }).click();
  await expect(detail.getByText(/Made the entry/)).toBeVisible({ timeout: 20_000 });
  await expect(detail).toContainText(`Places/${name}.md`);
  await expect(detail.getByRole("link", { name: "Open entry" })).toBeVisible();

  const path = `Places/${name}.md`;
  await expect
    .poll(async () => (await unsaved(page, project)).find((d) => d.path === path)?.text ?? "")
    .toContain(`# ${name}`);
  const text = (await unsaved(page, project)).find((d) => d.path === path)!.text;
  expect(text).toContain("tags: [peak]");
  expect(text).toContain("## From the world");
  expect(text).toMatch(/- Where: \d+° [NS], \d+° [EW]/);

  // The world saves a moment after a change; wait for it before reloading.
  await expect(page.locator(".ww-save")).toHaveText(/^Saved/);
  // The link survives a reload (it is part of the world's inputs).
  await page.reload();
  await expect(page.getByLabel("World name")).toBeVisible();
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", /32|96/, {
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "9 Landmarks" }).click();
  const again = await openGroup(page, "Peaks");
  await again.getByRole("button", { name: new RegExp(name) }).click();
  await expect(panel(page).getByRole("link", { name: "Open entry" })).toBeVisible();
  await panel(page).getByRole("link", { name: "Open entry" }).click();
  await expect(page).toHaveURL(new RegExp(`/e/Places/`));
});

test("Make maps… leaves a globe map with zones, rivers and markers among the unsaved changes, and opens it", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const project = await ownProject(page, "Export maps", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  // Name a settlement and give it an entry first: its marker is linked to the entry.
  const settlements = await openGroup(page, "Settlements");
  await settlements.locator(".wf-row").first().click();
  await panel(page)
    .locator(".wf-detail")
    .getByRole("button", { name: "Name", exact: true })
    .click();
  await panel(page).locator(".wf-detail").getByRole("button", { name: "Make an entry" }).click();
  await expect(
    panel(page)
      .locator(".wf-detail")
      .getByText(/Made the entry/),
  ).toBeVisible({
    timeout: 20_000,
  });

  await (await makeMapsButton(page)).click();
  const dialog = page.getByRole("dialog", { name: "Make maps from this world" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("new globe map");
  await expect(dialog).toContainText(/Will hold .*biome zones?/, { timeout: 30_000 });
  await expect(dialog.getByText("Black is")).not.toHaveCount(0);
  await noSidewaysScroll(page);

  // Untick the settlement markers: they are left out; then tick them again.
  const settle = dialog.getByLabel(/Settlements as markers/);
  await settle.uncheck();
  await expect(dialog).not.toContainText(/Will hold .*settlement marker/);
  await settle.check();
  await dialog.getByLabel("Picture size").selectOption("2048");
  await dialog.getByLabel("Map title").fill("Export world map");
  await dialog.getByRole("button", { name: "Make the map" }).click();

  const done = page.getByRole("dialog", { name: "The map is made" });
  await expect(done).toBeVisible({ timeout: 150_000 });
  await expect(done).toContainText("waiting in your unsaved changes");

  const drafts = await unsaved(page, project);
  const maps = drafts.filter((d) => d.path.startsWith(".frontier/maps/") && !d.binary);
  expect(maps).toHaveLength(1);
  const map = JSON.parse(maps[0]!.text) as {
    title: string;
    space: { kind: string };
    terrain?: { image: string; range: number[] };
    features: { kind: string; label?: string | null; biome?: string }[];
  };
  expect(map.title).toBe("Export world map");
  expect(map.space.kind).toBe("sphere");
  expect(map.terrain?.range).toHaveLength(2);
  const kinds = (k: string) => map.features.filter((f) => f.kind === k).length;
  expect(kinds("zone")).toBeGreaterThan(3);
  expect(kinds("path")).toBeGreaterThan(0);
  expect(kinds("marker")).toBeGreaterThan(3);
  expect(map.features.some((f) => f.kind === "zone" && f.biome)).toBe(true);
  // The two pictures were uploaded as unsaved changes too.
  expect(drafts.filter((d) => d.binary).length).toBeGreaterThanOrEqual(2);

  await done.getByRole("button", { name: "Open the map" }).click();
  await expect(page).toHaveURL(/\/map\/[a-z0-9]{8}/);
});

test("the dialog also saves the satellite picture, the height map and the features as files", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const project = await ownProject(page, "Export files", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  await (await makeMapsButton(page)).click();
  const dialog = page.getByRole("dialog", { name: "Make maps from this world" });
  await dialog.getByLabel("Picture size").selectOption("2048");
  await expect(dialog).toContainText(/Will hold/, { timeout: 30_000 });

  const download = async (button: string) => {
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      dialog.getByRole("button", { name: button }).click(),
    ]);
    return file.suggestedFilename();
  };
  expect(await download("Satellite picture (PNG)")).toMatch(/satellite\.png$/);
  expect(await download("Height map (PNG)")).toMatch(/heights -?\d+ to -?\d+ m\.png$/);
  expect(await download("Features (GeoJSON)")).toMatch(/features\.geojson$/);
  await expect(dialog.getByText(/Saved .*features\.geojson/)).toBeVisible();
  await noSidewaysScroll(page);
});
