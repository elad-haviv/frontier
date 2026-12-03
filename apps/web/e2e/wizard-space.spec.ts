import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * The space level of the World Wizard: reached from the breadcrumb, an automatic skeleton with
 * every stage empty, "Make space", the galaxy and "You are here", the stars round home and a system
 * made for one, a change upstream marking the stages after it not up to date and running them again,
 * constellations drawn and the same stars in the sky view, planes and portals (an unreachable plane,
 * a portal joining it), an encyclopedia entry, the empty states, a world that never had a space
 * level keeping its old sky, and saving with the world. Runs at phone and desktop size.
 */

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `space-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Space ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

const chip = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first().locator(".ww-chip");

async function openSpace(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Space", exact: true })
    .or(page.getByRole("button", { name: /^Space ›/ }))
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
}

/** Goes to a stage: its ring in the list, or on a phone the Stage select. */
async function pickStage(page: Page, title: string): Promise<void> {
  const select = page.getByTestId("stage-select");
  if (await select.isVisible()) {
    const value = await select.locator("option", { hasText: title }).first().getAttribute("value");
    await select.selectOption(value!);
    return;
  }
  await page.getByRole("button", { name: new RegExp(`^\\d ${title}`) }).click();
}
test("the space level: skeleton, making it, the galaxy, stars, constellations, planes, entries and saving", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Space world", inputs: { seed: 48213 } },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  await page.goto(url);
  await expect(page.getByLabel("World name")).toBeVisible();

  await test.step("a world that never had a space level opens it as an empty skeleton", async () => {
    await openSpace(page);
    await expect(page.getByTestId("space-skeleton")).toBeVisible();
    for (const t of [
      "The universe and its laws",
      "The galaxy",
      "Stars and the neighbourhood",
      "Special objects",
      "The sky and constellations",
      "Routes and travel",
      "Planes and parallel worlds",
      "Cosmic time and events",
    ]) {
      await expect(chip(page, t)).toHaveText("Empty");
    }
    await expect(page.getByTestId("galaxy-map")).toBeVisible();
    await expect(page.getByTestId("skeleton-note")).toBeVisible();
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("the old sky is untouched until the sky stage is made", async () => {
    await page.getByTestId("open-sky").count();
    await page.goto(`${url}${url.includes("?") ? "&" : "?"}level=system&view=sky`);
    await expect(page.getByTestId("sky-view")).toBeVisible();
    await expect(page.getByTestId("sky-lines")).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
  });

  await test.step("Make space makes every stage", async () => {
    await page.getByTestId("make-space").click();
    for (const t of [
      "The universe and its laws",
      "The galaxy",
      "Stars and the neighbourhood",
      "The sky and constellations",
      "Planes and parallel worlds",
    ]) {
      await expect(chip(page, t)).toHaveText("Generated");
    }
    await expect(page.getByTestId("space-skeleton")).toHaveCount(0);
  });

  await test.step("You are here opens the stars round home, from the keyboard", async () => {
    await pickStage(page, "The galaxy");
    await expect(page.getByTestId("habitable-band")).toBeVisible();
    await page.getByTestId("you-are-here").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("neighbour-map")).toBeVisible();
    await expect(page.getByTestId("compass").first()).toBeAttached();
    const count = Number(await page.getByTestId("neighbour-map").getAttribute("data-count"));
    expect(count).toBeGreaterThan(15);
    await expect(page.getByTestId("star-count")).toContainText(`${count} stars`);
  });

  await test.step("a star is read, filtered, and given a system of its own on demand", async () => {
    await page.getByTestId("star-list").locator("button").nth(1).click();
    await expect(page.getByTestId("star-card")).toBeVisible();
    await expect(page.getByTestId("star-system")).toContainText("No system yet");
    await page.getByTestId("make-and-open-system").click();
    await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
    // The way back: Space, with the star still picked.
    await page.locator(".ws-phone-back:visible, .ws-other-crumbs button:visible").first().click();
    await expect(page.getByTestId("star-system")).toContainText("Its system");
    await expect(page.getByTestId("star-count")).toContainText("1 with a system");
    await page.getByRole("checkbox", { name: "Could hold life" }).check();
    const shown = await page.getByTestId("star-list").locator("button").count();
    expect(shown).toBeLessThan(
      Number(await page.getByTestId("neighbour-map").getAttribute("data-count")),
    );
    await page.getByRole("checkbox", { name: "Could hold life" }).uncheck();
  });

  await test.step("changing the galaxy marks what reads it not up to date, and running it again clears that", async () => {
    await pickStage(page, "The galaxy");
    const slider = page.getByRole("slider", { name: /Home's distance from the centre/ });
    await slider.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(chip(page, "Stars and the neighbourhood")).toHaveText("Out of date");
    await expect(chip(page, "The sky and constellations")).toHaveText("Out of date");
    await pickStage(page, "The galaxy");
    await page.getByRole("button", { name: /Update the \d stages? this changed/ }).click();
    await expect(chip(page, "Stars and the neighbourhood")).toHaveText("Generated");
    await expect(chip(page, "The sky and constellations")).toHaveText("Generated");
  });

  await test.step("constellations are joined between stars, and are in the sky view", async () => {
    await pickStage(page, "The sky and constellations");
    await expect(page.getByTestId("sky-chart")).toBeVisible();
    const list = page.getByRole("list", { name: "Constellations" }).locator("button");
    expect(await list.count()).toBeGreaterThanOrEqual(3);
    await page.getByRole("button", { name: "Add a constellation" }).click();
    await expect(page.getByTestId("constellation-card")).toBeVisible();
    const from = page.getByTestId("constellation-card").locator(".sp-join select").nth(0);
    const to = page.getByTestId("constellation-card").locator(".sp-join select").nth(1);
    await from.selectOption({ index: 1 });
    await to.selectOption({ index: 2 });
    await page.getByTestId("join-stars").click();
    await expect(page.getByTestId("constellation-card")).toContainText("2 stars, 1 line");
    await page.getByTestId("open-sky").click();
    await expect(page.getByTestId("sky-view")).toBeVisible();
    await expect(page.getByTestId("sky-lines")).toBeVisible();
  });

  await test.step("back in space: the planes diagram, an unreachable plane and a portal to it", async () => {
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
    await pickStage(page, "Planes and parallel worlds");
    await expect(page.getByTestId("planes-diagram")).toBeVisible();
    const before = await page.getByTestId("plane-list").locator("button").count();
    await page.getByTestId("add-plane").click();
    await expect(page.getByTestId("plane-list").locator("button")).toHaveCount(before + 1);
    await expect(page.getByTestId("unreachable")).toContainText("A new plane");
    await page.getByTestId("add-portal").click();
    await expect(page.getByTestId("portal-card")).toBeVisible();
    // The new portal joins this universe to the plane that was just added, not the first two in the list.
    await expect(page.getByTestId("portal-card")).toContainText("This universe");
    await expect(page.getByTestId("portal-list")).toContainText("A new plane");
    await expect(page.getByTestId("portal-words")).toContainText("Always open");
    await page
      .getByTestId("portal-card")
      .locator('.sp-end[data-end="The other end"] select')
      .first()
      .selectOption({ label: "A new plane" });
    await page
      .getByTestId("portal-card")
      .getByRole("radio", { name: "Opens again and again" })
      .check();
    await expect(page.getByTestId("portal-words")).toContainText("Opens every");
    await expect(page.getByTestId("unreachable")).toHaveCount(0);
  });

  await test.step("a plane's card: time flow, and an entry is made and linked", async () => {
    await page.getByTestId("plane-list").locator("button").nth(1).click();
    await expect(page.getByTestId("plane-card")).toBeVisible();
    await page.getByTestId("space-entry").getByRole("button", { name: "Make an entry" }).click();
    await expect(page.getByTestId("space-entry")).toContainText("Linked to", { timeout: 20_000 });
  });

  await test.step("empty states say what to do", async () => {
    await pickStage(page, "The universe and its laws");
    await expect(page.getByTestId("empty-forces")).toBeVisible();
    await page.getByRole("button", { name: "Add a force" }).click();
    await expect(page.getByTestId("empty-forces")).toHaveCount(0);
    await pickStage(page, "Cosmic time and events");
    const events = page.getByRole("list", { name: "Cosmic events" }).locator("button");
    for (let left = await events.count(); left > 0; left--) {
      await page.getByRole("list", { name: "Cosmic events" }).locator("button").first().click();
      await page.getByRole("button", { name: "Remove", exact: true }).click();
    }
    await expect(page.getByTestId("empty-events")).toBeVisible();
    await expect(page.getByTestId("timeline-empty")).toBeVisible();
    await page
      .getByTestId("timeline-empty")
      .getByRole("button", { name: "Make a few from the seed" })
      .click();
    await expect(page.getByRole("list", { name: "Cosmic events" })).toBeVisible();
    await expect(page.getByTestId("timeline")).toContainText("1 billion years ago");
    for (let left = await events.count(); left > 0; left--) {
      await page.getByRole("list", { name: "Cosmic events" }).locator("button").first().click();
      await page.getByRole("button", { name: "Remove", exact: true }).click();
    }
    await expect(page.getByTestId("empty-events")).toBeVisible();
    await page.getByTestId("later-events").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("later-events")).toContainText("Coming later");
  });

  await test.step("travel times between two stars", async () => {
    await pickStage(page, "Routes and travel");
    await page.getByTestId("trip-to").selectOption({ index: 2 });
    await expect(page.getByTestId("trip")).toContainText("A radio or light signal takes");
    await expect(page.getByTestId("trip")).toContainText("speed of light");
  });

  await test.step("all of it is saved with the world", async () => {
    await expect(page.locator(".ww-save").first()).toContainText(/Saved/, { timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
    await expect(chip(page, "The galaxy")).toHaveText("Edited by hand");
    await pickStage(page, "Planes and parallel worlds");
    await expect(
      page.getByTestId("plane-list").locator("button", { hasText: "A new plane" }),
    ).toBeVisible();
    if (phone) await noSidewaysScroll(page);
  });
});
