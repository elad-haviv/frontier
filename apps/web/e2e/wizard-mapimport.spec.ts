import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { compareButton } from "./wizardHelpers.ts";
import { noSidewaysScroll, proj } from "./helpers.ts";
import { maskPng } from "./mapFiles.ts";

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
    await shot(page, "a-given-replace-dialog", info.project.name);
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
    await shot(page, "a-given-replace-before-after", info.project.name);
    await compareButton(page, "Confirm").click();
    await expect(page.getByTestId("given-land")).toBeVisible();
    await expect(page.getByTestId("unlock-land")).toBeVisible();
    await expect.poll(share).not.toBe(before);
    await expect(page.getByTestId("land-resampled")).toHaveCount(0);
    await shot(page, "a-given-replaced", info.project.name);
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
