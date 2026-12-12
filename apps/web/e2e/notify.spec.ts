import { expect, test } from "./test.ts";
import { proj, setUpAi } from "./helpers.ts";

// Stage 69: the offer of a notification while a character answers, a cut stream that still ends
// in the saved answer, and Settings › Notifications.
test("stage 69: offers notifications while waiting, and a cut stream still shows the answer", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "These change the person's AI settings: run at one size only.",
  );
  // Headless Chromium answers "denied" for notifications whatever is granted: the page is shown
  // a browser that has not been asked yet.
  await page.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "default" }),
  );
  await setUpAi(page, { conversation: "sample/reader" });
  await page.goto(proj("/talk/02%20People/Shade.md"));
  await page.getByRole("button", { name: "Draft a profile from the entries" }).click();
  await page.getByRole("button", { name: "Approve and start talking" }).click();

  // The answer is held back, then its stream is cut after the run is known, as when a phone is
  // locked: the page reads the saved answer by its run instead of saying Shade did not answer.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/characters/say/stream", async (route) => {
    await held;
    const res = await route.fetch();
    const text = await res.text();
    const cut = text.slice(0, text.indexOf("\n\n", text.indexOf("event: run")) + 2);
    await route.fulfill({ status: 200, headers: res.headers(), body: cut });
  });

  const say = page.getByLabel("Say something to Shade");
  await say.fill("Who are your friends?");
  await say.press("Enter");
  const offer = page.getByRole("group", { name: "Notifications" });
  await expect(offer).toContainText("Get a notification when Shade answers?");
  await expect(offer.getByRole("button", { name: "Turn on" })).toBeVisible();
  // Not now: the offer goes, and does not come back on this device.
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(offer).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("frontier.notifications.offer"))).toBe(
    "dismissed",
  );
  release();

  const replies = page.locator(".talk-them:not(.is-waiting)");
  await expect(replies).toHaveCount(1);
  await expect(page.getByText("did not answer")).toHaveCount(0);
  await page.unroute("**/characters/say/stream");

  // Settings › This device › Notifications.
  await page.goto("/settings/device/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await expect(page.getByText("Off on this device")).toBeVisible();
  await expect(page.getByText("None yet.")).toBeVisible();

  await page.goto(proj("/"));
  await page.evaluate(async () => {
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  });
});
