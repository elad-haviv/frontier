import { expect, type Locator, type Page, test } from "@playwright/test";
import { proj } from "./helpers.ts";
import { compareButton, runBar } from "./wizardHelpers.ts";

test.use({ deviceScaleFactor: 2 });
const OUT = "/tmp/claude-0/-home-user/1eb06588-94e1-5bc6-8424-87ba69aeb4d6/scratchpad/cards/fw-19";
const TAG = process.env.SHOT_TAG ?? "before";
const TEN = ["Land and sea","Heights","Climate","Water","Erosion","Biomes","Resources","Landmarks","Life","Civilisations"];
const DOTS = [TEN[0]!, "Tectonic plates", ...TEN.slice(1)];
const stage = (page: Page, title: string): Locator => page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");
async function pickStage(page: Page, phone: boolean, title: string) {
  if (phone) await page.locator(".ww-dots .ww-stage-pick").nth(DOTS.indexOf(title)).click();
  else await stage(page, title).locator(".ww-stage-pick").click();
}
async function show(page: Page, sel: string, pad = 60) {
  await page.evaluate(([sel, pad]) => {
    const sm = document.querySelector(".shell-main");
    if (sm) sm.scrollTop = 0;
    const m = document.querySelector("main.content")!;
    const el = document.querySelector(sel as string)!;
    m.scrollTop += el.getBoundingClientRect().top - m.getBoundingClientRect().top - (pad as number);
  }, [sel, pad] as const);
  await page.waitForTimeout(300);
}
test("shots", async ({ page }, info) => {
  test.setTimeout(300_000);
  const phone = info.project.name === "phone";
  const dev = phone ? "phone" : "desktop";
  const slug = `tmp19-${TAG}-${dev}-${Date.now() % 100000}`;
  const res = await page.request.post("/api/projects", { data: { name: slug, slug, start: "empty" } });
  expect(res.ok()).toBe(true);
  const w = await page.request.post(`/api/p/${slug}/worlds`, { data: { name: "Plates world", inputs: { seed: 48213 } } });
  const id = ((await w.json()) as { world: { id: string } }).world.id;
  await page.goto(proj(`/world/${id}`, slug));
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 60_000 });
  await pickStage(page, phone, "Tectonic plates");
  if (phone) {
    await show(page, ".ww-dots-foot", 200);
    await page.screenshot({ path: `${OUT}/${TAG}-dotsfoot-closed-phone.png` });
    await page.locator(".ww-key-fold summary").click();
    await show(page, ".ww-dots-foot", 200);
    await page.screenshot({ path: `${OUT}/${TAG}-dotsfoot-open-phone.png` });
    await page.locator(".ww-key-fold summary").click();
  }
  await page.getByRole("button", { name: "Turn on: fit to my land" }).click();
  await expect(chip(page, "Tectonic plates")).toHaveText("Generated", { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const key = page.locator(".ww-legend");
  if (!(await key.evaluate((el) => (el as HTMLDetailsElement).open))) await key.locator("summary").click();
  await show(page, ".ww-map", 10);
  console.log(dev, "scrolled", await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.scrollTop > 0).map((e) => `${e.tagName}.${e.className}:${e.scrollTop}:${getComputedStyle(e).overflowY}`)));
  await page.screenshot({ path: `${OUT}/${TAG}-key-${dev}.png` });
  const kb = (await key.boundingBox())!;
  const mb = (await page.locator(".ww-map").boundingBox())!;
  console.log(dev, "key", JSON.stringify(kb), "map", JSON.stringify(mb), "share", (kb.width * kb.height) / (mb.width * mb.height));
  await key.locator("summary").click();
  // click a plate
  const c = (await page.locator(".ww-canvas").boundingBox())!;
  await page.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.45);
  await page.waitForTimeout(800);
  await show(page, ".ww-map", 10);
  console.log(dev, "open rows", await page.locator(".ww-plate details[open]").count());
  await page.screenshot({ path: `${OUT}/${TAG}-click-${dev}.png`, fullPage: phone });
  // volcano names
  await (await runBar(page, /Run what.s out of date/)).click();
  const confirm = compareButton(page, "Confirm");
  await confirm.waitFor({ timeout: 20_000 }).catch(() => {});
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
  await pickStage(page, phone, "Landmarks");
  await expect(page.getByText(/Volcano/).first()).toBeAttached({ timeout: 10_000 });
  await page.getByText(/Volcano/).first().scrollIntoViewIfNeeded();
  await page.evaluate(() => { const sm = document.querySelector(".shell-main"); if (sm) sm.scrollTop = 0; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${TAG}-volcanoes-${dev}.png` });
});
