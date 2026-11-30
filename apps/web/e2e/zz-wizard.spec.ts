import { expect, test } from "@playwright/test";
import { proj } from "./helpers.ts";
const OUT = "/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/system1";
const bodies = (page: import("@playwright/test").Page) =>
  page.getByRole("list", { name: "Bodies" }).getByRole("listitem");
test("shots", async ({ page }, info) => {
  test.setTimeout(120_000);
  const slug = `shots-${info.project.name}`;
  await page.request.post("/api/projects", { data: { name: slug, slug, start: "empty" } });
  const w = await page.request.post(`/api/p/${slug}/worlds`, { data: { name: "Aldmere", inputs: { seed: 48213 } } });
  const id = ((await w.json()) as { world: { id: string } }).world.id;
  const sizes: [string, number, number][] =
    info.project.name === "phone" ? [["phone", 0, 0]] : [["1440", 1440, 900], ["1920", 1920, 1080]];
  for (const [tag, W, H] of sizes) {
    if (W) await page.setViewportSize({ width: W, height: H });
    await page.goto(proj(`/world/${id}?level=system`, slug));
    await expect(page.getByTestId("orbit-view")).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${tag}-1-default.png` });
    await page.getByRole("button", { name: "Generate system" }).click();
    await expect.poll(() => page.locator("[data-planet]").count()).toBeGreaterThan(2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-2-generated.png` });
    await bodies(page).nth(2).getByRole("button").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${tag}-3-planet.png` });
    await bodies(page).nth(0).getByRole("button").click();
    if (await page.getByRole("button", { name: "Add a second star" }).count()) await page.getByRole("button", { name: "Add a second star" }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${tag}-4-star-second.png` });
    await page.getByRole("button", { name: /^Second star/ }).first().click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${tag}-5-companion.png` });
    await page.screenshot({ path: `${OUT}/${tag}-6-full.png`, fullPage: true });
  }
});
