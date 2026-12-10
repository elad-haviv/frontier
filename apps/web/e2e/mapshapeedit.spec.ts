import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";
import { pickTool } from "./mapTools.ts";

/**
 * Editing shapes freely (stage 58): the frame round a picked zone turns and sizes it; its points
 * are picked by a line and a box, dragged, deleted and added between; the keys turn and flip; and
 * the Zone tool traces a zone freehand.
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Point = { x: number; y: number };
type Feature = { id: string; kind: string; points?: [number, number][] };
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
const firstPoints = async (page: Page) => (await zones(page))[0]?.points ?? [];

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

/** A place on the map, as an offset from the middle of its canvas (which narrows as panes open). */
async function on(page: Page, off: Point): Promise<Point> {
  await page.waitForTimeout(150);
  const box = (await page.locator(".map-top").boundingBox())!;
  return { x: box.x + box.width / 2 + off.x, y: box.y + box.height / 2 + off.y };
}

async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const centre = (pts: [number, number][]) => [
  pts.reduce((s, p) => s + p[0], 0) / pts.length,
  pts.reduce((s, p) => s + p[1], 0) / pts.length,
];

test("turns and sizes a zone, edits its points, and traces a zone freehand", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "The frame's handles and keys are the desktop's way");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Shape edit ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);

  // A square zone, corner by corner.
  await pickTool(page, "Zone");
  const square: Point[] = [
    { x: -80, y: -80 },
    { x: 80, y: -80 },
    { x: 80, y: 80 },
    { x: -80, y: 80 },
  ];
  for (const p of square) {
    const at = await on(page, p);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(80);
  }
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await zones(page)).length).toBe(1);
  const before = await firstPoints(page);
  expect(before).toHaveLength(4);

  // Picked, it has a frame: the turn knob turns it, about its middle.
  await pickTool(page, "Select");
  const inside = await on(page, { x: 20, y: 20 });
  await page.mouse.click(inside.x, inside.y);
  const knob = page.locator('[data-handle="turn"]');
  await expect(knob).toBeVisible();
  const k = (await knob.boundingBox())!;
  await drag(page, { x: k.x + k.width / 2, y: k.y + k.height / 2 }, { x: k.x + 160, y: k.y + 60 });
  await expect.poll(async () => (await firstPoints(page))[0]).not.toEqual(before[0]);
  const turned = await firstPoints(page);
  const [bx, by] = centre(before);
  const [tx, ty] = centre(turned);
  expect(Math.hypot(tx - bx, ty - by)).toBeLessThan(2);
  await page.keyboard.press("Control+z");
  await expect.poll(() => firstPoints(page)).toEqual(before);

  // A corner square sizes it, keeping its proportions.
  const corner = (await page.locator('[data-handle="1,1"]').boundingBox())!;
  const cx = corner.x + corner.width / 2;
  const cy = corner.y + corner.height / 2;
  await drag(page, { x: cx, y: cy }, { x: cx + 40, y: cy + 40 });
  await expect.poll(async () => (await firstPoints(page))[2]).not.toEqual(before[2]);
  const sized = await firstPoints(page);
  const w = (pts: [number, number][]) => Math.abs(pts[1]![0] - pts[0]![0]);
  const h = (pts: [number, number][]) => Math.abs(pts[2]![1] - pts[1]![1]);
  expect(w(sized)).toBeGreaterThan(w(before));
  expect(w(sized) / h(sized)).toBeCloseTo(w(before) / h(before), 1);
  await page.keyboard.press("Control+z");
  await expect.poll(() => firstPoints(page)).toEqual(before);

  // "]" turns it by 15°.
  await page.locator(".map-frame").focus();
  await page.keyboard.press("]");
  await expect.poll(async () => (await firstPoints(page))[0]).not.toEqual(before[0]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => firstPoints(page)).toEqual(before);

  // The pivot dragged to a corner: "]" turns about that corner, which stays put.
  const pivot = (await page.locator('[data-handle="pivot"]').boundingBox())!;
  await drag(
    page,
    { x: pivot.x + pivot.width / 2, y: pivot.y + pivot.height / 2 },
    await on(page, { x: -80, y: -80 }),
  );
  await page.locator(".map-frame").focus();
  await page.keyboard.press("]");
  await expect.poll(async () => (await firstPoints(page))[2]).not.toEqual(before[2]);
  const aboutCorner = await firstPoints(page);
  expect(
    Math.hypot(aboutCorner[0]![0] - before[0]![0], aboutCorner[0]![1] - before[0]![1]),
  ).toBeLessThan(3);
  await page.keyboard.press("Control+z");
  await expect.poll(() => firstPoints(page)).toEqual(before);

  // Enter goes into its points. A box picks the right-hand two; Delete would leave too few, so
  // the zone says why; Add points between adds one.
  await page.keyboard.press("Enter");
  const options = page.getByRole("toolbar", { name: "Points" });
  await expect(options).toBeVisible();
  const strip = page.locator(".points-strip");
  await page.keyboard.down("Shift");
  await drag(page, await on(page, { x: 50, y: -110 }), await on(page, { x: 110, y: 110 }));
  await page.keyboard.up("Shift");
  await expect(strip).toContainText("2 of 4 points");
  await strip.getByRole("button", { name: "Add points between" }).click();
  await expect.poll(async () => (await firstPoints(page)).length).toBe(5);
  await expect(strip).toContainText("of 5 points");

  // Dragging a picked point moves the points picked with it.
  const moved = await firstPoints(page);
  const from = await on(page, { x: 80, y: -80 });
  await drag(page, from, { x: from.x + 30, y: from.y });
  await expect.poll(async () => (await firstPoints(page))[1]).not.toEqual(moved[1]);

  // A click on nothing, then a click on a line (not its "+"), picks its two ends; Delete takes them.
  const empty = await on(page, { x: -200, y: -150 });
  await page.mouse.click(empty.x, empty.y);
  const line = await on(page, { x: -80, y: 45 });
  await page.mouse.click(line.x, line.y);
  await expect(strip).toContainText("2 of 5 points");
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await firstPoints(page)).length).toBe(3);

  // Esc leaves the points, then the zone.
  await page.keyboard.press("Escape");
  await expect(options).toBeHidden();

  // Held down, the Zone button offers Freehand; a loop traced becomes a zone with far fewer
  // points than the stroke.
  await page.keyboard.press("Escape");
  const zoneButton = page
    .getByRole("toolbar", { name: "Map tools" })
    .getByRole("button", { name: "Zone", exact: true });
  const zb = (await zoneButton.boundingBox())!;
  await page.mouse.move(zb.x + zb.width / 2, zb.y + zb.height / 2);
  await page.mouse.down();
  await expect(page.getByRole("menu", { name: "Zone" })).toBeVisible();
  await page.mouse.up();
  await page.getByRole("menuitem", { name: /^Freehand/ }).click();
  await expect(
    page.getByRole("toolbar", { name: "Zone options" }).getByRole("button", { name: "Freehand" }),
  ).toHaveAttribute("aria-pressed", "true");
  const mid = await on(page, { x: 0, y: 160 });
  await page.mouse.move(mid.x + 90, mid.y);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    await page.mouse.move(mid.x + 90 * Math.cos(a), mid.y + 50 * Math.sin(a));
  }
  await page.mouse.up();
  await expect.poll(async () => (await zones(page)).length).toBe(2);
  const traced = (await zones(page))[1]!.points!;
  expect(traced.length).toBeGreaterThan(6);
  expect(traced.length).toBeLessThan(40);

  await cleanUp(page, id);
});
