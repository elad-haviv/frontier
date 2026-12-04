import { expect, type Page, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { defaultInputs, serialiseInputs, updateInputs } from "../src/wizard/core/worldState.ts";
import { editSystem } from "../src/wizard/system/link.ts";
import { addMoon, patchMoon } from "../src/wizard/system/moons.ts";

/**
 * A moon as a world of its own (World Wizard, FW-11): "Open as a world" in a round moon's editor
 * (System, Moons), its surface with the four stages it has and the others shown as not for this
 * world with their reason, the read-only Moon card, the switcher between the planet and its moons,
 * a moon too small to be round, and the planet's own surface left exactly as it was. Runs at phone
 * and desktop size. With FW11_SHOTS=<folder> it also saves the screenshots used to review it.
 */

const SHOTS = process.env["FW11_SHOTS"];
if (SHOTS) test.use({ deviceScaleFactor: 2 });

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `moonw-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Moon world ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

/** A world with a round moon (Selene, like ours) and a rock too small to be round (Pebble). */
function seedInputs(): Record<string, unknown> {
  const w = updateInputs(defaultInputs(31415, "Aldoria"), (d) => {
    editSystem(d, (s) => {
      const a = addMoon(s, d.seed, s.hostId, { semiMajorKm: 384400 })!;
      const b = addMoon(s, d.seed, s.hostId, { semiMajorKm: 900000 })!;
      patchMoon(s, a, { name: "Selene", radiusKm: 1737 });
      patchMoon(s, b, { name: "Pebble", radiusKm: 40, type: "rocky" });
    });
  });
  return JSON.parse(serialiseInputs(w)) as Record<string, unknown>;
}

interface Saved {
  planet: unknown;
  stages: { crust: unknown; height: unknown };
  moonWorlds?: Record<string, { stages: { crust: { craters?: string } } }>;
  seed: number;
}

async function saved(page: Page, slug: string, id: string): Promise<Saved> {
  const res = await page.request.get(`/api/p/${slug}/worlds/${id}`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { world: { inputs: Saved } }).world.inputs;
}

const shot = async (page: Page, name: string, phone: boolean): Promise<void> => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/r3-${phone ? "phone" : "desktop"}-${name}.png` });
};

/** The button that opens the menu of bodies: in the breadcrumb, and under the title on a phone. */
const bodyMenu = (page: Page, phone: boolean) =>
  phone
    ? page.getByRole("button", { name: /^Switch body/ })
    : page.getByRole("button", { name: /^(Selene|Brevia|Aldoria)/ }).first();

/** A stage's button in the pipeline (a row on a wide screen, a numbered dot on a phone). */
const stageButton = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^\\d+ ${title},`) });

test("a moon is opened as a world, has four stages and says why the others are not for it", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Aldoria", inputs: seedInputs() },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  const sep = url.includes("?") ? "&" : "?";

  await test.step("a round moon offers to be opened as a world", async () => {
    await page.goto(`${url}${sep}level=system&stage=moons`);
    await page.locator("[data-moon-id]", { hasText: "Selene" }).click();
    const block = page.getByTestId("moon-surface");
    await expect(block).toBeVisible();
    await expect(block.getByRole("heading", { name: "Its surface" })).toBeVisible();
    await expect(block.getByRole("button", { name: "Open as a world" })).toBeVisible();
    await block.scrollIntoViewIfNeeded();
    await shot(page, "1-moon-editor-open-as-a-world", phone);
  });

  await test.step("a moon too small to be round says so and cannot be opened", async () => {
    await page.locator("[data-moon-id]", { hasText: "Pebble" }).click();
    await expect(page.getByTestId("moon-too-small")).toContainText("Too small to be round");
    await expect(page.getByRole("button", { name: "Open as a world" })).toHaveCount(0);
    await page.getByTestId("moon-surface").scrollIntoViewIfNeeded();
    await shot(page, "5-too-small-moon", phone);
    await page.locator("[data-moon-id]", { hasText: "Selene" }).click();
  });

  await test.step("opening it shows its own surface: four stages built, the rest dashed with a reason", async () => {
    await page.getByRole("button", { name: "Open as a world" }).click();
    await expect(page).toHaveURL(/moon=/);
    await expect(page.getByTestId("moon-name")).toHaveText("Selene");
    for (const t of ["Ground", "Heights", "Heat and cold", "Landmarks"]) {
      await expect(stageButton(page, t)).toBeVisible();
      await expect(stageButton(page, t)).toContainText(/Generated|Edited/, { timeout: 60_000 });
    }
    // The planet's own stages that a moon has no use for are shown, dashed, with why.
    const water = page.locator('[data-unavailable="water"]');
    // On a phone the seven are folded into one line until it is opened.
    if (phone) await page.getByTestId("not-here-fold").locator("summary").click();
    await expect(water).toBeVisible();
    await expect(water).toContainText("With no air there is no rain, so no rivers or seas.");
    await expect(page.locator('[data-unavailable="biomes"]')).toContainText("nothing grows");
    await expect(page.locator('[data-unavailable="life"]')).toContainText("Nothing lives");
    // Regions, sites, travel and Make maps are not offered on a moon yet.
    await expect(page.getByRole("button", { name: "Regions" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Make maps…" })).toHaveCount(0);
    // The map's layers are the ones a moon has.
    const layers = page.getByRole("group", { name: "Layers" });
    if ((await layers.count()) > 0) {
      await expect(layers.getByRole("button", { name: "Heat and cold" })).toBeVisible();
      await expect(layers.getByRole("button", { name: "Rainfall" })).toHaveCount(0);
    }
    await noSidewaysScroll(page);
    await water.scrollIntoViewIfNeeded();
    await shot(page, "2-moon-surface-dashed-stages", phone);
  });

  await test.step("the Moon card says what the surface is built from, and cannot be edited here", async () => {
    await page.getByRole("button", { name: "Moon card" }).first().click();
    const card = page.getByTestId("moon-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Gravity");
    await expect(card).toContainText("Its day");
    await expect(card).toContainText("Aldoria in its sky");
    await expect(card.getByRole("slider")).toHaveCount(0);
    await shot(page, "3-moon-card", phone);
  });

  await test.step("a change on the moon is its own, and is saved with the world", async () => {
    await stageButton(page, "Ground").click();
    await page.getByRole("group", { name: "Craters" }).getByText("Many", { exact: true }).click();
    await expect(stageButton(page, "Ground")).toContainText("Out of date");
    await expect
      .poll(
        async () =>
          Object.values((await saved(page, slug, id)).moonWorlds ?? {})[0]?.stages.crust.craters,
      )
      .toBe("many");
  });

  await test.step("the switcher goes back to the planet, whose surface is exactly as it was", async () => {
    await bodyMenu(page, phone).click();
    await shot(page, "4-switcher", phone);
    await page.getByRole("menuitemradio", { name: /Aldoria \(planet\)/ }).click();
    await expect(page).not.toHaveURL(/moon=/);
    await expect(page.getByLabel("World name")).toBeVisible();
    await expect(page.locator(".ww-stage", { hasText: "Land and sea" }).first()).toBeVisible();
    const now = await saved(page, slug, id);
    const seeded = seedInputs() as unknown as Saved;
    expect(now.seed).toBe(seeded.seed);
    expect(now.stages.crust).toEqual(seeded.stages.crust);
    expect(now.stages.height).toEqual(seeded.stages.height);
    expect(now.planet).toEqual(seeded.planet);
  });

  await test.step("a link to the moon opens it again, as it was left", async () => {
    const moonId = Object.keys((await saved(page, slug, id)).moonWorlds ?? {})[0]!;
    await page.goto(`${url}${sep}moon=${moonId}`);
    await expect(page.getByTestId("moon-name")).toHaveText("Selene");
    await expect(page.getByRole("radio", { name: "Many" }).first()).toBeChecked();
    // A link to a moon that is not there lands on the planet.
    await page.goto(`${url}${sep}moon=m99`);
    await expect(page.getByLabel("World name")).toBeVisible();
    await expect(page).not.toHaveURL(/moon=/);
  });
});

/** Two round moons: Selene and Phobe. */
function twoMoons(): Record<string, unknown> {
  const w = updateInputs(defaultInputs(27182, "Brevia"), (d) => {
    editSystem(d, (s) => {
      const a = addMoon(s, d.seed, s.hostId, { semiMajorKm: 384400 })!;
      const b = addMoon(s, d.seed, s.hostId, { semiMajorKm: 700000 })!;
      patchMoon(s, a, { name: "Selene", radiusKm: 1737 });
      patchMoon(s, b, { name: "Phobe", radiusKm: 900, type: "rocky" });
    });
  });
  return JSON.parse(serialiseInputs(w)) as Record<string, unknown>;
}

test("a moon's screens say what is true of a moon, and keep the shared history honest", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, `${info.project.name}-r2`);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Brevia", inputs: twoMoons() },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  const sep = url.includes("?") ? "&" : "?";

  await test.step("opening a surface says it keeps the moon, and no longer says 'first release'", async () => {
    await page.goto(`${url}${sep}level=system&stage=moons`);
    await page.locator("[data-moon-id]", { hasText: "Selene" }).click();
    const block = page.getByTestId("moon-surface");
    await expect(block).toContainText("Air and water come later");
    await expect(block).not.toContainText("First release");
    await expect(page.getByTestId("moon-keep-note")).toContainText("Keep this moon");
    await page.getByRole("button", { name: "Open as a world" }).click();
    await expect(page).toHaveURL(/moon=/);
    await expect(stageButton(page, "Ground")).toContainText(/Generated|Edited/, {
      timeout: 60_000,
    });
  });

  await test.step("an address with a level the wizard does not have is the surface, and says so", async () => {
    const moonId = new URL(page.url()).searchParams.get("moon")!;
    await page.goto(`${url}${sep}moon=${moonId}&level=regions`);
    await expect(page.getByTestId("moon-name")).toHaveText("Selene");
    await expect(page).not.toHaveURL(/level=/);
    await expect(page).toHaveURL(/moon=/);
  });

  await test.step("the not-for-this-world stages fold into one line on a phone", async () => {
    const fold = page.getByTestId("not-here-fold");
    if (phone) {
      await expect(fold).toBeVisible();
      await expect(fold.locator("summary")).toHaveText("7 stages not for this world");
      await expect(page.locator('[data-unavailable="water"]')).toBeHidden();
      await fold.locator("summary").click();
      await expect(page.locator('[data-unavailable="water"]')).toBeVisible();
      await fold.locator("summary").click();
    } else {
      await expect(fold).toHaveCount(0);
      await expect(page.locator('[data-unavailable="water"]')).toBeVisible();
    }
  });

  await test.step("Heat and cold shows noon and midnight, not seasons", async () => {
    // On the Ground layer there is no time of day to choose.
    await expect(page.getByTestId("day-bar")).toHaveCount(0);
    await shot(page, "ground-view", phone);
    await stageButton(page, "Heat and cold").click();
    await expect(stageButton(page, "Heat and cold")).toContainText(/Generated|Edited/, {
      timeout: 60_000,
    });
    const day = page.getByTestId("day-bar");
    await expect(day).toBeVisible();
    await expect(page.getByLabel("Season")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play through the months" })).toHaveCount(0);
    await expect(page.getByText("Average over a whole day")).toBeVisible();
    await shot(page, "heat-average", phone);
    await day.getByRole("button", { name: "Noon" }).click();
    await expect(page.getByText(/Noon, at the hottest/)).toBeVisible();
    await shot(page, "heat-noon", phone);
    await day.getByRole("button", { name: "Midnight" }).click();
    await expect(page.getByText(/Midnight, at the coldest/)).toBeVisible();
    await shot(page, "heat-midnight", phone);
    await day.getByRole("button", { name: "Average" }).click();
  });

  await test.step("the Landmarks stage does not point to a Name button a moon has not got", async () => {
    await stageButton(page, "Landmarks").click();
    await expect(page.getByText(/Naming the moon's landmarks comes later/).first()).toBeVisible();
    await expect(page.getByText(/Places panel/)).toHaveCount(0);
  });

  await test.step("the flat map of a moon", async () => {
    await page.getByRole("button", { name: "Flat", exact: true }).click();
    await stageButton(page, "Ground").click();
    await page.waitForTimeout(800);
    await shot(page, "flat-map", phone);
    await page.getByRole("button", { name: "Globe", exact: true }).click();
  });

  await test.step("undo names the step and the body it was on", async () => {
    await stageButton(page, "Ground").click();
    await page.getByRole("group", { name: "Craters" }).getByText("Few", { exact: true }).click();
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toHaveAttribute("title", /Undo: Selene: Craters/);
    // Back on the planet, undoing a step that was on the moon says so.
    await bodyMenu(page, phone).click();
    await page.getByRole("menuitemradio", { name: /Brevia \(planet\)/ }).click();
    await expect(page.getByLabel("World name")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator('.ww-sr[role="status"]')).toContainText("Undone: Selene: Craters");
    await expect(page.locator('.ww-sr[role="status"]')).toContainText("That step was on a moon");
    await page.getByRole("button", { name: "Redo" }).click();
  });

  await test.step("the switcher is a menu: it takes the keys in, marks where you are, moves with arrows", async () => {
    const moonId = Object.keys((await saved(page, slug, id)).moonWorlds ?? {})[0]!;
    await page.goto(`${url}${sep}moon=${moonId}`);
    await expect(page.getByTestId("moon-name")).toHaveText("Selene");
    const open = bodyMenu(page, phone);
    await open.click();
    const here = page.getByRole("menuitemradio", { name: /Selene/ });
    await expect(here).toHaveAttribute("aria-checked", "true");
    await expect(here).toBeFocused();
    await expect(page.getByRole("menuitemradio", { name: /Brevia \(planet\)/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("menuitemradio", { name: /Brevia \(planet\)/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(here).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
    await expect(open).toBeFocused();
  });

  await test.step("making moons again asks first when a moon with a surface is not kept", async () => {
    await page.goto(`${url}${sep}level=system&stage=moons`);
    await page.locator("[data-moon-id]", { hasText: "Selene" }).click();
    const keep = page.getByRole("checkbox", { name: /Keep this moon/ });
    await expect(keep).toBeChecked();
    await keep.uncheck();
    await page.getByRole("button", { name: "Make moons", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Make moons again?" });
    await expect(ask).toContainText("Selene");
    await expect(ask).toContainText("its surface");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("[data-moon-id]", { hasText: "Selene" })).toBeVisible();
    await keep.check();
  });

  await test.step("removing a moon with a surface says so, offers Undo and does not open another moon", async () => {
    await page.locator("[data-moon-id]", { hasText: "Selene" }).click();
    await page.getByRole("button", { name: "Remove moon" }).click();
    const said = page.getByTestId("moon-removed");
    await expect(said).toContainText("Selene and its surface removed.");
    await expect(page.getByTestId("moon-surface")).toHaveCount(0);
    await shot(page, "moon-removed", phone);
    await said.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator("[data-moon-id]", { hasText: "Selene" })).toBeVisible();
    await expect(said).toHaveCount(0);
  });
});
