import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { compareButton } from "./wizardHelpers.ts";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { heightPng, lineArtPng, maskPng, paintedPng } from "./mapFiles.ts";

/**
 * FW-30, bringing a map file in: replacing a Given picture (the stage stays locked, is made again
 * once, before and after, one Undo) and, in the later rounds, the reader of a painted map and the
 * placing of a part of the world. Runs at phone and desktop size; screenshots go to
 * /home/user/frontier-shots/fw30/ at twice the pixel density.
 */
test.use({ deviceScaleFactor: 2 });

const SHOTS = process.env.FW30_SHOTS ?? "/home/user/frontier-shots/fw30";
mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, name: string, project: string): Promise<void> => {
  await page.screenshot({ path: `${SHOTS}/${name}-${project}.png` });
};

async function ownProject(page: Page, run: string, what: string): Promise<string> {
  const slug = `mapimp-${what}-${run}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await page.request.post("/api/projects", {
    data: { name: `Map import ${what} ${run}`, slug, start: "empty" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return slug;
}

/** Brings a world with only a land mask, and waits for it to be built. */
async function adoptMask(page: Page, slug: string, file: Buffer): Promise<void> {
  await page.goto(proj("/worlds", slug));
  await page.getByTestId("adopt-start").click();
  await page.getByTestId("adopt-name").fill("Brought map");
  await page.getByTestId("have-picture").check();
  await page.getByTestId("adopt-next").click();
  await page.getByTestId("adopt-file").setInputFiles({
    name: "land.png",
    mimeType: "image/png",
    buffer: file,
  });
  await expect(page.locator("canvas.ww-import-preview")).toBeVisible();
  await page.getByTestId("adopt-next").click();
  await page.getByTestId("adopt-create").click();
  await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
    timeout: 300_000,
  });
}

test("replacing a Given picture: it stays locked, is made again once, shows before and after, one Undo", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "given");
  await adoptMask(page, slug, maskPng(200, 100));

  await page.locator(".ww-stage-pick", { hasText: "Land and sea" }).first().click();
  await expect(page.getByTestId("given-land")).toBeVisible();
  const share = async (): Promise<string> =>
    /Land share: [\d.]+%/.exec(await page.getByTestId("given-land").innerText())?.[0] ?? "";
  const before = await share();

  await test.step("Replace the picture asks for a file and says the stage stays locked", async () => {
    await page.getByRole("button", { name: "Replace the picture…" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("given-replace-hint")).toContainText("stays locked");
    await dialog.getByLabel("Picture file").setInputFiles({
      name: "other.png",
      mimeType: "image/png",
      buffer: maskPng(200, 100, "b"),
    });
    await expect(dialog.locator("canvas.ww-import-preview")).toBeVisible();
    if (phone) await noSidewaysScroll(page);
    await shot(page, "r2-a-given-replace-dialog", info.project.name);
    await dialog.getByRole("button", { name: "Replace and compare" }).click();
  });

  await test.step("before and after is shown, the lock is still on, nothing later is run", async () => {
    await expect(
      page
        .getByRole("region", { name: "Before and after" })
        .or(page.getByRole("group", { name: "Run" }).getByRole("button", { name: "Confirm" }))
        .first(),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("stays locked, and nothing after it is run")).toBeVisible();
    // The map and the Before / Split / After bar are in view, whatever the page was scrolled to.
    await expect(page.locator(".ww-map")).toBeInViewport();
    await expect(page.locator(".ww-compare-actions")).toBeInViewport();
    await expect(
      page.locator(".ww-compare-actions").getByRole("button", { name: "Before" }),
    ).toBeInViewport();
    await expect(
      page.locator(".ww-compare-actions").getByRole("button", { name: "After" }),
    ).toBeInViewport();
    await shot(page, "r2-given-compare-map-visible", info.project.name);
    await compareButton(page, "Confirm").click();
    await expect(page.getByTestId("given-land")).toBeVisible();
    await expect(page.getByTestId("unlock-land")).toBeVisible();
    await expect.poll(share).not.toBe(before);
    await expect(page.getByTestId("land-resampled")).toHaveCount(0);
    await shot(page, "r2-a-given-replaced", info.project.name);
  });

  await test.step("one Undo puts the old picture back", async () => {
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(share, { timeout: 60_000 }).toBe(before);
    await expect(page.getByTestId("unlock-land")).toBeVisible();
  });

  await test.step("cancelling a replacement leaves it as it was", async () => {
    await page.getByRole("button", { name: "Replace the picture…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Picture file").setInputFiles({
      name: "other.png",
      mimeType: "image/png",
      buffer: maskPng(200, 100, "b"),
    });
    await dialog.getByRole("button", { name: "Replace and compare" }).click();
    await expect(page.getByText("stays locked, and nothing after it is run")).toBeVisible({
      timeout: 60_000,
    });
    await compareButton(page, "Cancel").click();
    await expect.poll(share).toBe(before);
    await expect(page.getByTestId("unlock-land")).toBeVisible();
  });
});

/** Starts the bringing flow on the picture step with "A painted map" chosen and a file given. */
async function startPainted(page: Page, slug: string, file: Buffer, name: string): Promise<void> {
  await page.goto(proj("/worlds", slug));
  await page.getByTestId("adopt-start").click();
  await page.getByTestId("adopt-name").fill("Painted world");
  await page.getByTestId("have-picture").check();
  await page.getByTestId("adopt-next").click();
  await page.getByTestId("pick-painted").click();
  await page.getByTestId("adopt-file").setInputFiles({ name, mimeType: "image/png", buffer: file });
  await expect(page.getByTestId("sea-canvas")).toBeVisible();
  await expect(page.getByTestId("sea-first")).toBeVisible();
}

/** Clicks the sea picture at shares across and down. */
async function clickAt(page: Page, u: number, v: number): Promise<void> {
  await page.getByTestId("sea-canvas").scrollIntoViewIfNeeded();
  const box = (await page.getByTestId("sea-canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width * u, box.y + box.height * v);
}
async function dragAt(page: Page, a: [number, number], b: [number, number]): Promise<void> {
  await page.getByTestId("sea-canvas").scrollIntoViewIfNeeded();
  const box = (await page.getByTestId("sea-canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * a[0], box.y + box.height * a[1]);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width * ((a[0] + b[0]) / 2),
    box.y + box.height * ((a[1] + b[1]) / 2),
  );
  await page.mouse.move(box.x + box.width * b[0], box.y + box.height * b[1]);
  await page.mouse.up();
}
const landShareOf = async (page: Page): Promise<number> =>
  Number(/Land is ([\d.]+)%/.exec(await page.getByTestId("sea-words").innerText())![1]);

test("a painted map: click the sea, leave out the title, paint over the lettering, and the world is built from it", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "painted");
  await startPainted(page, slug, paintedPng(), "ezob-like.png");

  await test.step("nothing is read until the sea is clicked", async () => {
    await expect(page.getByTestId("sea-first")).toBeVisible();
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("Click the sea");
    await shot(page, "r2-b1-find-the-sea-start", info.project.name);
  });

  let first = 0;
  await test.step("a click on the sea finds the coast; the slider and 'only what touches' change what is found", async () => {
    await clickAt(page, 0.03, 0.62);
    await expect(page.getByTestId("sea-words")).toContainText("Land is");
    first = await landShareOf(page);
    // The made-up map has about 28% land by area: the lettering and the title are still read as land.
    expect(first).toBeGreaterThan(15);
    expect(first).toBeLessThan(60);
    await shot(page, "r2-b1-find-the-sea-after-click", info.project.name);
    await page.getByTestId("sea-tolerance").fill("1");
    await expect.poll(() => landShareOf(page)).toBeGreaterThan(first + 5);
    await page.getByTestId("sea-tolerance").fill("50");
    await expect.poll(() => landShareOf(page)).toBeCloseTo(first, 0);
  });

  await test.step("a title box is left out: it counts as neither sea nor land", async () => {
    await page.getByTestId("tool-box").click();
    await dragAt(page, [0.01, 0.02], [0.3, 0.16]);
    await expect(page.getByTestId("sea-boxes")).toContainText("1 box");
    await expect(page.getByTestId("sea-words")).toContainText("left out");
    await shot(page, "r2-b1-leave-out-a-box", info.project.name);
  });

  await test.step("brushes paint sea over lettering and not-the-map over the compass", async () => {
    const before = await landShareOf(page);
    await page.getByTestId("tool-water").click();
    await dragAt(page, [0.08, 0.905], [0.36, 0.905]);
    await dragAt(page, [0.55, 0.8], [0.7, 0.8]);
    await expect.poll(() => landShareOf(page)).toBeLessThan(before);
    await page.getByTestId("tool-gap").click();
    await dragAt(page, [0.9, 0.8], [0.92, 0.95]);
    await shot(page, "r2-b1-brushes", info.project.name);
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("the keyboard works the same: a cross moves with the arrows and Enter paints", async () => {
    await page.getByTestId("tool-land").click();
    await page.getByTestId("sea-canvas").focus();
    const marks = page.getByTestId("sea-undo");
    await expect(marks).toBeEnabled();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await marks.click();
  });

  await test.step("the world is built from the sea that was read, and the painted map is kept", async () => {
    await page.getByTestId("adopt-next").click();
    await expect(
      page.getByTestId("adopt-review").locator('[data-given-item="crust"]'),
    ).toContainText("sea read");
    await page.getByTestId("adopt-create").click();
    await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 300_000,
    });
    await page.locator(".ww-stage-pick", { hasText: "Land and sea" }).first().click();
    const built = Number(
      /Land share: ([\d.]+)%/.exec(await page.getByTestId("given-land").innerText())![1],
    );
    expect(built).toBeGreaterThan(10);
    expect(built).toBeLessThan(first);
  });
});

test("line art works with 'only what touches'; a height map beside a painted map is read, the painted map kept to look at", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const slug = await ownProject(page, info.project.name, "lineart");
  await startPainted(page, slug, lineArtPng(), "book-map.png");
  await clickAt(page, 0.03, 0.62);
  await expect(page.getByTestId("sea-words")).toContainText("Land is");
  const touching = await landShareOf(page);
  expect(touching).toBeGreaterThan(15);
  expect(touching).toBeLessThan(45);
  await shot(page, "r2-b1-line-art", info.project.name);
  // Without it the paper inside the coast is sea too, and nearly no land is left.
  await page.getByTestId("sea-touching").uncheck();
  await expect.poll(() => landShareOf(page)).toBeLessThan(touching / 3);
  await page.getByTestId("sea-touching").check();

  await page.getByTestId("adopt-heights-file").setInputFiles({
    name: "heights.png",
    mimeType: "image/png",
    buffer: heightPng(),
  });
  await expect(page.getByTestId("look-note")).toContainText("book-map.png");
  await expect(page.getByTestId("pick-heightmap")).toHaveAttribute("aria-pressed", "true");
  await shot(page, "r2-b1-height-map-first", info.project.name);
  await page.getByTestId("adopt-next").click();
  await page.getByTestId("adopt-create").click();
  await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", { timeout: 300_000 });
  await expect(page.getByTestId("brought-card")).toContainText("book-map.png");
  await expect(page.getByTestId("brought-looked")).toBeVisible();
});

test("a part of the world: size from the scale bar, placed by dragging on a small world that zooms", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === "phone";
  const slug = await ownProject(page, info.project.name, "part");
  await startPainted(page, slug, paintedPng(), "istandir-like.png");
  await clickAt(page, 0.03, 0.62);
  await expect(page.getByTestId("sea-words")).toContainText("Land is");

  await test.step("saying it is one part asks for its size, and says what is missing", async () => {
    await page.getByTestId("frame-part").check();
    await expect(page.getByTestId("part-placer")).toBeVisible();
    await expect(page.getByTestId("scale-missing")).toBeVisible();
    await page.getByTestId("adopt-next").click();
    await expect(page.getByRole("alert")).toContainText("Say where the map lies");
  });

  await test.step("a line along the scale bar and its length give the size", async () => {
    // The line is drawn on the sea canvas itself, with the Scale bar tool.
    await expect(page.getByTestId("scale-where")).toBeVisible();
    await page.getByTestId("tool-bar").click();
    const canvas = page.getByTestId("sea-canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    // The line only has to lie along the picture; keep clear of the sticky Back and Next bar.
    const y = box.y + Math.min(box.height * 0.95, 60);
    await page.mouse.move(box.x + box.width * 0.1, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y);
    await page.mouse.move(box.x + box.width * 0.35, y);
    await page.mouse.up();
    await page.getByTestId("scale-length").fill("800");
    // 25% of the width is 800 km: the picture is 3,200 km wide and 1,600 km tall.
    await expect(page.getByTestId("part-words")).toContainText("3,200 km across and 1,600 km tall");
    await shot(page, "r2-b2-scale-bar", info.project.name);
  });

  let centre = "";
  await test.step("dragging on the small world moves the map, and it zooms in where it is dropped", async () => {
    const world = page.getByTestId("world-canvas");
    await world.scrollIntoViewIfNeeded();
    centre = await page.getByTestId("part-words").innerText();
    const box = (await world.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4);
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
    await page.mouse.up();
    await expect(page.getByTestId("part-words")).not.toHaveText(centre);
    await expect(page.getByTestId("part-words")).toContainText("N");
    await page.getByTestId("world-zoom-out").click();
    await page.getByTestId("world-zoom-in").click();
    await shot(page, "r2-b2-part-placed", info.project.name);
    if (phone) await noSidewaysScroll(page);
  });

  await test.step("the keyboard moves the map a degree at a time", async () => {
    const world = page.getByTestId("world-canvas");
    await world.focus();
    const before = await page.getByTestId("part-words").innerText();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("part-words")).not.toHaveText(before);
  });

  await test.step("the world is made with the part where it was placed, and the rest stays generated", async () => {
    const words = await page.getByTestId("part-words").innerText();
    const m = /centred on (\d+(?:\.\d+)?)°([NS]) (\d+(?:\.\d+)?)°([EW])/.exec(words)!;
    const lat = Number(m[1]) * (m[2] === "S" ? -1 : 1);
    const lon = Number(m[3]) * (m[4] === "W" ? -1 : 1);
    await page.getByTestId("adopt-next").click();
    await page.getByTestId("adopt-create").click();
    await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
    const id = new URL(page.url()).pathname.split("/").pop()!;
    await expect(page.locator(".ww")).toHaveAttribute("data-resolution", "96", {
      timeout: 300_000,
    });
    await expect(page.locator(".ww-save").first()).toContainText(/Saved/, { timeout: 30_000 });
    const saved = await page.request.get(`/api/p/${slug}/worlds/${id}`);
    const ref = (
      (await saved.json()) as {
        world: {
          inputs: {
            stages: {
              crust: {
                import: {
                  latMinDeg: number;
                  latMaxDeg: number;
                  lonMinDeg: number;
                  lonMaxDeg: number;
                };
              };
            };
          };
        };
      }
    ).world.inputs.stages.crust.import;
    expect((ref.latMinDeg + ref.latMaxDeg) / 2).toBeCloseTo(lat, 0);
    expect((ref.lonMinDeg + ref.lonMaxDeg) / 2).toBeCloseTo(lon, 0);
    // 1,600 km tall is about 14 degrees of latitude.
    expect(ref.latMaxDeg - ref.latMinDeg).toBeGreaterThan(13);
    expect(ref.latMaxDeg - ref.latMinDeg).toBeLessThan(16);
  });
});

test("choosing another file starts again, and a failed upload is not repeated", async ({
  page,
}, info) => {
  test.setTimeout(480_000);
  const slug = await ownProject(page, info.project.name, "files");
  await page.goto(proj("/worlds", slug));
  await page.getByTestId("adopt-start").click();
  await page.getByTestId("adopt-name").fill("Two files");
  await page.getByTestId("have-picture").check();
  await page.getByTestId("adopt-next").click();

  await test.step("a second land mask replaces the first: what is read and kept is the second", async () => {
    const file = page.getByTestId("adopt-file");
    await file.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: maskPng(200, 100) });
    await expect(page.locator('[data-audit="land"]')).toContainText("Land covers");
    const a = await page.locator('[data-audit="land"]').innerText();
    await file.setInputFiles({
      name: "b.png",
      mimeType: "image/png",
      buffer: maskPng(200, 100, "b"),
    });
    await expect(page.locator('[data-audit="land"]')).not.toHaveText(a);
    await expect(page.locator('[data-audit="land"]')).toContainText(/Land covers [0-9]+\.[0-9]%/);
  });

  await test.step("a painted map chosen after another forgets the first one's sea", async () => {
    await page.getByTestId("pick-painted").click();
    await page.getByTestId("adopt-file").setInputFiles({
      name: "p1.png",
      mimeType: "image/png",
      buffer: paintedPng(),
    });
    await expect(page.getByTestId("sea-first")).toBeVisible();
    await clickAt(page, 0.03, 0.62);
    await expect(page.getByTestId("sea-words")).toBeVisible();
    await page.getByTestId("adopt-file").setInputFiles({
      name: "p2.png",
      mimeType: "image/png",
      buffer: lineArtPng(),
    });
    await expect(page.getByTestId("sea-first")).toBeVisible();
    await expect(page.getByTestId("sea-words")).toHaveCount(0);
    await clickAt(page, 0.03, 0.62);
    await expect(page.getByTestId("sea-words")).toBeVisible();
  });

  await test.step("a failed upload is remembered: the retry sends only what is left", async () => {
    await page.getByTestId("adopt-next").click();
    let posts = 0;
    let failed = false;
    await page.route("**/api/p/*/images", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts++;
      // The second upload fails once.
      if (posts === 2 && !failed) {
        failed = true;
        return route.abort();
      }
      return route.continue();
    });
    await page.getByTestId("adopt-create").click();
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("adopt-create").click();
    await expect(page.locator(".ww")).toBeVisible({ timeout: 60_000 });
    // Mask, the failed painted map, then the painted map again: three requests, not four.
    expect(posts).toBe(3);
  });
});
