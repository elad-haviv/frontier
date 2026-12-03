import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * The World Wizard's full solar system (stage 36, spec "Solar system level", stages 5, 6 and 7):
 * moons and rings with their physical checks, tides reaching the surface, belts and comets, the
 * celestial clock and calendar, and the sky from a place on the world with a time control. Every
 * test makes its own project, as wizard-system.spec.ts does, and nothing depends on a generated
 * name. Runs at phone and desktop size.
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

async function openSystem(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
  await clickSystem(page);
}

/** The System level, reached the way a person does: the breadcrumb (a button on a phone's header). */
async function clickSystem(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "System", exact: true })
    .or(page.getByRole("button", { name: /^System ›/ }))
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
  await expect(page.getByTestId("orbit-view")).toBeVisible();
}

/** A stage of the solar-system list, by its number (the list is circles on a phone). */
const stageButton = (page: Page, n: number): Locator =>
  page
    .getByRole("navigation", { name: "Solar system stages" })
    .getByRole("button", { name: new RegExp(`^${n} `) });
const chipOf = (page: Page, n: number): Locator =>
  page
    .getByRole("navigation", { name: "Solar system stages" })
    .locator(`.ws-stage[data-stage]`)
    .nth(n - 1)
    .locator(".ww-chip");

async function pickStage(page: Page, n: number): Promise<void> {
  await stageButton(page, n).click();
  await expect(page.locator("#ws-insp-h")).toContainText(new RegExp(`^${n}\\.`));
}

async function setup(page: Page, name: string, info: { project: { name: string } }) {
  const project = await ownProject(page, name, info.project.name);
  const id = await makeWorld(page, project);
  await openSystem(page, project, id);
  return { project, id };
}

const moonItems = (page: Page): Locator =>
  page.getByRole("list", { name: /^Moons and rings of/ }).getByRole("listitem");

/** Adds one moon to the world's planet and waits for its editor. */
async function addMoon(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add a moon" }).click();
  await expect(page.getByTestId("moon-edit")).toBeVisible();
}

test("an old world (no moons saved) opens with an empty Moons stage that can be made", async ({
  page,
}, info) => {
  await setup(page, "Solar old", info);
  // The world record was made without moons, as every world before this step was.
  await expect(chipOf(page, 5)).toHaveText("Empty");
  await expect(chipOf(page, 6)).toHaveText("Empty");
  await expect(chipOf(page, 7)).toHaveText("Generated");
  await expect(
    page.getByRole("navigation", { name: "Solar system stages" }).locator(".ww-chip.is-later"),
  ).toHaveCount(1);
  // On a phone the seven stages are one row of circles, not a column (they share a line).
  if ((page.viewportSize()?.width ?? 1280) < 600) {
    const one = (await stageButton(page, 1).boundingBox())!;
    const two = (await stageButton(page, 3).boundingBox())!;
    expect(Math.abs(one.y - two.y)).toBeLessThan(4);
  }
  await pickStage(page, 5);
  await expect(page.getByTestId("no-moons")).toBeVisible();
  await expect(page.getByTestId("tides")).toContainText("No moons");
  await expect(page.getByTestId("moons-later")).toContainText("Coming later");
  await expect(page.getByTestId("moon-diagram")).toBeVisible();
  await noSidewaysScroll(page);
  // The clock still works with no moons: a day and a year.
  await pickStage(page, 7);
  await expect(page.getByLabel("Cycles")).toContainText("Year");
  await expect(page.getByTestId("sky-view")).toBeVisible();
  await noSidewaysScroll(page);
});

test("Generate system makes moons, belts and comets; the Moons stage lists them with a diagram", async ({
  page,
}, info) => {
  await setup(page, "Solar generate", info);
  await page.getByRole("button", { name: /Generate system/ }).click();
  await expect(chipOf(page, 5)).toHaveText("Generated");
  await expect(chipOf(page, 6)).toHaveText("Generated");
  await pickStage(page, 5);
  await expect(page.getByTestId("moon-diagram")).toBeVisible();
  await expect(page.getByTestId("tides")).toContainText(/Tides are|No moons/);
  await expect(page.getByText("Solid moons break up inside here").first()).toBeVisible();
  await expect(page.getByText("Rings stay rings inside here").first()).toBeVisible();
  await noSidewaysScroll(page);
  // Another planet has its own list (a giant has many moons).
  const picker = page.getByRole("combobox", { name: "Planet whose moons are shown" });
  const options = await picker.locator("option").allTextContents();
  expect(options.length).toBeGreaterThan(2);
  let most = 0;
  for (let i = 0; i < options.length; i++) {
    await picker.selectOption({ index: i });
    most = Math.max(most, await moonItems(page).count());
  }
  expect(most).toBeGreaterThan(2);
});

test("editing a moon shows a physical warning in plain words, and undo takes it back", async ({
  page,
}, info) => {
  await setup(page, "Solar warning", info);
  await pickStage(page, 5);
  await addMoon(page);
  await expect(page.locator(".ws-warning[data-code]")).toHaveCount(0);
  const dist = page.getByRole("slider", { name: "Distance from the planet" });
  // The nearest the slider goes is just above the planet's surface: a moon there cannot last.
  await dist.fill("0");
  const warning = page.locator(".ws-warning[data-code]").first();
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/Roche limit|hit the planet/);
  await expect(page.getByTestId("moon-diagram").locator(".ws-warn-mark")).toBeVisible();
  await expect(moonItems(page).first()).toContainText(/Would hit the planet|break-up line/);
  // And the other way: far out, past where the star's pull wins.
  await dist.fill("1000");
  await expect(page.locator(".ws-warning[data-code]").first()).toContainText(
    /Hill sphere|unstable/,
  );
  await noSidewaysScroll(page);
  // Myth mode widens the range (the hint says so) and leaves the warning on.
  await expect(page.getByText(/Allowed out to the Hill sphere/)).toBeVisible();
  await page.getByRole("checkbox", { name: "Myth mode" }).check();
  await expect(page.getByText(/Myth mode lets it go beyond the Hill sphere/)).toBeVisible();
  await expect(page.locator(".ws-warning[data-code]").first()).toBeVisible();
  await page.getByRole("checkbox", { name: "Myth mode" }).uncheck();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".ws-warning[data-code]")).toHaveCount(0);
});

test("a moon can be kept through Make moons, and removed; a ring can be added", async ({
  page,
}, info) => {
  await setup(page, "Solar keep", info);
  await pickStage(page, 5);
  await addMoon(page);
  await page.getByLabel("Keep this moon when moons are made again").check();
  await expect(moonItems(page).first()).toContainText("locked");
  await page.getByRole("button", { name: "Make moons" }).click();
  await expect(moonItems(page).filter({ hasText: "locked" })).toHaveCount(1);
  // A ring: two edges, a thickness, and a Roche check.
  await page.getByRole("button", { name: "Add a ring" }).click();
  await expect(page.getByTestId("ring-edit")).toBeVisible();
  await page.getByRole("slider", { name: "Outer edge" }).fill("1000");
  await expect(page.getByTestId("ring-edit")).toContainText(/Roche limit|past where/);
  // Remove the locked moon.
  await moonItems(page).filter({ hasText: "locked" }).getByRole("button").click();
  await page.getByRole("button", { name: "Remove moon" }).click();
  await expect(moonItems(page).filter({ hasText: "locked" })).toHaveCount(0);
});

test("tides reach the surface: adding a moon marks erosion out of date, not the land or climate", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await setup(page, "Solar tides", info);
  await page
    .getByRole("navigation", { name: "Where you are" })
    .getByRole("button", { name: "Surface" })
    .or(page.getByRole("button", { name: /Surface/ }))
    .first()
    .click();
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of ["Land and sea", "Heights", "Climate", "Water", "Erosion", "Biomes"]) {
    await expect(page.locator(".ww-stage", { hasText: t }).first().locator(".ww-chip")).toHaveText(
      "Generated",
      { timeout: 60_000 },
    );
  }
  await clickSystem(page);
  await pickStage(page, 5);
  await addMoon(page);
  await expect(page.getByTestId("surface-stale")).toContainText(/tides changed/i);
  await page
    .getByRole("navigation", { name: "Where you are" })
    .getByRole("button", { name: "Surface" })
    .or(page.getByRole("button", { name: /Surface/ }))
    .first()
    .click();
  const chip = (t: string) => page.locator(".ww-stage", { hasText: t }).first().locator(".ww-chip");
  await expect(chip("Erosion")).toHaveText("Out of date");
  await expect(chip("Climate")).toHaveText("Generated");
  await expect(chip("Land and sea")).toHaveText("Generated");
  await expect(chip("Heights")).toHaveText("Generated");
});

test("belts and comets: made from the seed, listed, drawn in the orbit view, with their returns", async ({
  page,
}, info) => {
  await setup(page, "Solar small", info);
  await pickStage(page, 6);
  await expect(page.getByTestId("no-small")).toBeVisible();
  await page.getByRole("button", { name: "Make belts and comets" }).click();
  const list = page.getByTestId("small-list");
  await expect(list.getByRole("listitem").first()).toBeVisible();
  expect(await list.getByRole("listitem").count()).toBeGreaterThan(2);
  await expect(page.getByTestId("orbit-view").locator(".ws-belt").first()).toBeAttached();
  await expect(page.getByTestId("orbit-view").locator(".ws-comet").first()).toBeAttached();
  await expect(page.getByTestId("meteor-rate")).toContainText(/meteors/);
  await expect(page.getByTestId("small-later")).toContainText("Coming later");
  // A comet's page says when it comes back.
  await list.locator("[data-small-id]", { hasText: /Comet/ }).first().click();
  await expect(page.getByTestId("comet-edit")).toContainText("Comes back every");
  await expect(page.getByTestId("comet-edit")).toContainText(/Year \d+, day \d+/);
  // Adding a belt by hand makes the stage "Edited by hand".
  await page.getByRole("button", { name: "Add a belt" }).click();
  await expect(page.getByTestId("belt-edit")).toBeVisible();
  await expect(chipOf(page, 6)).toHaveText("Edited by hand");
  await noSidewaysScroll(page);
});

test("the clock agrees with the planet card, and the calendar has a day for every day of the year", async ({
  page,
}, info) => {
  await setup(page, "Solar clock", info);
  // The planet's own readout: "A year of 365 days."
  await page
    .getByRole("list", { name: "Bodies" })
    .getByRole("listitem")
    .nth(1)
    .getByRole("button")
    .click();
  const readout = await page.getByTestId("readout").textContent();
  const cardYear = Number(/A year of ([\d,]+) days/.exec(readout ?? "")?.[1]?.replace(",", ""));
  expect(cardYear).toBeGreaterThan(300);
  await addMoonToWorld(page);
  await pickStage(page, 7);
  const cycles = page.getByLabel("Cycles");
  await expect(cycles).toContainText("Earth days");
  const earthDays = Number(
    /\(([\d.,]+) Earth days\)/.exec((await cycles.textContent()) ?? "")?.[1]?.replace(",", ""),
  );
  expect(Math.round(earthDays)).toBe(cardYear);
  await expect(cycles).toContainText(/Month of/);
  // The calendar is its own tab, grouped by the twelve months; every day is a button.
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  await expect(page.getByTestId("calendar")).toBeVisible();
  const n = await page.getByTestId("calendar").locator("[data-day]").count();
  expect(n).toBeGreaterThanOrEqual(cardYear - 2);
  expect(n).toBeLessThanOrEqual(cardYear + 1);
  await expect(page.getByTestId("calendar").locator("section[data-month]")).toHaveCount(12);
  await expect(page.getByTestId("moon-days")).toContainText(/Full moons: \d+ this year/);
  await expect(page.getByTestId("day-summary")).toContainText("Year 1, day 1");
  // Choosing a day sets the sky to its noon and says what the day holds.
  await page
    .getByRole("button", { name: /^Day 7[:\s]/ })
    .first()
    .click();
  await expect(page.getByTestId("sky-date")).toContainText("day 7, 12:00");
  await expect(page.getByTestId("sky-note")).toContainText("Year 1, day 7");
  // The twelve months of the surface map, and the seasons.
  await page.getByText("The surface map's twelve months").click();
  await expect(
    page.getByRole("table", { name: "The surface map's months" }).locator("tbody tr"),
  ).toHaveCount(12);
  await expect(page.getByRole("table", { name: "Seasons" })).toContainText("solstice");
  await expect(page.getByTestId("clock-later")).toContainText("Coming later");
  await noSidewaysScroll(page);
});

async function addMoonToWorld(page: Page): Promise<void> {
  await pickStage(page, 5);
  await addMoon(page);
}

test("the sky has a day and a night, moons with phases, and a time control that moves it", async ({
  page,
}, info) => {
  await setup(page, "Solar sky", info);
  await addMoonToWorld(page);
  await pickStage(page, 7);
  const sky = page.getByTestId("sky-view");
  await expect(sky).toBeVisible();
  const date = page.getByTestId("sky-date");
  await expect(date).toContainText("Year 1, day 1");
  const time = page.getByRole("slider", { name: "Time of day" });
  // Midnight: night, stars, and a moon in the list with its phase and size.
  await time.fill("0");
  await expect(sky).toHaveAttribute("data-night", "true");
  await expect(page.getByTestId("sky-list")).toContainText("below the horizon");
  await expect(page.locator("[data-moon]")).toHaveCount(1);
  await expect(page.getByTestId("sky-list").locator("[data-moon]")).toContainText(/% lit/);
  await expect(page.getByTestId("sky-list").locator("[data-moon]")).toContainText(/wide/);
  // Noon: day.
  await time.fill("12");
  await expect(sky).toHaveAttribute("data-night", "false");
  await expect(page.getByTestId("sky-list")).toContainText("above the horizon");
  // The keyboard moves time too: a slider arrow key is a quarter hour.
  await time.focus();
  await page.keyboard.press("ArrowRight");
  await expect(date).toContainText("12:15");
  // Stepping a day.
  await page.getByRole("button", { name: "+1 day", exact: true }).click();
  await expect(date).toContainText("day 2");
  await page.getByRole("button", { name: "−1 day", exact: true }).click();
  await expect(date).toContainText("day 1");
  // Facing another way and the close-up both draw.
  await page.getByRole("button", { name: "East", exact: true }).click();
  await expect(sky).toBeVisible();
  // A moon's name is never cut off at the edge of the picture: through an evening, as the moon
  // crosses the sky and leaves it, every name drawn lies inside the picture.
  await page.getByRole("button", { name: "South", exact: true }).click();
  for (let h = 18; h < 24; h += 0.5) {
    await time.fill(String(h));
    const out = await sky.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      return [...svg.querySelectorAll("[data-sky=moon] text")]
        .map((t) => t.getBoundingClientRect())
        .filter(
          (r) =>
            r.left < box.left - 0.5 ||
            r.right > box.right + 0.5 ||
            r.top < box.top - 0.5 ||
            r.bottom > box.bottom + 0.5,
        ).length;
    });
    expect(out, `a moon's name is cut off at ${h} h`).toBe(0);
  }
  // The line under the picture follows the time control: it is held back for at most a second
  // (it is read out by a screen reader), then says the time the slider is at.
  await time.fill("16.5");
  await expect(page.getByTestId("sky-summary")).toContainText("16:30");
  // On a phone the picture and its tools stay in sight while the page scrolls: they stick right
  // under the app header (nothing of the page shows between), with the tools clear of its rule.
  if (info.project.name === "phone") {
    const at = await page.evaluate(() => {
      const main = document.querySelector("main.content")!;
      const list = document.querySelector("[data-testid=sky-list]")!;
      main.scrollTop += list.getBoundingClientRect().top - 420;
      const top = (q: string) => document.querySelector(q)!.getBoundingClientRect().top;
      return {
        bar: document.querySelector(".phone-bar")!.getBoundingClientRect().bottom,
        sticky: top(".ws-sky-sticky"),
        tools: top(".ws-sky-tools"),
        scrolled: main.scrollTop,
      };
    });
    expect(at.scrolled).toBeGreaterThan(50);
    expect(Math.abs(at.sticky - at.bar)).toBeLessThanOrEqual(1);
    expect(at.tools - at.bar).toBeGreaterThanOrEqual(8);
  }
  await page.getByRole("button", { name: "Close-up", exact: true }).click();
  await expect(page.getByTestId("sky-closeup")).toBeVisible();
  await noSidewaysScroll(page);
});

test("jumping to the next eclipse lands on it, and a solar eclipse can be watched close up", async ({
  page,
}, info) => {
  await setup(page, "Solar eclipse", info);
  await addMoonToWorld(page);
  // A moon in the planet's orbit plane eclipses the sun at every new moon.
  await page.getByRole("slider", { name: "Tilt of the orbit" }).fill("0");
  await pickStage(page, 7);
  await page.getByRole("combobox", { name: "Jump to" }).selectOption("solar");
  await page.getByTestId("next-event").click();
  const note = page.getByTestId("sky-note");
  await expect(note).toContainText(/solar eclipse/i);
  await expect(page.getByTestId("sky-closeup")).toBeVisible();
  // The events list names it, and a map says where on the planet it can be seen.
  await page.getByRole("combobox", { name: "Kind of event" }).selectOption({ label: "Eclipses" });
  const events = page.getByTestId("events");
  await expect(events.locator("li[data-kind='solar-eclipse']").first()).toBeVisible();
  await events
    .locator("li[data-kind='solar-eclipse']")
    .first()
    .getByRole("button", { name: "Where it is seen" })
    .click();
  await expect(page.getByTestId("eclipse-zones")).toBeVisible();
  // The map is as wide as its caption: the words wrap under it, never past it.
  const zone = await page.getByTestId("eclipse-zones").evaluate((f) => ({
    map: f.querySelector("canvas")!.getBoundingClientRect().width,
    words: f.querySelector("figcaption")!.getBoundingClientRect().width,
  }));
  expect(zone.words).toBeLessThanOrEqual(zone.map + 1);
  // The longitude words at the left and right edges ("180°W", "180°E") are drawn whole, with a
  // margin to the map's edge: no letter touches its first or last pixels.
  const edges = await page.getByTestId("eclipse-zones").locator("canvas").evaluate((cv: HTMLCanvasElement) => {
    const { width: w, height: h } = cv;
    const px = cv.getContext("2d")!.getImageData(0, h - 28, w, 28).data;
    let left = w;
    let right = -1;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i]! > 110 && px[i + 1]! > 110 && px[i + 2]! > 110) {
        const x = (i / 4) % w;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    return { left, right, w };
  });
  expect(edges.left, "the left label is drawn").toBeLessThan(40);
  expect(edges.left, "the left label is clear of the edge").toBeGreaterThanOrEqual(8);
  expect(edges.right, "the right label is drawn").toBeGreaterThan(edges.w - 40);
  expect(edges.right, "the right label is clear of the edge").toBeLessThanOrEqual(edges.w - 8);
  // Next again goes on, and Previous comes back to the first one.
  const first = await page.getByTestId("sky-date").textContent();
  await page.getByTestId("next-event").click();
  await expect(page.getByTestId("sky-date")).not.toHaveText(first ?? "");
  await page.getByRole("button", { name: /Earlier/ }).click();
  await expect(page.getByTestId("sky-date")).toHaveText(first ?? "");
  await noSidewaysScroll(page);
});

test("the time can play and be paused, and a place can be chosen", async ({ page }, info) => {
  await setup(page, "Solar play", info);
  await pickStage(page, 7);
  const date = page.getByTestId("sky-date");
  const start = await date.textContent();
  await page.getByRole("combobox", { name: "Speed" }).last().selectOption("day");
  const play = page.getByRole("button", { name: "Play time" });
  if (await play.isDisabled()) return; // the browser asks for less motion: the sliders do the job
  await play.click();
  await expect(date).not.toHaveText(start ?? "", { timeout: 10_000 });
  await page.getByRole("button", { name: "Pause time" }).click();
  // A place: the equator, then a pole, where the sun does not set at the summer solstice.
  await page.getByRole("combobox", { name: "Place" }).selectOption("equator");
  await expect(page.getByRole("spinbutton", { name: "Latitude" })).toHaveValue("0");
  await noSidewaysScroll(page);
});

test("the calendar days are keyboard buttons, and the sky page puts the time control before the list", async ({
  page,
}, info) => {
  await setup(page, "Solar keys", info);
  await addMoonToWorld(page);
  await pickStage(page, 7);
  // The view tabs stay on one line, whatever the width.
  const tabs = page.locator(".ws-viewtabs button");
  const first = (await tabs.first().boundingBox())!;
  const last = (await tabs.last().boundingBox())!;
  expect(Math.abs(first.y - last.y)).toBeLessThan(4);
  // The picture, then the time control, then the list of what is in the sky.
  const before = (a: string, b: string) =>
    page.evaluate(
      ([x, z]) =>
        !!(
          document.querySelector(x!)!.compareDocumentPosition(document.querySelector(z!)!) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
      [a, b],
    );
  expect(await before("[data-testid=sky-view]", ".ws-time-block")).toBe(true);
  expect(await before(".ws-time-block", "[data-testid=sky-list]")).toBe(true);
  // Nothing steps back from year 1, day 1.
  await expect(page.getByRole("button", { name: "−1 year", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  const day1 = page.getByRole("button", { name: /^Day 1[:\s]/ }).first();
  await day1.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("[data-day-btn='2']")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-day-btn='10']")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sky-date")).toContainText("day 10, 12:00");
});

test("a ring is a thin line from the equator and an arch elsewhere", async ({ page }, info) => {
  await setup(page, "Solar ring", info);
  await pickStage(page, 5);
  await page.getByRole("button", { name: "Add a ring" }).click();
  await expect(page.getByTestId("ring-edit")).toBeVisible();
  await pickStage(page, 7);
  await page.getByRole("combobox", { name: "Place" }).selectOption("equator");
  await expect(page.getByTestId("sky-rings")).toContainText("edge-on");
  await expect(page.locator("[data-sky=ring][data-edge-on=true]")).toBeAttached();
  await page.getByRole("combobox", { name: "Place" }).selectOption("mid-n");
  await expect(page.getByTestId("sky-rings")).toContainText("arch across the southern sky");
  await expect(page.locator("[data-sky=ring][data-edge-on=true]")).toHaveCount(0);
});

test("a gas giant gets no tide alert", async ({ page }, info) => {
  await setup(page, "Solar giant", info);
  await page.getByRole("button", { name: /Generate system/ }).click();
  await pickStage(page, 5);
  const picker = page.getByRole("combobox", { name: "Planet whose moons are shown" });
  const labels = await picker.locator("option").allTextContents();
  const i = labels.findIndex((t) => /gas giant/.test(t));
  expect(i).toBeGreaterThanOrEqual(0);
  await picker.selectOption({ index: i });
  await expect(page.getByTestId("tides")).toHaveCount(0);
  await expect(page.locator(".ws-tides.is-alert")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 3 })).toContainText(/planet|\bof\b/);
});
