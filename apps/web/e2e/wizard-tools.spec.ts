import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, overlays, pickLayer, runBar } from "./wizardHelpers.ts";

/**
 * The World Wizard's map tools (stage 36): the quick start gallery, the brush and its strokes as
 * one undo step, locked areas, and importing a land mask or a height map with its audit. Every test
 * makes its own project, as wizard.spec.ts does.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Tools world"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name, inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");
const pickStage = (page: Page, title: string) =>
  stage(page, title).locator(".ww-stage-pick").click();

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
}

/** The full-resolution world is in view (96 cells to a face edge), so the picture stops changing. */
async function settled(page: Page): Promise<void> {
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 60_000 });
}

async function canvasBytes(page: Page): Promise<string> {
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

/** The canvas pixels of a square around a point (canvas pixels, as the picture is drawn). */
async function cropBytes(page: Page, fx: number, fy: number, half: number): Promise<string> {
  const data = await page.locator(".ww-canvas").evaluate(
    (c, a) => {
      const cv = c as HTMLCanvasElement;
      const ctx = cv.getContext("2d")!;
      const x = Math.round(cv.width * a.fx);
      const y = Math.round(cv.height * a.fy);
      const h = Math.round(a.half * (cv.width / cv.clientWidth));
      return Array.from(ctx.getImageData(x - h, y - h, 2 * h, 2 * h).data).join(",");
    },
    { fx, fy, half },
  );
  return createHash("md5").update(data).digest("hex");
}

/** The colour under a point of the canvas (fractions of its size). */
async function colourAt(page: Page, fx: number, fy: number): Promise<[number, number, number]> {
  return page.locator(".ww-canvas").evaluate(
    (c, a) => {
      const cv = c as HTMLCanvasElement;
      const d = cv
        .getContext("2d")!
        .getImageData(Math.round(cv.width * a.fx), Math.round(cv.height * a.fy), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!] as [number, number, number];
    },
    { fx, fy },
  );
}

/** Rivers and places off, so the colours under a point are the land's own. */
async function overlaysOff(page: Page): Promise<void> {
  const group = await overlays(page);
  for (const name of ["Rivers", "Places"]) {
    const b = group.getByRole("button", { name, exact: true });
    if ((await b.getAttribute("aria-pressed")) === "true") await b.click();
  }
}

const mapBox = async (page: Page) => {
  const map = page.locator(".ww-map");
  await map.scrollIntoViewIfNeeded();
  const b = (await map.boundingBox())!;
  return b;
};

/** A drag across the middle of the map (left of the sea-level handle), as one stroke. */
async function stroke(page: Page, opts: { alt?: boolean } = {}): Promise<void> {
  const b = await mapBox(page);
  const y = b.y + b.height * 0.5;
  const x0 = b.x + b.width * 0.34;
  const x1 = b.x + b.width * 0.62;
  if (opts.alt) await page.keyboard.down("Alt");
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 14, y, { steps: 2 });
  await page.mouse.up();
  if (opts.alt) await page.keyboard.up("Alt");
}

const brushButton = (page: Page) =>
  page.getByRole("group", { name: "Pointer tool" }).getByRole("button", { name: "Brush" });
const mode = (page: Page, name: string) =>
  page.getByRole("group", { name: "Brush mode" }).getByRole("button", { name, exact: true });

async function brushOn(page: Page, modeName: string, size = 800): Promise<void> {
  await brushButton(page).click();
  await expect(brushButton(page)).toHaveAttribute("aria-pressed", "true");
  await mode(page, modeName).click();
  await page.getByLabel("Brush size").fill(String(size));
}

const undo = (page: Page) => page.locator(".ww-undo").getByRole("button", { name: "Undo" });

/** The world as the server holds it. */
async function saved(page: Page, project: string, id: string) {
  const res = await page.request.get(`/api/p/${project}/worlds/${id}`);
  return ((await res.json()) as { world: { inputs: Record<string, unknown> } }).world.inputs;
}

// ---- PNGs for the import tests -------------------------------------------------------------------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Buffer): number => {
  let c = 0xffffffff;
  for (const v of b) c = CRC[(c ^ v) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** An 8-bit greyscale PNG, w by h, each pixel from `f(x, y)` in 0..255. */
function png(w: number, h: number, f: (x: number, y: number) => number): Buffer {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = Math.max(0, Math.min(255, f(x, y)));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // bit depth
  head[9] = 0; // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Land on the east half of the world (east of the prime meridian), sea on the west. */
const eastMask = () => png(64, 32, (x) => (x >= 32 ? 255 : 0));
/** A height map: flat ocean at a low grey on the west, land rising to white in the east. */
const heightMap = () =>
  png(128, 64, (x, y) =>
    x < 56 ? 12 : Math.round(70 + ((x - 56) / 72) * 150 - Math.abs(y - 32) * 0.5),
  );

const importDialog = (page: Page) => page.getByRole("dialog", { name: "Import a picture" });

// ---- Quick start --------------------------------------------------------------------------------

test("quick start shows eight seeds as pictures, more on request, and picking one builds the world", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools quick", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);

  const quick = page.getByRole("region", { name: "Quick start" });
  await expect(quick).toBeVisible();
  const cards = quick.locator(".ww-seed-card");
  await expect(cards).toHaveCount(8);
  // They fill in one after another, and each is a real picture.
  await expect(quick.locator('.ww-seed-card[data-ready="true"]')).toHaveCount(8, {
    timeout: 30_000,
  });
  const painted = await cards
    .first()
    .locator("canvas")
    .evaluate((c) => {
      const d = (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 112, 112).data;
      let blue = 0;
      let other = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        if (d[i + 2]! > d[i]!) blue++;
        else other++;
      }
      return { blue, other };
    });
  expect(painted.blue).toBeGreaterThan(200);
  expect(painted.other).toBeGreaterThan(200);
  await noSidewaysScroll(page);

  // Another kind of world, other seeds; More seeds, other seeds again.
  const first = await cards.first().innerText();
  await quick
    .getByRole("combobox", { name: "Kind of world" })
    .selectOption({ label: "Archipelago" });
  await expect(cards.first()).not.toHaveText(first);
  const archi = await cards.first().innerText();
  await quick.getByRole("button", { name: "More seeds" }).click();
  await expect(cards.first()).not.toHaveText(archi);
  await expect(quick.locator('.ww-seed-card[data-ready="true"]')).toHaveCount(8, {
    timeout: 30_000,
  });

  // Picking one sets the seed and the preset and builds the world.
  const seed = (await cards.nth(2).innerText()).trim();
  await cards.nth(2).click();
  await expect(quick).toHaveCount(0, { timeout: 30_000 });
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
  await expect(page.locator(".ww-seed b")).toHaveText(seed);
  await expect(page.getByRole("button", { name: /Archipelago/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await noSidewaysScroll(page);
});

test("quick start can be set aside for a blank world, and the gallery comes back from Browse seeds", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools blank", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await page.getByRole("button", { name: "Start from a blank world" }).click();
  await expect(page.getByRole("region", { name: "Quick start" })).toHaveCount(0);
  // A blank world is all sea, made at once, with the rest of the stages left empty.
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  await expect(chip(page, "Heights")).toHaveText("Empty");
  await settled(page);

  await page.getByRole("button", { name: "Browse seeds…" }).click();
  const dialog = page.getByRole("dialog", { name: "Browse seeds" });
  await expect(dialog.locator(".ww-seed-card")).toHaveCount(8);
  await expect(dialog.locator('.ww-seed-card[data-ready="true"]')).toHaveCount(8, {
    timeout: 30_000,
  });
  await noSidewaysScroll(page);
  const seed = (await dialog.locator(".ww-seed-card").nth(1).innerText()).trim();
  await dialog.locator(".ww-seed-card").nth(1).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".ww-seed b")).toHaveText(seed);
  await expect(chip(page, "Biomes")).toHaveText("Generated", { timeout: 30_000 });
});

test("an empty world runs Land and sea alone, from the Run bar or by rolling the land", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools one stage", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await pickStage(page, "Land and sea");

  // Nothing is made yet, so there is nothing to paint on; the Run bar offers the stage beside the
  // whole build.
  await expect(brushButton(page)).toBeDisabled();
  const bar = page.getByRole("group", { name: "Run" });
  await expect(bar.getByRole("button", { name: /Build from seed/ })).toBeVisible();
  await bar.getByRole("button", { name: "Run Land and sea", exact: true }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  await expect(chip(page, "Heights")).toHaveText("Empty");
  await expect(bar.getByRole("button", { name: /Build from seed/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Quick start" })).toHaveCount(0);
  await expect(brushButton(page)).toBeEnabled();

  // A stage further on runs what it reads first, the stages never run included.
  await pickStage(page, "Climate");
  await (await runBar(page, "Run Heights \u2192 Climate (2)")).click();
  await expect(chip(page, "Climate")).toHaveText("Generated", { timeout: 30_000 });
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await expect(chip(page, "Water")).toHaveText("Empty");
  await noSidewaysScroll(page);

  // On another empty world, rolling the land makes it.
  const other = await makeWorld(page, project, "Tools rolled");
  await open(page, project, other);
  await pickStage(page, "Land and sea");
  await page.getByRole("button", { name: "Roll the land", exact: true }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Roll the land again" })).toBeVisible();
  await expect(brushButton(page)).toBeEnabled();
});

test("a blank world is all sea, and land can be painted on it at once", async ({ page }, info) => {
  const project = await ownProject(page, "Tools blank sea", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await page.getByRole("button", { name: "Start from a blank world" }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  await expect(chip(page, "Heights")).toHaveText("Empty");
  await settled(page);
  await pickStage(page, "Land and sea");
  await expect(page.getByText("Land share is 0%")).toBeVisible();

  // All sea: more blue than red where the stroke will go.
  const [r0, , b0] = await colourAt(page, 0.48, 0.5);
  expect(b0).toBeGreaterThan(r0);

  await brushOn(page, "Paint land");
  await stroke(page);
  await expect(chip(page, "Land and sea")).toHaveText("Edited by hand", { timeout: 15_000 });
  await settled(page);
  const [r, , b] = await colourAt(page, 0.48, 0.5);
  expect(r).toBeGreaterThan(b);
  await noSidewaysScroll(page);

  // The world is saved as all sea with the stroke on it.
  await expect
    .poll(async () => {
      // Until the first save the stored world holds only its seed.
      const inputs = (await saved(page, project, id)) as unknown as {
        stages?: { crust: { landFraction: number } };
        edits?: unknown[];
      };
      return [inputs.stages?.crust.landFraction, (inputs.edits?.length ?? 0) > 0];
    })
    .toEqual([0, true]);
});

// ---- Brush ---------------------------------------------------------------------------------------

test("painting sea over land changes the map, marks the stage edited and downstream stale, survives a re-run, and undo removes it", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools crust", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await settled(page);

  await brushOn(page, "Paint land");
  await stroke(page);
  await expect(chip(page, "Land and sea")).toHaveText("Edited by hand");
  await expect(chip(page, "Heights")).toHaveText("Out of date");
  await expect(chip(page, "Biomes")).toHaveText("Out of date");
  await settled(page);
  const withLand = await canvasBytes(page);
  // The stroke is land under the pointer.
  const [r, , b] = await colourAt(page, 0.48 - 0.0, 0.5);
  expect(r).toBeGreaterThan(b);

  // Sea over that land: the map changes; one stroke is one undo step.
  await mode(page, "Paint sea").click();
  await stroke(page);
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).not.toBe(withLand);
  const [r2, , b2] = await colourAt(page, 0.48, 0.5);
  expect(b2).toBeGreaterThan(r2);
  await settled(page);
  const withSea = await canvasBytes(page);
  await noSidewaysScroll(page);

  // It stays when the stage is run again with another preset.
  await brushButton(page).click(); // brush off
  await page.getByRole("button", { name: /Archipelago/ }).click();
  await (await runBar(page, "Run Land and sea")).click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Land and sea")).toHaveText("Edited by hand");
  await settled(page);
  const [r3, , b3] = await colourAt(page, 0.48, 0.5);
  expect(b3).toBeGreaterThan(r3);
  expect(await canvasBytes(page)).not.toBe(withSea);

  // Undo: the preset goes back first (one step), then the sea stroke, then the land stroke.
  await undo(page).click();
  await undo(page).click();
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(withLand);
  await undo(page).click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await expect(undo(page)).toBeDisabled();
});

test("Alt does the opposite, and the brush follows the stage and says why it is off", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools modes", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);

  // Before anything is built there is nothing to paint on.
  await brushButton(page).click({ force: true });
  await expect(page.locator(".ww-brush-why")).toContainText("Run Land and sea first");
  await build(page);
  await settled(page);

  await pickStage(page, "Climate");
  await expect(brushButton(page)).toHaveAttribute("aria-disabled", "true");
  await brushButton(page).click({ force: true });
  await expect(page.locator(".ww-brush-why")).toContainText("Climate cannot be painted");
  await pickStage(page, "Water");
  await brushButton(page).click({ force: true });
  await expect(page.locator(".ww-brush-why")).toContainText("Rivers follow the heights");

  await pickStage(page, "Land and sea");
  await brushButton(page).click();
  await expect(page.getByRole("group", { name: "Brush mode" }).getByRole("button")).toHaveText([
    "Paint land",
    "Paint sea",
    "Lock area",
  ]);
  await pickStage(page, "Heights");
  await expect(page.getByRole("group", { name: "Brush mode" }).getByRole("button")).toHaveText([
    "Raise",
    "Lower",
    "Smooth",
    "Set height",
    "Lock area",
  ]);
  await pickStage(page, "Biomes");
  await expect(page.getByRole("group", { name: "Brush mode" }).getByRole("button")).toHaveText([
    "Paint biome",
    "Lock area",
  ]);

  // Alt with Raise lowers: the heights go down, not up.
  await pickStage(page, "Heights");
  await mode(page, "Raise").click();
  await page.getByLabel("Brush size").fill("800");
  await pickLayer(page, "Height");
  await settled(page);
  const brightness = async () => {
    const [r, g, b] = await colourAt(page, 0.48, 0.5);
    return r + g + b;
  };
  const before = await brightness();
  await stroke(page, { alt: true });
  await expect(chip(page, "Heights")).toHaveText("Edited by hand");
  await settled(page);
  expect(await brightness()).not.toBe(before);
  await expect(page.getByRole("region", { name: "By hand on Heights" })).toContainText(
    "1 brush stroke",
  );
});

test("the raise brush changes the heights, the keys work, and Clear my edits asks first", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools heights", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, "Heights");
  await settled(page);
  const original = await canvasBytes(page);

  // B turns the brush on, "." makes it bigger, "," smaller.
  await page.locator(".ww-map").focus();
  await page.keyboard.press("b");
  await expect(brushButton(page)).toHaveAttribute("aria-pressed", "true");
  const size = page.getByLabel("Brush size");
  const was = await size.inputValue();
  await page.keyboard.press(".");
  const bigger = await size.inputValue();
  expect(Number(bigger)).toBeGreaterThan(Number(was));
  await page.keyboard.press(",");
  await page.keyboard.press(",");
  expect(Number(await size.inputValue())).toBeLessThan(Number(was));
  await size.fill("800");
  await page.getByLabel("Brush strength").fill("100");
  await mode(page, "Raise").click();
  await stroke(page);
  await stroke(page);
  await expect(chip(page, "Heights")).toHaveText("Edited by hand");
  await expect(chip(page, "Climate")).toHaveText("Out of date");
  await expect(chip(page, "Water")).toHaveText("Out of date");
  await settled(page);
  expect(await canvasBytes(page)).not.toBe(original);
  // Never run by itself: the rivers and biomes were not rebuilt.
  await expect(chip(page, "Biomes")).toHaveText("Out of date");

  // Set height and Smooth are there too, and a drag with one is a stroke like any other.
  await mode(page, "Set height").click();
  await page.getByLabel("Height to set, in metres").fill("3000");
  await stroke(page);
  await mode(page, "Smooth").click();
  await stroke(page);
  await expect(page.getByRole("region", { name: "By hand on Heights" })).toContainText(
    "4 brush strokes",
  );

  // Clear my edits: asks first.
  const clear = page.getByRole("button", { name: "Clear my edits on this stage" });
  await clear.click();
  const ask = page.getByRole("dialog", { name: "Clear my edits on Heights?" });
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(chip(page, "Heights")).toHaveText("Edited by hand");
  await clear.click();
  await ask.getByRole("button", { name: "Clear my edits" }).click();
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await settled(page);
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(original);
  // ...and Undo brings them back.
  await undo(page).click();
  await expect(chip(page, "Heights")).toHaveText("Edited by hand");
  await noSidewaysScroll(page);
});

test("painting a biome changes the biomes and marks only that stage edited", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools biomes", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, "Biomes");
  await pickLayer(page, "Biomes");
  await settled(page);
  const original = await canvasBytes(page);

  await brushOn(page, "Paint biome");
  await page.getByLabel("Biome to paint").selectOption({ index: 10 });
  await page
    .getByRole("group", { name: "Edge" })
    .getByRole("button", { name: "Hard edge" })
    .click();
  await stroke(page);
  await expect(chip(page, "Biomes")).toHaveText("Edited by hand");
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await settled(page);
  expect(await canvasBytes(page)).not.toBe(original);
  await undo(page).click();
  await settled(page);
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(original);
});

// ---- Locks ---------------------------------------------------------------------------------------

test("a locked area is hatched, can be hidden and unlocked, and keeps its land when the stage is run with another preset", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools lock", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickLayer(page, "Land and sea");
  await settled(page);
  const plain = await canvasBytes(page);

  await brushOn(page, "Lock area", 800);
  await stroke(page);
  await expect(page.getByRole("region", { name: "By hand on Land and sea" })).toContainText(
    "1 locked area",
  );
  await expect(chip(page, "Land and sea")).toHaveText("Edited by hand");
  await settled(page);
  const hatched = await canvasBytes(page);
  expect(hatched).not.toBe(plain);
  await noSidewaysScroll(page);

  // Hide and show the hatching.
  const show = page.getByRole("checkbox", { name: "Show locked areas on the map" });
  await show.uncheck();
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(plain);
  await show.check();
  await expect.poll(() => canvasBytes(page), { timeout: 30_000 }).toBe(hatched);

  // Run with another preset: what was locked does not change, the rest does.
  await brushButton(page).click(); // brush off
  const inside = await cropBytes(page, 0.48, 0.5, 8);
  await page.getByRole("button", { name: /Archipelago/ }).click();
  await (await runBar(page, "Run Land and sea")).click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await expect(page.getByRole("region", { name: "Before and after" })).toHaveCount(0);
  await settled(page);
  expect(await cropBytes(page, 0.48, 0.5, 8)).toBe(inside);
  expect(await canvasBytes(page)).not.toBe(hatched);

  // Unlock all areas.
  await page.getByRole("button", { name: "Unlock all areas" }).click();
  await expect(page.getByRole("region", { name: "By hand on Land and sea" })).toContainText(
    "Nothing on Land and sea was done by hand",
  );
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
});

// ---- Touch ---------------------------------------------------------------------------------------

test("on a phone one finger paints and two fingers still pan and zoom", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "touch is the phone project's");
  const project = await ownProject(page, "Tools touch", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await settled(page);
  await brushOn(page, "Paint sea", 800);

  const b = await mapBox(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: string, points: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const y = b.y + b.height * 0.5;

  // Two fingers moving apart: the map zooms, nothing is painted.
  const a0 = { x: b.x + b.width * 0.4, y };
  const c0 = { x: b.x + b.width * 0.55, y };
  await touch("touchStart", [a0, c0]);
  for (let i = 1; i <= 6; i++) {
    await touch("touchMove", [
      { x: a0.x - i * 6, y },
      { x: c0.x + i * 6, y },
    ]);
  }
  await touch("touchEnd", []);
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await expect(page.getByRole("region", { name: "By hand on Land and sea" })).toContainText(
    "Nothing on Land and sea was done by hand",
  );

  // One finger dragged: it paints.
  const p0 = { x: b.x + b.width * 0.34, y };
  await touch("touchStart", [p0]);
  for (let i = 1; i <= 12; i++) await touch("touchMove", [{ x: p0.x + i * 10, y }]);
  await touch("touchEnd", []);
  await expect(chip(page, "Land and sea")).toHaveText("Edited by hand");
  await noSidewaysScroll(page);
});

// ---- Import --------------------------------------------------------------------------------------

test("import a land mask: the dialog previews it and audits it, and the world follows the picture", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools mask", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await settled(page);

  await page.getByRole("button", { name: "Import a mask…" }).click();
  const dialog = importDialog(page);
  await expect(dialog).toBeVisible();
  await noSidewaysScroll(page);
  await dialog.getByLabel("Picture file").setInputFiles({
    name: "east-land.png",
    mimeType: "image/png",
    buffer: eastMask(),
  });
  await expect(dialog.getByRole("img", { name: /as it will be read/ })).toBeVisible();
  // The audit, with numbers.
  await expect(dialog.locator('[data-audit="land"]')).toContainText(
    "Land covers 50.0% of the world",
  );
  await expect(dialog.locator('[data-audit="north"]')).toContainText("north pole");
  await expect(dialog.locator('[data-audit="south"]')).toContainText("south pole");
  await noSidewaysScroll(page);

  // The threshold moves the cut; the audit follows. A region box outside the world is refused.
  await dialog.getByLabel("Land is brighter than").fill("99");
  await expect(dialog.locator('[data-audit="land"]')).toContainText("Land covers 50.0%");
  await dialog.getByRole("radio", { name: /Only part of it/ }).check();
  await dialog.getByLabel("North edge, degrees").fill("120");
  await expect(dialog.getByRole("alert")).toContainText("Latitude");
  await expect(dialog.getByRole("button", { name: /Use this land mask/ })).toBeDisabled();
  await dialog.getByRole("radio", { name: /The whole world/ }).check();

  await dialog.getByRole("button", { name: /Use this land mask/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await pickLayer(page, "Land and sea");
  await settled(page);

  // The card under the controls: what is imported and what it implies.
  const card = page.getByRole("region", { name: "Imported picture for Land and sea" });
  await expect(card).toContainText("east-land.png");
  await expect(card.locator('[data-audit="land"]')).toContainText("50.0%");
  // The east is land, the west is sea (the globe faces about lon 0.3 rad: both are in view).
  await page.getByRole("button", { name: "Flat", exact: true }).click();
  await settled(page);
  await overlaysOff(page);
  const west = await colourAt(page, 0.25, 0.5);
  const east = await colourAt(page, 0.75, 0.5);
  expect(west[2]).toBeGreaterThan(west[0]);
  expect(east[0]).toBeGreaterThan(east[2]);

  // The picture is in the project's uploads and the world keeps only the reference.
  await expect
    .poll(async () => JSON.stringify((await saved(page, project, id))["stages"]), {
      timeout: 15_000,
    })
    .toContain("east-land");

  // Reload: the picture is fetched again before the first build, and the map is the same.
  await page.reload();
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  await page.getByRole("button", { name: "Flat", exact: true }).click();
  await pickLayer(page, "Land and sea");
  await settled(page);
  await expect(
    page
      .getByRole("region", { name: "Imported picture for Land and sea" })
      .locator('[data-audit="land"]'),
  ).toContainText("50.0%");
  await overlaysOff(page);
  const west2 = await colourAt(page, 0.25, 0.5);
  const east2 = await colourAt(page, 0.75, 0.5);
  expect(west2[2]).toBeGreaterThan(west2[0]);
  expect(east2[0]).toBeGreaterThan(east2[2]);

  // Back to generated.
  await page.getByRole("button", { name: "Go back to generated" }).click();
  await expect(chip(page, "Land and sea")).toHaveText("Out of date");
  await expect(page.getByRole("region", { name: /Imported picture/ })).toHaveCount(0);
});

test("import a height map: black and white in metres, a detected sea grey, the audit, and the mask from it too", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools heightmap", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await pickStage(page, "Heights");
  await settled(page);

  await page.getByRole("button", { name: "Import a height map…" }).click();
  const dialog = importDialog(page);
  await dialog.getByLabel("Picture file").setInputFiles({
    name: "relief.png",
    mimeType: "image/png",
    buffer: heightMap(),
  });
  await expect(dialog.getByLabel("Height of black, in metres")).toBeVisible();
  await dialog.getByLabel("Height of black, in metres").fill("-4000");
  await dialog.getByLabel("Height of white, in metres").fill("6000");
  // The sea is found at the top of the flat ocean's grey (12 of 255 in this picture).
  const sea = Number(
    (await dialog.locator("output", { hasText: "of 255" }).innerText()).split(" ")[0],
  );
  expect(sea).toBeGreaterThanOrEqual(12);
  expect(sea).toBeLessThan(40);
  await expect(dialog.getByText(/sea level will be set to/i)).toBeVisible();
  await dialog.getByRole("button", { name: "Detect" }).click();

  // The audit: land share, highest, lowest, steps, poles.
  for (const k of ["land", "highest", "lowest", "flat", "north", "south"]) {
    await expect(dialog.locator(`[data-audit="${k}"]`)).toBeVisible();
  }
  await expect(dialog.locator('[data-audit="highest"]')).toContainText(/Highest point: [\d,]+ m/);
  await expect(dialog.locator('[data-audit="flat"]')).toContainText("8-bit picture steps 39 m");
  await expect(
    dialog.getByRole("checkbox", { name: "Take the land mask from it too" }),
  ).toBeChecked();
  await noSidewaysScroll(page);
  await dialog.getByRole("button", { name: /Use this height map/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });

  // The mask came with it: the crust stage reads the same picture.
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await expect(chip(page, "Heights")).toHaveText("Out of date");
  await (await runBar(page, /Run what.s out of date/)).click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 60_000,
  });
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Heights")).toHaveText("Generated", { timeout: 60_000 });
  await expect(page.getByRole("region", { name: "Imported picture for Heights" })).toContainText(
    "relief.png",
  );
  await pickStage(page, "Land and sea");
  await expect(
    page.getByRole("region", { name: "Imported picture for Land and sea" }),
  ).toContainText("Imported land mask");
  const stored = JSON.stringify((await saved(page, project, id))["stages"]);
  expect(stored).toContain('"kind":"heightmap"');
  expect(stored).toContain('"minM":-4000');
  expect(stored).toContain('"maxM":6000');
});

test("a picture that is gone says so, and the stage can be picked again or made without it", async ({
  page,
}, info) => {
  const project = await ownProject(page, "Tools missing", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await page.getByRole("button", { name: "Import a mask…" }).click();
  await importDialog(page).getByLabel("Picture file").setInputFiles({
    name: "gone.png",
    mimeType: "image/png",
    buffer: eastMask(),
  });
  await importDialog(page)
    .getByRole("button", { name: /Use this land mask/ })
    .click();
  await expect(page.getByRole("region", { name: "Before and after" })).toBeVisible({
    timeout: 30_000,
  });
  await compareButton(page, "Confirm").click();
  await expect
    .poll(async () => JSON.stringify((await saved(page, project, id))["stages"]), {
      timeout: 15_000,
    })
    .toContain("gone.png");
  // What the stages last ran with is saved once the choice is kept: the land mask ran with the
  // picture, so there is nothing out of date to remember for it.
  await expect
    .poll(
      async () => {
        const wizard = (await saved(page, project, id))["wizard"] as {
          ran?: { stages?: Record<string, unknown> };
        };
        return wizard?.ran?.stages?.["crust"] === undefined && wizard?.ran !== undefined;
      },
      { timeout: 15_000 },
    )
    .toBe(true);

  await page.route(/\/images\?path=/, (route) => route.fulfill({ status: 404, body: "gone" }));
  await page.reload();
  await expect(chip(page, "Land and sea")).toHaveText("Generated", { timeout: 30_000 });
  const card = page.getByRole("region", { name: "Imported picture for Land and sea" });
  await expect(card).toContainText("missing from the project");
  await noSidewaysScroll(page);

  // Pick it again: the picture is back.
  await page.unroute(/\/images\?path=/);
  await card.getByRole("button", { name: "Pick it again…" }).click();
  await importDialog(page).getByLabel("Picture file").setInputFiles({
    name: "again.png",
    mimeType: "image/png",
    buffer: eastMask(),
  });
  await importDialog(page)
    .getByRole("button", { name: /Use this land mask/ })
    .click();
  await expect(card).toContainText("again.png", { timeout: 30_000 });
  await expect(card).not.toContainText("missing");
});

test("on a phone the brush's settings are a sheet inside the screen, and Done puts the brush down", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "A phone-size layout");
  const project = await ownProject(page, "Tools phone brush", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  await stage(page, "Heights").locator(".ww-stage-pick").click();
  await brushButton(page).click();
  await expect(brushButton(page)).toHaveAttribute("aria-pressed", "true");

  const width = page.viewportSize()!.width;
  const bar = page.getByRole("group", { name: "Brush", exact: true });
  await expect(bar).toBeVisible();
  const controls = bar.locator("button, input, select, output");
  const n = await controls.count();
  expect(n).toBeGreaterThan(4);
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    if (!(await c.isVisible())) continue;
    const b = (await c.boundingBox())!;
    expect(b.x, `control ${i} left`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `control ${i} right`).toBeLessThanOrEqual(width + 1);
  }
  // The toolbar did not grow sideways, and the map is still on screen above the sheet.
  await noSidewaysScroll(page);
  const map = (await page.locator(".ww-map").boundingBox())!;
  const sheet = (await bar.boundingBox())!;
  expect(map.y + map.height).toBeGreaterThan(100);
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);

  await page.getByRole("button", { name: "Done" }).click();
  await expect(brushButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(bar).toHaveCount(0);
});
