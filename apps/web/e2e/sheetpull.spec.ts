import { type CDPSession, expect, type Page, test } from "./test.ts";
import { entry, entryAction, proj } from "./helpers.ts";

// On a phone the bottom sheet follows a finger on its head: up to fill the screen, down to half,
// and further down to go away. Touch goes through Chromium's own touch input.

const HARBOR = "01 Places/Harbor/Harbor.md";

const IMAGE = "99 Appendices/Images/map one.png";

const sheet = (page: Page) => page.locator(".bottom-sheet:not([inert])");

/** A one-finger pull straight up or down (or across), in steps; `rest` waits before lifting. */
async function pull(
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  { steps = 10, pause = 16, rest = 150 } = {},
): Promise<void> {
  const send = (type: string, x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  await send("touchStart", from.x, from.y);
  for (let i = 1; i <= steps; i++) {
    await send(
      "touchMove",
      from.x + ((to.x - from.x) * i) / steps,
      from.y + ((to.y - from.y) * i) / steps,
    );
    await new Promise((r) => setTimeout(r, pause));
  }
  if (rest) await new Promise((r) => setTimeout(r, rest));
  await send("touchEnd", to.x, to.y);
}

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, "The bottom sheet is the phone's right side bar.");
});

test("the bottom sheet is pulled up to fill the screen and down to go away", async ({ page }) => {
  await page.goto(entry(HARBOR));
  await expect(page.locator(".entry h1").first()).toBeVisible();
  const open = async () => {
    await entryAction(page, "Private notes");
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(250);
  };
  await open();
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const top = async () => (await sheet(page).boundingBox())!.y;
  /** The middle of a tab: a pull may start on one, and does not press it. */
  const grab = async () => {
    const box = (await sheet(page)
      .getByRole("tab", { name: /^History/ })
      .boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const half = await top();
  expect(half).toBeGreaterThan(height / 2);
  const notes = sheet(page).getByRole("tab", { name: /Notes/ });

  // Up, past half way: it fills the screen, and the tab under the finger was not pressed.
  let at = await grab();
  await pull(cdp, at, { x: at.x, y: 60 });
  await expect.poll(top).toBe(0);
  await expect(notes).toHaveAttribute("aria-selected", "true");
  expect((await sheet(page).boundingBox())!.height).toBe(height);

  // Down some way: back to half.
  at = await grab();
  await pull(cdp, at, { x: at.x, y: half });
  await expect.poll(top).toBe(half);

  // A small pull is let go of; a move across scrolls the tabs and leaves the sheet alone.
  at = await grab();
  await pull(cdp, at, { x: at.x, y: at.y + 40 });
  await expect.poll(top).toBe(half);
  await pull(cdp, { x: width - 90, y: at.y }, { x: 40, y: at.y });
  expect(await top()).toBe(half);

  // A flick up fills the screen, a flick down goes back to half, and another puts it away.
  const quick = { steps: 4, rest: 0 };
  at = await grab();
  await pull(cdp, at, { x: at.x, y: at.y - 90 }, quick);
  await expect.poll(top).toBe(0);
  at = await grab();
  await pull(cdp, at, { x: at.x, y: at.y + 90 }, quick);
  await expect.poll(top).toBe(half);
  at = await grab();
  await pull(cdp, at, { x: at.x, y: at.y + 90 }, quick);
  await expect(sheet(page)).toHaveCount(0);

  // It opens at half again, and one long pull down from full puts it away too.
  await open();
  expect(await top()).toBe(half);
  const grip = sheet(page).getByRole("button", { name: "Full screen" });
  await grip.click();
  await expect.poll(top).toBe(0);
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  at = await grab();
  await pull(cdp, at, { x: at.x, y: height - 20 });
  await expect(sheet(page)).toHaveCount(0);
});

test("over a map the sheet is pulled up and back, and the map stays where it was", async ({
  page,
}) => {
  await page.goto(proj("/maps"));
  const id = await page.evaluate(
    async ({ image }) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Pull map", kind: "sphere", image }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    { image: IMAGE },
  );
  try {
    await page.goto(proj(`/map/${id}`));
    await expect(page.locator(".map-top")).toBeVisible();
    await expect(page).toHaveURL(/v=/);
    await page.getByRole("button", { name: "Layers", exact: true }).click();
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(400);
    const view = () => new URL(page.url()).searchParams.get("v");
    const before = view();
    const box = async () => (await sheet(page).boundingBox())!;
    const half = await box();
    const cdp = await page.context().newCDPSession(page);
    const x = half.x + half.width / 2;
    await pull(cdp, { x, y: half.y + 30 }, { x, y: 40 });
    await expect.poll(async () => (await box()).y).toBe(0);
    // Its foot stays where it was, above whatever the page keeps there.
    expect((await box()).height).toBeCloseTo(half.y + half.height, 0);
    await pull(cdp, { x, y: 30 }, { x, y: half.y + 30 });
    await expect.poll(async () => (await box()).y).toBeCloseTo(half.y, 0);
    expect(view()).toBe(before);
  } finally {
    await page.evaluate(async (id) => {
      await fetch(`${API}/maps/${id}`, { method: "DELETE" });
      const un = await (await fetch(`${API}/unpublished`)).json();
      for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
    }, id);
  }
});
