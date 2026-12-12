import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The map's tools since stage 49: a rail on a desktop with Find & suggest as a list, one row on a
 * phone with More tools as a list. These pick a tool, or say which button shows it, either way.
 */
const bar = (page: Page) => page.getByRole("toolbar", { name: "Map tools" });
const lists = /^(Find & suggest|More tools)$/;

/** Tools held in a drawing button's list (stage 71): the Magic wand is in Zone's. */
const HELD: Record<string, string> = { "Magic wand": "Zone" };

/** Picks a map tool (or Redo, or Select several) wherever it is: on the bar, or in its list. */
export async function pickTool(page: Page, name: string): Promise<void> {
  await expect(bar(page)).toBeVisible();
  const holder = HELD[name];
  if (holder) {
    // A right-click opens a held button's list, as holding it does.
    await bar(page).getByRole("button", { name: holder, exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
    return;
  }
  const direct = bar(page).getByRole("button", { name, exact: true });
  if (await direct.isVisible()) return direct.click();
  await bar(page).getByRole("button", { name: lists }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
}

/** The button that shows whether a tool is in use: its own, or the list's that holds it. */
export async function toolButton(page: Page, name: string): Promise<Locator> {
  await expect(bar(page)).toBeVisible();
  const direct = bar(page).getByRole("button", { name, exact: true });
  return (await direct.isVisible()) ? direct : bar(page).getByRole("button", { name: lists });
}

/** Shows the globe as "globe", "plate" (laid flat) or a projection's id. */
export async function chooseView(page: Page, to: string): Promise<void> {
  await expect(page.locator(".map-view-controls")).toBeVisible();
  const list = page.getByRole("combobox", { name: "View", exact: true });
  if (await list.isVisible()) return void (await list.selectOption(to));
  if (to === "globe" || to === "plate") {
    return page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: to === "globe" ? "Globe" : "Flat" })
      .click();
  }
  await page.getByRole("combobox", { name: "Projection" }).selectOption(to);
}

/** Expects the globe to be shown as `view`. */
export async function expectView(page: Page, view: string): Promise<void> {
  await expect(page.locator(".map-view-controls")).toBeVisible();
  const list = page.getByRole("combobox", { name: "View", exact: true });
  if (await list.isVisible()) return expect(list).toHaveValue(view);
  await expect(page.getByRole("combobox", { name: "Projection" })).toHaveValue(view);
}
