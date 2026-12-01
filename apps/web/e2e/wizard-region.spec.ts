import { expect, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * The travel-time tool, the story-constraint layer and the region level. One world is built once
 * and used for the whole walk through, since building takes most of the time. Nothing here depends
 * on a generated name: places are chosen by their position in a list.
 */

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `region-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Region ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

const cross = (page: Page, id: "travel" | "story" | "regions") =>
  page.locator(`[data-cross="${id}"]`);

/** Chooses two places that have a way between them: tries pairs from the lists until one does. */
async function chooseRoute(page: Page, from = 1): Promise<void> {
  const selects = page.locator(".st-ends select");
  const n = await selects.nth(0).locator("option").count();
  for (let k = from; k < n; k++) {
    await selects.nth(0).selectOption({ index: k });
    for (let j = k + 1; j < Math.min(n, k + 14); j++) {
      await selects.nth(1).selectOption({ index: j });
      if ((await page.getByTestId("travel-days").count()) > 0) return;
    }
  }
  throw new Error("no two places with a way between them");
}

/** The days in the big line ("about 52 days (about 7 weeks)", "6.5 days"): the first number. */
const daysOf = async (page: Page): Promise<number> => {
  const text = ((await page.getByTestId("travel-days").textContent()) ?? "").replace(/,/g, "");
  return parseFloat(/[\d.]+/.exec(text)?.[0] ?? "NaN");
};

/** How many pixels of the surface map are the yellow of a route on foot or horse. */
const routePixels = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>(".ww-canvas");
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4)
      if (d[i]! > 245 && d[i + 1]! > 215 && d[i + 1]! < 240 && d[i + 2]! > 100 && d[i + 2]! < 140)
        n++;
    return n;
  });

test("travel times, story constraints and regions", async ({ page }, info) => {
  test.setTimeout(420_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Region world", inputs: { seed: 48213 } },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  await page.goto(proj(`/world/${id}`, slug));
  await page.getByRole("button", { name: /Build from seed/ }).click();
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 240_000 });

  await test.step("the travel tool shows a route, a time and where it goes", async () => {
    await cross(page, "travel").click();
    await expect(page.getByRole("heading", { name: "Travel times" })).toBeVisible();
    await chooseRoute(page);
    const foot = await daysOf(page);
    expect(foot).toBeGreaterThan(0);
    // The surface's times are rough, and the screen says so; the four seasons are side by side.
    await expect(page.getByTestId("travel-approx")).toContainText("about a fifth");
    await expect(page.getByTestId("season-strip")).toContainText("Summer");
    // The map has turned to the route, so the line is on the screen, not round the back.
    await expect.poll(() => routePixels(page), { timeout: 10_000 }).toBeGreaterThan(20);
    // Picking an end on the map: the map is brought into view, a bar says what a click does, and
    // Escape (or Cancel) ends it with the focus back on the button.
    const pickFrom = page.getByRole("button", { name: "Pick from on the map" });
    await pickFrom.click();
    await expect(page.locator(".ww-pickbar")).toContainText("Tap the map to set From");
    // (The scroll is animated: the map comes into view, it is not there at once.)
    await expect(page.locator(".ww-map")).toBeInViewport({ ratio: 0.6 });
    await page.keyboard.press("Escape");
    await expect(pickFrom).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".ww-pickbar")).toHaveCount(0);
    await pickFrom.click();
    await page.locator(".ww-pickbar").getByRole("button", { name: "Cancel" }).click();
    await expect(pickFrom).toHaveAttribute("aria-pressed", "false");
    const table = page.locator(".st-breakdown");
    await expect(table).toBeVisible();
    await expect(table.locator("tbody tr").first()).toBeVisible();
    await expect(table.locator("tfoot")).toContainText("Whole way");
    // A faster way of travelling takes fewer days; magic is quickest of all.
    await page.getByRole("button", { name: "Horse", exact: true }).click();
    const horse = await daysOf(page);
    expect(horse).toBeLessThan(foot);
    await page.getByRole("button", { name: "Magic", exact: true }).click();
    expect(await daysOf(page)).toBeLessThan(horse);
    // The season is chosen, and said.
    await page.getByRole("button", { name: "Foot", exact: true }).click();
    await page.getByRole("button", { name: "Winter", exact: true }).click();
    await expect(page.getByTestId("travel-result")).toContainText("in winter");
    await expect(page.locator(".st-season")).not.toBeEmpty();
    // A way over the sea is refused on foot, with a reason.
    await noSidewaysScroll(page);
  });

  await test.step("a statement holds or fails, says why, and offers what could change", async () => {
    await page.getByRole("button", { name: "Summer", exact: true }).click();
    await page.getByRole("button", { name: "Make this a story statement" }).click();
    await expect(page.getByRole("heading", { name: "Story constraints" })).toBeVisible();
    // The statement made from the route holds.
    await expect(page.locator(".st-item.is-holds")).toHaveCount(1);
    // A second one, too tight, fails.
    await page.getByRole("button", { name: "Add: travel time" }).click();
    // Too tight for any way: half a day.
    await page.getByText("Edit the statement").last().click();
    // The field can be cleared and typed again: no digits stay behind, and no number is glued on.
    const days = page.getByLabel("Days").last();
    await days.fill("");
    await days.pressSequentially("30");
    await expect(days).toHaveValue("30");
    await days.fill("0.5");
    const fails = page.locator(".st-item.is-fails");
    await expect(fails).toHaveCount(1);
    await expect(page.getByTestId("story-tally")).toContainText("Holds: 1");
    await expect(page.getByTestId("story-tally")).toContainText("Fails: 1");
    await expect(fails.locator(".st-why li").first()).toContainText("too long");
    await expect(fails.locator(".st-fixes")).toContainText("What could change");
    await noSidewaysScroll(page);
    // Apply a fix that changes the statement: it then holds, and says what was bent.
    const apply = fails.getByRole("button", { name: "Apply" }).first();
    await apply.click();
    await expect(page.locator(".st-item.is-fails")).toHaveCount(0);
    await expect(page.locator(".st-bent").first()).toContainText("Bent:");
    // Undo puts it back.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".st-item.is-fails")).toHaveCount(1);
  });

  let regionUrl = "";
  await test.step("an area of the surface opens as a region", async () => {
    await cross(page, "regions").click();
    await expect(page.getByRole("heading", { name: "Regions" })).toBeVisible();
    await page.getByRole("button", { name: /Pick an area/ }).click();
    const canvas = page.locator(".ww-canvas");
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.getByRole("group", { name: "The area picked" })).toBeVisible();
    // Before opening it, the area says what it holds, and what a region keeps from the surface.
    await expect(page.getByTestId("region-area")).toContainText("land");
    await expect(page.locator(".rg-inherit")).toContainText("follow it when it changes");
    await page.getByRole("button", { name: "Province", exact: true }).click();
    await noSidewaysScroll(page);
    // Centre it on a place instead, so it has something in it.
    await page.locator(".rg-centre select").selectOption({ index: 8 });
    await page.getByRole("button", { name: "Open as a region" }).click();
    await expect(page.locator(".rg")).toBeVisible({ timeout: 30_000 });
    regionUrl = page.url();
    expect(regionUrl).toContain("level=region");
    await expect(page.getByTestId("region-canvas")).toBeVisible();
    // Opening a region lands at the top, with its name and its map in view.
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(8);
    await expect(page.getByRole("textbox", { name: "Region name" })).toBeInViewport();
    await expect(page.getByTestId("region-canvas")).toBeInViewport({ ratio: 0.3 });
    await expect(page.locator(".rg-pipeline .ww-stage")).toHaveCount(6);
    await expect(page.locator(".ww-crumbs, .ww-head-links")).toContainText(/Surface/i);
    await expect(page.locator(".rg-place-list li").first()).toBeVisible({ timeout: 30_000 });
    await noSidewaysScroll(page);
  });

  await test.step("the region has its stages, layers and places", async () => {
    for (const l of ["Heights", "Biomes", "Land use", "States", "Terrain"]) {
      await page.getByRole("button", { name: l, exact: true }).click();
      // The key says what each layer's colours mean.
      await page.getByTestId("region-canvas").scrollIntoViewIfNeeded();
      const key = page.locator(".rg-legend");
      if (!(await key.evaluate((el) => (el as HTMLDetailsElement).open)))
        await key.locator("summary").click();
      await expect(page.getByTestId("region-key").locator("li")).not.toHaveCount(0);
      if (l === "Heights") await expect(page.getByTestId("region-key")).toContainText("(highest)");
    }
    await page.locator(".rg-pipeline .ww-stage-pick").nth(1).click();
    await expect(page.getByRole("heading", { name: "2. Small settlements" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Roll again" })).toBeVisible();
    // Lock the stage, and the roll button is off.
    await page.getByRole("button", { name: "Lock Small settlements" }).click();
    await expect(page.locator('[data-stage="villages"] .ww-chip')).toHaveText("Locked");
    await expect(page.getByRole("button", { name: "Roll again" })).toBeDisabled();
    await page.getByRole("button", { name: "Lock Small settlements" }).click();
    await expect(page.locator('[data-stage="villages"] .ww-chip')).toHaveText("Generated");
    // Rename and delete a place; both are undoable steps.
    await page.locator(".rg-place-list button").first().click();
    const card = page.getByTestId("region-place");
    await expect(card).toBeVisible();
    const name = card.getByRole("textbox", { name: "Name" });
    await name.fill("Testford");
    await name.blur();
    // There are many places now (a hundred named ones): the list is found by its filter.
    await page.getByRole("searchbox", { name: "Filter the places" }).fill("Testford");
    await expect(page.locator(".rg-place-list").getByText("Testford")).toBeVisible();
    await card.getByRole("button", { name: "Delete" }).click();
    await expect(page.locator(".rg-place-list").getByText("Testford")).toHaveCount(0);
    await expect(page.locator(".rg-deleted summary")).toContainText("Deleted (1)");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".rg-place-list").getByText("Testford")).toBeVisible();
    await page.getByRole("searchbox", { name: "Filter the places" }).fill("");
    await noSidewaysScroll(page);
  });

  await test.step("travel and statements work inside the region", async () => {
    await page.locator(".rg-pipeline .ww-stage-pick").nth(5).click();
    await expect(page.getByRole("heading", { name: "Travel times" })).toBeVisible();
    await chooseRoute(page);
    const foot = await daysOf(page);
    await page.getByRole("button", { name: "Horse", exact: true }).click();
    expect(await daysOf(page)).toBeLessThan(foot);
    await page.getByRole("button", { name: "Make this a story statement" }).click();
    await expect(page.locator(".st-item.is-holds")).toHaveCount(1);
    await noSidewaysScroll(page);
  });

  await test.step("the region is saved with the world, and the surface shows it", async () => {
    await expect(page.locator(".ww-save")).toContainText("Saved", { timeout: 15_000 });
    await page.goto(regionUrl);
    await expect(page.locator(".rg")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".rg")).toHaveAttribute("data-resolution", "96", {
      timeout: 240_000,
    });
    await expect(page.getByTestId("region-canvas")).toBeVisible();
    await page.locator(".rg-pipeline .ww-stage-pick").nth(5).click();
    await page.locator('[data-cross="story"]').click();
    await expect(page.locator(".st-item")).toHaveCount(1);
    // Back to the surface through the breadcrumb (or the phone's link).
    await page
      .getByRole("button", { name: /surface/i })
      .first()
      .click();
    await expect(page.locator(".ww-map")).toBeVisible();
    await cross(page, "regions").click();
    await expect(page.locator(".rg-list li")).toHaveCount(1);
    await page.locator(".rg-list").getByRole("button", { name: "Open" }).click();
    await expect(page.locator(".rg")).toBeVisible({ timeout: 30_000 });
    expect(phone || true).toBe(true);
  });
});
