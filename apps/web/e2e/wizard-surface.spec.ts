import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, runBar } from "./wizardHelpers.ts";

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
  "Civilisations",
];
const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");
const layer = (page: Page, name: string): Locator =>
  page.getByRole("group", { name: "Layers" }).getByRole("button", { name, exact: true });
const legend = (page: Page): Locator => page.locator(".ww-legend summary");

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** Builds the world and waits for the nine built stages to read Generated, then for the full build. */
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
  await expect(stage(page, "Tectonic plates")).toContainText("Coming later");
  await expect(stage(page, "Life")).toContainText("Coming later");
  await build(page);

  // The layer switcher has the three new layers.
  for (const name of ["Ice", "Erosion", "Resources"]) {
    await expect(layer(page, name)).toBeVisible();
    await expect(layer(page, name)).not.toHaveAttribute("aria-disabled", "true");
  }
  await layer(page, "Erosion").click();
  await expect(legend(page)).toContainText("Rock removed");
  await layer(page, "Ice").click();
  await expect(legend(page)).toContainText("Ice and snow");
  await layer(page, "Resources").click();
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
  await layer(page, "Ice").click();
  await setMonth(page, 1);
  await expect(legend(page)).toContainText("this month");
  const january = await canvasBytes(page);
  await setMonth(page, 7);
  const july = await canvasBytes(page);
  expect(july).not.toBe(january);
  await setMonth(page, 0);
  await expect(legend(page)).toContainText("yearly");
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
  await expect(compare).toContainText(/Heights changed|Rock removed|Silt laid down/);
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
  const controls = page.getByRole("heading", { name: /Erosion/ }).last();
  await expect(controls).toBeVisible();
  const below = (await page.locator(".ww-right").boundingBox())!;
  expect(below.y).toBeGreaterThan(map.y + map.height - 2);
  // The controls fold away to leave the map the room.
  const fold = page.getByRole("button", { name: /controls$/ });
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

test("on a phone the layers sit in one row that scrolls, and nothing scrolls the page sideways", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "This is the phone's.");
  const project = await ownProject(page, "Surface phone", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  const bar = page.getByRole("group", { name: "Layers" });
  await expect(bar.getByRole("button", { name: "Resources", exact: true })).toBeAttached();
  const box = (await bar.boundingBox())!;
  expect(box.height).toBeLessThan(70);
  await noSidewaysScroll(page);
});

// SHOTS-BEGIN (temporary: pictures for the review, removed before the work is handed back)
const SHOTS =
  "/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/surface2";
test("shots", async ({ page }, info) => {
  test.skip(!process.env.SHOTS, "only when asked");
  test.setTimeout(300_000);
  const phone = info.project.name === "phone";
  const sizes = phone
    ? [{ n: "phone", w: 0, h: 0, lib: false }]
    : [
        { n: "1440-lib", w: 1440, h: 900, lib: true },
        { n: "1920", w: 1920, h: 1080, lib: false },
      ];
  const project = await ownProject(page, "Surface shots", info.project.name);
  const id = await makeWorld(page, project);
  let first = true;
  for (const s of sizes) {
    if (s.w) await page.setViewportSize({ width: s.w, height: s.h });
    await open(page, project, id);
    if (!s.lib && !phone) {
      const close = page.getByRole("button", { name: "Close Library" });
      if (await close.count()) await close.click();
    }
    if (first) await build(page);
    else {
      await expect(chip(page, "Erosion")).toHaveText("Generated", { timeout: 120_000 });
      await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 120_000 });
    }
    first = false;
    const snap = async (name: string) => {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/${s.n}-${name}.png` });
    };
    await layer(page, "Erosion").click();
    await snap("erosion");
    await layer(page, "Ice").click();
    await setMonth(page, 1);
    await snap("ice-january");
    await setMonth(page, 7);
    await snap("ice-july");
    await layer(page, "Resources").click();
    await snap("resources-metals");
    await page.getByRole("combobox", { name: "Resource" }).selectOption("fertile");
    await snap("resources-fertile");
    await layer(page, "Satellite").click();
    await setMonth(page, 1);
    await snap("satellite-january");
    await setMonth(page, 7);
    await snap("satellite-july");
    await setMonth(page, 0);
    await stage(page, "Erosion").click();
    await snap("erosion-controls");
  }
});
// SHOTS-END
