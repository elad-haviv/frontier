import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { KEYFRAMES } from "../src/wizard/stages/civilisations.ts";
import {
  compareButton,
  currentLayer,
  layerControl,
  makeMapsButton,
  overlays,
  pickLayer,
  runBar,
} from "./wizardHelpers.ts";

/**
 * Stage 11, Civilisations: the layer (states, population, cultures, religions) with its legend and
 * chooser, the time control, the History list, the controls, the Places sections and the facts of a
 * picked place, and Make maps. Every test works in a project of its own.
 */

async function ownProject(page: Page, name: string, run: string): Promise<string> {
  const slug = `${name}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `${name} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

async function makeWorld(page: Page, project: string): Promise<string> {
  const res = await page.request.post(`/api/p/${project}/worlds`, {
    data: { name: "Civ world", inputs: { seed: 48213 } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { world: { id: string } }).world.id;
}

const TEN = [
  "Land and sea",
  "Heights",
  "Climate",
  "Water",
  "Erosion",
  "Biomes",
  "Resources",
  "Landmarks",
  "Life",
  "Civilisations",
];
/** The dots on a phone: every built stage, the optional tectonic plates among them. */
const DOTS = [...TEN.slice(0, 1), "Tectonic plates", ...TEN.slice(1)];
const stage = (page: Page, title: string): Locator =>
  page.locator(".ww-stage", { hasText: title }).first();
const chip = (page: Page, title: string): Locator => stage(page, title).locator(".ww-chip");
const legend = (page: Page): Locator => page.locator(".ww-legend summary");

async function pickStage(page: Page, info: { project: { name: string } }, title: string) {
  if (info.project.name === "phone") {
    await page.locator(".ww-dots .ww-stage-pick").nth(DOTS.indexOf(title)).click();
  } else await stage(page, title).click();
}

async function open(page: Page, project: string, id: string): Promise<void> {
  await page.goto(proj(`/world/${id}`, project));
  await expect(page.getByLabel("World name")).toBeVisible();
}

/** Builds the world, waits for all ten stages to read Generated and then for the full build. */
async function build(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 120_000 });
}

async function canvasBytes(page: Page): Promise<string> {
  const url = await page
    .locator(".ww-canvas")
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  return createHash("md5").update(url).digest("hex");
}

/** Picks a map of the layer: four buttons on a wide map, one list on a phone. */
async function pickMap(page: Page, title: string): Promise<void> {
  const list = page.getByRole("combobox", { name: "Civilisations map" });
  if (await list.isVisible()) await list.selectOption({ label: title });
  else
    await page
      .getByRole("group", { name: "Map shown" })
      .getByRole("button", { name: title })
      .click();
}

const year = (page: Page): Locator => page.getByRole("slider", { name: "Year", exact: true });
const panel = (page: Page): Locator => page.locator(".wf");
const tab = (page: Page, name: "Places" | "History"): Locator =>
  page.getByRole("tab", { name: new RegExp(`^${name}`) });
const history = (page: Page): Locator => page.locator(".ww-history");
const detail = (page: Page): Locator => page.getByRole("region", { name: /The picked place/ });
const section = (page: Page, title: string): Locator =>
  panel(page).getByRole("region", { name: title, exact: true });

/** Opens the group of a Places section and returns its first row. */
async function firstRow(page: Page, sectionTitle: string, groupTitle?: string): Promise<Locator> {
  // The card opens on History on this stage: the places are on the other tab.
  await tab(page, "Places").click();
  const sec = section(page, sectionTitle);
  const g = groupTitle
    ? sec.locator("details.wf-group", { has: page.locator("summary", { hasText: groupTitle }) })
    : sec.locator("details.wf-group").first();
  if (!(await g.evaluate((el) => (el as HTMLDetailsElement).open)))
    await g.locator("summary").click();
  return g.locator(".wf-row").first();
}

async function openWorld(page: Page, info: { project: { name: string } }, name: string) {
  const project = await ownProject(page, name, info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await build(page);
  return project;
}

test("Civilisations builds with the rest, and its layer has a chooser, a legend and a time control", async ({
  page,
}, info) => {
  test.setTimeout(200_000);
  await openWorld(page, info, "Civ layer");

  const control = await layerControl(page, "Civilisations");
  await expect(control).toBeVisible();
  await expect(control).not.toHaveAttribute("aria-disabled", "true");
  await pickLayer(page, "Civilisations");
  expect(await currentLayer(page)).toBe("Civilisations");

  // States first, with their names and colours in the key.
  await expect(legend(page)).toContainText("States, now");
  const items = page.locator(".ww-legend .ww-swatches li");
  expect(await items.count()).toBeGreaterThan(2);
  await expect(items.last()).toContainText("Empty land");
  const states = await canvasBytes(page);

  // The four maps differ, and each has its own key.
  await pickMap(page, "Population");
  await expect(legend(page)).toContainText(/people per km²/i);
  const population = await canvasBytes(page);
  await pickMap(page, "Cultures");
  await expect(legend(page)).toContainText("Cultures, now");
  const cultures = await canvasBytes(page);
  await pickMap(page, "Religions");
  await expect(legend(page)).toContainText("Religions, now");
  const religions = await canvasBytes(page);
  expect(new Set([states, population, cultures, religions]).size).toBe(4);
  await pickMap(page, "States");

  // The time control: the keyframes of the past and the present, the present first shown. Only
  // the first, the middle and Now are marked.
  const slider = year(page);
  await expect(slider).toHaveAttribute("max", String(KEYFRAMES));
  await expect(slider).toHaveValue(String(KEYFRAMES));
  await expect(page.locator(".ww-time .ww-month-ticks span")).toHaveCount(3);
  await expect(page.locator(".ww-time .ww-month-ticks span").first()).toHaveText(/ ya$/);
  await expect(page.locator(".ww-time .ww-month-ticks span").last()).toHaveText("Now");
  const now = await canvasBytes(page);
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveValue(String(KEYFRAMES - 1));
  await expect(legend(page)).toContainText("years ago");
  const before = await canvasBytes(page);
  expect(before).not.toBe(now);
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  await expect(page.locator(".ww-time output")).toHaveText(/^−[\d,]+$/);
  const first = await canvasBytes(page);
  expect(first).not.toBe(now);
  expect(first).not.toBe(before);
  // Play walks to the present and stops there.
  await page.getByRole("button", { name: "Play through the history" }).click();
  await expect(slider).toHaveValue(String(KEYFRAMES), { timeout: 40_000 });
  await expect(page.getByRole("button", { name: "Play through the history" })).toBeVisible();
  expect(await canvasBytes(page)).toBe(now);

  // Routes are an overlay: on the satellite they draw roads and sea lanes.
  await pickLayer(page, "Satellite");
  const group = await overlays(page);
  const routes = group.getByRole("button", { name: "Routes" });
  const wasOn = (await routes.getAttribute("aria-pressed")) === "true";
  const plain = await canvasBytes(page);
  await routes.click();
  await expect(routes).toHaveAttribute("aria-pressed", wasOn ? "false" : "true");
  expect(await canvasBytes(page)).not.toBe(plain);
  await noSidewaysScroll(page);
});

test("Shift+3 shows the Civilisations layer, the thirteenth, and the bracket keys step the time", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The keys are the desktop's.");
  test.setTimeout(200_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openWorld(page, info, "Civ key");
  const close = page.getByRole("button", { name: "Close Library" });
  if ((await close.count()) > 0) await close.click();
  const row = page.getByRole("group", { name: "Layers" });
  await expect(row.getByRole("button", { name: "Civilisations", exact: true })).toHaveAttribute(
    "title",
    /Shift\+3/,
  );
  await page.locator(".ww-map").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Shift+3");
  expect(await currentLayer(page)).toBe("Civilisations");
  await page.keyboard.press("[");
  await expect(year(page)).toHaveValue(String(KEYFRAMES - 1));
  await page.keyboard.press("]");
  await expect(year(page)).toHaveValue(String(KEYFRAMES));
  await page.keyboard.press("1");
  expect(await currentLayer(page)).toBe("Satellite");
});

test("History lists the events in date order, filters them, and an event turns the map and the time", async ({
  page,
}, info) => {
  test.setTimeout(200_000);
  await openWorld(page, info, "Civ history");
  await pickStage(page, info, "Civilisations");
  expect(await currentLayer(page)).toBe("Civilisations");

  // The card opens on History on this stage, and it has the two tabs.
  await expect(tab(page, "History")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Places")).toHaveAttribute("aria-selected", "false");
  const h = history(page);
  await expect(h).toBeVisible();
  const rows = h.locator(".ww-event");
  // A phone lists the first fifteen and then a button (the page scrolls, not the list).
  const expand = async () => {
    const more = h.getByRole("button", { name: /^Show \d+ more/ });
    if ((await more.count()) > 0) await more.click();
  };
  await expand();
  const notable = await rows.count();
  expect(notable).toBeGreaterThan(10);
  // In date order.
  const years = await h
    .locator(".ww-event time")
    .evaluateAll((els) => els.map((e) => Number((e as HTMLElement).getAttribute("datetime"))));
  expect(years).toEqual([...years].sort((a, b) => a - b));
  expect(years.every((y) => y <= 0)).toBe(true);

  // The filter: all of it, the notable and major, the major alone.
  const how = h.getByRole("group", { name: "How much history" });
  await how.getByRole("button", { name: "All" }).click();
  await expand();
  const all = await rows.count();
  // The filter line says how many of how many.
  await expect(h.getByText(new RegExp(`Showing ${all} of ${all}:`))).toBeVisible();
  await how.getByRole("button", { name: "Major" }).click();
  await expand();
  const major = await rows.count();
  expect(all).toBeGreaterThan(notable);
  expect(notable).toBeGreaterThan(major);
  await how.getByRole("button", { name: "Notable" }).click();
  await expand();
  expect(await rows.count()).toBe(notable);
  await expect(h.getByText(new RegExp(`Showing ${notable} of ${all}:`))).toBeVisible();
  // The tab's own count is the whole history, not the filtered list.
  await expect(tab(page, "History").locator(".wf-count")).toHaveText(String(all));

  // Picking an event: the time control jumps to the nearest moment and the map turns to it.
  const slider = year(page);
  await expect(slider).toHaveValue(String(KEYFRAMES));
  const before = await canvasBytes(page);
  const early = rows.nth(Math.floor(notable / 4));
  await early.scrollIntoViewIfNeeded();
  await early.click();
  await expect(early).toHaveAttribute("aria-pressed", "true");
  await expect(slider).not.toHaveValue(String(KEYFRAMES));
  await expect(h.locator(".ww-event-detail")).toBeVisible();
  await expect(h.locator(".ww-event-detail")).toContainText(/years ago/);
  await expect(legend(page)).toContainText("years ago");
  await expect.poll(() => canvasBytes(page)).not.toBe(before);

  // Picking a place in Places afterwards brings the map back to now and puts the pin down.
  await tab(page, "Places").click();
  const place = await firstRow(page, "Settlements");
  await place.click();
  await expect(slider).toHaveValue(String(KEYFRAMES));
  await expect(legend(page)).toContainText("now");
  await tab(page, "History").click();
  await expect(h.locator(".ww-event-detail")).toHaveCount(0);
  await expand();
  await early.scrollIntoViewIfNeeded();
  await early.click();
  // Picking it again puts it down; moving the time control puts the pick down too.
  await early.click();
  await expect(h.locator(".ww-event-detail")).toHaveCount(0);

  // A late event goes to a later moment than an early one.
  await rows.nth(notable - 1).scrollIntoViewIfNeeded();
  await rows.nth(notable - 1).click();
  const late = Number(await slider.inputValue());
  await early.scrollIntoViewIfNeeded();
  await early.click();
  expect(Number(await slider.inputValue())).toBeLessThanOrEqual(late);

  // A phone keeps every row a full touch target.
  if (info.project.name === "phone") {
    const box = await rows.nth(1).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(43);
  }
  await noSidewaysScroll(page);
});

test("the controls have all seven settings, say what they do, and a new setting makes a new history", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await openWorld(page, info, "Civ controls");
  await pickStage(page, info, "Civilisations");
  const controls = page.locator(".ww-controls");
  await expect(page.getByRole("heading", { name: /11\. Civilisations/ })).toBeVisible();
  // The basics are in view; the rest are under Advanced.
  for (const s of ["Peoples", "Settlements", "Years of history"]) {
    await expect(page.getByRole("slider", { name: s })).toBeVisible();
  }
  await expect(controls.getByRole("group", { name: "How far technology gets" })).toBeVisible();
  await expect(controls.getByRole("radio", { name: "Medieval" })).toBeChecked();
  const advanced = controls.locator("details.ww-advanced");
  await expect(advanced).toHaveJSProperty("open", false);
  await advanced.locator("summary").click();
  for (const s of ["Aggressiveness", "Magic", "Trade"]) {
    await expect(page.getByRole("slider", { name: s })).toBeVisible();
  }
  // What is not built yet is said, so missing is not mistaken for broken.
  await expect(controls).toContainText(
    "Coming later: your own peoples and what each needs, events you add by hand, provinces and vassals.",
  );
  // Honest words, and the stale hint is gone.
  await expect(controls).toContainText("The most places standing at once");
  await expect(controls).toContainText("how often states go to war");
  await expect(controls).not.toContainText("kept well apart");
  await expect(controls).not.toContainText("capital candidate");

  // What the run made.
  const made = controls.getByRole("region", { name: "What this run made" });
  await expect(made).toContainText(/\d+ states? stand now/);
  await expect(made).toContainText(/\d+ peoples?/);
  await expect(made).toContainText(/cultures?/);
  await expect(made).toContainText(/religions?/);
  await expect(made).toContainText(/settlements?/);
  await expect(made).toContainText(/About .* people in all/);
  await expect(made).toContainText(/\d+ wars?/);
  const summary = await made.innerText();
  const oldestBefore = Number(
    (await page.locator(".ww-time .ww-month-ticks span").first().innerText()).replace(/[^\d]/g, ""),
  );

  // A shorter history: the stage is out of date, and running it shows before and after.
  const years = page.getByRole("slider", { name: "Years of history" });
  await years.focus();
  for (let k = 0; k < 8; k++) await page.keyboard.press("ArrowLeft");
  await expect(chip(page, "Civilisations")).toHaveText("Out of date");
  // The column does not shift sideways after a setting changes (nothing in it is wider than it).
  const column = await page
    .locator(".ww-right")
    .evaluate((el) => ({ left: el.scrollLeft, wide: el.scrollWidth, room: el.clientWidth }));
  expect(column.left).toBe(0);
  expect(column.wide).toBeLessThanOrEqual(column.room);
  await (await runBar(page, /^Run .*Civilisations/)).click();
  await expect(compareButton(page, "Confirm")).toBeVisible({ timeout: 90_000 });
  // The compare says what changed in a few plain lines, keeps the Year bar (not Season), and the
  // time control still steps the two worlds.
  const cmp = page.getByRole("region", { name: "Before and after" });
  await expect(cmp).toContainText(/States now: \d+ → \d+/);
  await expect(cmp).toContainText(/Peoples: \d+ → \d+/);
  await expect(cmp).toContainText(/People: .* → /);
  await expect(cmp).toContainText(/History: \d+ events? → \d+/);
  expect(await cmp.locator("ul > li").count()).toBeLessThanOrEqual(5);
  await expect(year(page)).toBeVisible();
  await expect(page.getByText("Season", { exact: true })).toHaveCount(0);
  await compareButton(page, "Confirm").click();
  await expect(chip(page, "Civilisations")).toHaveText("Generated", { timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 120_000 });
  await expect(made).not.toHaveText(summary);
  // The time control's oldest moment follows the new, shorter length.
  const oldest = await page.locator(".ww-time .ww-month-ticks span").first().innerText();
  expect(Number(oldest.replace(/[^\d]/g, ""))).toBeLessThan(oldestBefore);
  await noSidewaysScroll(page);
});

test("Places lists States, Peoples and cultures, Religions, Settlements and Routes, and a picked place shows its facts", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await openWorld(page, info, "Civ places");
  await pickStage(page, info, "Civilisations");
  await tab(page, "Places").click();
  await expect(panel(page).getByRole("tabpanel")).toBeVisible();

  await expect(section(page, "Routes")).toBeVisible();
  const heads = await panel(page).locator(".wf-section > h3").allTextContents();
  const wanted = ["States", "Peoples and cultures", "Religions", "Settlements", "Routes"];
  expect(heads.filter((t) => wanted.includes(t))).toEqual(wanted);
  // Events live in History, not in Places.
  expect(heads.join("|")).not.toMatch(/Events|Battles/i);
  await expect(panel(page).locator("summary", { hasText: /^Events|^Battles/ })).toHaveCount(0);

  // A state: its territory stands out and its facts are there.
  const unpicked = await canvasBytes(page);
  const stateRow = await firstRow(page, "States");
  await stateRow.click();
  await expect(detail(page)).toBeVisible();
  // (A state that has fallen says "Last ruler".)
  for (const k of ["Type", "Founded", "Capital", "(Last )?[Rr]uler"]) {
    await expect(detail(page).locator("dt", { hasText: new RegExp(`^${k}$`) })).toBeVisible();
  }
  expect(await currentLayer(page)).toBe("Civilisations");
  await expect.poll(() => canvasBytes(page)).not.toBe(unpicked);

  // It can be named: the name is in the list, in the legend of the map and in the facts of its places.
  await detail(page).getByRole("textbox", { name: "Place name" }).fill("The Test Realm");
  await detail(page).getByRole("textbox", { name: "Place name" }).press("Enter");
  await expect(
    section(page, "States").getByRole("button", { name: /The Test Realm/ }),
  ).toBeVisible();
  await expect(page.locator(".ww-legend .ww-swatches")).toContainText("The Test Realm");

  // A culture and a religion highlight their own maps.
  const culture = await firstRow(page, "Peoples and cultures", "Cultures");
  await culture.click();
  await expect(legend(page)).toContainText("Cultures");
  const religion = await firstRow(page, "Religions", "Religions");
  await religion.click();
  await expect(legend(page)).toContainText("Religions");
  await expect(detail(page)).toContainText("Chief god");

  // A settlement: its facts and a small line of its growth.
  const place = await firstRow(page, "Settlements");
  await place.click();
  for (const k of ["Size", "Population", "Founded", "Culture", "Sited for"]) {
    await expect(detail(page).locator("dt", { hasText: new RegExp(`^${k}$`) })).toBeVisible();
  }
  await expect(detail(page).locator("figure.wf-growth svg[role='img']")).toBeVisible();
  await expect(detail(page).locator("figure.wf-growth")).toContainText(/People: .* now/);

  // Lock, hide and restore work like any other place.
  const lock = detail(page).getByRole("button", { name: "Lock", exact: true });
  await lock.click();
  await expect(detail(page).getByRole("button", { name: "Locked" })).toBeVisible();
  await detail(page).getByRole("button", { name: "Locked" }).click();
  await detail(page).getByRole("button", { name: "Hide" }).click();
  const hidden = panel(page).locator("details.wf-group", { hasText: "Hidden" });
  await expect(hidden).toBeVisible();

  // A route is listed with where it goes.
  const road = await firstRow(page, "Routes", "Roads");
  await road.click();
  await expect(detail(page).locator("dt", { hasText: /^From$/ })).toBeVisible();
  await expect(detail(page).locator("dt", { hasText: /^Length$/ })).toBeVisible();

  // Every row is a full touch target on a phone.
  if (info.project.name === "phone") {
    const box = await road.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(43);
  }
  await noSidewaysScroll(page);
});

test("a state can be linked to a skeleton entry that carries its facts", async ({ page }, info) => {
  test.setTimeout(240_000);
  const project = await openWorld(page, info, "Civ entry");
  await pickStage(page, info, "Civilisations");
  const stateRow = await firstRow(page, "States");
  await stateRow.click();
  const name = await detail(page).getByRole("textbox", { name: "Place name" }).inputValue();
  expect(name.length).toBeGreaterThan(2);
  await detail(page).getByRole("button", { name: "Make an entry" }).click();
  await expect(detail(page).getByText(/Made the entry Places\//)).toBeVisible({ timeout: 20_000 });
  const drafts = (
    (await (await page.request.get(`/api/p/${project}/unpublished`)).json()) as {
      drafts: { path: string; text: string; binary: boolean }[];
    }
  ).drafts;
  const entry = drafts.find((d) => d.path.startsWith("Places/") && d.text.includes(`# ${name}`));
  expect(entry, "the entry among the unsaved changes").toBeTruthy();
  expect(entry!.text).toContain("tags: [state]");
  expect(entry!.text).toMatch(/- Type: /);
  expect(entry!.text).toMatch(/- Capital: /);
  expect(entry!.text).toMatch(/- Founded: /);
});

test("Make maps… puts the states as named zones, the roads and sea lanes as paths and the settlements as markers on the map", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const project = await openWorld(page, info, "Civ maps");
  await (await makeMapsButton(page)).click();
  const dialog = page.getByRole("dialog", { name: "Make maps from this world" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Will hold/)).toBeVisible({ timeout: 60_000 });
  for (const label of [
    "States as they are now, as zones with their names",
    "Roads and sea lanes as paths",
    "Settlements as markers",
    "Holy sites as markers",
  ]) {
    await expect(dialog.getByLabel(label)).toBeChecked();
  }
  await expect(dialog.getByText(/Will hold .*state zones?/)).toBeVisible();
  await expect(
    dialog.getByText(/Will hold .*roads? or sea lanes?|roads and sea lanes/),
  ).toBeVisible();
  await dialog.getByLabel("Map title").fill("Civ map");
  await dialog.getByRole("button", { name: "Make the map" }).click();
  await expect(page.getByRole("dialog", { name: "The map is made" })).toBeVisible({
    timeout: 120_000,
  });

  const drafts = (
    (await (await page.request.get(`/api/p/${project}/unpublished`)).json()) as {
      drafts: { path: string; text: string; binary: boolean }[];
    }
  ).drafts;
  const maps = drafts.filter((d) => d.path.startsWith(".frontier/maps/") && !d.binary);
  expect(maps).toHaveLength(1);
  const map = JSON.parse(maps[0]!.text) as {
    layers: { id: string; name: string }[];
    features: {
      kind: string;
      layer: string;
      label: string | null;
      style?: string;
      biome?: string;
    }[];
  };
  const layer = (n: string) => map.layers.find((l) => l.name === n)?.id;
  expect(layer("States")).toBeTruthy();
  expect(layer("Roads and sea lanes")).toBeTruthy();
  expect(layer("Settlements")).toBeTruthy();
  const on = (n: string) => map.features.filter((f) => f.layer === layer(n));
  // Zones with the states' names, a style (colour) each.
  const realms = on("States");
  expect(realms.length).toBeGreaterThan(2);
  expect(realms.every((f) => f.kind === "zone" && f.label && f.style)).toBe(true);
  // Roads and sea lanes are paths.
  const lines = on("Roads and sea lanes");
  expect(lines.length).toBeGreaterThan(5);
  expect(lines.every((f) => f.kind === "path")).toBe(true);
  // Settlements are markers; nothing from the history is a marker.
  const markers = map.features.filter((f) => f.kind === "marker");
  expect(on("Settlements").length).toBeGreaterThan(10);
  expect(on("Settlements").every((f) => f.kind === "marker")).toBe(true);
  expect(markers.some((f) => /arises|founded by|^Battle|conquer/i.test(f.label ?? ""))).toBe(false);
  expect(layer("Holy sites") ? on("Holy sites").every((f) => f.kind === "marker") : true).toBe(
    true,
  );
});

test("everything on the screen comes from one run: the key, the list of states and the history agree", async ({
  page,
}, info) => {
  test.setTimeout(200_000);
  await openWorld(page, info, "Civ one run");
  await pickStage(page, info, "Civilisations");
  await tab(page, "Places").click();
  const names = await section(page, "States")
    .locator("details.wf-group")
    .first()
    .evaluate(async (el) => {
      (el as HTMLDetailsElement).open = true;
      return [...el.querySelectorAll(".wf-row > span")].map((s) => s.textContent ?? "");
    });
  expect(names.length).toBeGreaterThan(2);
  // The key lists states of this run, by name.
  const keyed = await page.locator(".ww-legend .ww-swatches li").allTextContents();
  const standing = keyed.filter((t) => !/Empty land|no one holds|\(no state\)/.test(t));
  expect(standing.length).toBeGreaterThan(1);
  for (const t of standing) expect(names, t).toContain(t.trim());
  // The summary says as many states as Places lists (those that stood by the end and those that fell).
  const made = page.getByRole("region", { name: "What this run made" });
  const match = (await made.innerText()).match(/\((\d+) rose in all\)/);
  expect(Number(match![1])).toBe(names.length);
  // The count of the history is the count the summary names.
  const total = (await made.innerText()).match(/among (\d+) events/);
  await tab(page, "History").click();
  await expect(tab(page, "History").locator(".wf-count")).toHaveText(total![1]!);
  await history(page)
    .getByRole("group", { name: "How much history" })
    .getByRole("button", { name: "All" })
    .click();
  const more = history(page).getByRole("button", { name: /^Show \d+ more/ });
  if ((await more.count()) > 0) await more.click();
  await expect(history(page).locator(".ww-event")).toHaveCount(Number(total![1]));
});

test("while the full-size history is on its way the layer is a sketch: no names, nothing to pick, then the real thing", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const project = await ownProject(page, "Civ sketch", info.project.name);
  const id = await makeWorld(page, project);
  await open(page, project, id);
  await page.getByRole("button", { name: /Build from seed/ }).click();
  for (const t of TEN) await expect(chip(page, t)).toHaveText("Generated", { timeout: 90_000 });
  await pickStage(page, info, "Civilisations");
  const ww = page.locator(".ww");
  // The full size takes a while: read the screen while it is pending (if it already landed, the
  // sketch is gone and there is nothing to check but the end state below).
  if ((await ww.getAttribute("data-sketch")) !== null) {
    const note = page.getByText("Sketch: the full history is on its way");
    const named = page.locator(".ww-legend .ww-swatches li");
    await expect(note.or(named.first())).toBeVisible();
    if ((await note.count()) > 0) {
      await expect(named).toHaveCount(0);
      await expect(page.getByText("Working out the full history…").first()).toBeVisible();
    }
    // Places lists none of the peoples' places yet (or, if the full size has landed meanwhile, all).
    await tab(page, "Places").click();
    const waiting = page.getByText(/Ready in a moment/);
    await expect(waiting.or(section(page, "States"))).toBeVisible();
    if ((await waiting.count()) > 0) await expect(section(page, "States")).toHaveCount(0);
  }
  await expect(ww).toHaveAttribute("data-resolution", "96", { timeout: 120_000 });
  await expect(ww).not.toHaveAttribute("data-sketch", "");
  await expect(page.getByText("Sketch: the full history is on its way")).toHaveCount(0);
  expect(await page.locator(".ww-legend .ww-swatches li").count()).toBeGreaterThan(2);
  await tab(page, "Places").click();
  await expect(section(page, "States")).toBeVisible();
});

test("on a phone the key shows its colours folded, the year bar is under the map, and the page scrolls, not the list", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "This is the phone's.");
  test.setTimeout(240_000);
  await openWorld(page, info, "Civ phone");
  await pickStage(page, info, "Civilisations");
  expect(await currentLayer(page)).toBe("Civilisations");
  // Folded, the key still shows some of its colours, and a chevron says it opens.
  const key = page.locator(".ww-legend");
  await expect(key).toBeVisible();
  if (await key.evaluate((el) => (el as HTMLDetailsElement).open))
    await key.locator("summary").click();
  await expect(key.locator(".ww-legend-peek i").first()).toBeVisible();
  await expect(key.locator(".ww-legend-chev")).toBeVisible();
  await expect(key.locator("summary")).toHaveAttribute("aria-label", /^Key: States, now\. Show$/);
  // The sea-level column is for Land and sea and Heights only: here it is a button.
  await expect(page.locator(".ww-sea")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sea .* m$/ })).toBeVisible();
  // The year bar sits right under the map, above the stage dots.
  const map = (await page.locator(".ww-map").boundingBox())!;
  const bar = (await page.getByRole("group", { name: "Time" }).boundingBox())!;
  const dots = (await page.locator(".ww-dots").boundingBox())!;
  expect(bar.y - (map.y + map.height)).toBeLessThan(60);
  expect(bar.y).toBeLessThan(dots.y);
  // The History list does not scroll inside the page.
  await expect(tab(page, "History")).toHaveAttribute("aria-selected", "true");
  const overflow = await history(page)
    .locator(".ww-history-list")
    .evaluate((el) => getComputedStyle(el).overflowY);
  expect(overflow).toBe("visible");
  await noSidewaysScroll(page);
});
