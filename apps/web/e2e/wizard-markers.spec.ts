import { expect, type Locator, type Page, test } from "@playwright/test";
import { api, noSidewaysScroll, proj } from "./helpers.ts";
import { overlays } from "./wizardHelpers.ts";

/**
 * Marker sets on the World Wizard's maps (FW-2): the "Markers" control chooses what the places are
 * drawn with, the choice is saved with the world, and Escape puts back what was there. The sample
 * library has a small "Skyrim" set (see apps/server/sample-assets/markers), so the world is made
 * in the sample project.
 */

async function makeWorld(page: Page, name: string): Promise<string> {
  const res = await page.request.post(api("/worlds"), {
    data: { name, inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

async function savedSet(page: Page, id: string): Promise<string | null> {
  const res = await page.request.get(api(`/worlds/${id}`));
  const body = (await res.json()) as {
    world: { inputs: { wizard?: { markers?: { set?: string } } } };
  };
  return body.world.inputs.wizard?.markers?.set ?? null;
}

/** The Markers button: in the toolbar, or (on a phone) a row of the Overlays menu, which this opens. */
async function markersButton(page: Page): Promise<Locator> {
  const button = page.getByTestId("markers-button");
  if ((await button.count()) === 0) await page.getByRole("button", { name: /Overlays/ }).click();
  return button;
}

const menu = (page: Page): Locator => page.getByTestId("markers-menu");
const choice = (page: Page, name: string | RegExp): Locator =>
  menu(page).getByRole("option", { name });

async function settled(page: Page): Promise<void> {
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 90_000 });
}

test("a marker set is chosen from the Markers control, saved with the world, and Escape puts the old one back", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === "phone";
  const id = await makeWorld(page, `Markers ${info.project.name} ${Date.now()}`);
  await page.goto(proj(`/world/${id}`));
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.getByRole("button", { name: /Build from seed/ }).click();
  await expect(
    page.locator(".ww-stage", { hasText: "Civilisations" }).first().locator(".ww-chip"),
  ).toHaveText("Generated", { timeout: 90_000 });
  await settled(page);
  // The build is saved before the marker set is: the two saves must not be mixed up below.
  await expect(page.locator(".ww-save").first()).toHaveText("Saved");

  // An old world, and a new one with no history, draws shapes.
  expect(await savedSet(page, id)).toBeNull();
  await expect(await markersButton(page)).toContainText("Markers: Shapes");

  // The list: Shapes, Skyrim, and the library's own loose pictures (not a set the wizard knows).
  await (await markersButton(page)).click();
  await expect(menu(page)).toBeVisible();
  await expect(choice(page, "Shapes")).toHaveAttribute("aria-selected", "true");
  // What cannot be chosen yet is listed last, under the sets that are ready.
  await expect(menu(page).getByRole("option")).toHaveText([/^Shapes/, /^Skyrim/, /^Icons/]);
  await expect(choice(page, /^Icons/)).toHaveAttribute("aria-disabled", "true");
  await expect(choice(page, /^Icons/)).toContainText("Not ready yet");
  await expect(menu(page)).toContainText("Used on every map of this world and in Make maps…");
  // The pictures in the list say nothing to a screen reader: the set's name does.
  await expect(choice(page, "Skyrim")).toHaveAccessibleName("Skyrim");
  await noSidewaysScroll(page);

  // The arrow keys try a set on the map; Escape puts back what was there and nothing is saved.
  await page.keyboard.press("ArrowDown");
  await expect(choice(page, "Skyrim")).toBeFocused();
  await expect(choice(page, "Skyrim")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  // The focus is back on the button that opened the list (on a phone, the Overlays button).
  if (phone) await expect(page.getByRole("button", { name: /Overlays/ })).toBeFocused();
  else await expect(page.getByTestId("markers-button")).toBeFocused();
  await expect(await markersButton(page)).toContainText("Markers: Shapes");
  if (phone) await page.keyboard.press("Escape");
  expect(await savedSet(page, id)).toBeNull();

  // Choosing Skyrim: a click on a desktop; on a phone a tap, then Done.
  if (!phone) {
    // K opens the list from the keyboard.
    await page.keyboard.press("k");
  } else await (await markersButton(page)).click();
  await expect(menu(page)).toBeVisible();
  await choice(page, "Skyrim").click();
  if (phone) await menu(page).getByRole("button", { name: "Done" }).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(await markersButton(page)).toContainText("Markers: Skyrim");
  if (phone) await page.keyboard.press("Escape");
  await expect.poll(() => savedSet(page, id)).toBe("Skyrim");
  // No stage went out of date and nothing ran.
  await expect(page.locator(".ww-stage .ww-chip", { hasText: "Out of date" })).toHaveCount(0);
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96");

  // The key has a "Places" part naming the kinds drawn as icons (folded away on a phone).
  if (!phone) {
    const key = page.getByTestId("places-key");
    await expect(key).toBeVisible();
    await expect(key).toContainText("Places");
    await expect(key.locator("li").first()).toBeVisible();
  }

  // With Places off the control is greyed and does not open.
  const places = (await overlays(page)).getByRole("button", { name: "Places" });
  await places.click();
  await expect(page.getByTestId("markers-button")).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("markers-button").click({ force: true });
  await expect(menu(page)).toHaveCount(0);
  await places.click();
  await expect(page.getByTestId("markers-button")).not.toHaveAttribute("aria-disabled", "true");
  if (phone) await page.keyboard.press("Escape");

  // Still chosen after the page is loaded again.
  await page.reload();
  await expect(page.getByLabel("World name")).toBeVisible();
  await settled(page);
  await expect(await markersButton(page)).toContainText("Markers: Skyrim");
  await (await markersButton(page)).click();
  await expect(choice(page, "Skyrim")).toHaveAttribute("aria-selected", "true");

  // Escape after trying Shapes puts Skyrim back.
  await page.keyboard.press("ArrowUp");
  await expect(choice(page, "Shapes")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(await markersButton(page)).toContainText("Markers: Skyrim");
  expect(await savedSet(page, id)).toBe("Skyrim");
  await noSidewaysScroll(page);
});
