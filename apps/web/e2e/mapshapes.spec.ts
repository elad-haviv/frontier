import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";
import { pickTool } from "./mapTools.ts";

/**
 * Zone shapes (stage 55): two zones merged into the first, a lake cut out of a forest as a hole,
 * and a zone split in two with a line.
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Point = { x: number; y: number };
type Feature = {
  id: string;
  kind: string;
  label: string | null;
  points?: [number, number][];
  rings?: [number, number][][];
};
type Stored = { features: Feature[] };

const makeMap = (page: Page, title: string) =>
  page.evaluate(
    async ({ title, image }) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, kind: "flat", image }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    { title, image: IMAGE },
  );

const stored = (page: Page) =>
  page.evaluate(async () => {
    const id = location.pathname.split("/").pop();
    return ((await (await fetch(`${API}/maps/${id}`)).json()) as { map: Stored }).map;
  });
const zones = async (page: Page) => (await stored(page)).features.filter((f) => f.kind === "zone");

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

async function on(page: Page, off: Point): Promise<Point> {
  await page.waitForTimeout(150);
  const box = (await page.locator(".map-top").boundingBox())!;
  return { x: box.x + box.width / 2 + off.x, y: box.y + box.height / 2 + off.y };
}

/** Draws a square zone of this size about a place, and lets go of it. */
async function square(page: Page, at: Point, half: number, count: number) {
  await pickTool(page, "Zone");
  const corners = [
    { x: at.x - half, y: at.y - half },
    { x: at.x + half, y: at.y - half },
    { x: at.x + half, y: at.y + half },
    { x: at.x - half, y: at.y + half },
  ];
  for (const p of corners) {
    const c = await on(page, p);
    await page.mouse.click(c.x, c.y);
  }
  const last = await on(page, corners[3]!);
  await page.mouse.click(last.x, last.y);
  await expect.poll(async () => (await zones(page)).length).toBe(count);
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

const click = async (page: Page, off: Point) => {
  const p = await on(page, off);
  await page.mouse.click(p.x, p.y);
};

test("merges zones, cuts a lake out as a hole, and splits zones with a line", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Shift-click and the keys are the desktop's way");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Shapes ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);
  await pickTool(page, "Zone");
  await page.getByRole("button", { name: "Snapping", exact: true }).click();

  // Two overlapping squares, merged from the panel: the first keeps its id.
  await square(page, { x: -60, y: -40 }, 40, 1);
  await square(page, { x: -10, y: -40 }, 40, 2);
  const [first] = await zones(page);
  await pickTool(page, "Select");
  await click(page, { x: -85, y: -40 });
  await page.keyboard.down("Shift");
  await click(page, { x: 15, y: -40 });
  await page.keyboard.up("Shift");
  const panel = page.getByRole("complementary", { name: "Several picked" });
  const merge = panel.getByRole("button", { name: "Merge", exact: true });
  await merge.hover();
  await merge.click();
  await expect.poll(async () => (await zones(page)).map((z) => z.id)).toEqual([first!.id]);

  // A lake inside it, cut away with Ctrl+Shift+X: the land keeps a hole, the lake stays.
  await square(page, { x: -35, y: -40 }, 12, 2);
  await pickTool(page, "Select");
  await click(page, { x: -85, y: -40 });
  await page.keyboard.down("Shift");
  await click(page, { x: -35, y: -40 });
  await page.keyboard.up("Shift");
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Control+Shift+x");
  await expect.poll(async () => (await zones(page))[0]!.rings?.length ?? 0).toBe(1);
  expect(await zones(page)).toHaveLength(2);

  // A click in the hole picks the lake, not the land around it.
  await page.keyboard.press("Escape");
  await click(page, { x: -35, y: -40 });
  await expect(page.getByRole("tab", { name: /^Edit feature/ })).toBeVisible();

  // Split the land with a line: K, two points across it, Enter.
  await page.keyboard.press("Escape");
  await click(page, { x: -85, y: -40 });
  await page.locator(".map-frame").focus();
  await page.keyboard.press("k");
  await expect(page.getByRole("toolbar", { name: "Split options" })).toBeVisible();
  await click(page, { x: -70, y: -110 });
  await click(page, { x: -70, y: 30 });
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await zones(page)).length).toBe(3);

  // With nothing selected, Split with a line on the rail cuts every zone the line crosses: the two
  // pieces of land and the lake, each in two.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await pickTool(page, "Split with a line");
  await expect(page.getByRole("toolbar", { name: "Split options" })).toBeVisible();
  await click(page, { x: -140, y: -40 });
  await click(page, { x: 60, y: -40 });
  await page
    .getByRole("toolbar", { name: "Split options" })
    .getByRole("button", { name: "Split" })
    .click();
  await expect.poll(async () => (await zones(page)).length).toBe(6);
  await cleanUp(page, id);
});
