import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import {
  compareButton,
  currentLayer,
  layerControl,
  makeMapsButton,
  pickLayer,
  runBar,
} from "./wizardHelpers.ts";

/**
 * The surface level, completed: erosion (stage 6) and resources (stage 8) build and read Generated,
 * the new layers and their keys show, the month control changes the Ice layer, a change to the
 * erosion strength shows a before and after, and a laptop with the library open gets a comfortable
 * map. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Surface world"): Promise<string> {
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
const legend = (page: Page): Locator => page.locator(".ww-legend summary");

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

async function setMonth(page: Page, month: number): Promise<void> {
  await page.locator("#ww-month").fill(String(month));
}

test("Erosion and Resources build with the rest, and their layers and legends show", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface build", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  // Before the world is built the two stages are in the pipeline, empty and runnable.
  await expect(chip(page, "Erosion")).toHaveText("Empty");
  await expect(chip(page, "Resources")).toHaveText("Empty");
  // Tectonic plates is built but optional: listed as off, and passed by when the world is built.
  await expect(chip(page, "Tectonic plates")).toHaveText("Off (optional)");
  await expect(chip(page, "Life")).toHaveText("Empty");
  await build(page);

  // The layer switcher has the three new layers.
  for (const name of ["Ice", "Erosion", "Resources"]) {
    const control = await layerControl(page, name);
    await expect(control).toBeVisible();
    await expect(control).not.toHaveAttribute("aria-disabled", "true");
  }
  await pickLayer(page, "Erosion");
  await expect(legend(page)).toContainText("Rock worn away");
  await pickLayer(page, "Ice");
  await expect(legend(page)).toContainText("Ice and snow");
  await pickLayer(page, "Resources");
  await expect(legend(page)).toContainText("Metal ores");
  const pick = page.getByRole("combobox", { name: "Resource" });
  await expect(pick).toBeVisible();
  const metals = await canvasBytes(page);
  await pick.selectOption("fertile");
  await expect(legend(page)).toContainText("Fertile soil");
  expect(await canvasBytes(page)).not.toBe(metals);
  await noSidewaysScroll(page);

  // Each new stage has its own controls.
  await stage(page, "Erosion").click();
  await expect(page.getByRole("slider", { name: "Strength" })).toBeVisible();
  await stage(page, "Resources").click();
  await expect(page.getByRole("radio", { name: "Rich" })).toBeAttached();
});

test("the month control changes the Ice layer", async ({ page }, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface ice", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickLayer(page, "Ice");
  await setMonth(page, 1);
  await expect(legend(page)).toContainText("Ice and snow in January");
  const january = await canvasBytes(page);
  await setMonth(page, 7);
  const july = await canvasBytes(page);
  expect(july).not.toBe(january);
  await setMonth(page, 0);
  await expect(legend(page)).toContainText("average of the year");
  expect(await canvasBytes(page)).not.toBe(january);
});

test("changing the erosion strength shows a before and after that Cancel takes back", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface erosion", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await stage(page, "Erosion").click();
  const strength = page.getByRole("slider", { name: "Strength" });
  await strength.fill("2.5");
  await expect(chip(page, "Erosion")).toHaveText("Out of date");
  await expect(chip(page, "Biomes")).toHaveText("Out of date");
  await (await runBar(page, /Run Erosion/)).click();
  const compare = page.getByRole("region", { name: "Before and after" });
  await expect(compare).toBeVisible({ timeout: 30_000 });
  await expect(compare).toContainText(/Valleys up to .* deeper/);
  await compareButton(page, "Cancel").click();
  await expect(compare).toHaveCount(0);
  // Cancelling leaves the stage as it was: out of date, with the new setting still on.
  await expect(chip(page, "Erosion")).toHaveText("Out of date");
  await noSidewaysScroll(page);
});

test("1440 wide with the library open: a comfortable map, a toolbar of at most two rows, nothing sideways", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The library pane is the desktop's.");
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface layout", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, project, id);
  await expect(page.getByRole("region", { name: "Library" })).toBeVisible();

  const rows = async (): Promise<number> =>
    page.evaluate(() => {
      const bar = document.querySelector(".ww-toolbar");
      if (!bar) return 0;
      const tops = new Set<number>();
      for (const el of bar.querySelectorAll("button, select")) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) tops.add(Math.round(r.top / 8));
      }
      return tops.size;
    });
  expect(await rows()).toBeLessThanOrEqual(2);
  const center = (await page.locator(".ww-center").boundingBox())!;
  expect(center.width).toBeGreaterThan(480);
  // The pipeline is still on the left and the stage's controls are under the map.
  const left = (await page.locator(".ww-left").boundingBox())!;
  expect(left.x + left.width).toBeLessThanOrEqual(center.x + 1);
  await noSidewaysScroll(page);

  await build(page);
  expect(await rows()).toBeLessThanOrEqual(2);
  const map = (await page.locator(".ww-map").boundingBox())!;
  expect(map.width).toBeGreaterThan(480);
  expect(map.height).toBeGreaterThan(250);
  await stage(page, "Erosion").click();
  // The fold button is the heading: "6. Erosion", once, not twice.
  const fold = page.locator(".ww-right-fold");
  await expect(fold).toHaveText("6. Erosion");
  const below = (await page.locator(".ww-right").boundingBox())!;
  expect(below.y).toBeGreaterThan(map.y + map.height - 2);
  // The controls fold away to leave the map the room.
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("slider", { name: "Strength" })).toBeHidden();
  const taller = (await page.locator(".ww-map").boundingBox())!;
  expect(taller.height).toBeGreaterThan(map.height);
  await fold.click();
  await expect(page.getByRole("slider", { name: "Strength" })).toBeVisible();

  // Closing the library gives the three columns back at 1440, and at 1920 they are roomy.
  await page.getByRole("button", { name: "Close Library" }).click();
  await expect(page.getByRole("region", { name: "Library" })).toHaveCount(0);
  expect(await rows()).toBeLessThanOrEqual(2);
  await noSidewaysScroll(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(await rows()).toBeLessThanOrEqual(2);
  const wide = (await page.locator(".ww-map").boundingBox())!;
  expect(wide.width).toBeGreaterThan(700);
  const right = (await page.locator(".ww-right").boundingBox())!;
  const centre2 = (await page.locator(".ww-center").boundingBox())!;
  expect(right.x).toBeGreaterThanOrEqual(centre2.x + centre2.width - 1);
  await noSidewaysScroll(page);
});

test("on a phone the layers are one button that opens a list in three groups, and nothing scrolls the page sideways", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "This is the phone's.");
  const project = await ownProject(page, "Surface phone", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  // The row of twelve buttons is not drawn: one button names the layer on show.
  await expect(page.getByRole("group", { name: "Layers" })).toHaveCount(0);
  const button = page.getByRole("button", { name: /^Layer: Satellite/ });
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(43);
  await button.click();
  const list = page.getByRole("listbox", { name: "Layers" });
  for (const g of ["Ground", "Air and water", "Life and use"]) {
    await expect(list.getByRole("group", { name: g })).toBeVisible();
  }
  await expect(list.getByRole("option", { name: "Ice", exact: true })).toBeVisible();
  const ice = (await list.getByRole("option", { name: "Ice", exact: true }).boundingBox())!;
  expect(ice.width).toBeGreaterThanOrEqual(43);
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await noSidewaysScroll(page);
});

// ---- The second review: the pipeline on a phone, the layout, the layers, the chain ---------------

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

/** Picks a stage by its title: its row in the pipeline, or (on a phone) its dot. */
async function pickStage(page: Page, info: { project: { name: string } }, title: string) {
  if (info.project.name === "phone") {
    await page.locator(".ww-dots .ww-stage-pick").nth(DOTS.indexOf(title)).click();
  } else await stage(page, title).click();
}

/** Raises the sea level 30 m with the keyboard, which makes Climate, Water and what reads them stale. */
async function raiseSea(page: Page): Promise<void> {
  const sea = page.getByRole("slider", { name: "Sea level" });
  await sea.focus();
  const was = Number(await sea.getAttribute("aria-valuenow"));
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  await expect(sea).toHaveAttribute("aria-valuenow", String(was + 30));
  await expect(chip(page, "Climate")).toHaveText("Out of date");
}

test("on a phone every built stage's dot can be reached, and stage 11 can be picked", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "The dots are the phone's.");
  const project = await ownProject(page, "Surface dots", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  const dots = page.locator(".ww-dots");
  // Ten dots of 44 px do not fit in 360: the row scrolls, and the page does not.
  const fits = await dots.evaluate((el) => ({ all: el.scrollWidth, shown: el.clientWidth }));
  expect(fits.all).toBeGreaterThan(fits.shown);
  const viewport = page.viewportSize()!.width;
  const row = (await dots.boundingBox())!;
  expect(row.x + row.width).toBeLessThanOrEqual(viewport + 1);
  await noSidewaysScroll(page);
  for (const [k, name] of DOTS.entries()) {
    const dot = page.locator(".ww-dots .ww-stage-pick").nth(k);
    await expect(dot).toHaveAccessibleName(new RegExp(name));
    await dot.click();
    await expect(dot).toHaveAttribute("aria-current", "step");
    // The picked dot is brought into view, whole, and is a full touch target.
    const box = (await dot.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport + 1);
    expect(box.width).toBeGreaterThanOrEqual(43);
  }
  // The last of them is stage 11, Civilisations.
  await expect(page.locator(".ww-picked")).toContainText("11. Civilisations");
  // Every stage is built now (tectonic plates is optional but built), so nothing is "later".
  await expect(page.locator(".ww-dots-foot .ww-later-count")).toHaveCount(0);
  await expect(dots.getByText(/later/)).toHaveCount(0);
});

test("1440 by 900 with the library closed gives three columns", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "The library pane is the desktop's.");
  const project = await ownProject(page, "Surface columns", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, project, id);
  await page.getByRole("button", { name: "Close Library" }).click();
  await expect(page.getByRole("region", { name: "Library" })).toHaveCount(0);
  const left = (await page.locator(".ww-left").boundingBox())!;
  const centre = (await page.locator(".ww-center").boundingBox())!;
  const right = (await page.locator(".ww-right").boundingBox())!;
  expect(left.x + left.width).toBeLessThanOrEqual(centre.x + 1);
  expect(right.x).toBeGreaterThanOrEqual(centre.x + centre.width - 1);
  // The controls are beside the map, not under it, and the map is roomy.
  expect(right.y).toBeLessThan(centre.y + 50);
  expect((await page.locator(".ww-map").boundingBox())!.width).toBeGreaterThan(560);
  await noSidewaysScroll(page);
});

test("a batch before and after at 1440 by 900 keeps the header in view and the map at 40% of the column, with the library open or closed", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The desktop's layout.");
  test.setTimeout(200_000);
  const project = await ownProject(page, "Surface batch", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, project, id);
  await build(page);

  const check = async (): Promise<void> => {
    await raiseSea(page);
    await (await runBar(page, /Run what.s out of date/)).click();
    const compare = page.getByRole("region", { name: "Before and after" });
    await expect(compare).toBeVisible({ timeout: 60_000 });
    // One short line for each stage that changed.
    await expect(compare).toContainText("Climate:");
    // The header is still on the screen, and the page has not been scrolled up.
    const name = (await page.getByLabel("World name").boundingBox())!;
    expect(name.y).toBeGreaterThanOrEqual(0);
    expect(name.y + name.height).toBeLessThan(200);
    // The map keeps at least 40% of the centre column.
    const centre = (await page.locator(".ww-center").boundingBox())!;
    const map = (await page.locator(".ww-map").boundingBox())!;
    expect(map.height).toBeGreaterThanOrEqual(centre.height * 0.4);
    // Cancel and Confirm are in view.
    const confirm = (await compareButton(page, "Confirm").boundingBox())!;
    expect(confirm.y + confirm.height).toBeLessThanOrEqual(900);
    await noSidewaysScroll(page);
    await compareButton(page, "Confirm").click();
    await expect(compare).toHaveCount(0);
  };
  // The library is open at 1440: the controls fold under the map while the comparison is open.
  await expect(page.getByRole("region", { name: "Library" })).toBeVisible();
  await check();
  await page.getByRole("button", { name: "Close Library" }).click();
  await expect(page.getByRole("region", { name: "Library" })).toHaveCount(0);
  await check();
});

test("picking a stage shows the layer it made, and a layer chosen by hand stays until the next pick", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface pick", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  const wanted: [string, string][] = [
    ["Land and sea", "Land and sea"],
    ["Heights", "Height"],
    ["Climate", "Temperature"],
    ["Water", "Water"],
    ["Erosion", "Erosion"],
    ["Biomes", "Biomes"],
    ["Resources", "Resources"],
    ["Landmarks", "Satellite"],
    ["Life", "Life"],
    ["Civilisations", "Civilisations"],
  ];
  for (const [title, layer] of wanted) {
    await pickStage(page, info, title);
    expect(await currentLayer(page), title).toBe(layer);
  }
  // A layer chosen by hand stays, whatever else is done, until a stage is picked.
  await pickLayer(page, "Wind");
  await page.getByRole("slider", { name: "Settlements" }).fill("12");
  expect(await currentLayer(page)).toBe("Wind");
  await pickStage(page, info, "Erosion");
  expect(await currentLayer(page)).toBe("Erosion");
});

test("running a stage with out-of-date stages above it offers the chain, and leaves it Generated", async ({
  page,
}, info) => {
  test.setTimeout(200_000);
  const project = await ownProject(page, "Surface chain", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await raiseSea(page);
  for (const t of ["Water", "Erosion", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Out of date");
  }
  // Pick Erosion: the primary button is the chain down to it, and running it alone is the second choice.
  await pickStage(page, info, "Erosion");
  const chain = await runBar(page, /Run Climate → Erosion \(3\)/);
  await expect(chain).toBeVisible();
  if (info.project.name === "phone") await page.keyboard.press("Escape");
  const only = await runBar(page, /Run Erosion only/);
  await expect(only).toContainText("uses the old Climate and Water");
  if (info.project.name === "phone") await page.keyboard.press("Escape");
  await (await runBar(page, /Run Climate → Erosion \(3\)/)).click();
  const compare = page.getByRole("region", { name: "Before and after" });
  await expect(compare).toBeVisible({ timeout: 60_000 });
  await expect(compare).toContainText("Climate:");
  await expect(compare).toContainText("Erosion:");
  await compareButton(page, "Confirm").click();
  for (const t of ["Climate", "Water", "Erosion"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
  // Biomes was not above it: it still reads out of date.
  await expect(chip(page, "Biomes")).toHaveText("Out of date");
});

test("Make maps warns when stages are out of date, and Run them first runs them", async ({
  page,
}, info) => {
  test.setTimeout(200_000);
  const project = await ownProject(page, "Surface maps", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  // Nothing out of date: no warning.
  await (await makeMapsButton(page)).click();
  const dialog = page.getByRole("dialog", { name: "Make maps from this world" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/out of date/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await raiseSea(page);
  await (await makeMapsButton(page)).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/\d+ stages are out of date/);
  await expect(dialog).toContainText("The maps will show the world as it was last run.");
  await dialog.getByRole("button", { name: "Run them first" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 60_000,
  });
});

test("the layers are in three groups where the map is wide, and one list where it is not; Shift+1 shows Resources", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The wide row is the desktop's.");
  test.setTimeout(150_000);
  const project = await ownProject(page, "Surface layers", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, project, id);
  await build(page);
  const close = page.getByRole("button", { name: "Close Library" });
  if ((await close.count()) > 0) await close.click();
  const row = page.getByRole("group", { name: "Layers" });
  for (const g of ["Ground", "Air and water", "Life and use"]) {
    await expect(row.getByRole("group", { name: g })).toBeVisible();
  }
  const ground = await row
    .getByRole("group", { name: "Ground" })
    .getByRole("button")
    .allTextContents();
  // Plates (tectonics, optional) is the fourteenth layer, in the Ground group.
  expect(ground).toEqual(["Satellite", "Land and sea", "Plates", "Height", "Erosion"]);
  await expect(row.getByRole("button", { name: "Resources" })).toHaveAttribute("title", /Shift\+1/);
  // Narrower: one button and a list.
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(row).toHaveCount(0);
  await page.locator(".ww-map").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Shift+1");
  expect(await currentLayer(page)).toBe("Resources");
  await page.keyboard.press("0");
  expect(await currentLayer(page)).toBe("Erosion");
});
