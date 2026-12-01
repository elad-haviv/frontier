import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, layerControl, pickLayer, runBar } from "./wizardHelpers.ts";

/**
 * The World Wizard's screen (stage 36): the worlds list, the pipeline panel, the map and its
 * layers, the sea-level handle, before/after, locks, undo and saving. Every test that makes
 * things works in a project of its own, so the sample library the other specs read is untouched.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Test world"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name, inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** Builds the world and waits for the five built stages to read Generated. */
async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
}

/** Waits for the full-resolution build in the background to finish, so the picture stops changing. */
async function settled(page: Page): Promise<void> {
  // The map holds the full-size world (96 cells to a cube face edge) once the background build is done.
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 60_000 });
}

const legend = (page: Page): Locator => page.locator(".ww-legend summary");

async function canvasBytes(page: Page): Promise<string> {
  // The canvas's own pixels, not a screenshot, which would also catch what lies over it.
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

test("New project offers the World Wizard, makes the project and opens a world named after it", async ({
  page,
}, info) => {
  const name = `Wizard start ${info.project.name}`;
  await page.goto("/projects?new=1");
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill(name);
  await expect(dialog).toContainText("This address is free.");
  await dialog.getByRole("radio", { name: /The World Wizard/ }).check();
  await dialog.getByRole("button", { name: "Make it and start the wizard" }).click();
  await expect(page).toHaveURL(/\/world\/[a-z0-9]{8}$/);
  await expect(page.getByLabel("World name")).toHaveValue(name);
  await noSidewaysScroll(page);
});

test("the list of maps has New world…, which makes a world and opens it", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard maps", info.project.name);
  await page.goto(proj("/maps", project));
  await page.getByRole("button", { name: "New world" }).click();
  const dialog = page.getByRole("dialog", { name: "New world" });
  await dialog.getByLabel("Name").fill("Maps world");
  await dialog.getByRole("button", { name: "Create the world" }).click();
  await expect(page).toHaveURL(/\/world\/[a-z0-9]{8}$/);
  await expect(page.getByLabel("World name")).toHaveValue("Maps world");
});

test("the worlds list creates, renames and deletes, and Home lists the worlds", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard list", info.project.name);
  await page.goto(proj("/worlds", project));
  await expect(page.getByText("No worlds yet.")).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole("button", { name: "New world" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Aldmere");
  await page.getByRole("dialog").getByRole("button", { name: "Create the world" }).click();
  await expect(page).toHaveURL(/\/world\/[a-z0-9]{8}$/);

  await page.goto(proj("/worlds", project));
  await expect(page.getByRole("link", { name: /Aldmere/ })).toBeVisible();
  await expect(page.getByText(/Changed /)).toBeVisible();

  await page.getByRole("button", { name: "Rename Aldmere" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Title")
    .or(page.getByRole("dialog").getByLabel("Name"))
    .fill("Bellwether");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("link", { name: /Bellwether/ })).toBeVisible();

  await page.goto(proj("/", project));
  await expect(page.getByRole("heading", { name: "Worlds" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bellwether" })).toBeVisible();

  await page.goto(proj("/worlds", project));
  await page.getByRole("button", { name: "Delete Bellwether" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete the world" }).click();
  await expect(page.getByText("No worlds yet.")).toBeVisible();
});

test("a fresh world offers to build and lists all 11 stages, all of which can run", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard fresh", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);

  if (info.project.name === "phone") {
    // A phone has no breadcrumb: a way back to the worlds instead.
    await expect(page.getByRole("link", { name: /Worlds/ })).toBeVisible();
  } else {
    // The breadcrumb: only Surface is live.
    const crumbs = page.getByRole("navigation", { name: "Where you are" });
    await expect(crumbs).toContainText("Space");
    await expect(crumbs).toContainText("System");
    await expect(crumbs.getByRole("link")).toHaveCount(0);
    await expect(crumbs.locator("[aria-current=page]")).toHaveText("Surface");
  }

  await expect(page.locator(".ww-stage")).toHaveCount(11);
  for (const t of [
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
  ]) {
    await expect(chip(page, t)).toHaveText("Empty");
  }
  // Tectonic plates is built too, but optional: it says it is off until it is turned on.
  for (const t of ["Tectonic plates"]) {
    await expect(chip(page, t)).toHaveText("Off (optional)");
    await expect(stage(page, t).getByRole("button").first()).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /Build from seed/ })).toBeVisible();
  // Layers that need stages not run yet say so.
  const temperature = await layerControl(page, "Temperature");
  await expect(temperature).toHaveAttribute("aria-disabled", "true");
  await expect(temperature).toHaveAttribute("title", /Run Climate/);
  await noSidewaysScroll(page);
});

test("Build the world runs the five stages; layers change the legend; months change the temperature view", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard build", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await expect(page.getByRole("button", { name: /Build from seed/ })).toHaveCount(0);

  await expect(legend(page)).toContainText("Satellite");
  await pickLayer(page, "Height");
  await expect(legend(page)).toContainText("Height above sea level");
  await pickLayer(page, "Biomes");
  await expect(legend(page)).toContainText("Biomes");
  await pickLayer(page, "Temperature");
  await expect(legend(page)).toContainText("Mean temperature");
  const year = await canvasBytes(page);

  await page.getByLabel("Season", { exact: true }).fill("7");
  await expect(legend(page)).toContainText("Temperature this month");
  await expect(page.locator(".ww-month-now")).toHaveText("Jul");
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).not.toBe(year);

  // The keys: [ and ] step the months, 1 is the satellite, v is globe or flat.
  await page.locator(".ww-map").focus();
  await page.keyboard.press("]");
  await expect(page.locator(".ww-month-now")).toHaveText("Aug");
  await page.keyboard.press("[");
  await expect(page.locator(".ww-month-now")).toHaveText("Jul");
  await page.keyboard.press("1");
  await expect(legend(page)).toContainText("Satellite");
  await page.keyboard.press("v");
  await expect(page.getByRole("button", { name: "Flat", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await noSidewaysScroll(page);
});

test("moving the sea level makes climate, water and biomes stale, and Run what's out of date clears it", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard sea", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  const sea = page.getByRole("slider", { name: "Sea level" });
  await sea.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
  await expect(sea).toHaveAttribute("aria-valuenow", "50");
  for (const t of ["Climate", "Water", "Biomes"])
    await expect(chip(page, t)).toHaveText("Out of date");
  for (const t of ["Land and sea", "Heights"]) await expect(chip(page, t)).toHaveText("Generated");
  if (info.project.name === "phone") {
    await page.getByRole("button", { name: /^4 Climate/ }).click();
    await expect(page.locator(".ww-picked")).toContainText("Sea level changed");
  } else await expect(stage(page, "Climate")).toContainText("Sea level changed");

  // One before/after for everything that follows, with a line for each stage made again.
  await (await runBar(page, /Run what.s out of date/)).click();
  const both = page.getByRole("region", { name: "Before and after" });
  await expect(both).toBeVisible({ timeout: 30_000 });
  await expect(both).toContainText("Climate:");
  await expect(both).toContainText("Biomes:");
  await compareButton(page, "Confirm").click();
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
  await expect(await runBar(page, /Run what.s out of date/)).toBeDisabled();
});

test("re-running a stage shows before and after: Cancel keeps the old world, Confirm takes the new one", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard compare", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickLayer(page, "Land and sea");
  await settled(page);
  const original = await canvasBytes(page);

  // Cancel.
  await page.getByRole("button", { name: /Archipelago/ }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Out of date");
  await (await runBar(page, "Run Land and sea")).click();
  const cmp = page.getByRole("region", { name: "Before and after" });
  await expect(cmp).toBeVisible({ timeout: 30_000 });
  await expect(cmp).toContainText("Land and sea changed");
  await expect(
    page
      .getByRole("slider", { name: "Before and after split" })
      .or(page.getByRole("button", { name: "After", exact: true }))
      .first(),
  ).toBeVisible();
  await compareButton(page, "Cancel").click();
  await expect(cmp).toHaveCount(0);
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(original);

  // Confirm.
  await (await runBar(page, "Run Land and sea")).click();
  await expect(cmp).toBeVisible({ timeout: 30_000 });
  await compareButton(page, "Confirm").click();
  await expect(cmp).toHaveCount(0);
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await expect(chip(page, "Heights")).toHaveText("Out of date");
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).not.toBe(original);
  await noSidewaysScroll(page);
});

test("undo and redo step through changes, and the map follows", async ({ page }, info) => {
  const project = await ownProject(page, "Wizard undo", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await settled(page);
  await expect(page.locator(".ww-undo").getByRole("button", { name: "Undo" })).toBeDisabled();

  await page.getByRole("slider", { name: "Land share" }).fill("0.5");
  await expect(chip(page, "Land and sea")).toHaveText("Out of date");
  await (await runBar(page, "Run Land and sea")).click();
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await pickLayer(page, "Land and sea");
  await settled(page);
  const changed = await canvasBytes(page);

  await page.locator(".ww-undo").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("slider", { name: "Land share" })).toHaveValue("0.3");
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).not.toBe(changed);
  await expect(chip(page, "Land and sea")).toHaveText("Generated");

  await page.locator(".ww-undo").getByRole("button", { name: "Redo" }).click();
  await expect(page.getByRole("slider", { name: "Land share" })).toHaveValue("0.5");
  await settled(page);
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(changed);
});

test("a locked stage survives Run everything", async ({ page }, info) => {
  const project = await ownProject(page, "Wizard lock", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickLayer(page, "Land and sea");
  await settled(page);
  const original = await canvasBytes(page);

  await page.getByRole("button", { name: "Lock Land and sea" }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Locked");
  await page.getByRole("button", { name: /Pangaea/ }).click();
  await (await runBar(page, "Run everything")).click();
  await expect(page.locator(".ww-busy")).toHaveCount(0, { timeout: 30_000 });
  await expect(chip(page, "Land and sea")).toHaveText("Locked");
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(original);
  // Unlocking is possible too.
  await page.getByRole("button", { name: "Lock Land and sea" }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Out of date");
});

test("the planet card marks stages stale without running them, and the world survives a reload", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard reload", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);

  await page.getByLabel("World name").fill("Reloaded world");
  await page.getByLabel("World name").blur();
  await page
    .getByRole("button", { name: "Reloaded world", exact: true })
    .or(page.getByRole("button", { name: "Planet card", exact: true }))
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Planet card" })).toBeFocused();
  await page.getByRole("slider", { name: "Greenhouse offset" }).fill("40");
  for (const t of ["Climate", "Water", "Biomes"])
    await expect(chip(page, t)).toHaveText("Out of date");
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await noSidewaysScroll(page);
  await expect(page.locator(".ww-save")).toHaveText("Saved", { timeout: 15_000 });

  await page.reload();
  await expect(page.getByLabel("World name")).toHaveValue("Reloaded world");
  // A world that was built is built again when it is opened, each stage as it was when it last
  // ran: the change is still there, and what depends on it is still out of date (nothing is re-run
  // until the person does it).
  for (const t of ["Land and sea", "Heights"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
  for (const t of ["Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Out of date", { timeout: 30_000 });
  }
  await page
    .getByRole("button", { name: "Reloaded world", exact: true })
    .or(page.getByRole("button", { name: "Planet card", exact: true }))
    .first()
    .click();
  await expect(page.getByRole("slider", { name: "Greenhouse offset" })).toHaveValue("40");
});

test("saving from a stale copy says another device changed the world and offers its version", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard stale", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  // Another device saves first.
  const other = await page.request.get(`/api/p/${project}/worlds/${id}`);
  const { world } = (await other.json()) as { world: { revision: number; inputs: object } };
  const put = await page.request.put(`/api/p/${project}/worlds/${id}`, {
    data: { name: "From elsewhere", inputs: world.inputs, revision: world.revision },
  });
  expect(put.ok()).toBe(true);

  await page.getByLabel("World name").fill("Mine");
  await page.getByLabel("World name").blur();
  await expect(page.locator(".ww-save")).toContainText("Another device changed this world", {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Load that version" }).click();
  await expect(page.getByLabel("World name")).toHaveValue("From elsewhere");
  await expect(page.locator(".ww-save")).toHaveText("Saved");
});

test("your own noise stack can be edited: layers added and removed", async ({ page }, info) => {
  const project = await ownProject(page, "Wizard stack", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.getByRole("button", { name: "1 Land and sea" }).click();
  await page.getByText("My own stack", { exact: true }).click();
  await page.getByText("Advanced", { exact: true }).click();
  const layers = page.locator(".ww-layer");
  const before = await layers.count();
  expect(before).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Add a layer" }).click();
  await expect(layers).toHaveCount(before + 1);
  await page.getByRole("button", { name: `Remove layer ${before + 1}` }).click();
  await expect(layers).toHaveCount(before);
  await noSidewaysScroll(page);
});

/** How much of the map's centre is not the dark backdrop: a drawn world fills it, a grid does not. */
async function worldShown(page: Page): Promise<number> {
  return page.locator(".ww-canvas").evaluate((c) => {
    const cv = c as HTMLCanvasElement;
    const d = cv
      .getContext("2d")!
      .getImageData(
        Math.floor(cv.width * 0.4),
        Math.floor(cv.height * 0.4),
        Math.max(1, Math.floor(cv.width * 0.2)),
        Math.max(1, Math.floor(cv.height * 0.2)),
      ).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i]! - 0x11) + Math.abs(d[i + 1]! - 0x15) + Math.abs(d[i + 2]! - 0x1c) > 60) {
        lit++;
      }
    }
    return lit / (d.length / 4);
  });
}

test("the map still shows the world after the window is resized and after Brush then Move", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard resize", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickLayer(page, "Land and sea");
  await settled(page);
  expect(await worldShown(page)).toBeGreaterThan(0.5);

  // The window changes size: the picture is drawn again for the new size.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.75) });
  await expect.poll(() => worldShown(page)).toBeGreaterThan(0.5);
  await page.setViewportSize(size);
  await expect.poll(() => worldShown(page)).toBeGreaterThan(0.5);

  // Brush on and off again changes the map's height (the brush bar comes and goes).
  const brush = page
    .getByRole("group", { name: "Pointer tool" })
    .getByRole("button", { name: "Brush" });
  await page.getByRole("button", { name: /^3 Heights/ }).click();
  await brush.click();
  await expect(brush).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("group", { name: "Pointer tool" })
    .getByRole("button", { name: "Move" })
    .click();
  await expect(brush).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => worldShown(page)).toBeGreaterThan(0.5);
});

for (const [width, height] of [
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`at ${width}x${height} the page does not scroll and the pipeline, map, Run button and months are in view`, async ({
    page,
  }, info) => {
    test.skip(info.project.name === "phone", "A desktop-size layout");
    await page.setViewportSize({ width, height });
    const project = await ownProject(page, `Wizard fit ${width}`, info.project.name);
    const id = await makeWorld(page, project);
    await open(page, project, id);

    const inView = async (locator: Locator, what: string) => {
      const b = (await locator.first().boundingBox())!;
      expect(b, what).not.toBeNull();
      expect(b.x, what).toBeGreaterThanOrEqual(0);
      expect(b.y, what).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, what).toBeLessThanOrEqual(width + 1);
      expect(b.y + b.height, what).toBeLessThanOrEqual(height + 1);
    };
    const noScroll = async () => {
      const over = await page.evaluate(() => {
        const c = document.querySelector(".content") as HTMLElement | null;
        return {
          page: document.documentElement.scrollHeight - window.innerHeight,
          content: c ? c.scrollHeight - c.clientHeight : 0,
        };
      });
      expect(over.page).toBeLessThanOrEqual(1);
      expect(over.content).toBeLessThanOrEqual(1);
    };

    // A new world: the Build button instead of Run.
    await inView(page.locator(".ww-left"), "pipeline");
    await inView(page.locator(".ww-map"), "map");
    await inView(page.getByRole("button", { name: /Build from seed/ }), "Build");
    await inView(page.locator(".ww-months"), "months");
    await noScroll();

    // A built world.
    await page.getByRole("button", { name: /Build from seed/ }).click();
    for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
      await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
    }
    await inView(page.locator(".ww-left"), "pipeline");
    await inView(page.locator(".ww-map"), "map");
    await inView(page.getByRole("button", { name: "Run Land and sea" }), "Run");
    await inView(page.locator(".ww-months"), "months");
    await noScroll();
  });
}

test("on a wide screen Cancel and Confirm are inside the before and after panel and fully visible", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "Wide layout only");
  await page.setViewportSize({ width: 1440, height: 900 });
  const project = await ownProject(page, "Wizard compare wide", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.getByRole("button", { name: /Archipelago/ }).click();
  await (await runBar(page, "Run Land and sea")).click();
  const cmp = page.getByRole("region", { name: "Before and after" });
  await expect(cmp).toBeVisible({ timeout: 30_000 });
  const panel = (await cmp.boundingBox())!;
  for (const name of ["Cancel", "Confirm"] as const) {
    const button = cmp.getByRole("button", { name });
    await expect(button).toBeVisible();
    const b = (await button.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(panel.x);
    expect(b.x + b.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
    expect(b.y).toBeGreaterThanOrEqual(panel.y);
    expect(b.y + b.height).toBeLessThanOrEqual(900);
  }
  // Nothing is left in the left column to compete with them.
  await expect(page.getByRole("group", { name: "Run" })).toHaveCount(0);
  await cmp.getByRole("button", { name: "Cancel" }).click();
  await expect(cmp).toHaveCount(0);
});

test("the pipeline explains its statuses, and a stage that depends on a change says why once", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Wizard legend", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  const key = page.getByRole("list", { name: "What the statuses mean" });
  if (info.project.name === "phone") await page.getByText("What the dots mean").click();
  await expect(key).toBeVisible();
  for (const word of ["Empty", "Generated", "Edited by hand", "Out of date", "Locked"]) {
    await expect(key).toContainText(word);
  }
  await build(page);
  const sea = page.getByRole("slider", { name: "Sea level" });
  await sea.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
  await expect(chip(page, "Climate")).toHaveText("Out of date");
  // The full reason is on the stage the change reached first; the rest say only "Out of date".
  if (info.project.name !== "phone") {
    await expect(stage(page, "Climate")).toContainText("Sea level changed");
    await expect(stage(page, "Biomes")).not.toContainText("changed");
  }
});
