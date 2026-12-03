import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, currentLayer, layerControl, pickLayer, runBar } from "./wizardHelpers.ts";

/**
 * The World Wizard's tectonic plates (stage 2, optional): off until turned on, a world that skips
 * it builds as before, the Plates layer with its key and its "inferred" label, forward mode with
 * the time slider, a plate's direction and speed, locking a plate, heights and landmarks reading
 * the plates, and going back to a world without them. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Plates world"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name, inputs: { seed: 48213 } },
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
const DOTS = [TEN[0]!, "Tectonic plates", ...TEN.slice(1)];
const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

async function pickStage(page: Page, info: { project: { name: string } }, title: string) {
  if (info.project.name === "phone") {
    await page.locator(".ww-dots .ww-stage-pick").nth(DOTS.indexOf(title)).click();
  } else await stage(page, title).locator(".ww-stage-pick").click();
}

/** Builds the world and waits for the ten stages that are not optional to read Generated. */
async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
}

async function canvasBytes(page: Page): Promise<string> {
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

/** Keeps what a comparison shows, when one is open. */
async function keep(page: Page): Promise<void> {
  const confirm = compareButton(page, "Confirm");
  await confirm.waitFor({ timeout: 20_000 }).catch(() => {});
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
}

test("Tectonics is optional: building the world leaves it empty and unused, and says what is coming later", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const project = await ownProject(page, "Tectonics off", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await expect(chip(page, "Tectonic plates")).toHaveText("Off (optional)");
  await build(page);
  // Run everything built the ten and passed the optional stage by.
  await expect(chip(page, "Tectonic plates")).toHaveText("Off (optional)");
  // The Plates layer has nothing to show yet and says what to run.
  const plates = await layerControl(page, "Plates");
  await expect(plates).toHaveAttribute("aria-disabled", "true");
  await expect(plates).toHaveAttribute(
    "title",
    /Tectonic plates are off\. Turn them on in stage 2/,
  );
  await page.keyboard.press("Escape");
  await pickStage(page, info, "Tectonic plates");
  await expect(page.getByRole("heading", { name: "2. Tectonic plates" })).toBeVisible();
  await expect(page.getByText("Plates are off in this world")).toBeVisible();
  const turning = page.getByRole("region", { name: "Turning plates on" });
  await expect(turning).toContainText("Heights and the 8 stages after it will be out of date");
  const later = page.getByRole("region", { name: "Coming later" });
  await expect(later).toContainText("splitting in two");
  await expect(later).toContainText("alternative histories");
  await expect(page.getByRole("button", { name: "Turn on: fit to my land" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on: move my land" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("Use tectonics: the Plates layer, its key and its inferred label; heights say why they are out of date", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Tectonics on", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  // The map now shows the plates, with its key and the label that says they are inferred.
  await expect.poll(() => currentLayer(page)).toBe("Plates");
  await expect(page.getByTestId("plates-tag")).toContainText("Fitted to your land");
  const key = page.locator(".ww-legend");
  await expect(key.locator("summary")).toContainText("Tectonic plates");
  if (!(await key.evaluate((el) => (el as HTMLDetailsElement).open)))
    await key.locator("summary").click();
  for (const word of [
    "Each colour is one plate",
    "Ocean plate dives under",
    "Plates pull apart",
    "Plates slide past each other",
    "Hot spot chain",
    "Plate's drift",
  ]) {
    await expect(key).toContainText(word);
  }
  // The key never runs past the map: it scrolls inside it when it is too tall.
  const mapBox = (await page.locator(".ww-map").boundingBox())!;
  const keyBox = (await key.boundingBox())!;
  expect(keyBox.y).toBeGreaterThanOrEqual(mapBox.y - 1);
  expect(keyBox.y + keyBox.height).toBeLessThanOrEqual(mapBox.y + mapBox.height + 1);
  // Open, it is a narrow column in the corner that leaves the globe in sight, in one column, and
  // with room in the map every row of it shows (nothing is hidden behind a scroll).
  if (info.project.name !== "phone") expect(keyBox.width).toBeLessThanOrEqual(mapBox.width * 0.36);
  const rows = await key.locator(".ww-swatches li").evaluateAll((list) =>
    list.map((r) => {
      const b = r.getBoundingClientRect();
      return { left: Math.round(b.left), top: b.top, bottom: b.bottom };
    }),
  );
  expect(new Set(rows.map((r) => r.left)).size).toBe(1);
  expect(rows.length).toBeGreaterThanOrEqual(5);
  for (const r of rows) {
    expect(r.top).toBeGreaterThanOrEqual(keyBox.y - 1);
    expect(r.bottom).toBeLessThanOrEqual(keyBox.y + keyBox.height + 1);
  }
  expect(await key.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  if (info.project.name === "phone") {
    // On a phone the Planet card button never lies over "What the dots mean", folded or open:
    // neither over its box nor over its words.
    const fold = page.locator(".ww-key-fold");
    const planet = page.locator(".ww-planet-button");
    const apart = async () => {
      const b = (await planet.boundingBox())!;
      const boxes = await fold.evaluate((el) => {
        const words = document.createRange();
        words.selectNodeContents(el.querySelector("summary")!);
        const key = el.querySelector(".ww-status-key");
        return [el, words, ...(el.hasAttribute("open") && key ? [key] : [])].map((x) => {
          const r = x.getBoundingClientRect();
          return { x: r.left, y: r.top, width: r.width, height: r.height };
        });
      });
      for (const a of boxes) {
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap, JSON.stringify({ fold: a, planet: b })).toBe(false);
      }
    };
    await apart();
    await fold.locator("summary").click();
    await apart();
    await fold.locator("summary").click();
  }
  // Places and rivers start off on this layer, and the sea-level handle is not shown.
  if (info.project.name !== "phone")
    await expect(page.getByRole("button", { name: "Places", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  await expect(page.locator(".ww-sea")).toHaveCount(0);
  // The stage can be turned off from its panel at any time.
  await expect(page.getByRole("button", { name: "Turn plates off" })).toBeVisible();
  await expect(page.getByText("Reshape a plate:")).toBeVisible();
  // What the plates made, in words.
  await expect(page.getByRole("region", { name: "What the plates made" })).toContainText(
    /\d+ plates\. Where they meet: [\d,]+ km pull apart/,
  );
  // There is no timeline in inferred mode: no time slider.
  await expect(page.getByTestId("tectonics-time")).toHaveCount(0);
  await expect(page.getByTestId("tectonics-nohistory")).toContainText("No history");
  // The stages that read the plates are out of date, with the reason in plain words.
  await expect(chip(page, "Heights")).toHaveText("Out of date");
  await pickStage(page, info, "Heights");
  await expect(page.locator(".ww-stale-note")).toContainText("Tectonic plates changed");
  await noSidewaysScroll(page);
});

test("Forward mode: the time slider moves the continents, from the start to the frozen present", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Tectonics forward", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  await page.getByRole("button", { name: "Move my land" }).first().click();
  // The mode is a setting: the stage is out of date until it is run again.
  await expect(chip(page, "Tectonic plates")).toHaveText("Out of date");
  await (await runBar(page, /Run Tectonic plates/)).click();
  await keep(page);
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  const time = page.getByRole("slider", { name: "Geological time" });
  await expect(time).toBeVisible();
  // What happened to the land, as numbers: the start's land and landmasses against today's.
  await expect(page.getByTestId("land-change")).toContainText(
    /^Land: \d+% of the planet at the start, \d+% today\. Your \d+ landmasses? became \d+\.$/,
  );
  // On a phone the bar sits right under the map, above the step dots.
  if (info.project.name === "phone") {
    const bar = (await page.getByTestId("tectonics-time").boundingBox())!;
    const dots = (await page.locator(".ww-dots").boundingBox())!;
    const mapB = (await page.locator(".ww-map").boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(mapB.y + mapB.height - 1);
    expect(bar.y).toBeLessThan(dots.y);
  }
  await expect(page.getByTestId("plates-tag")).toHaveText(/^Today/);
  // Keyboard: the slider takes the arrow keys, Home goes to the start.
  await time.focus();
  await page.keyboard.press("Home");
  await expect(time).toHaveValue("0");
  await expect(page.getByTestId("plates-tag")).toContainText(/Start, \d+ million years ago/);
  // Looking back in time, today's places and rivers are not drawn, and their buttons say so.
  if (info.project.name !== "phone") {
    const places = page.getByRole("button", { name: "Places", exact: true });
    await expect(places).toHaveAttribute("aria-disabled", "true");
    await expect(places).toHaveAttribute("title", /hidden while you look back in time/);
  }
  const start = await canvasBytes(page);
  await time.fill("5");
  await expect(page.getByTestId("plates-tag")).toContainText(/\d+ million years ago/);
  const middle = await canvasBytes(page);
  await time.fill("10");
  await expect(page.getByTestId("plates-tag")).toHaveText(/^Today/);
  const present = await canvasBytes(page);
  // The continents moved: three different pictures.
  expect(new Set([start, middle, present]).size).toBe(3);
  // The present is frozen: the last step is the end of the slider.
  await expect(time).toHaveAttribute("max", "10");
  await noSidewaysScroll(page);
});

test("A plate's direction and speed can be set and kept; a new roll leaves a kept plate alone", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Tectonics plate", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  // The plates: a count, and each one's compass direction and speed.
  const count = page.getByRole("slider", { name: "Plates", exact: true });
  await expect(count).toHaveValue("10");
  // Folding and opening the key (a control that lies over the map) never picks the plate under it.
  await expect(page.locator(".ww-plate details[open]")).toHaveCount(0);
  await page.locator(".ww-map").scrollIntoViewIfNeeded();
  const plain = await canvasBytes(page);
  const keySummary = page.locator(".ww-legend summary");
  const keyOpen = () =>
    page.locator(".ww-legend").evaluate((el) => (el as HTMLDetailsElement).open);
  const wasOpen = await keyOpen();
  await keySummary.click();
  await expect.poll(keyOpen).toBe(!wasOpen);
  await keySummary.click();
  await expect.poll(keyOpen).toBe(wasOpen);
  await expect(page.locator(".ww-plate details[open]")).toHaveCount(0);
  await expect.poll(() => canvasBytes(page)).toBe(plain);
  // A click on a plate on the map opens its row (one row at a time) and outlines the plate; the
  // page does not scroll the map out of sight to show the row.
  const spotNow = async () => {
    const globe = (await page.locator(".ww-canvas").boundingBox())!;
    return { x: globe.x + globe.width * 0.5, y: globe.y + globe.height * 0.3 };
  };
  const spot = await spotNow();
  await page.mouse.click(spot.x, spot.y);
  const opened = page.locator(".ww-plate details[open]");
  await expect(opened).toHaveCount(1);
  await expect.poll(() => canvasBytes(page)).not.toBe(plain);
  await expect(page.locator(".ww-map")).toBeInViewport({ ratio: 0.99 });
  const outlined = await canvasBytes(page);
  // The row is below the fold (the map stayed whole), and a small button on the map says so: it
  // names the plate, it is a real button (so the keyboard reaches it), and it takes the person to
  // the row, which is then in sight and has the focus; the button goes when the row is seen.
  const summary = opened.locator("summary");
  const inSight = () =>
    summary.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight - 64;
    });
  const chipBtn = page.getByTestId("plate-chip");
  let sawChip = false;
  if (!(await inSight())) {
    sawChip = true;
    await expect(chipBtn).toBeVisible();
    await expect(chipBtn).toHaveAccessibleName(/^Plate \d+ · see in list$/);
    expect(await chipBtn.evaluate((el) => el.tagName)).toBe("BUTTON");
    const mapAt = (await page.locator(".ww-map").boundingBox())!;
    const chipAt = (await chipBtn.boundingBox())!;
    // It sits on the map, inside it.
    expect(chipAt.x).toBeGreaterThanOrEqual(mapAt.x - 1);
    expect(chipAt.x + chipAt.width).toBeLessThanOrEqual(mapAt.x + mapAt.width + 1);
    expect(chipAt.y).toBeGreaterThanOrEqual(mapAt.y - 1);
    expect(chipAt.y + chipAt.height).toBeLessThanOrEqual(mapAt.y + mapAt.height + 1);
    // It does not lie over the map's caption (a phone's is narrow).
    const capAt = (await page.getByTestId("plates-tag").boundingBox())!;
    expect(
      capAt.x < chipAt.x + chipAt.width &&
        chipAt.x < capAt.x + capAt.width &&
        capAt.y < chipAt.y + chipAt.height &&
        chipAt.y < capAt.y + capAt.height,
      JSON.stringify({ capAt, chipAt }),
    ).toBe(false);
    await chipBtn.focus();
    await page.keyboard.press("Enter");
    await expect(summary).toBeFocused();
    expect(await inSight()).toBe(true);
    await expect(chipBtn).toHaveCount(0);
    // Back to the map: the plate is still open, and the row is in sight, so there is no button.
    await page.locator(".ww-map").scrollIntoViewIfNeeded();
  } else await expect(chipBtn).toHaveCount(0);
  if (info.project.name !== "phone") expect(sawChip, "the button shows on a desktop").toBe(true);
  await page.locator(".ww-map").scrollIntoViewIfNeeded();
  // A click on the open plate folds its row and takes the outline away.
  const again = await spotNow();
  await page.mouse.click(again.x, again.y);
  await expect(page.locator(".ww-plate details[open]")).toHaveCount(0);
  await expect.poll(() => canvasBytes(page)).toBe(plain);
  await page.mouse.click(again.x, again.y);
  await expect(opened).toHaveCount(1);
  await expect.poll(() => canvasBytes(page)).toBe(outlined);
  // Opening another row from the list closes the first and moves the outline.
  const openIndex = await opened.evaluate((el) => el.parentElement!.getAttribute("data-plate"));
  const other = page.locator(`.ww-plate:not([data-plate="${openIndex}"])`).last();
  await other.locator("summary").click();
  await expect(page.locator(".ww-plate details[open]")).toHaveCount(1);
  await expect(other.locator("details")).toHaveAttribute("open", "");
  // Folding it again leaves no row open.
  await other.locator("summary").click();
  await expect(page.locator(".ww-plate details[open]")).toHaveCount(0);
  const first = page.locator(".ww-plate").first();
  await first.locator("summary").click();
  const direction = first.getByRole("slider", { name: /direction/ });
  const speed = first.getByRole("slider", { name: /speed/ });
  await direction.fill("90");
  await speed.fill("7");
  await expect(chip(page, "Tectonic plates")).toHaveText("Out of date");
  await (await runBar(page, /Run Tectonic plates/)).click();
  await keep(page);
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  const row = page.locator(".ww-plate").first();
  await expect(row.locator(".ww-plate-sum")).toContainText("7.0 cm a year, E");
  // Keep it, roll again: the plate stays as it was.
  const folded = !(await row.locator("details").evaluate((el) => (el as HTMLDetailsElement).open));
  if (folded) await row.locator("summary").click();
  await row.getByRole("button", { name: /Keep when rolling/ }).click();
  await expect(row.locator(".ww-plate-sum")).toContainText("kept");
  await page.getByRole("button", { name: "Roll the plates again" }).click();
  await (await runBar(page, /Run Tectonic plates/)).click();
  await keep(page);
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  await expect(page.locator(".ww-plate").first().locator(".ww-plate-sum")).toContainText(
    "7.0 cm a year, E",
  );
  // Fewer plates: the stage is out of date, and the number is read back.
  await count.fill("6");
  await expect(chip(page, "Tectonic plates")).toHaveText("Out of date");
  await pickStage(page, info, "Heights");
  await expect(page.locator(".ww-stale-note")).toBeVisible();
});

test("Heights and landmarks read the plates, and Turn plates off gives the old world back", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const project = await ownProject(page, "Tectonics down", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await pickLayer(page, "Height");
  // Looked at with the same stage picked each time, so the map is the same size each time.
  await pickStage(page, info, "Heights");
  const before = await canvasBytes(page);
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  await (await runBar(page, /Run what.s out of date/)).click();
  await keep(page);
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await pickLayer(page, "Height");
  await pickStage(page, info, "Heights");
  expect(await canvasBytes(page)).not.toBe(before);
  // Landmarks now include volcanoes (from the arcs and the hotspot chains).
  await pickStage(page, info, "Landmarks");
  await expect(page.getByText(/Volcano/).first()).toBeAttached({ timeout: 10_000 });
  // Turn it off again: the same settings give the same heights as before.
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn plates off" }).click();
  await (await runBar(page, /Run what.s out of date/)).click();
  await keep(page);
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await pickLayer(page, "Height");
  await pickStage(page, info, "Heights");
  expect(await canvasBytes(page)).toBe(before);
});

test("The brush draws a plate by hand, and the plates are made again when the stroke ends", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const project = await ownProject(page, "Tectonics brush", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, info, "Tectonic plates");
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  const brush = page
    .getByRole("group", { name: "Pointer tool" })
    .getByRole("button", { name: /^Brush/ });
  await brush.click();
  await expect(brush).toHaveAttribute("aria-pressed", "true");
  // The brush has one mode here, and a plate to paint.
  await expect(
    page.getByRole("group", { name: "Brush mode" }).getByRole("button", { name: "Draw a plate" }),
  ).toBeVisible();
  await page.getByLabel("Plate to draw").selectOption("3");
  await page.getByLabel("Brush size").fill("900");
  const map = (await page.locator(".ww-canvas").boundingBox())!;
  const y = map.y + map.height * 0.5;
  const x0 = map.x + map.width * 0.34;
  const x1 = map.x + map.width * 0.62;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 10, y, { steps: 2 });
  await page.mouse.up();
  // The stroke is one hand edit, the plates are made again at once, and what reads them is out of date.
  await expect(page.getByRole("region", { name: "By hand on Tectonic plates" })).toContainText(
    "1 brush stroke",
  );
  await expect(chip(page, "Tectonic plates")).toHaveText(/Edited by hand|Generated/, {
    timeout: 30_000,
  });
  await expect(chip(page, "Heights")).toHaveText("Out of date");
  await expect.poll(() => currentLayer(page)).toBe("Plates");
});
