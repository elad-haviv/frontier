import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";

/**
 * Detail (stage 61): the slider takes points away from a zone and adds them, with Apply as one
 * step to undo and Esc putting it back; Rough with the same seed gives the same line; and in
 * points, Detail works on the picked stretch only.
 */

const IMAGE = "99 Appendices/Images/map one.png";
type Pair = [number, number];
type Feature = { id: string; kind: string; points?: Pair[] };

/** A flat map with one wiggly zone of 60 points in its middle. */
const makeMap = (page: Page) =>
  page.evaluate(
    async ({ image }) => {
      const headers = { "content-type": "application/json" };
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers,
        body: JSON.stringify({ title: `Detail ${Date.now().toString(36)}`, kind: "flat", image }),
      });
      const { id } = (await res.json()) as { id: string };
      const loaded = await (await fetch(`${API}/maps/${id}`)).json();
      const map = loaded.map;
      const w = map.space.width;
      const h = map.space.height;
      const r = Math.min(w, h) * 0.3;
      const points: [number, number][] = [];
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        const k = r * (1 + 0.15 * Math.sin(5 * a) + 0.04 * Math.sin(17 * a));
        points.push([w / 2 + k * Math.cos(a), h / 2 + k * Math.sin(a)]);
      }
      map.features = [
        ...map.features,
        {
          id: "zonedet1",
          layer: map.layers[0].id,
          entry: null,
          label: "Marsh",
          child: null,
          kind: "zone",
          points,
        },
      ];
      await fetch(`${API}/maps/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ map, revision: loaded.revision, link: [] }),
      });
      return id;
    },
    { image: IMAGE },
  );

const zone = (page: Page) =>
  page.evaluate(async () => {
    const id = location.pathname.split("/").pop();
    const map = (await (await fetch(`${API}/maps/${id}`)).json()).map as { features: Feature[] };
    return map.features.find((f) => f.id === "zonedet1")!.points!;
  });
const count = async (page: Page) => (await zone(page)).length;

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

test("Detail takes points away, adds rough ones, and works on a picked stretch", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "The panel's slider and keys are the desktop's way");
  await page.goto(proj("/maps"));
  const id = await makeMap(page);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);

  // Detail… in the zone's right-click menu picks it and puts the focus on the slider.
  const box = (await page.locator(".map-top").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "Detail…" }).click();
  const slider = page.locator("#shape-detail-slider");
  await expect(slider).toBeVisible();
  await expect(slider).toBeFocused();
  const detail = page.getByRole("group", { name: "Detail" });
  await expect(detail.getByRole("spinbutton", { name: "Points" })).toHaveValue("60");

  // Fewer: the preview says how many, Apply keeps it, undo brings all 60 back.
  await slider.focus();
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  await expect(detail).toContainText("60 →");
  await expect(page.locator(".detail-ghost")).toBeVisible();
  await detail.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => count(page)).toBeLessThan(60);
  await expect(page.locator(".detail-ghost")).toBeHidden();
  const fewer = await count(page);
  await expect(detail.getByRole("spinbutton", { name: "Points" })).toHaveValue(String(fewer));
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(60);

  // Esc puts a change shown back.
  await slider.focus();
  await page.keyboard.press("PageDown");
  await expect(detail).toContainText("60 →");
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail-ghost")).toBeHidden();
  await page.waitForTimeout(600);
  expect(await count(page)).toBe(60);

  // Rough, with a typed seed: more points, off the old line; the same seed again gives the same.
  const rough = async () => {
    await slider.focus();
    await page.keyboard.press("PageUp");
    await detail.getByRole("button", { name: "Rough" }).click();
    await detail.getByRole("textbox", { name: "Seed" }).fill("heron-7");
    await expect(detail).toContainText("wanders off");
    await detail.getByRole("button", { name: "Apply" }).click();
    await expect.poll(() => count(page)).toBeGreaterThan(60);
    return zone(page);
  };
  const first = await rough();
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(60);
  const second = await rough();
  expect(second).toEqual(first);
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(60);
  const before = await zone(page);

  // In points: every point picked, Detail in the strip thins the stretch from the first to the
  // last; its two ends stay where they were.
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("toolbar", { name: "Points" })).toBeVisible();
  await page.keyboard.press("Control+a");
  const strip = page.locator(".points-strip");
  await expect(strip).toContainText("60 of 60 points");
  await strip.getByRole("button", { name: "Detail", exact: true }).click();
  const popup = page.locator(".shape-detail.is-popup");
  await popup.locator('input[type="range"]').focus();
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  await popup.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => count(page)).toBeLessThan(60);
  const after = await zone(page);
  expect(after[0]).toEqual(before[0]);
  expect(after[after.length - 1]).toEqual(before[59]);
  // The stretch stays picked, at its new points.
  await expect(strip).toContainText(`${after.length} of ${after.length} points`);

  await cleanUp(page, id);
});
