import { type CDPSession, expect, type Page, test } from "./test.ts";
import { entry, proj } from "./helpers.ts";

// On a phone the side bar's drawer follows a finger: a swipe to the right pulls it out, a swipe to
// the left puts it away. Over a map only the strip along the left edge pulls it, so the map pans.
// Touch goes through Chromium's own touch input, so the events are the browser's own.

const HARBOR = "01 Places/Harbor/Harbor.md";
const IMAGE = "99 Appendices/Images/map one.png";

const drawer = (page: Page) => page.getByRole("dialog", { name: "Side bar" });

/** A one-finger swipe from one point to another, in steps, as a finger moves. */
async function swipe(
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8,
  pause = 16,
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
  await send("touchEnd", to.x, to.y);
}

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, "The drawer is the phone's side bar.");
});

test("a swipe to the right on a page pulls the drawer out, and one to the left puts it away", async ({
  page,
}) => {
  await page.goto(entry(HARBOR));
  await expect(page.locator(".entry h1").first()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const y = height / 2;

  // A short, slow pull is let go of: the drawer goes back.
  await swipe(cdp, { x: 120, y }, { x: 170, y }, 8, 60);
  await expect(drawer(page)).toBeHidden();

  // A vertical drag is the page's scroll, not the drawer.
  await swipe(cdp, { x: 120, y: y + 100 }, { x: 140, y: y - 100 });
  await expect(drawer(page)).toBeHidden();

  // Pulled past half way, it stays open, all the way out.
  await swipe(cdp, { x: 40, y }, { x: width - 20, y });
  await expect(drawer(page)).toBeVisible();
  await expect.poll(async () => (await drawer(page).boundingBox())?.x ?? -1).toBeCloseTo(0, 0);

  // A swipe to the left on the dimmed page puts it away.
  const box = (await drawer(page).boundingBox())!;
  await swipe(cdp, { x: width - 10, y }, { x: 10, y });
  await expect(drawer(page)).toBeHidden();

  // And a flick to the left on the drawer itself.
  await swipe(cdp, { x: 40, y }, { x: width - 20, y });
  await expect(drawer(page)).toBeVisible();
  await swipe(cdp, { x: box.width - 30, y }, { x: box.width - 110, y }, 3);
  await expect(drawer(page)).toBeHidden();

  // The Menu button still opens it as before.
  await page.getByRole("button", { name: "Open the side bar", exact: true }).click();
  await expect(drawer(page)).toBeVisible();
});

test("over a map a swipe pans the map, and only the left edge pulls the drawer", async ({
  page,
}) => {
  await page.goto(proj("/maps"));
  const id = await page.evaluate(
    async ({ image }) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Swipe map", kind: "sphere", image }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    { image: IMAGE },
  );
  try {
    await page.goto(proj(`/map/${id}`));
    await expect(page.locator(".map-top")).toBeVisible();
    await expect(page).toHaveURL(/v=/);
    const view = () => new URL(page.url()).searchParams.get("v");
    const before = view();
    const cdp = await page.context().newCDPSession(page);
    const box = (await page.locator(".map-top").boundingBox())!;
    const y = box.y + box.height / 2;

    await swipe(cdp, { x: box.x + 100, y }, { x: box.x + 260, y });
    await expect.poll(view).not.toBe(before);
    await expect(drawer(page)).toBeHidden();

    const panned = view();
    await swipe(cdp, { x: 6, y }, { x: box.width - 30, y });
    await expect(drawer(page)).toBeVisible();
    // The map stayed where it was while the drawer was pulled over it.
    expect(view()).toBe(panned);
  } finally {
    await page.evaluate(async (id) => {
      await fetch(`${API}/maps/${id}`, { method: "DELETE" });
      const un = await (await fetch(`${API}/unpublished`)).json();
      for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
    }, id);
  }
});
