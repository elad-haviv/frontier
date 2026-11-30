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

/**
 * The control for a layer. Where the map is wide the layers are three groups of buttons in a row;
 * where it is narrow (a laptop with the library open, a phone) they are one button, "Layer: …",
 * that opens a list of options, which this opens (and leaves open).
 */
export async function layerControl(page: Page, name: string): Promise<Locator> {
  const row = page.getByRole("group", { name: "Layers" });
  if ((await row.count()) > 0) return row.getByRole("button", { name, exact: true });
  const option = page.getByRole("option", { name, exact: true });
  if ((await option.count()) === 0) await page.getByRole("button", { name: /^Layer:/ }).click();
  return option;
}

/** Shows a layer, by its name, through whichever control the width has. */
export async function pickLayer(page: Page, name: string): Promise<void> {
  await (await layerControl(page, name)).click();
}

/** The name of the layer the map shows now. */
export async function currentLayer(page: Page): Promise<string> {
  const row = page.getByRole("group", { name: "Layers" });
  if ((await row.count()) > 0) {
    return (await row.locator('button[aria-pressed="true"]').first().textContent()) ?? "";
  }
  const text = (await page.getByRole("button", { name: /^Layer:/ }).textContent()) ?? "";
  return text.replace(/^Layer:\s*/, "").trim();
}
