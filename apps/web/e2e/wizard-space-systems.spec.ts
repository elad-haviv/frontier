import { expect, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * Another star's solar system (World Wizard, FW-3): "Open its system" on a star's card in the
 * Neighbourhood, the System screen on that star ("Solar system of <star>", a strip saying it is
 * another star's), changing a planet and the star there, undo steps named for the star and the
 * planet, moons shown but not changed, removing a planet that has moons asking first, the way back
 * (the Neighbourhood with the star still picked; one "Space" button on a phone), the home world
 * staying exactly as it was, and a star with no system now. Runs at phone and desktop size.
 */

async function ownProject(page: Page, run: string): Promise<string> {
  const slug = `spsys-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Space systems ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

interface Saved {
  planet: Record<string, unknown>;
  system: unknown;
  space?: {
    systems: Record<
      string,
      {
        star: { massSolar: number };
        planets: { id: string; name: string; semiMajorAU: number }[];
        moons: { id: string; hostId: string }[];
      }
    >;
  };
}

async function saved(page: Page, slug: string, id: string): Promise<Saved> {
  const res = await page.request.get(`/api/p/${slug}/worlds/${id}`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { world: { inputs: Saved } }).world.inputs;
}

test("another star's system: open it, change it, come back, and the home world is as it was", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name);
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Aldmere", inputs: { seed: 48213 } },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  const sep = url.includes("?") ? "&" : "?";
  let homeBefore: Saved = { planet: {}, system: null };

  await test.step("a star's card offers to make its system and open it", async () => {
    await page.goto(`${url}${sep}level=space&stage=stars`);
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
    await page.getByTestId("make-space").click();
    await expect(page.getByTestId("neighbour-map")).toBeVisible();
    await page.getByTestId("star-list").locator("button").nth(3).click();
    await expect(page.getByTestId("star-card")).toBeVisible();
    await expect(page.getByTestId("star-system")).toContainText("No system yet");
    await expect(page.getByTestId("make-and-open-system")).toContainText("Make its system");
    // One button, not two.
    await expect(page.getByTestId("make-system")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Make its system/ })).toHaveCount(1);
    await expect(page.getByTestId("open-star-system")).toHaveCount(0);
  });
  const starId = (await page
    .getByTestId("star-list")
    .locator("button.is-selected")
    .getAttribute("data-star-id"))!;
  const starName = (await page.getByTestId("star-card").locator("h4").first().innerText()).trim();

  await test.step("it opens the System screen on that star", async () => {
    await page.getByTestId("make-and-open-system").click();
    await expect(
      page.getByRole("heading", { level: 1, name: `Solar system of ${starName}` }),
    ).toBeVisible();
    await expect(page.getByTestId("orbit-view")).toBeVisible();
    // It opens at the top: the title and the strip are in view, not where the map was scrolled to.
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(page.getByTestId("other-star-note")).toBeInViewport();
    // No locks (nothing can make this system again), no Worlds link, no lint badge.
    await expect(page.locator(".ww-lock")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Worlds/ })).toHaveCount(0);
    await expect(page.getByTestId("other-star-note")).toContainText("another star");
    await expect(page.getByTestId("other-star-note")).toContainText("Nothing here changes Aldmere");
    // The home-only parts are not there.
    await expect(page.getByText("this world", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Generate system/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sky and calendar" })).toHaveCount(0);
    await expect(page.locator("[data-home-only]")).toHaveCount(2);
    await expect(page.getByTestId("lint-badge")).toHaveCount(0);
    if (phone) await noSidewaysScroll(page);
  });

  const bodies = page.locator("ul[aria-label='Bodies'] [data-body-id]");
  const planetIds = async () =>
    (await bodies.evaluateAll((els) => els.map((e) => e.getAttribute("data-body-id")))).filter(
      (b) => b && b !== "star" && b !== "companion",
    ) as string[];
  const first = (await planetIds())[0]!;

  await test.step("making it was one named step", async () => {
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute(
      "title",
      new RegExp(`Undo ${starName}: make its system`),
    );
  });

  await test.step("the home world as saved before any change in that system", async () => {
    await expect
      .poll(async () => (await saved(page, slug, id)).space?.systems[starId] !== undefined)
      .toBe(true);
    homeBefore = await saved(page, slug, id);
    expect(homeBefore.planet).toBeDefined();
  });

  await test.step("a planet is changed there, and the undo step is named for the star and planet", async () => {
    await page.locator(`[data-body-id="${first}"]`).click();
    const slider = page.getByRole("slider", { name: "Distance from the star" });
    await expect(slider).toBeVisible();
    await slider.fill("620");
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toHaveAttribute("title", new RegExp(`Undo ${starName}: planet .+ distance`));
    await expect(page.getByTestId("readout")).toBeVisible();
    // The planet card is the home world's: its stage is a row that says so, not a control.
    await expect(page.getByRole("button", { name: /Planet card/ })).toHaveCount(0);
  });

  await test.step("the star changes there too, and a planet is added", async () => {
    await page.locator("[data-body-id='star']").click();
    await page.getByRole("slider", { name: "Mass" }).fill("400");
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute(
      "title",
      new RegExp(`Undo ${starName}: star mass`),
    );
    const n = (await planetIds()).length;
    await page.getByRole("button", { name: "+ Add a planet" }).click();
    await expect.poll(async () => (await planetIds()).length).toBe(n + 1);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute(
      "title",
      new RegExp(`Undo ${starName}: add a planet`),
    );
  });

  await test.step("moons are shown, not changed", async () => {
    await page.getByRole("button", { name: "Moons", exact: true }).click();
    await expect(page.getByRole("heading", { name: "5. Moons and rings" })).toBeVisible();
    const panel = page.locator("[data-panel='moons'][data-readonly]");
    await expect(panel).toBeVisible();
    await expect(
      panel.getByRole("button", { name: /Make moons|Add a moon|Add a ring/ }),
    ).toHaveCount(0);
    await expect(panel.getByRole("slider")).toHaveCount(0);
    await expect(page.getByTestId("moon-diagram")).toBeVisible();
  });

  await test.step("removing a planet that has moons asks first", async () => {
    // Wait for the save, then find a planet of this system that has moons.
    await expect
      .poll(async () => {
        const w = await saved(page, slug, id);
        return w.space?.systems[starId]?.planets.length ?? 0;
      })
      .toBeGreaterThan(1);
    const w = await saved(page, slug, id);
    const sys = w.space!.systems[starId]!;
    const withMoons = sys.moons[0]?.hostId;
    test.skip(!withMoons, "this seed made no moons for this star");
    await page.getByRole("button", { name: "Orbits", exact: true }).click();
    await page.locator(`[data-body-id="${withMoons}"]`).click();
    await page.getByRole("button", { name: "Remove planet" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("go with it");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(`[data-body-id="${withMoons}"]`)).toBeVisible();
    await page.getByRole("button", { name: "Remove planet" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.locator(`[data-body-id="${withMoons}"]`)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute(
      "title",
      new RegExp(`Undo ${starName}: planet .+ removed`),
    );
    // Undo brings it back, with the same name in the one undo list.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(`[data-body-id="${withMoons}"]`)).toBeVisible();
  });

  await test.step("the home world is exactly as it was", async () => {
    await expect
      .poll(async () => JSON.stringify((await saved(page, slug, id)).space?.systems[starId]?.star))
      .toContain("massSolar");
    await expect(page.locator(".ww-save")).toHaveText(/Saved/);
    const now = await saved(page, slug, id);
    expect(now.planet).toEqual(homeBefore.planet);
    expect(now.system).toEqual(homeBefore.system);
    expect(now.space!.systems[starId]!.star.massSolar).not.toBe(
      homeBefore.space?.systems?.[starId]?.star.massSolar,
    );
  });

  await test.step("the way back is Space, with the star still picked", async () => {
    if (phone) {
      await expect(page.getByRole("navigation", { name: "Where you are" })).toBeHidden();
      await page.getByTestId("back-to-space-phone").click();
    } else {
      await page
        .getByRole("navigation", { name: "Where you are" })
        .getByRole("button", { name: "Space", exact: true })
        .click();
    }
    await expect(page.getByRole("heading", { level: 1, name: /Space of/ })).toBeVisible();
    await expect(page.getByTestId("neighbour-map")).toBeVisible();
    await expect(page.getByTestId("star-card").locator("h4").first()).toHaveText(starName);
    await expect(page.getByTestId("open-star-system")).toBeVisible();
    // The star's card shows the mass the system has now: one source.
    await expect(page.getByTestId("star-card")).toContainText("× the Sun");
    // And it opens again with what was changed.
    await page.getByTestId("open-star-system").click();
    await expect(
      page.getByRole("heading", { level: 1, name: `Solar system of ${starName}` }),
    ).toBeVisible();
    await expect(page.locator(`[data-body-id="${first}"]`)).toBeVisible();
  });

  await test.step("a star whose system is gone says so, and can make one", async () => {
    // Undo everything back to before the system was made: the screen stays and says so.
    const undo = page.getByRole("button", { name: "Undo" });
    for (let i = 0; i < 20 && (await undo.isEnabled()); i++) {
      if ((await page.getByTestId("no-star-system").count()) > 0) break;
      await undo.click();
    }
    await expect(page.getByTestId("no-star-system")).toContainText("This star has no system now.");
    await page.getByTestId("make-star-system").click();
    await expect(page.getByTestId("orbit-view")).toBeVisible();
    await expect(page.getByTestId("other-star-note")).toBeVisible();
    if (phone) await noSidewaysScroll(page);
  });
});
