import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";
import { pickTool } from "./mapTools.ts";

/**
 * Paint (stage 56): paint added from the Layers panel washes over the map, turns into noise,
 * blends, and is masked to a zone so the map outside the zone is as it was.
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Point = { x: number; y: number };
type Image = {
  id: string;
  name: string;
  path: string;
  paint?: { kind: string; pattern?: string };
  blend?: string;
  mask?: { where: string; zones?: string[]; outside?: boolean };
};
type Stored = { images: Image[]; features: { id: string; kind: string }[] };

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
const paintOf = async (page: Page) => (await stored(page)).images.find((i) => i.paint);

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

/** A small patch of the screen about a place of the map, to tell what is drawn there. */
const patchAt = async (page: Page, off: Point) => {
  const c = await on(page, off);
  return page.screenshot({ clip: { x: c.x - 6, y: c.y - 6, width: 12, height: 12 } });
};

/** Waits for a patch to stop changing, and gives it. */
async function settled(page: Page, off: Point) {
  let last = await patchAt(page, off);
  await expect
    .poll(async () => {
      const before = last;
      last = await patchAt(page, off);
      return before.equals(last);
    })
    .toBe(true);
  return last;
}

test("adds paint, makes it noise, blends it, and masks it to a zone", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "The same panel on a phone; drawn once here");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Paint ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);

  // A zone on the left; the right of the map is kept to see paint come and go.
  await pickTool(page, "Zone");
  await page.getByRole("button", { name: "Snapping", exact: true }).click();
  for (const p of [
    { x: -120, y: -60 },
    { x: -40, y: -60 },
    { x: -40, y: 20 },
    { x: -120, y: 20 },
    { x: -120, y: 20 },
  ]) {
    const c = await on(page, p);
    await page.mouse.click(c.x, c.y);
  }
  await expect.poll(async () => (await stored(page)).features.length).toBe(1);
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const zone = (await stored(page)).features[0]!;

  const inside = { x: -80, y: -20 };
  const outside = { x: 100, y: -20 };
  const plainOutside = await settled(page, outside);
  const plainInside = await settled(page, inside);

  // Add paint: a warm wash, multiplied, over the whole map, in the layers like an image.
  await page.getByRole("button", { name: "Layers" }).click();
  const panel = page.locator(".layer-panel");
  await panel.getByRole("button", { name: "Add paint…" }).click();
  await expect(panel.locator(".lt-image .lt-paint")).toHaveCount(1);
  await expect.poll(async () => (await paintOf(page))?.paint?.kind).toBe("colour");
  expect((await paintOf(page))!.blend).toBe("multiply");
  expect((await paintOf(page))!.path).toBe("");
  await expect(panel.getByRole("heading", { name: "Paint: Paint" })).toBeVisible();
  await expect.poll(async () => (await patchAt(page, outside)).equals(plainOutside)).toBe(false);

  // Noise, with a pattern of its own, screened.
  await panel.getByRole("radio", { name: "Noise" }).click();
  await panel.getByLabel("Pattern").selectOption("ridged");
  await expect.poll(async () => (await paintOf(page))?.paint?.pattern).toBe("ridged");
  await expect(panel.getByLabel("Octaves")).toBeVisible();
  await panel.getByLabel("Blend").selectOption("screen");
  await expect.poll(async () => (await paintOf(page))?.blend).toBe("screen");

  // Only inside the zone: outside, the map is as it was; inside it is painted.
  await panel.getByLabel("Shows").selectOption("zones");
  await panel.getByRole("checkbox", { name: "A zone with no name" }).check();
  await expect
    .poll(async () => (await paintOf(page))?.mask)
    .toEqual({ where: "zones", zones: [zone.id] });
  await expect.poll(async () => (await patchAt(page, outside)).equals(plainOutside)).toBe(true);
  expect((await settled(page, inside)).equals(plainInside)).toBe(false);

  // Everywhere except there: the other way round.
  await panel.getByRole("checkbox", { name: "Everywhere except there" }).check();
  await expect.poll(async () => (await paintOf(page))?.mask?.outside).toBe(true);
  await expect.poll(async () => (await patchAt(page, outside)).equals(plainOutside)).toBe(false);

  // Deleted from its menu, the map is as it was.
  await panel.getByRole("treeitem", { name: "Paint" }).hover();
  await panel.getByRole("button", { name: "More for Paint" }).click();
  await page.getByRole("menuitem", { name: "Take it off the map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(async () => (await paintOf(page)) ?? null).toBeNull();
  await expect.poll(async () => (await patchAt(page, outside)).equals(plainOutside)).toBe(true);

  // Held down, the Paint button lists the kinds: a radial gradient, and Perlin noise.
  const hold = async () => {
    const box = (await panel.getByRole("button", { name: "Add paint…" }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page.getByRole("menuitem", { name: "Radial gradient" })).toBeVisible();
    await page.mouse.up();
  };
  await hold();
  await page.getByRole("menuitem", { name: "Radial gradient" }).click();
  await expect
    .poll(async () => (await paintOf(page))?.paint)
    .toMatchObject({
      kind: "gradient",
      shape: "radial",
    });
  expect((await paintOf(page))!.name).toBe("Gradient");
  await hold();
  await page.getByRole("menuitem", { name: "Perlin" }).click();
  await expect
    .poll(async () => (await stored(page)).images.find((i) => i.name === "Perlin")?.paint?.pattern)
    .toBe("perlin");

  await cleanUp(page, id);
});
