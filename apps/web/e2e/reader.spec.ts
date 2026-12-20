import { expect, test } from "./test.ts";
import {
  api,
  edit,
  EMAIL,
  entry,
  noSidewaysScroll,
  openLibrary,
  openMenu,
  proj,
  pushToMain,
} from "./helpers.ts";

test("refuses a wrong password, in words that do not say which part was wrong", async ({
  browser,
}) => {
  // A fresh browser with no session.
  const page = await (
    await browser.newContext({ storageState: { cookies: [], origins: [] } })
  ).newPage();
  await page.goto(proj("/"));
  await page.fill("#email", EMAIL);
  await page.fill("#password", "not the password");
  await page.click("button[type=submit]");
  await expect(page.locator(".login-card .error")).toHaveText("Wrong email or password.");
});

test("shows an entry with its links, and follows one", async ({ page }) => {
  await page.goto(entry("01 Places/Harbor/Old Quay.md"));
  await expect(page.locator(".entry h1").first()).toHaveText("Old Quay");
  // Links inside code are text, not links.
  await expect(page.locator(".prose code").first()).toHaveText("[[Harbor]]");
  await page.locator(".prose a.link-resolved").first().click();
  await expect(page.locator(".entry h1").first()).toHaveText("Harbor");
  await expect(page.locator(".chip").first()).toHaveText("The Port");
  // Who links here is one line, which opens to the full list.
  await expect(page.locator(".backlinks")).toContainText(/^Linked from \d+ entries: .+ more/);
  await page.locator(".backlinks summary").click();
  await expect(page.locator(".backlinks").getByRole("link", { name: "Old Quay" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("marks entries not written yet, ambiguous links and files outside the notes", async ({
  page,
}) => {
  await page.goto(entry("01 Places/Unwritten.md"));
  await expect(page.locator(".link-unresolved").first()).toHaveText("The Drowned Bell");
  await page.goto(entry("03 Things/Twin.md"));
  await expect(page.locator(".link-ambiguous")).toHaveText("Twin");
  await page.goto(entry("02 People/Mira.md"));
  await expect(page.locator(".link-outside")).toHaveCount(1);
});

test("shows images, a missing image as a missing link, and opens the lightbox", async ({
  page,
}) => {
  await page.goto(entry("03 Things/Gallery.md"));
  const figures = page.locator(".prose .figure");
  await expect(figures.first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".prose img")
        .evaluateAll(
          (imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth === 0).length,
        ),
    )
    .toBe(0);
  await expect(page.locator(".prose .link-unresolved")).toHaveCount(2);

  await figures.first().click();
  const box = page.locator(".lightbox");
  await expect(box).toBeVisible();
  await expect(box.locator(".lightbox-caption")).toContainText("photo.png");
  await page.keyboard.press("ArrowRight");
  await expect(box.locator(".lightbox-count")).toContainText("2 /");
  await box.locator(".lightbox-stage img").click();
  await expect(box).toHaveClass(/is-zoomed/);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
});

test("CUJ 1: says where the reader is in a long entry, and goes to a heading from the outline", async ({
  page,
}, info) => {
  const who = info.project.name;
  const name = `Tidewater ${who}`;
  const path = `01 Places/${name}.md`;
  const sections = [
    "Founding",
    "Streets",
    "Tides",
    "Boats",
    "Markets",
    "Bells",
    "Storms",
    "Lamps",
    "Graves",
    "Songs",
  ];
  const words = "Grey water against the stones of the quay, and nets left to dry. ".repeat(12);
  const text = `# ${name}\n\n${sections.map((s) => `## ${s}\n\n${words}\n\n${words}\n`).join("\n")}`;
  pushToMain({ [path]: text }, `Add ${name}`);
  // Opening the inbox fetches the vault, which brings the entry.
  await page.goto(proj("/inbox"));
  await expect
    .poll(async () =>
      (await page.request.get(api(`/entries?path=${encodeURIComponent(path)}`))).status(),
    )
    .toBe(200);
  await page.goto(entry(path));
  await expect(page.locator(".entry h1").first()).toHaveText(name);

  // Scrolled to the seventh section, the title has gone and the line says where the reader is.
  await page
    .locator(".prose h2", { hasText: "Storms" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  const phone = who === "phone";
  if (phone) {
    // The top line takes the name once the title has gone, with the heading under it; a tap on
    // it opens the Outline (stage 76).
    const title = page.locator(".phone-entry-title");
    await expect(title).toBeVisible();
    await expect(title.locator(".phone-entry-name")).toHaveText(name);
    await expect(title.locator(".phone-entry-heading")).toHaveText("Storms");
    await title.click();
  } else {
    const line = page.locator(".sticky-line");
    await expect(line).toHaveClass(/is-shown/);
    await expect(line.locator(".sticky-folder")).toHaveText("01 Places");
    await expect(line.locator(".sticky-name")).toHaveText(name);
    await expect(line.locator(".sticky-heading")).toHaveText("Storms");
    // One button shows the side panel, where the Outline is a tab (stage 76).
    await line.getByRole("button", { name: "Side panel" }).click();
    await page.locator(".right-bar").getByRole("tab", { name: "Outline" }).click();
  }
  const outline = page.getByRole("navigation", { name: "Outline" });
  await expect(outline.locator('[aria-current="location"]')).toHaveText("Storms");

  // Choosing the third heading goes there, and the line follows.
  await outline.getByRole("button", { name: "Tides" }).click();
  await expect(page.locator(".prose h2", { hasText: "Tides" })).toBeInViewport();
  if (phone) {
    await expect(page.locator(".phone-entry-heading")).toHaveText("Tides");
  } else {
    const line = page.locator(".sticky-line");
    await expect(line.locator(".sticky-heading")).toHaveText("Tides");
    await expect(outline.locator('[aria-current="location"]')).toHaveText("Tides");
    // Full width, remembered on the device, widens the page; the switch in "⋯" turns it back.
    const article = page.locator("article.entry");
    // The measure widens; with the side bar open the page may be narrower than either.
    const measure = () => article.evaluate((a) => parseFloat(getComputedStyle(a).maxWidth));
    const narrow = await measure();
    await openMenu(page, "More actions");
    await page.getByRole("menuitem", { name: "Full width" }).click();
    await expect(article).toHaveClass(/is-wide/);
    expect(await measure()).toBeGreaterThan(narrow);
    await openMenu(page, "More actions");
    await page.getByRole("menuitem", { name: "Reading width" }).click();
    await expect(article).not.toHaveClass(/is-wide/);
    // The folder opens the side bar's tree there.
    await line.locator(".sticky-folder").click();
    await expect(page.locator('.tree-row[data-path="01 Places"]')).toBeInViewport();
  }
  await noSidewaysScroll(page);
});

test("marks read-only files and offers no Edit for them", async ({ page }) => {
  await page.goto(entry("99 Appendices/Logs/Session.md"));
  await expect(page.locator(".chip-quiet")).toHaveText("read-only");
  await expect(page.locator(".edit-link")).toHaveCount(0);
  await page.goto(entry("03 Things/Knot.md"));
  await expect(page.locator(".edit-link")).toHaveCount(0);
});

test("lists what needs attention on the status page", async ({ page }) => {
  await page.goto(proj("/status"));
  await expect(page.locator(".facts")).toBeVisible();
  await expect(
    page.locator(".attention").filter({ hasText: "mix two kinds of line endings" }),
  ).toContainText("Knot.md");
  await noSidewaysScroll(page);
});

test("opens the folder list and finds an entry in it", async ({ page }) => {
  await page.goto(entry("README.md"));
  await openLibrary(page);
  await page
    .getByRole("treeitem", { name: "Harbor", exact: true })
    .getByRole("link", { name: "Harbor", exact: true })
    .click();
  await expect(page.locator(".entry h1").first()).toHaveText("Harbor");
});

test("the entry's top bar keeps a few actions in reach, and the rest one tap away", async ({
  page,
  isMobile,
}) => {
  await page.goto(entry("01 Places/Harbor/Harbor.md"));
  await expect(page.locator(".entry h1").first()).toHaveText("Harbor");
  // Beside the title only the AI pills, Talk with and Propose fields (PR 59): the entry's
  // actions moved to the top of the page.
  const pills = { hasNotText: /^(Talk with .+|Propose fields)$/ };
  await expect(page.locator(".title-row").getByRole("button").filter(pills)).toHaveCount(0);
  await expect(page.locator(".title-row").getByRole("link").filter(pills)).toHaveCount(0);

  if (isMobile) {
    // On a phone (stage 76): Search, "⋯" and a round Edit; the name waits until the title has
    // scrolled away, and the pin is the first item of "⋯".
    const line = page.locator(".phone-bar");
    await expect(line.getByRole("link", { name: "Edit", exact: true })).toBeVisible();
    await expect(line.locator(".phone-entry-title")).toBeHidden();
    await expect(line.getByRole("button", { name: "Pin to Working on" })).toHaveCount(0);
    await openMenu(page, "More actions");
    const items = page.getByRole("menuitem");
    await expect(items.first()).toHaveText("Pin to Working on");
    for (const item of ["Graph", "Comments", "Rename", "Move to…", "History", "Export"]) {
      await expect(page.getByRole("menuitem", { name: item, exact: true })).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "History", exact: true }).click();
    await expect(
      page.locator(".bottom-sheet").getByRole("tab", { name: "History" }),
    ).toHaveAttribute("aria-selected", "true");
    return;
  }

  // On a desktop (stage 76): the pin, one button for the side panel, "⋯" and Edit with its name.
  const bar = page.getByRole("toolbar", { name: "Entry actions" });
  const barBox = (await bar.boundingBox())!;
  const titleBox = (await page.locator(".entry h1").first().boundingBox())!;
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(titleBox.y);
  await expect(bar.getByRole("button", { name: "Pin to Working on" })).toBeVisible();
  for (const name of ["Outline", "Graph", "Full width", "Rename", "History"]) {
    await expect(bar.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  const pencil = bar.getByRole("link", { name: "Edit", exact: true });
  await expect(pencil).toHaveText("Edit");

  // The side panel opens at a tab and every panel is a tab there; the button, or "]", hides it.
  const panel = bar.getByRole("button", { name: "Side panel" });
  await panel.click();
  await expect(panel).toHaveAttribute("aria-pressed", "true");
  const tabs = page.locator(".right-bar").getByRole("tab");
  for (const name of ["In trees", "Graph", "History", "Export"]) {
    await expect(tabs.filter({ hasText: name })).toHaveCount(1);
  }
  await page.locator(".right-bar").getByRole("tab", { name: "History" }).click();
  await panel.click();
  await expect(page.locator(".right-bar")).toHaveCount(0);
  // Shown again, it opens at the tab used last.
  await page.keyboard.press("]");
  await expect(page.locator(".right-bar").getByRole("tab", { name: "History" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("]");
  await expect(page.locator(".right-bar")).toHaveCount(0);

  // "⋯" holds Full width, Rename, Move, History and Export.
  await openMenu(page, "More actions");
  for (const item of ["Full width", "Rename", "Move to…", "History", "Export"]) {
    await expect(page.getByRole("menuitem", { name: item, exact: true })).toBeVisible();
  }
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "New name for Harbor" })).toBeFocused();
  await page.keyboard.press("Escape");

  // Narrow, the bar still fits.
  await page.setViewportSize({ width: 820, height: 800 });
  await expect(pencil).toBeVisible();
  await noSidewaysScroll(page);

  // Edit opens the editor.
  await pencil.click();
  await expect(page).toHaveURL(edit("01 Places/Harbor/Harbor.md"));
});
