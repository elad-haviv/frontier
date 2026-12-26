import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./test.ts";
import sharp from "sharp";
import yazl from "yazl";
import {
  api,
  discardDraft,
  noSidewaysScroll,
  entry,
  openEditor,
  openImageDialog,
  proj,
  saved,
} from "./helpers.ts";

/** The test server's stand-in for a site on the web, at its port plus 100 (e2e/server.mjs). */
const PICTURES = Number(process.env.E2E_PORT ?? 3987) + 100;
const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const FILM = readFileSync(join(fixtures, "harbour-film.webm"));
const SOUND = readFileSync(join(fixtures, "sea-shanty.ogg"));
const MODEL = readFileSync(join(fixtures, "turning-box.glb"));

function zipOf(files: Record<string, string>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, text] of Object.entries(files)) zip.addBuffer(Buffer.from(text), name);
  zip.end();
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    zip.outputStream.on("data", (c: Buffer) => chunks.push(c));
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

/** Removes the unpublished uploads whose path has `tag`, so later tests start as they were. */
async function cleanUp(page: Page, tag: string): Promise<void> {
  const { drafts } = (await (await page.request.get(api("/unpublished"))).json()) as {
    drafts: { id: string; path: string }[];
  };
  for (const d of drafts.filter((d) => d.path.includes(tag))) {
    expect((await page.request.delete(api(`/drafts/${d.id}`))).ok()).toBe(true);
  }
}

async function addFiles(
  page: Page,
  files: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  await page.getByTestId("media-files").setInputFiles(files);
}

test("the media library shows files by folder, finds one by its entry and opens it large", async ({
  page,
}) => {
  await page.goto(proj("/media"));
  await expect(page.getByRole("heading", { name: "Media library" })).toBeVisible();
  const tiles = page.locator(".gallery-tile");
  await expect(tiles.first()).toBeVisible();
  const all = await tiles.count();

  // Only the files entries use, each saying which.
  await page.getByRole("button", { name: "Show" }).click();
  await page.getByRole("menuitem", { name: "In entries" }).click();
  await expect(page.locator(".gallery-used a").first()).toBeVisible();
  const used = await tiles.count();
  expect(used).toBeLessThanOrEqual(all);
  expect(await page.locator(".gallery-used").count()).toBe(used);
  await noSidewaysScroll(page);

  const entry = (await page.locator(".gallery-used a").first().textContent())!;
  await page.getByLabel("Find by name, entry or tag").fill(entry);
  await expect(tiles.first()).toContainText(entry);

  await tiles
    .first()
    .getByRole("button", { name: /^Open / })
    .click();
  await expect(page.locator(".lightbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lightbox")).toHaveCount(0);

  await page.locator(".gallery-used a").first().click();
  await expect(page).toHaveURL(/\/e\//);
});

test("CUJ 4: adds an image three ways: from the library, by upload, by paste and from a web address", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const png = await sharp({
    create: { width: 30, height: 20, channels: 3, background: { r: 40, g: 90, b: 160 } },
  })
    .png()
    .toBuffer();
  await openEditor(page, "03 Things/Scalar.md");
  const text = () => page.locator(".cm-content").innerText();
  await page.getByRole("button", { name: "Source", exact: true }).click();
  await page.keyboard.type("\n");

  // From the library: found by name, chosen, inserted at the cursor.
  let dialog = await openImageDialog(page);
  await dialog.getByLabel("Find an image by its name or its entry").fill("sample");
  await dialog.getByRole("button", { name: "Choose Sample world.png" }).click();
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(text).toContain("![[Sample world.png]]");

  // Two files uploaded: one embed per line, each a new unpublished image.
  await page.keyboard.type("\n");
  dialog = await openImageDialog(page);
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Upload…" }).click();
  await (
    await chooser
  ).setFiles([
    { name: `Tide one ${tag}.png`, mimeType: "image/png", buffer: png },
    { name: `Tide two ${tag}.png`, mimeType: "image/png", buffer: png },
  ]);
  await expect(dialog).toHaveCount(0);
  await expect.poll(text).toContain(`![[Tide one ${tag}.png]]\n![[Tide two ${tag}.png]]`);

  // Pasted while the dialog is open.
  await page.keyboard.type("\n");
  dialog = await openImageDialog(page);
  await page.evaluate(
    async ({ bytes, name }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type: "image/png" }));
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
    },
    { bytes: [...png], name: `Pasted ${tag}.png` },
  );
  await expect(dialog).toHaveCount(0);
  await expect.poll(text).toContain(`![[Pasted ${tag}.png]]`);

  // A web address that fails says so plainly and inserts nothing; one that works is inserted.
  await page.keyboard.type("\n");
  dialog = await openImageDialog(page);
  const address = dialog.getByLabel("From a web address");
  await address.fill("http://10.0.0.1/secret.png");
  await address.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(
    "Frontier could not get an image from that address.",
  );
  await address.fill(`http://127.0.0.2:${PICTURES}/web/Harbor%20Light%20${tag}.png?size=large`);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(text).toContain(`![[Harbor Light ${tag}.png]]`);
  expect(await text()).not.toContain("secret");

  // The new images are unpublished, and marked so in the dialog.
  await page.keyboard.type("\n");
  dialog = await openImageDialog(page);
  await dialog.getByLabel("Find an image by its name or its entry").fill(`Tide one ${tag}`);
  await expect(dialog.locator(".gallery-tile")).toHaveCount(1);
  await expect(dialog.locator(".gallery-tile")).toContainText("Unpublished");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await saved(page);
  await page.getByRole("button", { name: "Live preview" }).click();
  await discardDraft(page);
  // The images go too, so later tests start from the library as it was.
  const { drafts } = (await (await page.request.get(api("/unpublished"))).json()) as {
    drafts: { id: string; path: string }[];
  };
  for (const d of drafts.filter((d) => d.path.includes(tag) && /\.png$/.test(d.path))) {
    expect((await page.request.delete(api(`/drafts/${d.id}`))).ok()).toBe(true);
  }
});

test("the media library adds files by upload and by dropping them, and shows them first", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const png = await sharp({
    create: { width: 24, height: 16, channels: 3, background: { r: 160, g: 90, b: 40 } },
  })
    .png()
    .toBuffer();
  await page.goto(proj("/media"));
  await expect(page.locator(".gallery-tile").first()).toBeVisible();

  // Two files at once: both are added, first in the grid and marked.
  await addFiles(page, [
    { name: `Gallery one ${tag}.png`, mimeType: "image/png", buffer: png },
    { name: `Gallery two ${tag}.png`, mimeType: "image/png", buffer: png },
  ]);
  await expect(page.locator(".gallery-add-status")).toContainText("Added 2 files");
  const fresh = page.locator(".gallery-tile.is-fresh");
  await expect(fresh).toHaveCount(2);
  await expect(page.locator(".gallery-tile").first()).toHaveClass(/is-fresh/);
  await expect(fresh.first()).toContainText("Just added");
  await expect(fresh.first()).toContainText("24 × 16");

  // Dropped on the page: the sheet shows while dragging, and a file Frontier does not keep is
  // named.
  const drag = (type: string) =>
    page.evaluate(
      ({ bytes, name, type }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], name, { type: "image/png" }));
        data.items.add(new File(["words"], "notes.txt", { type: "text/plain" }));
        window.dispatchEvent(
          new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
        );
      },
      { bytes: [...png], name: `Gallery dropped ${tag}.png`, type },
    );
  await drag("dragenter");
  await expect(page.locator(".gallery-drop")).toBeVisible();
  await drag("drop");
  await expect(page.locator(".gallery-drop")).toHaveCount(0);
  await expect(page.locator(".gallery-add-status")).toContainText("Added 1 file");
  await expect(page.locator(".gallery-add-problem")).toContainText(
    'Frontier does not keep "notes.txt"',
  );
  await expect(page.locator(".gallery-tile.is-fresh")).toHaveCount(1);
  await expect(page.locator(".gallery-tile").first()).toContainText(`Gallery dropped ${tag}`);
  await noSidewaysScroll(page);
  await cleanUp(page, tag);
});

test("the media library renames and deletes files, at once while unpublished and on publish after", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const png = await sharp({
    create: { width: 24, height: 16, channels: 3, background: { r: 40, g: 140, b: 90 } },
  })
    .png()
    .toBuffer();
  await page.goto(proj("/media"));
  await addFiles(page, [{ name: `Rename me ${tag}.png`, mimeType: "image/png", buffer: png }]);
  await expect(page.locator(".gallery-tile.is-fresh")).toHaveCount(1);

  // An unpublished upload is renamed at once, its ending kept.
  await page.getByRole("button", { name: `More for Rename me ${tag}.png` }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("textbox").fill(`Renamed ${tag}`);
  await box.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator(".gallery-tile").first()).toContainText(`Renamed ${tag}.png`);
  await expect(page.getByText(`Rename me ${tag}.png`)).toHaveCount(0);

  // And deleted at once.
  await page.getByRole("button", { name: `More for Renamed ${tag}.png` }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(`Renamed ${tag}.png`)).toHaveCount(0);

  // A published image is renamed and deleted when published; each can be undone from its tile.
  await page.getByLabel("Find by name, entry or tag").fill("photo");
  const tile = page.locator(".gallery-tile", { hasText: "photo.png" });
  await tile.getByRole("button", { name: "More for photo.png" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await expect(page.getByRole("dialog")).toContainText("point at the new name when you publish");
  await page.getByRole("dialog").getByRole("textbox").fill(`World ${tag}`);
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(tile).toContainText(`Renamed to World ${tag}.png when you publish`);
  await tile.getByRole("button", { name: "Undo" }).click();
  await expect(tile.locator(".library-pending")).toHaveCount(0);

  await tile.getByRole("button", { name: "More for photo.png" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await expect(page.getByRole("dialog")).toContainText("show it as missing");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(tile).toContainText("Deleted when you publish");
  await tile.getByRole("button", { name: "Undo" }).click();
  await expect(tile.locator(".library-pending")).toHaveCount(0);
  await noSidewaysScroll(page);
});

test("stage 73: films, sounds and interactive pages are added, tagged, put in a playlist and played", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const shot = (name: string) =>
    process.env.MEDIA_SHOTS
      ? page.screenshot({ path: `${process.env.MEDIA_SHOTS}/${tag}-${name}.png` })
      : Promise.resolve();
  const zip = await zipOf({
    "index.html":
      '<!doctype html><title>Tide</title><link rel="stylesheet" href="style.css"><h1 id="t">Tide clock</h1><script src="app.js"></script>',
    "style.css": "h1 { color: rgb(0, 90, 160); }",
    "app.js": "document.getElementById('t').textContent += ' running';",
  });
  await page.goto(proj("/media"));
  await expect(page.locator(".gallery-tile").first()).toBeVisible();
  await addFiles(page, [
    { name: `Harbour ${tag}.webm`, mimeType: "video/webm", buffer: FILM },
    { name: `Shanty ${tag}.ogg`, mimeType: "audio/ogg", buffer: SOUND },
    {
      name: `Dice ${tag}.html`,
      mimeType: "text/html",
      buffer: Buffer.from(
        `<!doctype html><title>Dice</title><p id="out">…</p><script>document.getElementById("out").textContent = "rolled " + (1 + Math.floor(Math.random() * 6)); try { parent.document.title = "broken out"; } catch { document.body.dataset.kept = "in"; }</script>`,
      ),
    },
    { name: `Tide ${tag}.zip`, mimeType: "application/zip", buffer: zip },
  ]);
  await expect(page.locator(".gallery-add-status")).toContainText("Added 4 files");
  await expect(page.getByRole("tab", { name: /^Videos \(/ })).toBeVisible();
  await shot("added");

  // Kinds narrow the grid.
  await page.getByRole("tab", { name: /^Audio/ }).click();
  await expect(page.locator(".gallery-tile", { hasText: `Shanty ${tag}` })).toBeVisible();
  await expect(page.locator(".gallery-tile", { hasText: `Harbour ${tag}` })).toHaveCount(0);
  await page.getByRole("tab", { name: /^All/ }).click();

  // Tags, given in the details, find the file and show down the side.
  await page.getByRole("button", { name: `More for Harbour ${tag}.webm` }).click();
  await page.getByRole("menuitem", { name: "Tags and playlists…" }).click();
  const viewer = page.getByRole("dialog", { name: `Harbour ${tag}.webm` });
  await expect(viewer.locator("video")).toBeVisible();
  await viewer.getByLabel("Add a tag").fill("harbour");
  await viewer.getByLabel("Add a tag").press("Enter");
  await expect(viewer.getByRole("button", { name: "Take off the tag harbour" })).toBeVisible();

  // A new playlist made from here holds the film.
  await viewer.getByRole("button", { name: "New playlist…" }).click();
  await page
    .getByRole("dialog", { name: "New playlist" })
    .getByRole("textbox")
    .fill(`Voyage ${tag}`);
  await page.getByRole("button", { name: "Make it" }).click();
  await expect(viewer.getByRole("checkbox", { name: `Voyage ${tag}` })).toBeChecked();
  await shot("viewer");
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toHaveCount(0);

  await page.getByLabel("Find by name, entry or tag").fill("harbour");
  await expect(page.locator(".gallery-tile", { hasText: `Harbour ${tag}` })).toBeVisible();
  await expect(page.locator(".gallery-tile", { hasText: `Shanty ${tag}` })).toHaveCount(0);
  await page.getByLabel("Find by name, entry or tag").fill("");

  // The sound joins the playlist from its details too, and the playlist plays in order.
  await page.getByRole("button", { name: `More for Shanty ${tag}.ogg` }).click();
  await page.getByRole("menuitem", { name: "Tags and playlists…" }).click();
  const sound = page.getByRole("dialog", { name: `Shanty ${tag}.ogg` });
  await sound.getByRole("checkbox", { name: `Voyage ${tag}` }).check();
  await sound.getByRole("button", { name: "Close" }).click();

  const browse = page.getByRole("navigation", { name: "Playlists, tags and folders" });
  if (!(await browse.isVisible())) await page.getByRole("button", { name: /^Browse/ }).click();
  await browse.getByRole("button", { name: new RegExp(`Voyage ${tag}`) }).click();
  const list = page.getByRole("region", { name: `Playlist Voyage ${tag}` });
  await expect(list.getByRole("listitem", { name: /^1\. Harbour/ })).toBeVisible();
  await expect(list.getByRole("listitem", { name: /^2\. Shanty/ })).toBeVisible();
  await shot("playlist");
  await list.getByRole("button", { name: `Shanty ${tag}.ogg Audio` }).click();
  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar).toContainText(`Shanty ${tag}`);
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector<HTMLMediaElement>(".player-bar video")?.paused),
    )
    .toBe(false);

  // The player keeps playing on another page.
  await page.evaluate(() => {
    history.pushState({}, "", location.pathname.replace(/\/media$/, "/maps"));
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/maps$/);
  await expect(bar).toContainText(`Shanty ${tag}`);
  await shot("player");
  await bar.getByRole("button", { name: "Close the player" }).click();
  await expect(bar).toHaveCount(0);

  // An interactive page runs, but cannot reach Frontier around it.
  await page.goto(proj("/media"));
  await page.getByRole("button", { name: `Open Dice ${tag}.html` }).click();
  const frame = page.frameLocator(`iframe[title="Dice ${tag}.html"]`);
  await expect(frame.locator("#out")).toContainText("rolled");
  await expect(frame.locator("body")).toHaveAttribute("data-kept", "in");
  expect(await page.title()).not.toBe("broken out");
  await shot("page");
  await page.keyboard.press("Escape");

  // A .zip of a page opens at its front page, with its own styles and scripts.
  await page.getByRole("button", { name: `Open Tide ${tag}`, exact: true }).click();
  const tide = page.frameLocator(`iframe[title^="Tide ${tag}"]`);
  await expect(tide.locator("h1")).toHaveText("Tide clock running");
  await expect(tide.locator("h1")).toHaveCSS("color", "rgb(0, 90, 160)");
  await page.keyboard.press("Escape");
  await noSidewaysScroll(page);

  // Embedded in an entry, the film plays where it is and the playlist is listed.
  const path = `01 Places/Media Tour ${tag}.md`;
  const draft = await page.request.put(api("/drafts"), {
    data: {
      id: `mediatour${tag}`.slice(0, 12),
      path,
      kind: "create",
      text: `# Media Tour\n\n![[Harbour ${tag}.webm]]\n\n![[Playlist: Voyage ${tag}]]\n`,
      revision: 0,
    },
  });
  expect(draft.ok(), await draft.text()).toBe(true);
  await page.goto(entry(path));
  await expect(page.locator(".media-embed-video video")).toBeVisible();
  await expect(page.locator(".media-embed-list")).toContainText(`Voyage ${tag}`);
  await expect(page.locator(".media-embed-list")).toContainText(`Shanty ${tag}`);
  await shot("embed");

  // Tidy up: the uploads and the library files.
  await cleanUp(page, tag);
  await cleanUp(page, ".frontier/");
  await cleanUp(page, "Media Tour");
});

test("stage 78: a 3D model is added, turned, played, and stands on the page of an entry", async ({
  page,
}, info) => {
  const tag = `m${info.project.name}`;
  const name = `Box ${tag}.glb`;
  await page.goto(proj("/media"));
  await expect(page.getByRole("heading", { name: "Media library" })).toBeVisible();
  await addFiles(page, [{ name, mimeType: "model/gltf-binary", buffer: MODEL }]);
  // The browser takes its picture for the tile.
  await expect(page.locator(".media-tile.is-model .media-face img")).toBeVisible();
  await page.getByRole("tab", { name: "3D models (1)" }).click();
  await expect(page.locator(".media-tile")).toHaveCount(1);
  // A model the player could not open is refused with the reason.
  await addFiles(page, [{ name: "Bad.glb", mimeType: "", buffer: Buffer.from("not a model") }]);
  await expect(page.getByRole("alert")).toContainText("is not a whole .glb file");

  await page.getByRole("button", { name: `Open ${name}` }).click();
  const viewer = page.getByRole("dialog", { name });
  const bar = viewer.getByRole("toolbar", { name: "3D model" });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  // A button for each animation where there is room, else a menu that opens inside the player.
  const glide = bar.getByRole("button", { name: "Glide", exact: true });
  if (await glide.count()) {
    await glide.click();
    await expect(glide).toHaveAttribute("aria-pressed", "true");
  } else {
    await bar.getByRole("button", { name: "Animation: Idle" }).click();
    await viewer.getByRole("menuitemradio", { name: "Glide" }).click();
    await expect(bar.getByRole("button", { name: "Animation: Glide" })).toBeVisible();
  }
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("button", { name: "Play" })).toBeVisible();

  const look = async (box: Locator) => (await box.screenshot()).toString("base64");
  const canvas = viewer.locator(".model-canvas");
  const before = await look(canvas);
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => look(canvas)).not.toBe(before);
  await noSidewaysScroll(page);
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);

  // In an entry: only the model, with no controls, turned by dragging it.
  const path = `01 Places/Model Tour ${tag}.md`;
  const draft = await page.request.put(api("/drafts"), {
    data: {
      id: `modeltour${tag}`.slice(0, 12),
      path,
      kind: "create",
      text: `# Model Tour\n\n![[${name}]]\n\nAnd a link: [[${name}]]\n`,
      revision: 0,
    },
  });
  expect(draft.ok(), await draft.text()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(entry(path));
  const model = page.locator(".model-in-entry");
  await expect(model).toHaveClass(/is-ready/);
  await expect(model.locator("button")).toHaveCount(0);
  await expect(model).toHaveText("");
  await model.scrollIntoViewIfNeeded();
  // Its place is only as high as the model: the text sits close above and below it.
  const place = (await model.boundingBox())!;
  await expect(model).toHaveClass(/has-still/);
  const picture = (await model.locator("img").boundingBox())!;
  expect(Math.abs(place.height - picture.height)).toBeLessThan(2);
  const still = await look(model);
  const at = (await model.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 90, at.y + at.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => look(model)).not.toBe(still);

  await page.locator("button.link-media").click();
  await expect(page.getByRole("dialog", { name }).getByRole("toolbar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name })).toHaveCount(0);

  await cleanUp(page, tag);
});
