import { expect, type Page, test } from "@playwright/test";
import { proj } from "./helpers.ts";

const SHOTS = "/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/surface2";

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", { data: { name: `${name} ${run}`, slug, start: "empty" } });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}
async function makeWorld(page: Page, project: string, name = "Surface world"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, { data: { name, inputs: { seed: 48213 } } });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

test("scratch layout", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  test.setTimeout(120_000);
  const project = await ownProject(page, "Surface scratch", info.project.name);
  const id = await makeWorld(page, project);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/base-1440-lib.png` });
  const m = await page.evaluate(() => {
    const q = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    return { center: q(".ww-center")?.width, toolbar: q(".ww-toolbar")?.height, ww: q(".ww")?.width, left: q(".ww-left")?.width, right: q(".ww-right")?.width };
  });
  console.log(JSON.stringify(m));
});
