import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";
import { chooseView } from "./mapTools.ts";

/**
 * The map editor of stages 50 to 53: focus mode, turning a projected globe by dragging, shapes
 * from an SVG file, the Styles pane's list and style page, and the notice at the map's foot.
 */

test.describe.configure({ mode: "serial" });

const IMAGE = "99 Appendices/Images/map one.png";

const makeMap = (page: Page, title: string, kind: "sphere" | "flat") =>
  page.evaluate(
    async ({ title, kind, image }) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, kind, image }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    { title, kind, image: IMAGE },
  );

const cleanUp = (page: Page, maps: string[]) =>
  page.evaluate(async (maps) => {
    for (const id of maps) await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, maps);

type Stored = {
  features: { kind: string; label: string | null; layer: string; points?: number[][] }[];
  layers: { id: string; name: string }[];
};
const stored = (page: Page, id: string) =>
  page.evaluate(async (id) => (await (await fetch(`${API}/maps/${id}`)).json()).map as Stored, id);

const viewOf = (url: string) => decodeURIComponent(new URL(url).searchParams.get("v") ?? "");

async function centre(page: Page) {
  const box = (await page.locator(".map-top").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("focus mode hides the side bars and the top bar, and Esc or \\ brings them back", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Focus mode is for a desktop");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Focused ${Date.now().toString(36)}`, "flat");
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  const side = page.getByRole("complementary", { name: "Side bar" });
  await expect(side).toBeVisible();

  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await expect(side).toBeHidden();
  await expect(page.getByRole("button", { name: "Leave focus" })).toBeVisible();
  // The panels float over the map in focus: the map keeps its width.
  const before = (await page.locator(".map-top").boundingBox())!.width;
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  const panels = page.getByRole("complementary", { name: "Side panels" });
  await expect(panels).toBeVisible();
  await page.waitForTimeout(200);
  expect((await page.locator(".map-top").boundingBox())!.width).toBe(before);
  await page.screenshot({ path: test.info().outputPath("focus-panels.png") });
  await page.getByRole("button", { name: "Hide the panels" }).click();
  await expect(panels).toBeHidden();
  // Esc leaves it, as the last thing it steps back from.
  await page.keyboard.press("Escape");
  await expect(side).toBeVisible();
  // The \ key goes in and out, and the choice is kept for the next map.
  await page.locator(".map-top").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("\\");
  await expect(side).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Leave focus" })).toBeVisible();
  await page.getByRole("button", { name: "Leave focus" }).click();
  await expect(side).toBeVisible();
  await cleanUp(page, [id]);
});

test("Turn: a drag turns the globe beneath a projection, and Done ends it", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Dragged with a mouse");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Turned ${Date.now().toString(36)}`, "sphere");
  await page.goto(proj(`/map/${id}`));
  await chooseView(page, "robinson");
  await expect(page).toHaveURL(/v=x%2Crobinson|v=x,robinson/);

  const turn = page.getByRole("button", { name: "Turn" });
  await turn.click();
  await expect(turn).toHaveAttribute("aria-pressed", "true");
  const bar = page.getByRole("group", { name: "Turning" });
  await expect(bar).toContainText("Drag to turn the globe");

  // A drag upward tilts the globe: the latitude of the middle changes, the zoom does not.
  const before = viewOf(page.url()).split(",");
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x, c.y - 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => viewOf(page.url()).split(",")[3]).not.toBe(before[3]);
  expect(viewOf(page.url()).split(",")[5]).toBe(before[5]);

  // Upright puts north straight up again.
  await bar.getByRole("button", { name: "Upright" }).click();
  await expect.poll(() => Number(viewOf(page.url()).split(",")[4] ?? 0)).toBe(0);
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(bar).toHaveCount(0);
  await expect(turn).toHaveAttribute("aria-pressed", "false");
  await cleanUp(page, [id]);
});

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <path id="north-isle" d="M10 10 L90 10 L90 90 L10 90 Z"/>
  <polyline id="the-road" fill="none" points="100 50 150 20 190 80"/>
  <text x="5" y="5">left out</text>
</svg>`;

test("brings an SVG file's shapes in as zones and paths, in a new layer named after it", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Placed at desktop size");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Shapes ${Date.now().toString(36)}`, "flat");
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();

  await page.locator(".map-frame input[type=file]").setInputFiles({
    name: "Coast.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(SVG),
  });
  const bar = page.locator(".image-frame-bar");
  await expect(bar).toContainText("2 shapes: 1 zone, 1 path");
  await expect(bar).toContainText("left out: 1 picture or text");
  await bar.getByRole("button", { name: "Import 2 shapes" }).click();
  await expect(bar).toHaveCount(0);

  await expect
    .poll(async () => {
      const map = await stored(page, id);
      const layer = map.layers.find((l) => l.name === "Coast");
      return map.features
        .filter((f) => f.layer === layer?.id)
        .map((f) => `${f.kind} ${f.label}`)
        .sort();
    })
    .toEqual(["path the road", "zone north isle"]);
  await cleanUp(page, [id]);
});

test("a notice floats at the foot of the map, clear of the tools, and × dismisses it", async ({
  page,
}) => {
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Notice ${Date.now().toString(36)}`, "flat");
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  const frame = page.locator(".map-frame");
  const before = (await frame.boundingBox())!;

  // A file with nothing but text in it: the map says so, in a balloon over the map.
  await page.locator(".map-frame input[type=file]").setInputFiles({
    name: "Words.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><text>only words</text></svg>`),
  });
  const notice = page.locator(".map-frame > .map-notice");
  await expect(notice).toContainText("This file has no shapes Frontier can use");

  // It takes no room: the map keeps its size, and the balloon sits inside it, at its foot.
  const after = (await frame.boundingBox())!;
  expect(after.y).toBe(before.y);
  expect(after.height).toBe(before.height);
  const box = (await notice.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(after.y + after.height);
  expect(box.y + box.height).toBeGreaterThan(after.y + after.height - 40);
  expect(Math.abs(box.x + box.width / 2 - (after.x + after.width / 2))).toBeLessThan(2);
  // The first-time hint (at the foot on a phone, at the top on a desktop) stays clear of it.
  const hint = (await page.locator(".map-first-hint").boundingBox())!;
  expect(hint.y + hint.height <= box.y || hint.y >= box.y + box.height).toBe(true);
  // On a phone the tools at the foot of the screen stay clear.
  const tools = page.locator(".map-tools.is-phone");
  if (await tools.count()) {
    expect(box.y + box.height).toBeLessThanOrEqual((await tools.boundingBox())!.y);
  }

  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);
  await cleanUp(page, [id]);
});

test("the Styles pane counts what uses a style, opens it on its own page, and duplicates it", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Styles are edited at desktop size");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Styled ${Date.now().toString(36)}`, "flat");
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  if ((await page.getByRole("tab", { name: "Styles" }).count()) === 0) {
    await page.getByRole("button", { name: "Layers", exact: true }).click();
  }
  await page.getByRole("tab", { name: "Styles" }).click();
  const styles = page.getByRole("tabpanel");
  const usual = styles.getByRole("button", { name: "Add the usual styles" });
  if (await usual.count()) await usual.click();

  await styles.getByRole("button", { name: "Edit Forest", exact: true }).click();
  await expect(styles.getByText("Nothing on this map uses it")).toBeVisible();
  await expect(styles.getByRole("group", { name: "The look of Forest" })).toBeVisible();
  await styles.getByRole("button", { name: "More for Forest" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await styles.getByRole("button", { name: "Back to the styles" }).click();
  await expect(styles.getByRole("button", { name: "Edit Forest copy", exact: true })).toBeVisible();
  await styles.getByRole("button", { name: "More for Forest copy" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(styles.getByRole("button", { name: "Edit Forest copy", exact: true })).toHaveCount(
    0,
  );
  await cleanUp(page, [id]);
});
