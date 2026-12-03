import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { compareButton, runBar } from "./wizardHelpers.ts";

/**
 * FW-10, "Whose constellations" in the sky stage of the space level: the chooser fills itself from
 * the peoples of the world's History (each with its count), "Make a first set for Tharen" makes only
 * that people's figures, Make again at the top remakes only the shared set, a world that is not built
 * says so, the sky seen from the world lists only peoples that have constellations, and a people no
 * longer in the History keeps its set under "Kept from an earlier history". Phone and desktop size.
 */

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `consts-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Consts ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, slug: string): Promise<string> {
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Skyward", inputs: { seed: 48213 } },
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
const chip = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first().locator(".ww-chip");

async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 120_000 });
}

async function openSpace(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Space", exact: true })
    .or(page.getByRole("button", { name: /^Space ›/ }))
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
}

async function pickStage(page: Page, title: string): Promise<void> {
  const select = page.getByTestId("stage-select");
  if (await select.isVisible()) {
    const value = await select.locator("option", { hasText: title }).first().getAttribute("value");
    await select.selectOption(value!);
    return;
  }
  await page.getByRole("button", { name: new RegExp(`^\\d ${title}`) }).click();
}

const SKY = "The sky and constellations";
const chooser = (page: Page): Locator => page.getByTestId("whose-constellations");
const groupOptions = (page: Page, group: string): Locator =>
  chooser(page).locator(`optgroup[label="${group}"] option`);
const HISTORY = "From this world's history";
const KEPT = "Kept from an earlier history";

/** "Oskavi (4)" or "Tharen (none yet)": the name and the count of an option. */
function parse(text: string): { name: string; count: number } {
  const m = /^(.*?) \((none yet|\d+)\)/.exec(text.trim());
  if (!m) throw new Error(`not an entry of the chooser: ${text}`);
  return { name: m[1]!, count: m[2] === "none yet" ? 0 : Number(m[2]) };
}

async function entries(options: Locator): Promise<{ name: string; count: number }[]> {
  return (await options.allTextContents()).map(parse);
}

async function constellationNames(page: Page): Promise<string[]> {
  return page
    .getByRole("list", { name: "Constellations" })
    .locator("li button span:first-child")
    .allTextContents();
}

test("a world that is not built says so, and offers only the shared set", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const slug = await ownProject(page, `${info.project.name}-unbuilt`);
  const id = await makeWorld(page, slug);
  await page.goto(proj(`/world/${id}`, slug));
  await expect(page.getByLabel("World name")).toBeVisible();
  await openSpace(page);
  await pickStage(page, SKY);
  await expect(page.getByTestId("peoples-note")).toHaveText("Build the world to list its peoples.");
  await expect(chooser(page).locator("option")).toHaveText([
    /^Shared by all peoples \(none yet\)$/,
  ]);
  await expect(chooser(page).locator("optgroup")).toHaveCount(0);
  // What the shared set is, and that Make again is for it alone.
  await expect(page.getByTestId("shared-line")).toContainText(
    "Make again, above, remakes only that set",
  );
  // The people the author adds by hand stay under their own group, and are not in the History's.
  await page.getByText("+ Add a people").click();
  await page.getByLabel("Name of the people").fill("The sea-folk");
  await page.getByLabel("Name of the people").press("Enter");
  await expect(groupOptions(page, "Added by you")).toHaveText([/^The sea-folk \(none yet\)$/]);
  await expect(groupOptions(page, HISTORY)).toHaveCount(0);
  await expect(page.getByTestId("make-first-set")).toHaveText("Make a first set for The sea-folk");
  await noSidewaysScroll(page);
});

test("the chooser fills from the peoples of the History; a first set is made for one people alone; a people gone from the History keeps its set", async ({
  page,
}, info) => {
  test.setTimeout(420_000);
  const slug = await ownProject(page, `${info.project.name}-built`);
  const id = await makeWorld(page, slug);
  await page.goto(proj(`/world/${id}`, slug));
  await expect(page.getByLabel("World name")).toBeVisible();
  await build(page);
  await openSpace(page);
  await pickStage(page, SKY);

  await test.step("the History's peoples are listed, none with a set yet", async () => {
    await expect(page.getByTestId("peoples-note")).toHaveCount(0);
    const peoples = await entries(groupOptions(page, HISTORY));
    expect(peoples.length).toBeGreaterThanOrEqual(2);
    expect(peoples.every((p) => p.count === 0)).toBe(true);
    expect(peoples.every((p) => p.name.length > 0)).toBe(true);
    await expect(groupOptions(page, "Added by you")).toHaveCount(0);
    await expect(groupOptions(page, KEPT)).toHaveCount(0);
  });

  await test.step("the shared set is made, and then a first set for one people only", async () => {
    await page.getByRole("button", { name: "Make it for me" }).click();
    await expect(chooser(page).locator("option").first()).toHaveText(
      /^Shared by all peoples \(\d+\)$/,
    );
    const shared = parse(await chooser(page).locator("option").first().innerText());
    expect(shared.count).toBeGreaterThanOrEqual(3);

    const peoples = await entries(groupOptions(page, HISTORY));
    const first = peoples[0]!.name;
    await chooser(page).selectOption({ label: `${first} (none yet)` });
    await expect(page.getByTestId("empty-constellations")).toContainText(
      `${first} has no constellations yet`,
    );
    await page.getByRole("button", { name: `Make a first set for ${first}` }).click();
    await expect(page.getByTestId("make-set-again")).toHaveText(`Make again for ${first}`);
    // The line about the shared set is for the shared set; the people's buttons are the top button's size.
    await expect(page.getByTestId("shared-line")).toHaveCount(0);
    const topH = (await page
      .getByRole("button", { name: "Make again", exact: true })
      .boundingBox())!;
    const ownH = (await page.getByTestId("make-set-again").boundingBox())!;
    expect(Math.abs(topH.height - ownH.height)).toBeLessThan(2);
    // "Add a people" is below what the chooser shows, not between them.
    const addPeople = (await page.getByText("+ Add a people").boundingBox())!;
    const addFigure = (await page
      .getByRole("button", { name: "Add a constellation" })
      .boundingBox())!;
    expect(addPeople.y).toBeGreaterThan(addFigure.y);
    const own = (await entries(groupOptions(page, HISTORY))).find((p) => p.name === first)!;
    expect(own.count).toBeGreaterThanOrEqual(3);
    const ownNames = await constellationNames(page);
    expect(ownNames.length).toBe(own.count);

    // The other peoples are untouched, and so is the shared set.
    const after = await entries(groupOptions(page, HISTORY));
    expect(after.filter((p) => p.name !== first).every((p) => p.count === 0)).toBe(true);
    expect(parse(await chooser(page).locator("option").first().innerText())).toEqual(shared);

    // Make again at the top remakes the shared set only: the people's own figures stay as they are.
    await chooser(page).selectOption("home");
    await expect(page.getByTestId("shared-line")).toBeVisible();
    await page.getByRole("button", { name: "Make again", exact: true }).click();
    await chooser(page).selectOption({ label: `${first} (${own.count})` });
    expect(await constellationNames(page)).toEqual(ownNames);
    await noSidewaysScroll(page);
  });

  await test.step("the sky seen from the world lists only peoples that have constellations", async () => {
    await page.getByTestId("open-sky").click();
    await expect(page.getByTestId("sky-view")).toBeVisible();
    const of = page.getByTestId("sky-lines").locator("select");
    const names = await of.locator("option").allTextContents();
    expect(names).toHaveLength(2);
    expect(names[0]).toBe("Shared by all peoples");
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
  });

  await test.step("a people that the History no longer has is kept, marked, and nothing is deleted", async () => {
    // Make a set for the last people, then run the History with one people fewer.
    await pickStage(page, SKY);
    const peoples = await entries(groupOptions(page, HISTORY));
    const last = peoples[peoples.length - 1]!.name;
    await chooser(page).selectOption({ label: `${last} (none yet)` });
    await page.getByRole("button", { name: `Make a first set for ${last}` }).click();
    await expect(page.getByTestId("make-set-again")).toBeVisible();
    const lastCount = (await entries(groupOptions(page, HISTORY))).find(
      (p) => p.name === last,
    )!.count;

    await page.getByRole("button", { name: "Surface", exact: true }).click();
    if (info.project.name === "phone") {
      await page.locator(".ww-dots .ww-stage-pick").last().click();
    } else {
      await page.locator(".ww-stage", { hasText: "Civilisations" }).first().click();
    }
    const slider = page.getByRole("slider", { name: "Peoples", exact: true });
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(chip(page, "Civilisations")).toHaveText("Out of date");
    await (await runBar(page, /^Run .*Civilisations/)).click();
    await expect(compareButton(page, "Confirm")).toBeVisible({ timeout: 90_000 });
    await compareButton(page, "Confirm").click();
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 120_000,
    });

    await openSpace(page);
    await pickStage(page, SKY);
    await expect(groupOptions(page, HISTORY)).toHaveCount(1);
    await expect(groupOptions(page, KEPT)).not.toHaveCount(0);
    const kept = await groupOptions(page, KEPT).allTextContents();
    expect(kept.some((t) => t.startsWith(`${last} (${lastCount}), kept`))).toBe(true);
    await chooser(page).selectOption({ label: `${last} (${lastCount}), kept` });
    await expect(page.getByTestId("kept-note")).toContainText(
      "Its constellations are kept here, and nothing is deleted",
    );
    expect((await constellationNames(page)).length).toBe(lastCount);
    // The kept note sits right under the chooser; a people that is gone is not remade.
    await expect(page.locator('label.sp-sel + [data-testid="kept-note"]')).toBeVisible();
    await expect(page.getByTestId("make-set-again")).toHaveCount(0);
    await expect(page.getByTestId("make-first-set")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a constellation" })).toBeVisible();
    await noSidewaysScroll(page);
  });
});

test("a sky edit while the full-size History is still being built does not make a sketch's peoples known", async ({
  page,
}, info) => {
  test.setTimeout(420_000);
  const slug = await ownProject(page, `${info.project.name}-sketch`);
  const id = await makeWorld(page, slug);
  const url = proj(`/world/${id}`, slug);
  await page.goto(url);
  await expect(page.getByLabel("World name")).toBeVisible();
  await build(page);
  await openSpace(page);
  await pickStage(page, SKY);
  const full = await entries(groupOptions(page, HISTORY));
  expect(full.length).toBeGreaterThanOrEqual(2);
  await page
    .getByTestId("whose-constellations")
    .selectOption({ label: `${full[0]!.name} (none yet)` });
  await page.getByRole("button", { name: "Surface", exact: true }).click();
  await expect(page.locator(".ww-save").first()).toContainText(/Saved/, { timeout: 15_000 });

  // Reopened: the world builds again, coarse first. Edit the sky meanwhile.
  await page.goto(url);
  await expect(page.getByLabel("World name")).toBeVisible();
  await openSpace(page);
  await pickStage(page, SKY);
  await expect(page.getByTestId("peoples-note")).toContainText("still being built");
  await expect(groupOptions(page, HISTORY)).toHaveCount(0);
  await page.getByRole("button", { name: /^Make (it for me|again)$/ }).click();
  // The edit must not make the sketch's peoples look like the History: still none listed...
  await expect(page.getByTestId("peoples-note")).toBeVisible();
  // ...until the full size lands, and then they are the full run's, the same as before.
  await page.getByRole("button", { name: "Surface", exact: true }).click();
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 150_000 });
  await openSpace(page);
  await pickStage(page, SKY);
  await expect(page.getByTestId("peoples-note")).toHaveCount(0);
  const after = (await entries(groupOptions(page, HISTORY))).map((p) => p.name);
  expect(after).toEqual(full.map((p) => p.name));
});
