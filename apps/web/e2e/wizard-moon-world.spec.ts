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
  await page.screenshot({ path: `${SHOTS}/${phone ? "phone" : "desktop"}-${name}.png` });
};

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
    await page
      .getByRole("button", { name: /^Selene/ })
      .first()
      .click();
    await shot(page, "4-switcher", phone);
    await page.getByRole("menuitem", { name: /Aldoria \(planet\)/ }).click();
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
