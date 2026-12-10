import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";

/**
 * Heat maps (stage 57): a blank heat map made from the Layers panel, painted with the brush, read
 * back under the pointer and in the legend, and its range changed.
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Point = { x: number; y: number };
type Image = {
  id: string;
  name: string;
  path: string;
  heat?: { unit: string; range: [number, number]; painted?: boolean; source: { kind: string } };
};
type Stored = { images: Image[] };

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
const heatOf = async (page: Page) => (await stored(page)).images.find((i) => i.heat);

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

async function on(page: Page, off: Point): Promise<Point> {
  const box = (await page.locator(".map-top").boundingBox())!;
  return { x: box.x + box.width / 2 + off.x, y: box.y + box.height / 2 + off.y };
}

/** The number the readout says under a place of the map. */
async function readAt(page: Page, off: Point): Promise<number | null> {
  const p = await on(page, off);
  await page.mouse.move(p.x - 3, p.y);
  await page.mouse.move(p.x, p.y);
  const tag = page.locator(".map-heat-read");
  if ((await tag.count()) === 0) return null;
  const m = (await tag.textContent())?.match(/about (-?[\d,.]+)/);
  return m ? Number(m[1]!.replace(/,/g, "")) : null;
}

test("makes a heat map, paints it, and reads it back", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Painting with a mouse; the phone has the same bar");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Heat ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);

  // A blank heat map from 0 to 1000 mm a year.
  await page.getByRole("button", { name: "Layers" }).click();
  const panel = page.locator(".layer-panel");
  await panel.getByRole("button", { name: "Add a heat map…" }).click();
  const sheet = page.getByRole("dialog", { name: "New heat map" });
  await expect(sheet.getByRole("radio", { name: "The height map" })).toBeDisabled();
  await sheet.getByRole("radio", { name: "Blank" }).check();
  await sheet.getByLabel("Name").fill("Rain");
  await sheet.getByLabel("Unit").fill("mm a year");
  await sheet.getByLabel("Lowest").fill("0");
  await sheet.getByLabel("Highest").fill("1000");
  await sheet.getByRole("button", { name: "Make" }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await heatOf(page))?.heat?.range).toEqual([0, 1000]);
  const made = (await heatOf(page))!;
  expect(made.path).toMatch(/heat\.png$/);
  expect(made.heat!.unit).toBe("mm a year");
  await expect(panel.getByRole("heading", { name: "Heat map: Rain" })).toBeVisible();
  await expect(page.locator(".map-legend", { hasText: "Heat maps" })).toContainText(
    "Rain (mm a year)",
  );

  // Paint: Set 600 in the middle, by the bar and the keys.
  await panel.getByRole("button", { name: "Paint values" }).click();
  const bar = page.getByRole("toolbar", { name: "Painting Rain" });
  await expect(bar).toBeVisible();
  await page.keyboard.press("3");
  await expect(bar.getByRole("radio", { name: "Set" })).toHaveAttribute("aria-checked", "true");
  await bar.getByLabel("Value to set").fill("600");
  await bar.getByLabel("Strength").fill("1");
  await bar.getByLabel("Softness").fill("0");
  const a = await on(page, { x: -30, y: 0 });
  const b = await on(page, { x: 30, y: 0 });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(a.x + ((b.x - a.x) * k) / 6, a.y);
  await page.mouse.up();
  await expect(page.locator(".heat-brush-tag")).toContainText(/Rain: \d/);
  await expect
    .poll(async () => (await heatOf(page))?.heat?.painted, { timeout: 10_000 })
    .toBe(true);
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(bar).toHaveCount(0);

  // Read back: about 600 where it was painted, 0 far from it.
  await expect.poll(async () => readAt(page, { x: 0, y: 0 })).toBeGreaterThan(560);
  expect(await readAt(page, { x: 0, y: 0 })).toBeLessThan(640);
  await expect.poll(async () => readAt(page, { x: 0, y: 150 })).toBe(0);

  // A new range keeps the values: the middle still reads about 600.
  await panel.getByLabel("Highest value").fill("2000");
  await panel.getByLabel("Highest value").press("Enter");
  await expect.poll(async () => (await heatOf(page))?.heat?.range).toEqual([0, 2000]);
  await expect.poll(async () => readAt(page, { x: 0, y: 0 })).toBeGreaterThan(560);

  await cleanUp(page, id);
});

test("paints a height map: made blank in the Map tab, the terrain reads it", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Painting with a mouse; the phone has the same bar");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Heights ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);

  // The map's settings and its terrain have a tab of their own.
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("tab", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "Paint a height map" }).click();
  const bar = page.getByRole("toolbar", { name: "Painting Height map" });
  await expect(bar).toBeVisible();
  const terrainOf = async () =>
    (await page.evaluate(async () => {
      const id = location.pathname.split("/").pop();
      return (
        (await (await fetch(`${API}/maps/${id}`)).json()) as {
          map: { terrain?: { image: string; range?: [number, number]; seaLevel?: number } };
        }
      ).map.terrain;
    })) ?? null;
  await expect.poll(async () => (await terrainOf())?.range).toEqual([-2000, 3000]);
  const height = (await heatOf(page))!;
  expect((await terrainOf())!.image).toBe(height.path);
  expect((await terrainOf())!.seaLevel).toBe(0.4);

  // Raise some land; the terrain keeps reading the painted picture.
  await bar.getByLabel("Strength").fill("1");
  const a = await on(page, { x: -30, y: 0 });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(a.x + 10 * k, a.y);
  await page.mouse.up();
  await expect
    .poll(async () => (await heatOf(page))?.heat?.painted, { timeout: 10_000 })
    .toBe(true);
  expect((await terrainOf())!.image).toBe((await heatOf(page))!.path);
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Paint the heights" })).toBeVisible();
  await cleanUp(page, id);
});
