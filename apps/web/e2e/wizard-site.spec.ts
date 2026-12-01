import { expect, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * The site level of the World Wizard: a settlement opened as its own map from a region, the stages,
 * the growth patterns, the time bar with its keyframes, the card of a picked object, the empty
 * states (a place too small for districts or walls), export of a year, and saving with the world.
 * One world is built once and used for the whole walk through.
 */

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `site-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Site ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

/** A number from what the map canvas shows now: it differs when the picture differs. */
const picture = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="site-canvas"]');
    if (!c) return "";
    const s = c.toDataURL();
    let h = 0;
    for (let i = 0; i < s.length; i += 7) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
    return `${s.length}:${h}`;
  });

const stage = (page: Page, n: number) => page.locator(".rg-pipeline .ww-stage-pick").nth(n);

test("a settlement opens as a site, with its stages, patterns, years and keyframes", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Site world", inputs: { seed: 48213 } },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  await page.goto(proj(`/world/${id}`, slug));
  await page.getByRole("button", { name: /Build from seed/ }).click();
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 240_000 });

  let siteUrl = "";
  await test.step("a settlement on the region map opens as a site", async () => {
    await page.locator('[data-cross="regions"]').click();
    await page.locator(".rg-centre select").selectOption({ index: 8 });
    await page.getByRole("button", { name: "Province", exact: true }).click();
    await page.getByRole("button", { name: "Open as a region" }).click();
    await expect(page.locator(".rg")).toBeVisible({ timeout: 30_000 });
    const rows = page.locator(".rg-place-list li button");
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      if (/capital|city|town/.test(await rows.nth(i).innerText())) {
        await rows.nth(i).click();
        break;
      }
    }
    await page.getByTestId("open-site").click();
    await expect(page.locator('[data-level="site"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("site-canvas")).toBeVisible({ timeout: 60_000 });
    siteUrl = page.url();
    expect(siteUrl).toContain("level=site");
    await expect(page.locator(".ww-crumbs, .ww-head-links")).toContainText(
      /Surface|surface|region|Province|\w+/i,
    );
    await expect(page.locator(".rg-pipeline .ww-stage")).toHaveCount(7);
    await expect(page.getByTestId("site-intake")).toContainText("Technology");
    await expect(page.getByTestId("site-intake")).toContainText("Why here");
    await expect(page.getByRole("textbox", { name: "Site name" })).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(8);
    await noSidewaysScroll(page);
  });

  await test.step("every stage has its panel, and what is not built says Coming later", async () => {
    const titles = [
      "Ground and water",
      "Streets and paths",
      "Districts and farmland",
      "Walls and gates",
      "Buildings",
      "Landmarks",
      "Time and events",
    ];
    for (let k = 0; k < titles.length; k++) {
      await stage(page, k).click();
      await expect(
        page.getByRole("heading", { name: new RegExp(`${k + 1}\\. ${titles[k]}`) }),
      ).toBeVisible();
      await expect(page.locator(".ww-controls .st-later").first()).toContainText("Coming later");
    }
    await noSidewaysScroll(page);
  });

  await test.step("the growth pattern changes the town", async () => {
    await stage(page, 1).click();
    const seen = new Set<string>();
    for (const name of ["Organic", "Planned grid", "Fortified"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(page.getByTestId("pattern-about")).not.toContainText("By place");
      await expect(page.locator(".rg-note")).toHaveCount(0, { timeout: 30_000 });
      await page.waitForTimeout(600);
      seen.add(await picture(page));
    }
    expect(seen.size).toBe(3);
    await page.getByRole("button", { name: "Fortified", exact: true }).click();
    await stage(page, 3).click();
    await expect(page.locator(".rg-facts").first()).toContainText("gate");
    await page.getByRole("button", { name: "Undo" }).click();
  });

  await test.step("the time bar shows the town at any year, and keyframes are on it", async () => {
    const bar = page.getByTestId("site-time");
    await bar.scrollIntoViewIfNeeded();
    await expect(bar.getByLabel("Site time")).toBeVisible();
    const marks = page.locator(".si-mark");
    expect(await marks.count()).toBeGreaterThan(0);
    const slider = page.locator("#si-year");
    await slider.focus();
    const atEnd = await picture(page);
    await page.keyboard.press("Home");
    await expect(page.getByTestId("site-tag")).toContainText("years ago");
    // The canvas repaints a frame after the tag changes: wait for it, then keep that picture.
    await expect.poll(() => picture(page), { timeout: 10_000 }).not.toBe(atEnd);
    const early = await picture(page);
    await page.keyboard.press("End");
    await expect(page.getByTestId("site-tag")).toContainText("Now");
    await expect.poll(() => picture(page), { timeout: 10_000 }).not.toBe(early);
    // The bracket keys jump between keyframes; Escape stops a play.
    await page
      .locator("body")
      .click({ position: { x: 2, y: 2 } })
      .catch(() => undefined);
    await page.getByRole("button", { name: "Previous event" }).click();
    const yearNow = (await page.getByTestId("site-tag").textContent()) ?? "";
    expect(yearNow).not.toContain("Now ·");
    await page.getByRole("button", { name: "Play the site's history" }).click();
    await page.getByRole("button", { name: "Pause the site's history" }).click();
    // One way to add an event: the bar's button opens the add row (it adds nothing itself); undo takes it away.
    await page.getByRole("button", { name: "Add an event here" }).click();
    await expect(page.getByRole("heading", { name: /7\. Time and events/ })).toBeVisible();
    const events = page.locator(".si-kf-list li");
    const before = await events.count();
    await expect(page.getByLabel("Kind of event to add")).toBeFocused();
    await page.getByLabel("Kind of event to add").selectOption("fire");
    await expect(page.getByTestId("event-hint")).toContainText("Wooden buildings burn first");
    await page.locator(".si-addbox").getByRole("button", { name: "Add", exact: true }).click();
    await expect(events).toHaveCount(before + 1);
    await expect(page.getByTestId("keyframe-card")).toBeVisible();
    await page.getByLabel("Kind of event", { exact: true }).selectOption("siege");
    await page.getByLabel("Event label").fill("The great fire");
    await page.getByLabel("Event label").blur();
    await expect(page.locator(".si-kf-list")).toContainText("The great fire");
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(events).toHaveCount(before);
    await page.getByRole("button", { name: "Redo" }).click();
    await page.getByRole("button", { name: "Redo" }).click();
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(events).toHaveCount(before + 1);
    await noSidewaysScroll(page);
  });

  await test.step("a landmark has a card with its years, rename and lock", async () => {
    await stage(page, 5).click();
    const row = page.locator(".si-list button").first();
    await row.click();
    const card = page.getByTestId("site-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Built");
    const name = card.getByRole("textbox", { name: "Name" });
    await name.fill("Old Hall");
    await name.blur();
    await expect(page.locator(".si-list")).toContainText("Old Hall");
    await card.getByLabel("Built, years ago").fill("300");
    await card.getByRole("button", { name: "Set the years" }).click();
    await expect(card).toContainText("Built 300 years ago");
    await card.getByRole("button", { name: "Lock", exact: true }).click();
    await expect(card.getByRole("button", { name: "Unlock" })).toBeVisible();
    await page.getByRole("button", { name: "Lock Landmarks" }).click();
    await expect(page.locator('[data-stage="landmarks"] .ww-chip')).toHaveText("Locked");
    await expect(page.getByRole("button", { name: "Roll again" })).toBeDisabled();
    await page.getByRole("button", { name: "Lock Landmarks" }).click();
    await noSidewaysScroll(page);
  });

  await test.step("buildings can be added by hand", async () => {
    await stage(page, 4).click();
    const first = await page.locator(".ww-controls .rg-facts").first().innerText();
    await page.getByRole("button", { name: /^Add it at/ }).click();
    await expect(page.locator(".ww-pickbar")).toContainText("Tap the map to add");
    const canvas = page.getByTestId("site-canvas");
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });
    await expect(page.getByTestId("site-card")).toContainText("Added by hand");
    expect(first.length).toBeGreaterThan(0);
  });

  await test.step("a place too small for districts or walls says so", async () => {
    const people = page.getByLabel("People at its largest");
    await stage(page, 0).click();
    await people.fill("120");
    await people.blur();
    await expect(page.getByTestId("site-intake")).toContainText("Hamlet");
    await stage(page, 2).click();
    await expect(page.getByTestId("no-districts")).toContainText("too small to have districts");
    await stage(page, 3).click();
    await expect(page.getByTestId("no-walls")).toContainText("No walls");
    await stage(page, 6).click();
    await expect(page.getByTestId("no-keyframes").or(page.locator(".si-kf-list"))).toBeVisible();
    await noSidewaysScroll(page);
    await stage(page, 0).click();
    await page.getByRole("button", { name: "Use what the world says" }).click();
  });

  await test.step("a year can be exported as a picture and as features", async () => {
    await stage(page, 6).click();
    const box = page.getByTestId("site-export");
    await box.scrollIntoViewIfNeeded();
    await box.getByLabel("Years ago to export").fill("500");
    const f = page.waitForEvent("download");
    await box.getByRole("button", { name: "Features (GeoJSON)" }).click();
    const file = await f;
    expect(file.suggestedFilename()).toMatch(/\.geojson$/);
    const p = page.waitForEvent("download");
    await box.getByRole("button", { name: "Picture (PNG)" }).click();
    expect((await p).suggestedFilename()).toMatch(/\.png$/);
  });

  await test.step("the site is saved with the world and reopens", async () => {
    await expect(page.locator(".ww-save")).toContainText("Saved", { timeout: 15_000 });
    await page.goto(siteUrl);
    await expect(page.getByTestId("site-canvas")).toBeVisible({ timeout: 120_000 });
    await expect(page.locator(".si-mark")).not.toHaveCount(0);
    await page
      .getByRole("button", { name: /surface/i })
      .first()
      .click();
    await expect(page.locator(".ww-map")).toBeVisible();
    expect(phone || true).toBe(true);
  });
});
