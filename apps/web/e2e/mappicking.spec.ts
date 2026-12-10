import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";
import { pickTool } from "./mapTools.ts";

/**
 * Picking many on the map (stage 54): Shift-drag boxes, Select all and Invert, the Box mode's
 * plain drag, moving everything picked by dragging one and with the arrows, Duplicate, the panel's
 * chips, and "Select all like this".
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Point = { x: number; y: number };
type Feature = { id: string; kind: string; layer: string; at?: [number, number] };
type Stored = { features: Feature[]; layers: { id: string; name: string }[] };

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
const markers = async (page: Page) =>
  (await stored(page)).features.filter((f) => f.kind === "marker");

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

/** A place on the map, as an offset from the middle of its canvas. */
async function on(page: Page, off: Point): Promise<Point> {
  await page.waitForTimeout(150);
  const box = (await page.locator(".map-top").boundingBox())!;
  return { x: box.x + box.width / 2 + off.x, y: box.y + box.height / 2 + off.y };
}

/** Four markers: two on the left, two on the right. */
const PLACES: Point[] = [
  { x: -120, y: -60 },
  { x: -70, y: -60 },
  { x: 70, y: -60 },
  { x: 120, y: -60 },
];

async function drag(page: Page, from: Point, to: Point) {
  const a = await on(page, from);
  const b = await on(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

const selectedTab = (page: Page, n: number) =>
  expect(page.getByRole("tab", { name: new RegExp(`^${n} selected`) })).toBeVisible();

test("boxes, selects all, inverts, moves, nudges, duplicates and picks all like this", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Shift-drag and the keys are the desktop's way");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Picking ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);

  await pickTool(page, "Marker");
  for (const [i, p] of PLACES.entries()) {
    const at = await on(page, p);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await markers(page)).length).toBe(i + 1);
  }
  await pickTool(page, "Select");
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Escape");
  // The first hint makes way for the Select tool's options.
  await page.getByRole("button", { name: "Got it" }).click();
  const options = page.getByRole("toolbar", { name: "Select options" });
  await expect(options).toBeVisible();

  // Held down, the rail's Select button lists the ways to pick; Lasso chosen there shows in the
  // options bar. A plain click on it still just picks the tool.
  const selectButton = page
    .getByRole("toolbar", { name: "Map tools" })
    .getByRole("button", { name: "Select", exact: true });
  const box = (await selectButton.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.getByRole("menu", { name: "Select" })).toBeVisible();
  await page.mouse.up();
  await page.getByRole("menuitem", { name: /^Lasso/ }).click();
  await expect(options.getByRole("button", { name: "Lasso" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await options.getByRole("button", { name: "Click" }).click();
  await selectButton.click();
  await expect(page.getByRole("menu", { name: "Select" })).toBeHidden();

  // Shift-drag on empty map boxes the two on the left; the panel counts them by kind.
  await page.keyboard.down("Shift");
  await drag(page, { x: -150, y: -90 }, { x: -40, y: -30 });
  await page.keyboard.up("Shift");
  await selectedTab(page, 2);
  await expect(page.locator(".pick-strip")).toContainText("2 picked");
  await expect(page.locator(".pick-chips")).toContainText("2 markers");

  // A box that catches nothing says so.
  await page.keyboard.down("Shift");
  await drag(page, { x: -30, y: 60 }, { x: 30, y: 120 });
  await page.keyboard.up("Shift");
  await expect(page.locator(".pick-strip")).toContainText("2 picked");

  // Ctrl+A picks all four; Ctrl+Shift+I inverts to none, and back to all.
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Control+a");
  await selectedTab(page, 4);
  await page.keyboard.press("Control+Shift+i");
  await expect(page.locator(".pick-strip")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+i");
  await selectedTab(page, 4);
  await page.keyboard.press("Escape");

  // In Box, a plain drag picks: the two on the right.
  await options.getByRole("button", { name: "Box", exact: true }).click();
  await drag(page, { x: 40, y: -90 }, { x: 150, y: -30 });
  await selectedTab(page, 2);

  // Dragging one of them moves both, by the same amount.
  const before = await markers(page);
  await drag(page, PLACES[2]!, { x: PLACES[2]!.x + 30, y: PLACES[2]!.y + 40 });
  await expect.poll(async () => (await markers(page))[2]!.at![1]).not.toBe(before[2]!.at![1]);
  const after = await markers(page);
  const moved = (i: number) => [
    after[i]!.at![0] - before[i]!.at![0],
    after[i]!.at![1] - before[i]!.at![1],
  ];
  expect(moved(0)).toEqual([0, 0]);
  expect(moved(3)[0]).toBeCloseTo(moved(2)[0], 6);
  expect(moved(3)[1]).toBeCloseTo(moved(2)[1], 6);

  // The arrows nudge them, rather than pan.
  await page.locator(".map-frame").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => (await markers(page))[3]!.at![0]).toBeGreaterThan(after[3]!.at![0]);

  // Ctrl+D duplicates them and picks the copies; Delete 2 takes the copies away.
  await page.keyboard.press("Control+d");
  await expect.poll(async () => (await markers(page)).length).toBe(6);
  await selectedTab(page, 2);
  await page.getByRole("button", { name: "Delete 2" }).click();
  await expect.poll(async () => (await markers(page)).length).toBe(4);

  // Right-click a marker: Select all like this › Same kind picks all four.
  await options.getByRole("button", { name: "Click", exact: true }).click();
  const first = await on(page, PLACES[0]!);
  await page.mouse.click(first.x, first.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Select all like this" }).click();
  await page.getByRole("menuitem", { name: "Same kind" }).click();
  await selectedTab(page, 4);
  await cleanUp(page, id);
});

test("on a phone, Select several offers Tap, Box and Lasso, and Box picks by a drawn box", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "The phone's Select several");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Picking ${info.project.name} ${Date.now().toString(36)}`);
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);
  await pickTool(page, "Marker");
  for (const [i, p] of PLACES.entries()) {
    const at = await on(page, p);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(async () => (await markers(page)).length).toBe(i + 1);
  }
  await pickTool(page, "Select");
  await pickTool(page, "Select several");
  const options = page.getByRole("toolbar", { name: "Select options" });
  await expect(options.getByRole("button", { name: "Tap", exact: true })).toBeVisible();
  await options.getByRole("button", { name: "Box", exact: true }).click();
  await drag(page, { x: -150, y: -90 }, { x: -40, y: -30 });
  await expect(page.locator(".pick-strip")).toContainText("2 picked");
  await cleanUp(page, id);
});
