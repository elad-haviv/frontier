import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { api, noSidewaysScroll, proj } from "./helpers.ts";
import { expect, test } from "./test.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const SOUND = readFileSync(join(fixtures, "sea-shanty.ogg"));

async function cleanUp(page: Page, tag: string): Promise<void> {
  const { drafts } = (await (await page.request.get(api("/unpublished"))).json()) as {
    drafts: { id: string; path: string }[];
  };
  for (const d of drafts.filter((d) => d.path.includes(tag))) {
    expect((await page.request.delete(api(`/drafts/${d.id}`))).ok()).toBe(true);
  }
}

test("stage 79: many files are selected, tagged, put in a playlist, taken out and deleted", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const tag = `sel${info.project.name}`;
  const shot = (name: string) =>
    process.env.MEDIA_SHOTS
      ? page.screenshot({ path: `${process.env.MEDIA_SHOTS}/${tag}-${name}.png` })
      : Promise.resolve();
  const png = await sharp({
    create: { width: 24, height: 16, channels: 3, background: { r: 60, g: 90, b: 140 } },
  })
    .png()
    .toBuffer();
  await page.goto(proj("/media"));
  await page.getByTestId("media-files").setInputFiles([
    { name: `One ${tag}.png`, mimeType: "image/png", buffer: png },
    { name: `Two ${tag}.png`, mimeType: "image/png", buffer: png },
    { name: `Song ${tag}.ogg`, mimeType: "audio/ogg", buffer: SOUND },
  ]);
  await expect(page.locator(".gallery-add-status")).toContainText("Added 3 files");
  await shot("start");

  const tile = (name: string) => page.locator(".media-tile", { hasText: `${name} ${tag}` });
  const bar = page.getByRole("toolbar", { name: "Selected files" });
  const count = page.locator(phone ? ".maps-phone-selhead b" : ".media-selbar .count");
  const act = (name: string) => bar.getByRole("button", { name, exact: true });

  // Select, then a click anywhere on a tile ticks it and opens nothing.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await expect(act("Tags…")).toBeDisabled();
  await tile("One").locator(".media-face").click();
  await tile("Song").locator(".media-face").click();
  await expect(count).toContainText(phone ? "2 selected" : "2 files selected");
  await expect(count).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".lightbox, .media-viewer")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Select One ${tag}.png` })).toBeChecked();
  await noSidewaysScroll(page);
  await shot("selected");

  // A new tag goes on both.
  await act("Tags…").click();
  await page.getByLabel("Find or make a tag").fill(`Fest ${tag}`);
  await page.getByLabel("Find or make a tag").press("Enter");
  await expect(page.getByRole("checkbox", { name: `#fest ${tag}` })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("button", { name: "Done" }).click();
  await expect(tile("One")).toContainText(`#fest ${tag}`);
  await expect(tile("Song")).toContainText(`#fest ${tag}`);
  await expect(tile("Two")).not.toContainText(`#fest ${tag}`);

  // The selection stays while the page is narrowed, and says what is out of sight.
  await page.getByRole("tab", { name: /^Images/ }).click();
  await expect(count).toContainText("1 not shown");
  await tile("Two").locator(".media-face").click();
  await page.getByRole("tab", { name: /^All/ }).click();
  await expect(count).toContainText("3");

  // A playlist made for all three; the tag shows a dash.
  await act("Tags…").click();
  await expect(page.getByRole("checkbox", { name: `#fest ${tag}` })).toHaveAttribute(
    "aria-checked",
    "mixed",
  );
  await page.getByRole("button", { name: "Done" }).click();
  await act("Playlists…").click();
  await page.getByLabel("Find or make a playlist").fill(`Set ${tag}`);
  await page.getByLabel("Find or make a playlist").press("Enter");
  await expect(page.getByRole("checkbox", { name: `Set ${tag}` })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await shot("playlists");
  await page.getByRole("button", { name: "Done" }).click();

  // The links are copied, one a line.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await act("Copy links").click();
  await expect(page.locator(".ui-toast")).toContainText("Copied 3 links");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.split("\n").sort()).toEqual(
    ["One", "Song", "Two"].map((n) => `![[${n} ${tag}.${n === "Song" ? "ogg" : "png"}]]`),
  );

  // Play takes only the sound, and ends the selection.
  await act("Play").click();
  await expect(bar).toHaveCount(0);
  const player = page.getByRole("region", { name: "Player" });
  await expect(player).toContainText(`Song ${tag}`);
  await player.getByRole("button", { name: "Close the player" }).click();

  // In the playlist, two are taken out of it and stay in the library; Undo puts them back.
  const browse = page.getByRole("navigation", { name: "Playlists, tags and folders" });
  if (!(await browse.isVisible())) await page.getByRole("button", { name: /^Browse/ }).click();
  await browse.getByRole("button", { name: new RegExp(`Set ${tag}`) }).click();
  const rows = page.locator(".media-rows li");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await rows.nth(0).locator(".media-row-name").click();
  await rows.nth(2).locator(".media-tick").click();
  await expect(act("Delete…")).toHaveCount(0);
  await shot("playlist");
  await act("Take out").click();
  await expect(rows).toHaveCount(1);
  await page.locator(".ui-toast").getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "‹ Everything" }).click();

  if (phone) {
    // A long press starts a selection.
    const face = tile("One").locator(".media-face");
    await face.scrollIntoViewIfNeeded();
    await face.hover();
    await page.mouse.down();
    await expect(count).toContainText("1 selected");
    await page.mouse.up();
    await expect(count).toContainText("1 selected");
  } else {
    // A tick shows under the mouse; Shift takes the run; the keys act on the selection.
    await tile("One").hover();
    await tile("One").locator(".media-tick").click();
    await expect(count).toContainText("1 file selected");
    await page
      .locator(".media-tile")
      .nth(2)
      .locator(".media-face")
      .click({ modifiers: ["Shift"] });
    await expect(page.locator(".media-tile.is-ticked").nth(1)).toBeVisible();
    await page.keyboard.press("t");
    await expect(page.getByLabel("Find or make a tag")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Find or make a tag")).toHaveCount(0);
    await expect(bar).toBeVisible();
    // Dragged together onto the playlist, which has them already. The column needs the room.
    await page.setViewportSize({ width: 1700, height: 900 });
    await tile("One").dragTo(browse.getByRole("button", { name: new RegExp(`Set ${tag}`) }));
    await expect(page.locator(".ui-toast")).toContainText(`Already in Set ${tag}`);
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await tile("One").locator(".media-tick").click();
  }

  // Deleted together: the one never published at once, the published one on publish, with Undo.
  await page.getByLabel("Find by name, entry or tag").fill("photo.png");
  const photo = page.locator(".media-tile", { hasText: "photo.png" });
  await photo.locator(".media-face").click();
  await act("Delete…").click();
  const box = page.getByRole("dialog", { name: "Delete 2 files?" });
  await expect(box).toContainText("1 of them is not shown on the page right now");
  await expect(box).toContainText("1 was never published, so it is gone at once");
  await shot("delete");
  await box.getByRole("button", { name: "Delete 2 files" }).click();
  await expect(page.locator(".ui-toast")).toContainText("1 file goes when you publish, 1 deleted");
  await expect(photo).toContainText("Deleted when you publish");
  await page.locator(".ui-toast").getByRole("button", { name: "Undo" }).click();
  await expect(photo.locator(".library-pending")).toHaveCount(0);
  await page.getByLabel("Find by name, entry or tag").fill(tag);
  await expect(tile("Two")).toBeVisible();
  await expect(tile("One")).toHaveCount(0);

  await cleanUp(page, tag);
  await cleanUp(page, ".frontier/");
});
