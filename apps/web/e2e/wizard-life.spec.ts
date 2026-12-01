import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, currentLayer, layerControl, pickLayer, runBar } from "./wizardHelpers.ts";

/**
 * Stage 10, Life: it builds with the rest, its layer shows the vegetation and one species' range
 * and has a legend and a chooser, its controls make species and take the author's own, the species
 * are in Places, the brush paints a range that survives a re-run, a lifeless planet has none, and a
 * world saved before Life existed reopens with it empty. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(
  page: Page,
  project: string,
  inputs: Record<string, unknown> = {},
): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name: "Life world", inputs: { seed: 48213, ...inputs } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const TEN = [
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
/** The dots on a phone: every built stage, the optional tectonic plates among them. */
const DOTS = [...TEN.slice(0, 1), "Tectonic plates", ...TEN.slice(1)];
const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");
const legend = (page: Page): Locator => page.locator(".ww-legend summary");
const lifePick = (page: Page): Locator => page.getByRole("combobox", { name: "Life layer" });

async function pickStage(page: Page, info: { project: { name: string } }, title: string) {
  if (info.project.name === "phone") {
    await page.locator(".ww-dots .ww-stage-pick").nth(DOTS.indexOf(title)).click();
  } else await stage(page, title).click();
}

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** Builds the world and waits for Life to read Generated, then for the full build. */
async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN.filter((t) => t !== "Civilisations")) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
  }
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
}

async function canvasBytes(page: Page): Promise<string> {
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

/**
 * Runs Life from the Run bar. Results that already exist are made again as a before and after,
 * which waits for Confirm (or Cancel); `confirm` false leaves it open.
 */
async function runLife(page: Page, confirm = true): Promise<void> {
  await (await runBar(page, /^Run .*Life/)).click();
  if (!confirm) return;
  const confirmButton = compareButton(page, "Confirm");
  await expect(confirmButton).toBeVisible({ timeout: 60_000 });
  await confirmButton.click();
}

/** The species the chooser lists, by group: the option texts of the groups that are not the world's maps. */
async function speciesOptions(page: Page): Promise<string[]> {
  return lifePick(page).locator("optgroup:not([label='The whole world']) option").allTextContents();
}

test("Life is in the pipeline, builds with the rest, and its layer, legend and chooser show", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Life build", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  // Before the world is built, Life is listed as ready to run, not as "Coming later".
  await expect(chip(page, "Life")).toHaveText("Empty");
  await expect(stage(page, "Life")).not.toContainText("Coming later");
  await build(page);

  // The layer is there, and not disabled.
  const control = await layerControl(page, "Life");
  await expect(control).toBeVisible();
  await expect(control).not.toHaveAttribute("aria-disabled", "true");
  await pickLayer(page, "Life");
  expect(await currentLayer(page)).toBe("Life");
  await expect(legend(page)).toContainText(/Plants on land|Plant and algae cover/);
  const vegetation = await canvasBytes(page);

  // The chooser: the maps of the whole world, and the species, by place in the food chain.
  const pick = lifePick(page);
  await expect(pick).toBeVisible();
  const maps = await pick.locator("optgroup[label='The whole world'] option").allTextContents();
  expect(maps).toEqual([
    "Plant and algae cover",
    "Where people can live",
    "Farming potential",
    "Grazing potential",
  ]);
  for (const g of ["Plants and algae", "Grazers", "Predators"]) {
    await expect(pick.locator(`optgroup[label='${g}']`)).toBeAttached();
  }
  await pick.selectOption({ label: "Where people can live" });
  await expect(legend(page)).toContainText("Where people can live");
  const people = await canvasBytes(page);
  expect(people).not.toBe(vegetation);

  // One species: its range is drawn, and the legend names it.
  const species = await speciesOptions(page);
  expect(species.length).toBeGreaterThan(12);
  const first = species[0]!;
  await pick.selectOption({ label: first });
  await expect(legend(page)).toContainText("how well each place suits it");
  const range = await canvasBytes(page);
  expect(range).not.toBe(people);
  expect(range).not.toBe(vegetation);
  await pick.selectOption({ index: (await pick.locator("option").count()) - 1 });
  expect(await canvasBytes(page)).not.toBe(range);
  await noSidewaysScroll(page);
});

test("Shift+2 shows the Life layer, and the layer is the twelfth of the list", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The keys are the desktop's.");
  test.setTimeout(150_000);
  const project = await ownProject(page, "Life key", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, project, id);
  await build(page);
  const close = page.getByRole("button", { name: "Close Library" });
  if ((await close.count()) > 0) await close.click();
  const row = page.getByRole("group", { name: "Layers" });
  await expect(row.getByRole("button", { name: "Life", exact: true })).toHaveAttribute(
    "title",
    /Shift\+2/,
  );
  await page.locator(".ww-map").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Shift+2");
  expect(await currentLayer(page)).toBe("Life");
  await page.keyboard.press("1");
  expect(await currentLayer(page)).toBe("Satellite");
});

test("picking Life shows its layer, its controls say what they do, and the species are in Places", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Life places", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Life");
  expect(await currentLayer(page)).toBe("Life");
  await expect(page.getByRole("heading", { name: /10\. Life/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Lush" })).toBeAttached();
  await expect(page.getByRole("slider", { name: "Species" })).toBeVisible();
  await expect(page.getByLabel("Species made")).toContainText("species:");
  await expect(page.getByText(/Gravity is 1 g, near Earth's/)).toBeVisible();
  await expect(page.locator(".ww-controls")).toContainText(
    "Coming later: migrations, the homelands of thinking peoples, and evolution trees.",
  );
  await noSidewaysScroll(page);

  // The species are listed in Places, in a section of their own.
  const places = page.locator(".wf");
  await expect(places.getByRole("tabpanel")).toBeVisible();
  const life = places.getByRole("region", { name: "Life" });
  await expect(life).toBeVisible();
  for (const g of ["Plants and algae", "Grazers", "Predators"]) {
    await expect(life.locator("summary", { hasText: g })).toBeVisible();
  }
  const grazers = life.locator("details.wf-group", { hasText: "Grazers" }).first();
  await grazers.locator("summary").click();
  const row = grazers.locator(".wf-row").first();
  await row.click();

  // The picked species: what it is, its build and its range, and the map shows the range.
  const detail = page.getByRole("region", { name: /The picked place/ });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(/grazer/i);
  await expect(detail).toContainText(/Size: /);
  await expect(detail).toContainText(/Range: /);
  await expect(lifePick(page)).toBeVisible();
  expect(await currentLayer(page)).toBe("Life");
  await expect(legend(page)).toContainText("how well each place suits it");

  // Name it: the name is in the chooser too.
  await detail.getByRole("button", { name: /Name/ }).click();
  const name = await detail.getByRole("textbox", { name: "Place name" }).inputValue();
  expect(name).toMatch(/ \w[\w -]+$/);
  await expect(lifePick(page).locator("option", { hasText: name })).toBeAttached();
  await expect(legend(page)).toContainText(name);
});

test("richer life changes the species, a species of one's own is placed by its conditions, and a re-run keeps what was named", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The form is looked at on the desktop.");
  test.setTimeout(180_000);
  const project = await ownProject(page, "Life mine", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Life");

  // A setting makes Life out of date and nothing runs by itself.
  await page.getByRole("radio", { name: "Lush" }).check({ force: true });
  await expect(chip(page, "Life")).toHaveText("Out of date");

  // Add a species by hand.
  await page.getByRole("button", { name: "Add a species" }).click();
  const form = page.getByRole("form", { name: "New species" });
  await form.getByRole("textbox", { name: "Species name" }).fill("Dune runner");
  await form.getByRole("radio", { name: "Grazer" }).check({ force: true });
  await form.getByRole("spinbutton", { name: "Average temperature, from" }).fill("12");
  await form.getByRole("spinbutton", { name: "Average temperature, to" }).fill("30");
  await form.getByRole("spinbutton", { name: "Rain a year, from" }).fill("100");
  await form.getByRole("spinbutton", { name: "Rain a year, to" }).fill("900");
  await form.getByRole("button", { name: "Add the species" }).click();
  await expect(page.getByRole("region", { name: "My species" })).toContainText("Dune runner");
  // The new row takes the focus and a line says what to do next.
  await expect(
    page.getByRole("status").filter({ hasText: "Added. Run Life to place it." }),
  ).toBeVisible();

  // Run Life: the species is placed, listed in Places under its name, and in the chooser.
  await runLife(page);
  await expect(chip(page, "Life")).toHaveText("Generated", { timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await expect(lifePick(page).locator("option", { hasText: "Dune runner" })).toBeAttached();
  await expect(page.locator(".wf").locator(".wf-row", { hasText: "Dune runner" })).toBeAttached();

  // Pick a made species and name it; the name is still there after a re-run (the id is stable).
  const grazers = page.locator("details.wf-group", { hasText: "Grazers" }).first();
  await grazers.locator("summary").click();
  const other = grazers.locator(".wf-row", { hasNotText: "Dune runner" }).first();
  await other.click();
  const detail = page.getByRole("region", { name: /The picked place/ });
  await detail.getByRole("button", { name: /Name/ }).click();
  const made = await detail.getByRole("textbox", { name: "Place name" }).inputValue();
  expect(made.length).toBeGreaterThan(3);
  await page.getByRole("radio", { name: "Normal" }).check({ force: true });
  await expect(chip(page, "Life")).toHaveText("Out of date");
  await runLife(page);
  await expect(chip(page, "Life")).toHaveText("Generated", { timeout: 60_000 });
  await expect(page.locator(".wf").locator(".wf-row", { hasText: made }).first()).toBeAttached({
    timeout: 30_000,
  });
  await expect(page.locator(".wf").locator(".wf-row", { hasText: "Dune runner" })).toBeAttached();
});

test("the brush paints a species' range, and the painting stays when Life is run again", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The brush is looked at on the desktop.");
  test.setTimeout(180_000);
  const project = await ownProject(page, "Life brush", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Life");

  const brush = page.getByRole("group", { name: "Pointer tool" }).getByRole("button", {
    name: "Brush",
  });
  // With the vegetation shown there is no species to paint, and the brush says so.
  await brush.click({ force: true });
  await expect(page.locator(".ww-brush-why")).toContainText("Pick a species");

  // Pick a species; the brush now paints its range.
  const species = await speciesOptions(page);
  await lifePick(page).selectOption({ label: species[0]! });
  await expect(brush).not.toHaveAttribute("aria-disabled", "true");
  await brush.click();
  await expect(brush).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Brush mode" }).getByRole("button")).toHaveText([
    "Add to its range",
    "Take from its range",
  ]);
  await expect(page.locator(".ww-brushbar")).toContainText("Painting the range of");
  await page.getByLabel("Brush size").fill("900");

  const map = page.locator(".ww-map");
  const b = (await map.boundingBox())!;
  const before = await canvasBytes(page);
  const y = b.y + b.height * 0.5;
  await page.mouse.move(b.x + b.width * 0.3, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(b.x + b.width * (0.3 + 0.03 * i), y, { steps: 2 });
  }
  await page.mouse.up();
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).not.toBe(before);
  await expect(page.getByRole("region", { name: "By hand on Life" })).toBeVisible();
  await expect(page.getByText("1 brush stroke")).toBeVisible();
  await expect(chip(page, "Life")).toHaveText("Edited by hand");
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  // The brush down (the bar that held its settings goes, and the map is its size again).
  await brush.click();
  await expect(brush).toHaveAttribute("aria-pressed", "false");
  await page.waitForTimeout(500);
  const painted = await canvasBytes(page);

  // Running Life again keeps the painting: it is an override layer.
  await runLife(page);
  await expect(chip(page, "Life")).toHaveText("Edited by hand", { timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await expect.poll(() => canvasBytes(page), { timeout: 90_000 }).toBe(painted);
});

test("a planet with no life has no species, no cover and a note that says why, and myth mode lifts it", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Life none", info.project.name);
  const id = await makeWorld(page, project, { planet: { biosphere: "none" } });
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Life");
  await expect(page.getByText("No life on this planet")).toBeVisible();
  await expect(page.getByLabel("Species made")).toHaveCount(0);
  await pickLayer(page, "Life");
  const pick = lifePick(page);
  await expect(pick).toBeVisible();
  expect(await speciesOptions(page)).toEqual([]);
  // Myth mode lifts the limit; Life is then out of date, and running it makes species.
  await page
    .getByRole("checkbox", { name: /Myth mode/ })
    .first()
    .check({ force: true });
  await expect(chip(page, "Life")).toHaveText("Out of date");
  await runLife(page);
  await expect(chip(page, "Life")).toHaveText("Generated", { timeout: 60_000 });
  await expect.poll(async () => (await speciesOptions(page)).length).toBeGreaterThan(8);
});

test("a world saved before Life existed reopens with Life empty, and builds Life when asked", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const project = await ownProject(page, "Life old", info.project.name);
  // The inputs of a world saved by the version before: a stages section without a life entry.
  const id = await makeWorld(page, project, {
    stages: { crust: {}, landmarks: { amount: "few" }, civilisations: { settlements: 9 } },
  });
  await open(page, project, id);
  await expect(chip(page, "Life")).toHaveText("Empty");
  await build(page);
  await expect(chip(page, "Life")).toHaveText("Generated");
  await pickStage(page, info, "Life");
  await expect(page.getByRole("slider", { name: "Species" })).toBeVisible();
  // The save keeps working: reopening gives Life generated again after the build.
  await expect(page.locator(".ww-save")).toHaveText(/^Saved/, { timeout: 15_000 });
  await page.reload();
  await expect(page.getByLabel("World name")).toBeVisible();
  await expect(chip(page, "Life")).toHaveText("Generated", { timeout: 60_000 });
  // A page that is left while a build runs ends it with this message; nothing else may be raised.
  expect(errors.filter((e) => !/engine was closed/.test(e))).toEqual([]);
});

test("on a phone the Life layer is in the list and its controls fit the screen", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "This is the phone's.");
  test.setTimeout(150_000);
  const project = await ownProject(page, "Life phone", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Life");
  expect(await currentLayer(page)).toBe("Life");
  await expect(page.getByRole("slider", { name: "Species" })).toBeVisible();
  await expect(lifePick(page)).toBeVisible();
  const box = (await lifePick(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByRole("button", { name: "Add a species" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Add a species" }).click();
  await expect(page.getByRole("form", { name: "New species" })).toBeVisible();
  await noSidewaysScroll(page);
});
