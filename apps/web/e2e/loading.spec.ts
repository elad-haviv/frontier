import { expect, test, type Page, type Route } from "./test.ts";
import { proj } from "./helpers.ts";

/** Holds every call whose address matches until `release` is called (stage 72). */
async function hold(page: Page, pattern: RegExp) {
  const waiting: Route[] = [];
  let open = false;
  await page.route(pattern, (route) => (open ? route.fallback() : void waiting.push(route)));
  return () => {
    open = true;
    for (const r of waiting.splice(0)) void r.fallback();
  };
}

const shot = async (page: Page, name: string) => {
  if (process.env.LOADING_SHOTS)
    await page.screenshot({ path: `${process.env.LOADING_SHOTS}/${name}.png` });
};

test("a slow first load shows bars shaped like the list, then the list", async ({ page }, info) => {
  const release = await hold(page, /\/api\/.*\/unpublished(\?|$)/);
  await page.goto(proj("/unpublished"));
  const loading = page.locator(".ui-loading-list");
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect(loading.locator(".ui-sk-row").first()).toBeVisible();
  await expect(page.getByText("Loading your unpublished changes")).toBeAttached();
  await shot(page, `${info.project.name}-list`);
  // A long wait says so.
  await expect(page.getByText("Still loading. The connection seems slow.")).toBeVisible({
    timeout: 6000,
  });
  await shot(page, `${info.project.name}-list-slow`);
  release();
  await expect(loading).toHaveCount(0);
});

test("a quick load shows no placeholder at all", async ({ page }) => {
  await page.goto(proj("/unpublished"));
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".ui-loading-shapes")).toHaveCount(0);
});
