import type { Locator, Page } from "@playwright/test";

/**
 * A button of the Run bar. On a phone the bar holds one action and a More menu, so a button that
 * is not on the bar is found in the menu, which this opens.
 */
export async function runBar(page: Page, name: string | RegExp): Promise<Locator> {
  const bar = page.getByRole("group", { name: "Run" });
  const direct = bar.getByRole("button", { name });
  const more = bar.getByRole("button", { name: /More/ });
  // The bar is Cancel and Confirm while a comparison is open: wait for it to be the Run bar.
  await direct.or(more).first().waitFor();
  if ((await direct.count()) > 0) return direct.first();
  await more.click();
  return page.getByRole("menuitem", { name });
}

/** Make maps…: a button in the header, or an item of the More menu on a phone. */
export async function makeMapsButton(page: Page): Promise<Locator> {
  const direct = page.getByRole("button", { name: "Make maps…" });
  if ((await direct.count()) > 0) return direct.first();
  return runBar(page, "Make maps…");
}

/** The overlay switches (Rivers, Places…): in a menu on a phone, which this opens. */
export async function overlays(page: Page): Promise<Locator> {
  const group = page.getByRole("group", { name: "Overlays" });
  if ((await group.count()) > 0) return group;
  await page.getByRole("button", { name: /Overlays/ }).click();
  return page.getByRole("group", { name: "Overlays" });
}

/** Cancel or Confirm of a before/after: in the compare panel on a wide screen, else in the Run bar. */
export function compareButton(page: Page, name: "Cancel" | "Confirm"): Locator {
  return page
    .getByRole("region", { name: "Before and after" })
    .getByRole("button", { name })
    .or(page.getByRole("group", { name: "Run" }).getByRole("button", { name }))
    .first();
}
