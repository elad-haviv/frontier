import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { noSidewaysScroll, proj } from "./helpers.ts";

/**
 * World-lint, audit mode and adopting an existing world. One world with things wrong at several
 * levels (a moon inside the Roche limit, a planet card that disagrees with its orbit, a plane no
 * portal reaches, a town in the sea): the badge and the panel on every level, the filters, a
 * finding opened with its choices, a fix and its undo, marking a finding intentional and finding it
 * still set aside after a reload, switching a check off, the report, and "Go to the place". A clean
 * world says "Nothing to report". The adoption flow builds a world around a picture, a list of
 * places and some facts, marks them given, and finds a place for the ones without a position. Runs
 * at phone and desktop size.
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
    moons: [{ id: "m1", hostId: "world", name: "Close Moon", semiMajorKm: 9000 }],
  },
  space: {
    planes: [
      { id: "prime", name: "This universe", kind: "universe" },
      { id: "p1", name: "The Lonely Plane" },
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

/** The badge in the header, or on a phone's surface the World-lint row under the pipeline. */
const lintButton = (page: Page): Locator =>
  page.locator('[data-testid="lint-badge"]:visible, [data-cross="lint"]').first();

async function openPanel(page: Page): Promise<void> {
  if (!(await panel(page).isVisible())) await lintButton(page).click();
  await expect(panel(page)).toBeVisible();
}

async function waitSaved(page: Page): Promise<void> {
  await expect(page.locator(".ww-save").first()).toContainText(/Saved/, { timeout: 15_000 });
}

test("World-lint: findings on every level, choices, a fix and its undo, marks that last, rules, the report", async ({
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
    const levels = page.getByRole("group", { name: "By level" });
    await levels.getByRole("button", { name: /^Solar system/ }).click();
    const rows = page.getByTestId("findings").locator("li");
    for (const lvl of await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-level"))))
      expect(lvl).toBe("system");
    await expect(finding(page, "space.unreachable-plane")).toHaveCount(0);
    await levels.getByRole("button", { name: /^All/ }).click();
    await page.getByLabel("Kind").selectOption("calendar");
    await expect(finding(page, "system.card-vs-orbit")).toBeVisible();
    await expect(finding(page, "system.moon-notes")).toHaveCount(0);
    await page.getByLabel("Kind").selectOption("");
    await expect(finding(page, "system.moon-notes")).toBeVisible();
  });

  await test.step("one finding opened: where, why and the four choices", async () => {
    await finding(page, "system.moon-notes").getByRole("button").first().click();
    const body = page.getByTestId("finding-open");
    await expect(body).toContainText("Where");
    await expect(body).toContainText("Why");
    await expect(body.getByRole("button", { name: /Let the wizard fix it/ })).toBeVisible();
    await expect(body.getByRole("button", { name: "Go to the place" })).toBeVisible();
    await expect(body.getByRole("button", { name: "Accept as is" })).toBeVisible();
    await expect(body.getByRole("button", { name: "Mark as intentional" })).toBeVisible();
  });

  const before = await count(page);
  await test.step("a fix is one undoable step", async () => {
    await page.getByTestId("finding-fix").click();
    await expect(finding(page, "system.moon-notes")).toHaveCount(0, { timeout: 20_000 });
    // The surface stages that read the system are now out of date: one note says so.
    await expect(finding(page, "surface.stale")).toBeVisible({ timeout: 20_000 });
    // The moon is cleared, and the card the system writes agrees with the orbit again: two gone, one note.
    await expect.poll(() => count(page)).toBe(before - 1);
    // Undo is behind the panel: close it first.
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).first().click();
    await expect.poll(() => count(page), { timeout: 20_000 }).toBe(before);
    await openPanel(page);
    await expect(finding(page, "system.moon-notes")).toBeVisible();
  });

  await test.step("marked intentional, a finding leaves the list, stays set aside and survives a reload", async () => {
    await finding(page, "space.unreachable-plane").getByRole("button").first().click();
    await page.getByTestId("finding-intentional").click();
    await page.getByLabel(/Why is it so/).fill("Reached only in dreams");
    await page.getByTestId("intentional-save").click();
    await expect(finding(page, "space.unreachable-plane")).toHaveCount(0);
    await expect.poll(() => count(page)).toBe(before - 1);
    await page.getByTestId("aside-toggle").click();
    await expect(page.getByTestId("aside-list")).toContainText("Intentional");
    await expect(page.getByTestId("aside-list")).toContainText("Reached only in dreams");
    await waitSaved(page);
    await page.reload();
    await expect(page.locator(".ww")).toBeVisible();
    await expect.poll(() => count(page), { timeout: 30_000 }).toBe(before - 1);
    await openPanel(page);
    await expect(finding(page, "space.unreachable-plane")).toHaveCount(0);
    await page.getByTestId("aside-toggle").click();
    await expect(page.getByTestId("aside-list")).toContainText("Reached only in dreams");
  });

  await test.step("a check can be switched off for this world", async () => {
    await page.getByTestId("rules-toggle").click();
    const rule = page.locator('[data-rule="system.card-vs-orbit"]');
    await rule.scrollIntoViewIfNeeded();
    await rule.uncheck();
    await expect(finding(page, "system.card-vs-orbit")).toHaveCount(0);
    await rule.check();
    await expect(finding(page, "system.card-vs-orbit")).toBeVisible();
  });

  await test.step("the report can be kept", async () => {
    const download = page.waitForEvent("download");
    await page.getByTestId("report-md").click();
    expect((await download).suggestedFilename()).toMatch(/audit\.md$/);
    await expect(page.getByTestId("audit-later")).toContainText("Coming later");
  });

  await test.step("Go to the place opens the level the finding is on", async () => {
    await finding(page, "system.moon-notes").getByRole("button").first().click();
    await page.getByRole("button", { name: "Go to the place" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Solar system of/ })).toBeVisible();
    await expect(lintButton(page)).toBeVisible();
  });
});

test("a clean world says there is nothing to report; an old or damaged record still opens", async ({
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
    await expect(page.getByTestId("audit-summary")).toContainText("Nothing to report.");
    await expect(page.getByTestId("audit-unbuilt")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await test.step("built, the checks of the surface join in and still find nothing", async () => {
    await page.getByRole("button", { name: /Build from seed/ }).click();
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 240_000,
    });
    await expect.poll(() => count(page), { timeout: 30_000 }).toBe(0);
    await openPanel(page);
    await expect(page.getByTestId("audit-clean")).toContainText("Nothing to report");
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
  test.setTimeout(420_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "adopt");
  await page.goto(proj("/worlds", slug));

  await test.step("the worlds page offers it, and each step says what it asks", async () => {
    await page.getByTestId("adopt-start").click();
    await expect(page.getByTestId("adopt-flow")).toBeVisible();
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
  });

  await test.step("the picture: a land mask is read and shown with what it implies", async () => {
    await page.getByTestId("adopt-file").setInputFiles({
      name: "land.png",
      mimeType: "image/png",
      buffer: pngOf(64, 32, (x, y) => (Math.hypot((x - 32) / 22, (y - 16) / 9) < 1 ? 255 : 0)),
    });
    await expect(page.locator("canvas.ww-import-preview")).toBeVisible();
    await expect(page.getByRole("list", { name: "What this picture implies" })).toBeVisible();
    if (phone) await noSidewaysScroll(page);
    await page.getByTestId("adopt-next").click();
  });

  await test.step("places: a position is kept, a bad line is named, a place without one waits", async () => {
    await page
      .getByTestId("adopt-places")
      .fill("Karo, 10, 20\nVale, 95, 20\nPort Sel, port\nThe Spire, mountain");
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("latitude goes from");
    await page
      .getByTestId("adopt-places")
      .fill("Karo, 10, 20\nPort Sel, port\nThe Spire, mountain");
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

  await test.step("what was brought is marked given, and the card lists it", async () => {
    const card = page.getByTestId("brought-card");
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('[data-given-item="crust"]')).toContainText("Given");
    await expect(card.locator('[data-given-item="fact-day"]')).toContainText(
      "Day length: 30 hours",
    );
    await expect(card.locator('[data-given-item="places"]')).toContainText(
      "waiting for a position",
    );
    if (!phone)
      await expect(
        page.locator(".ww-stage", { hasText: "Land and sea" }).locator('[data-given="given"]'),
      ).toBeVisible();
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("the saved record keeps what was given, locked", async () => {
    const saved = await page.request.get(`/api/p/${slug}/worlds/${id}`);
    const inputs = ((await saved.json()) as { world: { inputs: SavedInputs } }).world.inputs;
    expect(inputs.planet.dayHours).toBe(30);
    expect(inputs.system.moons).toHaveLength(2);
    expect(
      inputs.locks.some(
        (l: { kind: string; stage: string }) => l.kind === "stage" && l.stage === "crust",
      ),
    ).toBe(true);
    expect(inputs.userFeatures).toHaveLength(1);
    expect(inputs.adopt.unplaced).toHaveLength(2);
  });

  await test.step("the places without a position are placed when asked, and the audit finds no fault with them", async () => {
    await openPanel(page);
    await expect(page.getByTestId("audit-waiting")).toContainText("2 places you named wait");
    await page.getByRole("button", { name: "Find places for them" }).click();
    await expect(page.getByTestId("audit-waiting")).toHaveCount(0);
    await expect(
      page.getByTestId("findings").locator('[data-finding^="surface.town-in-sea"]'),
    ).toHaveCount(0);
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
      .toBe("3/0");
  });
});
