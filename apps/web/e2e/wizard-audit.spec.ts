import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * Checks (World-lint in the code), audit mode and adopting an existing world. One world with things
 * wrong at several levels (moons inside the break-up line, a planet card that disagrees with its
 * orbit, planes no portal reaches, a town in the sea): the badge and the panel on every level, the
 * filters, a finding opened with its choices, a fix with its list of changes and its Undo in the
 * panel, keeping a finding as it is and finding it still set aside after a reload, switching a check
 * off, the report, and "Go to the place". A clean world lists what was checked. The adoption flow
 * builds a world around a picture, a list of places and some facts, marks them given, shows how each
 * line was read, lets a place be put on the picture, and finds spots for the ones without. Runs at
 * phone and desktop size.
 */

async function ownProject(page: Page, run: string, what: string): Promise<string> {
  const slug = `audit-${what}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Audit ${what} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

type SavedInputs = {
  planet: { dayHours: number };
  system: { moons: unknown[] };
  locks: { kind: string; stage: string }[];
  userFeatures: unknown[];
  adopt: { unplaced: unknown[] };
};

const SEA: [number, number, number] = [0.6142, -0.5848, 0.5298];

/** A world with four things wrong at four levels. */
const TROUBLED = {
  seed: 48213,
  planet: { dayHours: 31 },
  system: {
    planets: [{ id: "world", name: "Aldmere", semiMajorAU: 1 }],
    hostId: "world",
    moons: [
      { id: "m1", hostId: "world", name: "Close Moon", semiMajorKm: 9000 },
      { id: "m2", hostId: "world", name: "Nearer Moon", semiMajorKm: 7000 },
    ],
  },
  space: {
    planes: [
      { id: "prime", name: "This universe", kind: "universe" },
      { id: "p1", name: "The Lonely Plane" },
      { id: "p2", name: "The Far Plane" },
    ],
  },
  userFeatures: [{ id: "u-sea", kind: "settlement", position: SEA, props: { name: "Drownport" } }],
};

const badge = (page: Page): Locator => page.getByTestId("lint-badge");
const panel = (page: Page): Locator => page.getByTestId("audit-panel");
const finding = (page: Page, rule: string): Locator =>
  page.locator(`[data-finding^="${rule}"]`).first();

async function count(page: Page): Promise<number> {
  return Number((await badge(page).getAttribute("data-count")) ?? "0");
}

/** The badge in the header (on a phone's surface too: the icon with its count). */
const lintButton = (page: Page): Locator =>
  page.locator('[data-testid="lint-badge"]:visible, [data-cross="lint"]').first();

async function openPanel(page: Page): Promise<void> {
  if (!(await panel(page).isVisible())) await lintButton(page).click();
  await expect(panel(page)).toBeVisible();
}

async function waitSaved(page: Page): Promise<void> {
  await expect(page.locator(".ww-save").first()).toContainText(/Saved/, { timeout: 15_000 });
}

test("Checks: findings on every level, choices, a fix and its undo, marks that last, rules, the report", async ({
  page,
}, info) => {
  test.setTimeout(420_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "lint");
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Troubled world", inputs: TROUBLED },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  await page.goto(url);
  await page.getByRole("button", { name: /Build from seed/ }).click();
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 240_000 });

  await test.step("the badge counts what the checks found, on the surface and on every other level", async () => {
    await expect.poll(() => count(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
    const n = await count(page);
    for (const level of ["space", "system"]) {
      await page.goto(`${url}?level=${level}`);
      await expect(lintButton(page)).toBeVisible();
      await expect.poll(() => count(page), { timeout: 30_000 }).toBe(n);
    }
    await page.goto(url);
    await expect(lintButton(page)).toBeVisible();
  });

  await test.step("the panel lists findings of several kinds, each saying where, what and how serious", async () => {
    await openPanel(page);
    await expect(page.getByTestId("audit-summary")).toContainText(/things to look at/);
    const list = page.getByTestId("findings").locator("li");
    expect(await list.count()).toBeGreaterThanOrEqual(4);
    for (const rule of [
      "system.moon-notes",
      "system.card-vs-orbit",
      "space.unreachable-plane",
      "surface.town-in-sea",
    ])
      await expect(finding(page, rule)).toBeVisible();
    await expect(finding(page, "system.moon-notes")).toHaveAttribute("data-severity", "problem");
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("findings can be filtered by level and by kind", async () => {
    // Filters wait behind a button on a phone, and the kind and seriousness behind "More filters".
    if (phone) await page.getByRole("button", { name: /^Filter/ }).click();
    const levels = page.getByRole("group", { name: "By level" });
    await levels.getByRole("button", { name: /^Solar system/ }).click();
    const rows = page.getByTestId("findings").locator("li");
    for (const lvl of await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-level"))))
      expect(lvl).toBe("system");
    await expect(finding(page, "space.unreachable-plane")).toHaveCount(0);
    await levels.getByRole("button", { name: /^All/ }).click();
    if (!(await page.getByLabel("Kind").isVisible())) await page.getByText("More filters").click();
    await page.getByLabel("Kind").selectOption("calendar");
    await expect(finding(page, "system.card-vs-orbit")).toBeVisible();
    await expect(finding(page, "system.moon-notes")).toHaveCount(0);
    await page.getByLabel("Kind").selectOption("");
    await expect(finding(page, "system.moon-notes")).toBeVisible();
    if (phone) await page.getByRole("button", { name: /^Filter/ }).click();
  });

  await test.step("one finding opened: where, why, what the fix will change, and the choices", async () => {
    await finding(page, "system.moon-notes").getByRole("button").first().click();
    const body = page.getByTestId("finding-open");
    await expect(body).toContainText("Where");
    await expect(body).toContainText("Why");
    await expect(body).toContainText("Solar system › Moons › Close Moon");
    // The fix lists what it changes before it is pressed: the new distance, and what goes out of date.
    const preview = body.getByTestId("fix-preview");
    await expect(preview).toContainText("Close Moon's distance from the planet");
    await expect(preview).toContainText("9,000 km");
    await expect(preview.getByTestId("fix-stale")).toContainText("Out of date afterwards");
    // The card's day (31 hours, against the orbit's 24) is not on the list: a moon fix leaves it alone.
    await expect(preview).not.toContainText("Planet card, day");
    await expect(body.getByRole("button", { name: /^Move Close Moon out to/ })).toBeVisible();
    await expect(body.getByRole("button", { name: "Go to the place" })).toBeVisible();
    await expect(body.getByRole("button", { name: "Keep it as it is…" })).toBeVisible();
    await expect(body.getByRole("button", { name: "Accept as is" })).toHaveCount(0);
    await expect(body.getByRole("button", { name: "Mark as intentional" })).toHaveCount(0);
  });

  const before = await count(page);
  await test.step("a fix is one undoable step, with its Undo in the panel", async () => {
    await page.getByTestId("finding-fix").click();
    await expect(finding(page, "system.moon-notes:m1")).toHaveCount(0, { timeout: 20_000 });
    const done = page.getByTestId("fix-done");
    await expect(done).toContainText("Done: Move Close Moon out to");
    // The surface stages that read the moons' tides are now out of date: one note says so.
    await expect(finding(page, "surface.stale")).toBeVisible({ timeout: 20_000 });
    await expect(done.getByTestId("fix-run-stale")).toBeVisible();
    // The card's day was not touched: its own finding is still there.
    await expect(finding(page, "system.card-vs-orbit")).toBeVisible();
    await done.getByTestId("fix-undo").click();
    await expect.poll(() => count(page), { timeout: 20_000 }).toBe(before);
    await expect(finding(page, "system.moon-notes:m1")).toBeVisible();
  });

  await test.step("kept as it is, a finding leaves the list, stays set aside and survives a reload", async () => {
    await finding(page, "space.unreachable-plane").getByRole("button").first().click();
    await page.getByTestId("finding-keep").click();
    await page.getByLabel(/^Why\?/).fill("Reached only in dreams");
    await page.getByTestId("keep-save").click();
    await expect(finding(page, "space.unreachable-plane:p1")).toHaveCount(0);
    await expect.poll(() => count(page)).toBe(before - 1);
    await page.getByTestId("aside-toggle").click();
    await expect(page.getByTestId("aside-list")).toContainText("Kept: Reached only in dreams");
    await waitSaved(page);
    await page.reload();
    await expect(page.locator(".ww")).toBeVisible();
    await expect.poll(() => count(page), { timeout: 30_000 }).toBe(before - 1);
    await openPanel(page);
    await expect(finding(page, "space.unreachable-plane:p1")).toHaveCount(0);
    await page.getByTestId("aside-toggle").click();
    await expect(page.getByTestId("aside-list")).toContainText("Reached only in dreams");
  });

  await test.step("a check can be switched off for this world", async () => {
    await page.getByTestId("rules-toggle").click();
    const rule = page.locator('[data-rule="system.card-vs-orbit"]');
    await rule.scrollIntoViewIfNeeded();
    await rule.uncheck();
    await expect(finding(page, "system.card-vs-orbit")).toHaveCount(0);
    await expect(page.getByTestId("audit-summary")).toContainText("1 check switched off");
    await page.getByTestId("rules-all-on").click();
    await expect(rule).toBeChecked();
    await expect(finding(page, "system.card-vs-orbit")).toBeVisible();
  });

  await test.step("the report can be kept", async () => {
    const download = page.waitForEvent("download");
    await page.getByTestId("report-md").click();
    expect((await download).suggestedFilename()).toMatch(/checks\.md$/);
    await expect(page.getByTestId("audit-later")).toContainText("More checks are coming");
  });

  await test.step("Go to the place opens the level the finding is on, with the panel docked or a way back", async () => {
    await finding(page, "system.moon-notes").getByRole("button").first().click();
    await page.getByRole("button", { name: "Go to the place" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
    await expect(lintButton(page)).toBeVisible();
    if (phone) await expect(page.getByTestId("checks-back")).toBeVisible();
    else await expect(panel(page)).toBeVisible();
  });
});

test("a clean world lists what was checked; an old or damaged record still opens", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const slug = await ownProject(page, info.project.name, "clean");
  const res = await page.request.post(`/api/p/${slug}/worlds`, {
    data: { name: "Clean world", inputs: { seed: 48213 } },
  });
  const id = ((await res.json()) as { world: { id: string } }).world.id;
  const url = proj(`/world/${id}`, slug);
  await page.goto(url);
  await expect(lintButton(page)).toBeVisible();

  await test.step("before the surface is built the panel says so", async () => {
    await openPanel(page);
    await expect(page.getByTestId("audit-summary")).toContainText("All clear.");
    await expect(page.getByTestId("audit-unbuilt")).toBeVisible();
    await expect(page.locator('[data-checked="surface"]')).toContainText("not built yet");
    await page.keyboard.press("Escape");
  });

  await test.step("built, the checks of the surface join in and still find nothing", async () => {
    await page.getByRole("button", { name: /Build from seed/ }).click();
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 240_000,
    });
    await expect.poll(() => count(page), { timeout: 30_000 }).toBe(0);
    await openPanel(page);
    const clean = page.getByTestId("audit-clean");
    await expect(page.getByTestId("audit-summary")).toContainText("All clear.");
    await expect(clean).toContainText("had nothing to look at yet");
    await expect(page.locator('[data-checked="surface"]')).toContainText("7 checks passed");
    await expect(page.locator('[data-checked="solar" i], [data-checked="system"]')).toContainText(
      "passed",
    );
    await expect(page.locator('[data-checked="region"]')).toContainText("no regions yet");
    await expect(page.getByTestId("audit-unbuilt")).toHaveCount(0);
  });

  await test.step("a damaged audit section in an old record is ignored", async () => {
    const res2 = await page.request.post(`/api/p/${slug}/worlds`, {
      data: {
        name: "Old world",
        inputs: { seed: 7, audit: { marks: "nonsense", rulesOff: 5 }, adopt: 4 },
      },
    });
    const id2 = ((await res2.json()) as { world: { id: string } }).world.id;
    await page.goto(proj(`/world/${id2}`, slug));
    await expect(lintButton(page)).toBeVisible();
    await expect.poll(() => count(page), { timeout: 30_000 }).toBe(0);
  });
});

/** A small grey PNG: `fn(x, y)` gives a grey 0..255. */
function pngOf(w: number, h: number, fn: (x: number, y: number) => number): Buffer {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = fn(x, y);
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const v of b) c = table[(c ^ v) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("adopting an existing world: a picture, places and facts become given, the rest is made to fit", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "adopt");
  await page.goto(proj("/worlds", slug));

  await test.step("the worlds page offers it, and each step says what it asks", async () => {
    await page.getByTestId("adopt-start").click();
    await expect(page.getByTestId("adopt-flow")).toBeVisible();
    // The name starts empty, with an example.
    await expect(page.getByTestId("adopt-name")).toHaveValue("");
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("Give the world a name");
    await page.getByTestId("adopt-name").fill("Brought world");
    // Nothing ticked: it asks for something.
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("Tick at least one");
    await page.getByTestId("have-picture").check();
    await page.getByTestId("have-places").check();
    await page.getByTestId("have-facts").check();
    await expect(page.getByTestId("adopt-flow")).toContainText("Coming later");
    if (phone) await noSidewaysScroll(page);
    await page.getByTestId("adopt-next").click();
    // Later steps say where they are in one line, and the intro is not said again.
    await expect(page.getByTestId("adopt-stepline")).toHaveText("Step 2 of 5: The land");
  });

  let shareText = "";
  await test.step("the picture: the frame is asked first, a land mask is read and shown with what it implies", async () => {
    await expect(page.getByTestId("frame-whole")).toBeChecked();
    await page.getByTestId("adopt-file").setInputFiles({
      name: "land.png",
      mimeType: "image/png",
      buffer: pngOf(64, 32, (x, y) => (Math.hypot((x - 32) / 22, (y - 16) / 9) < 1 ? 255 : 0)),
    });
    await expect(page.locator("canvas.ww-import-preview")).toBeVisible();
    await expect(page.locator(".ww-lat-line")).toHaveCount(5);
    await expect(page.getByRole("list", { name: "What this picture implies" })).toBeVisible();
    shareText = (await page.locator('[data-audit="land"]').innerText()).trim();
    expect(shareText).toMatch(/^Land covers \d+\.\d% of the world/);
    if (phone) await noSidewaysScroll(page);
    await page.getByTestId("adopt-next").click();
  });

  await test.step("places: each line is read back, a bad number is named once, a place goes on the picture", async () => {
    await page
      .getByTestId("adopt-places")
      .fill("Karo, 10, 20\nVale, 95, 20\nPort Sel, port\nThe Spire, mountain\nMere");
    const table = page.getByTestId("places-table");
    await expect(table.locator("tbody tr")).toHaveCount(5);
    await expect(table.locator('tr[data-line="1"]')).toContainText("10°N 20°E");
    await expect(table.locator('tr[data-line="3"]')).toContainText("waits for a spot");
    await expect(table.locator('tr[data-line="4"]')).toContainText("landmark (from “mountain”)");
    await expect(table.locator('tr[data-line="2"]')).toContainText("95 is not a latitude");
    // The bad number is named in one place only.
    await expect(page.getByText("95 is not a latitude")).toHaveCount(1);
    await expect(page.getByTestId("adopt-places")).toHaveAttribute("aria-invalid", "true");
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("Fix or delete the line marked in red (1)");
    await page
      .getByTestId("adopt-places")
      .fill("Karo, 10, 20\nVale, 20, 95\nPort Sel, port\nThe Spire, mountain\nMere");
    // Put Mere on the picture: choose it in the table, then click the picture.
    await table.locator('tr[data-line="5"]').getByTestId("place-on-picture").click();
    await page.getByTestId("place-picture").click({ position: { x: 100, y: 50 } });
    await expect(table.locator('tr[data-line="5"]')).toContainText("from the picture");
    await expect(page.getByTestId("adopt-places")).toHaveValue(/Mere, \d+(\.\d)?%, \d+(\.\d)?%/);
    if (phone) await noSidewaysScroll(page);
    await page.getByTestId("adopt-next").click();
  });

  await test.step("facts: wrong ones are refused in words, right ones are kept", async () => {
    await page.getByTestId("fact-moons").fill("30");
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("moons is a whole number");
    await page.getByTestId("fact-day").fill("30");
    await page.getByTestId("fact-year").fill("420");
    await page.getByTestId("fact-moons").fill("2");
    await page.getByTestId("adopt-next").click();
  });

  await test.step("the review lists what will be given", async () => {
    const review = page.getByTestId("adopt-review");
    await expect(review.locator('[data-given-item="crust"]')).toContainText("Given");
    await expect(review.locator('[data-given-item="fact-day"]')).toContainText("30 hours");
    await expect(review.locator('[data-given-item="fact-moons"]')).toContainText("2 moons");
    await expect(review.locator('[data-given-item="places"]')).toContainText("2 waiting");
    await expect(page.getByTestId("adopt-flow")).toContainText("Inferred");
    if (phone) await noSidewaysScroll(page);
  });

  let id = "";
  await test.step("the world is made and built from what was brought", async () => {
    await page.getByTestId("adopt-create").click();
    await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
    id = new URL(page.url()).pathname.split("/").pop()!;
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 300_000,
    });
  });

  await test.step("the places that wait are said in plain view, and counted by the badge", async () => {
    const banner = page.getByTestId("waiting-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("2 of your places are waiting for a spot");
    await expect(banner).toContainText("Port Sel, The Spire");
    await expect.poll(() => count(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId("map-key")).toContainText("Your places");
  });

  await test.step("what was brought is marked given, and the card lists it", async () => {
    const card = page.getByTestId("brought-card");
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('[data-given-item="crust"]')).toContainText("Given");
    await expect(card.locator('[data-given-item="fact-day"]')).toContainText("Day length");
    await expect(card.locator('[data-given-item="fact-day"]')).toContainText("30 hours");
    await expect(card.locator('[data-given-item="places"]')).toContainText(
      "Port Sel, waiting for a spot",
    );
    await expect(card.locator('[data-given-item="places"]')).toContainText("Karo, 10°N 20°E");
    await expect(card).toContainText("Inferred");
    if (!phone)
      await expect(
        page.locator(".ww-stage", { hasText: "Land and sea" }).locator('[data-given="given"]'),
      ).toBeVisible();
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("the Given land is shown as what the picture said, with nothing to roll or replace by a preset", async () => {
    await page.locator(".ww-stage-pick", { hasText: "Land and sea" }).first().click();
    const land = page.getByTestId("given-land");
    await expect(land).toBeVisible();
    const said = /(\d+\.\d)%/.exec(shareText)![1]!;
    const shown = /Land share: (\d+\.\d)%/.exec(await land.innerText())![1]!;
    // The picture is fitted to the world's grid: a point or two at most, and then the stage says so.
    expect(Math.abs(Number(shown) - Number(said))).toBeLessThan(2.5);
    await expect(page.getByRole("button", { name: /Roll the land/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "A preset" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Unlock to change it" })).toBeVisible();
  });

  await test.step("the saved record keeps what was given, locked", async () => {
    await waitSaved(page);
    const saved = await page.request.get(`/api/p/${slug}/worlds/${id}`);
    const inputs = ((await saved.json()) as { world: { inputs: SavedInputs } }).world.inputs;
    expect(inputs.planet.dayHours).toBe(30);
    expect(inputs.system.moons).toHaveLength(2);
    expect(
      inputs.locks.some(
        (l: { kind: string; stage: string }) => l.kind === "stage" && l.stage === "crust",
      ),
    ).toBe(true);
    expect(inputs.userFeatures).toHaveLength(3);
    expect(inputs.adopt.unplaced).toHaveLength(2);
  });

  await test.step("the wizard finds spots by what each place is, says where, and the checks find nothing wrong with them", async () => {
    await page.getByTestId("waiting-find").click();
    const note = page.getByTestId("placed-note");
    await expect(note).toContainText("Port Sel on the coast");
    await expect(note).toContainText("The Spire on high ground");
    await expect(page.getByTestId("waiting-banner")).toHaveCount(0);
    // Undo is in plain view too: it brings the places back to waiting.
    await note.getByTestId("placed-undo").click();
    await expect(page.getByTestId("waiting-banner")).toBeVisible();
    await page.getByTestId("waiting-find").click();
    await expect(page.getByTestId("placed-note")).toBeVisible();
    await openPanel(page);
    // The run that follows the edit has finished when "Checking" has gone.
    await expect(page.getByTestId("audit-checking")).toHaveCount(0, { timeout: 60_000 });
    // Nothing is said about the two the wizard placed (the places the author gave may still be
    // in the sea: they are theirs, and the checks may say so).
    await expect(page.locator("[data-finding]", { hasText: /Port Sel|The Spire/ })).toHaveCount(0);
    // A stage that is out of date because the places changed says so in a sentence.
    await expect(panel(page)).not.toContainText("forced changed");
    await waitSaved(page);
    await expect
      .poll(async () => {
        const r = await page.request.get(`/api/p/${slug}/worlds/${id}`);
        const w = (
          (await r.json()) as {
            world: { inputs: { userFeatures: unknown[]; adopt: { unplaced: unknown[] } } };
          }
        ).world;
        return `${w.inputs.userFeatures.length}/${w.inputs.adopt.unplaced.length}`;
      })
      .toBe("5/0");
  });
});
