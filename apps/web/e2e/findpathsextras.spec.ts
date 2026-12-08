import { expect, type Page, test } from "./test.ts";
import {
  bar,
  cleanUp,
  click,
  findPaths,
  makeMap,
  open,
  paths,
  ready,
  status,
} from "./pathsHelpers.ts";
import { proj } from "./helpers.ts";

/**
 * Stage 47: Find paths' extras. The world's own speeds and day (Settings › Travel), the note kept
 * on a made path with Find again, and a route laid on a painted road's ink. The map is the Find
 * paths fixture (fixtures/make-find-paths.mjs: 600 × 400, a dashed road down x = 260).
 */

test.describe.configure({ mode: "serial" });

/** Puts the travel file, as Settings › Travel would. */
const putTravel = (page: Page, file: object) =>
  page.evaluate(async (file) => {
    const lib = await (await fetch(`${API}/library-files/travel`)).json();
    const put = await fetch(`${API}/library-files/travel`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, revision: lib.revision, baseBlob: lib.blob }),
    });
    if (!put.ok) throw new Error(await put.text());
  }, file);

test("Settings › Travel keeps the world's day and speeds, and says what a route reads", async ({
  page,
}) => {
  await page.goto(proj("/settings/travel"));
  await expect(page.getByRole("heading", { name: "Travel", level: 2 })).toBeVisible();
  const hours = page.getByLabel("Hours travelled in a day");
  await hours.fill("10");
  await hours.press("Enter");
  const day = page.getByLabel("A day is called", { exact: true });
  await day.fill("march");
  await day.press("Enter");
  await expect(page.locator(".travel-example")).toContainText("at 10 hours a march");
  await expect
    .poll(async () =>
      page.evaluate(async () => (await (await fetch(`${API}/library-files/travel`)).json()).file),
    )
    .toMatchObject({ hoursADay: 10, day: "march" });
  // Back to Frontier's.
  await page.getByRole("button", { name: "Back to Frontier's speeds" }).click();
  await expect(page.locator(".travel-example")).toContainText("at 8 hours a day");
  await cleanUp(page, []);
});

test("a made route keeps its note, in the world's words; Remove note and Find again", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Clicks need a mouse");
  await page.goto(proj("/maps"));
  await putTravel(page, {
    version: 1,
    hoursADay: 4,
    day: "march",
    days: "marches",
    ways: [{ id: "cart", name: "by ox-cart" }],
  });
  // Room below the Find paths bar, as in findpaths.spec.ts.
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await makeMap(page, "Kept notes");
  await open(page, id);
  await findPaths(page, "Route");
  await click(page, [160, 120]);
  await click(page, [160, 300]);
  await ready(page);
  await bar(page).getByRole("button", { name: "Cart" }).click();
  await ready(page);
  await expect(status(page)).toContainText(/about \d+½? marches by ox-cart/);
  // The route along the painted road lies on its ink.
  await expect(status(page)).toContainText("laid on its ink");
  await bar(page).getByRole("button", { name: "Make whole route" }).click();
  await expect.poll(async () => (await paths(page)).length).toBe(1);
  const [route] = (await paths(page)) as unknown as {
    points: [number, number][];
    found?: { how: string; note: string; brief?: string; again?: { stops: unknown[] } };
  }[];
  expect(route!.found).toMatchObject({
    how: "route",
    note: expect.stringContaining("Fastest way by ox-cart"),
    brief: expect.stringMatching(/^About \d+½? marches by ox-cart, Start to End\.$/),
    again: { stops: [expect.anything(), expect.anything()], mode: "cart", variant: "fast" },
  });
  expect(route!.found!.note).toContain("at 4 hours a march");
  // On the road at x = 260, not beside it.
  const onRoad = route!.points.filter((q) => Math.abs(q[0] - 260) < 8);
  expect(onRoad.length).toBeGreaterThan(0);
  for (const q of onRoad) expect(Math.abs(q[0] - 260)).toBeLessThan(2.5);

  // The Edit feature tab shows the note; Remove note takes it off, and Undo puts it back.
  const note = page.getByRole("region", { name: "Found with Find paths" });
  await expect(note).toContainText("Fastest way by ox-cart");
  await note.getByRole("button", { name: "Remove note" }).click();
  await expect(note).toHaveCount(0);
  await expect
    .poll(async () => ((await paths(page))[0] as { found?: object }).found)
    .toBeUndefined();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(note).toBeVisible();
  // Find again: the tool proposes the same route.
  await note.getByRole("button", { name: "Find again" }).click();
  await ready(page);
  await expect(status(page)).toContainText(/marches by ox-cart/);
  await cleanUp(page, [id]);
});
