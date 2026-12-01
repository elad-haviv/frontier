import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * The World Wizard's solar-system level (stage 36, spec "Solar system level"): opening it from
 * the breadcrumb, the star's mass and what follows from it, a planet's distance and what its
 * surface will get, the surface being marked out of date with the reason, Simple mode, adding and
 * removing planets and a second star, undo, and that the system is saved with the world. Every
 * test makes its own project, as wizard.spec.ts does. Runs at phone and desktop size.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string, name = "Aldmere"): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name, inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");

async function openSurface(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** The System level, reached the way a person does: the breadcrumb (a button on a phone's header). */
async function openSystem(page: Page): Promise<void> {
  // The breadcrumb's "System" on a wide screen; "System ›" in the header row of a phone.
  await page
    .getByRole("button", { name: "System", exact: true })
    .or(page.getByRole("button", { name: /^System ›/ }))
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
  await expect(page.getByTestId("orbit-view")).toBeVisible();
}

async function backToSurface(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Where you are" })
    .getByRole("button", { name: "Surface" })
    .click();
  await expect(page.getByLabel("World name")).toBeVisible();
}

async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Biomes"]) {
    await expect(chip(page, t)).toHaveText("Generated", { timeout: 30_000 });
  }
}

const facts = (page: Page): Locator => page.locator("dl[aria-label='What follows from the mass']");
const bodies = (page: Page): Locator =>
  page.getByRole("list", { name: "Bodies" }).getByRole("listitem");
const readout = (page: Page): Locator => page.getByTestId("readout");

/** Sets a range input (log sliders run 0 to 1000). */
async function slide(page: Page, name: string | RegExp, value: number): Promise<void> {
  await page.getByRole("slider", { name }).fill(String(value));
}

async function setup(page: Page, name: string, info: { project: { name: string } }) {
  const project = await ownProject(page, name, info.project.name);
  const id = await makeWorld(page, project);
  return { project, id };
}

test("System opens from the breadcrumb with its stages, orbit view and a default Sun", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System open", info);
  await openSurface(page, project, id);
  await openSystem(page);
  const stages = page.getByRole("navigation", { name: "Solar system stages" });
  await expect(stages.locator(".ws-stage")).toHaveCount(7);
  await expect(chip(page, "The star")).toHaveText("Generated");
  // Only the formation disc is still to come: moons and rings, small bodies and the clock are built.
  await expect(stages.locator(".ww-chip.is-later")).toHaveCount(1);
  await expect(stages.getByText("Coming later").first()).toBeAttached();
  // The skeleton: the Sun and this world.
  await expect(bodies(page).first()).toContainText("G2");
  await expect(page.locator("[data-planet]")).toHaveCount(1);
  await bodies(page).nth(1).getByRole("button").click();
  await expect(readout(page)).toContainText("as much light as Earth");
  await expect(readout(page)).toContainText("In the habitable zone");
  await noSidewaysScroll(page);
  // And back.
  await backToSurface(page);
  await expect(
    page
      .getByRole("navigation", { name: "Where you are" })
      .or(page.getByRole("link", { name: /Worlds/ }))
      .first(),
  ).toBeVisible();
});

test("changing the star's mass changes everything derived from it, and undo restores it", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System star", info);
  await openSurface(page, project, id);
  await openSystem(page);
  await expect(facts(page)).toContainText("Yellow dwarf");
  await page
    .getByRole("group", { name: "Named stars" })
    .getByRole("button", { name: "Red dwarf" })
    .click();
  await expect(facts(page)).toContainText("Red dwarf");
  await expect(facts(page)).toContainText("M");
  await expect(chip(page, "The star")).toHaveText("Edited by hand");
  // The mass slider moves it along the same line.
  await slide(page, "Mass", 1000);
  await expect(facts(page)).toContainText(/Blue/);
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(facts(page)).toContainText("Yellow dwarf");
  await expect(chip(page, "The star")).toHaveText("Generated");
});

test("a planet's distance changes what its surface gets, by slider and by dragging", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System distance", info);
  await openSurface(page, project, id);
  await openSystem(page);
  await bodies(page).nth(1).getByRole("button").click();
  await expect(readout(page)).toContainText("as much light as Earth");
  await slide(page, "Distance from the star", 1000);
  await expect(readout(page)).toContainText("Too cold");
  await expect(readout(page)).not.toContainText("as much light as Earth");
  await slide(page, "Distance from the star", 0);
  await expect(readout(page)).toContainText("Too hot");
  // Dragging the dot outward in the picture changes the distance the same way.
  // The sliders may have scrolled the page: bring the picture back before using the mouse on it.
  await page.getByTestId("orbit-view").scrollIntoViewIfNeeded();
  const dot = page.locator("[data-planet] .ws-dot").first();
  const before = Number(await page.locator("[data-planet]").first().getAttribute("data-a"));
  const view = (await page.getByTestId("orbit-view").boundingBox())!;
  const box = (await dot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width * 0.5 + view.width * 0.3, view.y + view.height * 0.5, {
    steps: 8,
  });
  await page.mouse.up();
  await expect
    .poll(async () => Number(await page.locator("[data-planet]").first().getAttribute("data-a")))
    .toBeGreaterThan(before);
  await noSidewaysScroll(page);
});

test("back on the surface, climate is out of date and says why", async ({ page }, info) => {
  const { project, id } = await setup(page, "System stale", info);
  await openSurface(page, project, id);
  await build(page);
  await openSystem(page);
  await page
    .getByRole("group", { name: "Named stars" })
    .getByRole("button", { name: "Orange dwarf" })
    .click();
  await expect(page.getByTestId("surface-stale")).toBeVisible();
  await expect(page.getByTestId("surface-stale")).toContainText(/the star changed/i);
  await backToSurface(page);
  await expect(chip(page, "Climate")).toHaveText("Out of date");
  await expect(chip(page, "Land and sea")).toHaveText("Generated");
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await stage(page, "Climate").locator(".ww-stage-pick").click();
  await expect(page.locator(".ww-stale-note")).toContainText("The star changed");
  // The planet card lists what comes from the system and links back.
  await page
    .getByRole("button", { name: "Planet card" })
    .or(page.getByTitle("Open the planet card"))
    .first()
    .click();
  await expect(page.getByTestId("card-from-system")).toContainText("Starlight");
  await page.getByRole("button", { name: "Edit in System" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
});

test("Simple mode really reduces the screen and keeps mass, distance, tilt and day", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System simple", info);
  await openSurface(page, project, id);
  await openSystem(page);
  const adv = page.getByText("Advanced", { exact: true });
  const stages = page.getByRole("navigation", { name: "Solar system stages" });
  await expect(adv.first()).toBeVisible();
  await expect(stages).toBeVisible();
  await expect(page.getByLabel("Hertzsprung-Russell diagram")).toBeVisible();
  await page.getByLabel("Simple mode").check();
  await expect(adv).toHaveCount(0);
  await expect(stages).toHaveCount(0);
  await expect(page.getByLabel("Hertzsprung-Russell diagram")).toHaveCount(0);
  await expect(page.getByLabel("Speed")).toHaveCount(0);
  await expect(page.getByRole("slider", { name: "Mass" })).toBeVisible();
  await expect(page.getByText("Habitable zone").first()).toBeVisible();
  await expect(page.getByText("Luminosity")).toHaveCount(0);
  await bodies(page).nth(1).getByRole("button").click();
  await expect(page.getByRole("slider", { name: "Distance from the star" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Mass" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Axial tilt" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Day length" })).toBeVisible();
  await expect(readout(page)).toBeVisible();
  await expect(page.getByText("Spin direction")).toHaveCount(0);
  await expect(page.getByText("Moons can orbit out to")).toHaveCount(0);
  await page.getByLabel("Simple mode").uncheck();
  await expect(adv.first()).toBeVisible();
  await expect(stages).toBeVisible();
  await noSidewaysScroll(page);
});

test("a red dwarf is young, not older than the universe, and the world can be moved into its habitable zone", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System zone", info);
  await openSurface(page, project, id);
  await openSystem(page);
  await page
    .getByRole("group", { name: "Named stars" })
    .getByRole("button", { name: "Red dwarf" })
    .click();
  await expect(facts(page)).toContainText(/4\.6\d? billion years, young/);
  await expect(facts(page)).not.toContainText(/1\d\d billion years/);
  await bodies(page).nth(1).getByRole("button").click();
  await expect(readout(page)).toContainText("Too cold");
  const move = page.getByRole("button", { name: /^Move Aldmere into the habitable zone/ });
  await expect(move).toBeVisible();
  await expect(page.getByTestId("zone-warning")).toBeVisible();
  await move.click();
  await expect(readout(page)).toContainText("In the habitable zone");
  await expect(move).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(readout(page)).toContainText("Too cold");
  await noSidewaysScroll(page);
});

test("an axial tilt changed in System marks climate out of date on the surface", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System tilt", info);
  await openSurface(page, project, id);
  await build(page);
  await openSystem(page);
  await bodies(page).nth(1).getByRole("button").click();
  await page
    .getByRole("group", { name: "Part of the planet" })
    .getByRole("button", { name: "Planet card" })
    .click();
  await slide(page, "Axial tilt", 70);
  await backToSurface(page);
  await expect(chip(page, "Climate")).toHaveText("Out of date");
  await expect(chip(page, "Heights")).toHaveText("Generated");
  await stage(page, "Climate").locator(".ww-stage-pick").click();
  await expect(page.locator(".ww-stale-note")).toContainText("Axial tilt changed");
  await page
    .getByRole("button", { name: "Planet card" })
    .or(page.getByTitle("Open the planet card"))
    .first()
    .click();
  await expect(page.getByTestId("card-from-system")).toContainText("70");
});

test("planets and a second star can be added and removed, and the world's planet cannot", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System add", info);
  await openSurface(page, project, id);
  await openSystem(page);
  const n0 = await bodies(page).count();
  await page.getByRole("button", { name: "+ Add a planet" }).click();
  await expect(bodies(page)).toHaveCount(n0 + 1);
  await expect(page.locator("[data-planet]")).toHaveCount(2);
  await expect(chip(page, "Planets")).toHaveText("Edited by hand");
  await page.getByRole("button", { name: "Remove planet" }).click();
  await expect(page.locator("[data-planet]")).toHaveCount(1);
  // The world being built is protected.
  await bodies(page).nth(1).getByRole("button").click();
  await expect(page.getByRole("button", { name: "Remove planet" })).toBeDisabled();
  // A second star.
  await bodies(page).first().getByRole("button").click();
  await page.getByRole("button", { name: "Add a second star" }).click();
  await expect(page.getByRole("button", { name: /Second star/ }).first()).toBeVisible();
  await page
    .getByRole("button", { name: /Second star/ })
    .first()
    .click();
  await expect(page.getByTestId("binary-config")).toContainText("circle both");
  await page.getByRole("button", { name: "Remove the second star" }).click();
  await expect(page.getByRole("button", { name: /^Second star/ })).toHaveCount(0);
  await noSidewaysScroll(page);
});

test("Generate system makes planets from the seed, and a locked stage is left alone", async ({
  page,
}, info) => {
  const { project, id } = await setup(page, "System generate", info);
  await openSurface(page, project, id);
  await openSystem(page);
  await page.getByRole("button", { name: "Lock The star" }).click();
  const star = await bodies(page).first().innerText();
  await page.getByRole("button", { name: "Generate system" }).click();
  await expect.poll(() => page.locator("[data-planet]").count()).toBeGreaterThan(2);
  expect(await bodies(page).first().innerText()).toBe(star);
  await expect(chip(page, "The star")).toHaveText("Locked");
  await noSidewaysScroll(page);
});

test("the system is saved with the world and is there after a reload", async ({ page }, info) => {
  const { project, id } = await setup(page, "System reload", info);
  await openSurface(page, project, id);
  await openSystem(page);
  await page
    .getByRole("group", { name: "Named stars" })
    .getByRole("button", { name: "Red dwarf" })
    .click();
  await page.getByRole("button", { name: "+ Add a planet" }).click();
  // Saved on the server (the save is a moment after the change).
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/p/${project}/worlds/${id}`);
        const w = (await res.json()) as {
          world: { inputs: { system?: { star?: { massSolar?: number }; planets?: unknown[] } } };
        };
        return `${w.world.inputs.system?.star?.massSolar}/${w.world.inputs.system?.planets?.length}`;
      },
      { timeout: 15_000 },
    )
    .toBe("0.25/2");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
  await expect(bodies(page).first()).toContainText("0.25 × Sun");
  await expect(page.locator("[data-planet]")).toHaveCount(2);
  await noSidewaysScroll(page);
});

test("the orbit view can be played, paused and switched to scale", async ({ page }, info) => {
  const { project, id } = await setup(page, "System play", info);
  await openSurface(page, project, id);
  await openSystem(page);
  const play = page.getByRole("button", { name: /^(Play|Pause)$/ });
  if (await play.isDisabled()) return; // reduced motion: the slider is the way
  await play.click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect
    .poll(async () => page.getByRole("slider", { name: "Time in years" }).inputValue())
    .not.toBe("0");
  await page.getByRole("button", { name: "Pause" }).click();
  await page
    .getByRole("group", { name: "Scale" })
    .getByRole("button", { name: "To scale" })
    .click();
  await expect(page.getByTestId("orbit-view")).toContainText("to scale");
  await noSidewaysScroll(page);
});
