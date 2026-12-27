import { expect, type Page, test } from "./test.ts";
import { api, entry, noSidewaysScroll, proj, resetPerson, setUpAi } from "./helpers.ts";

// Studio (stage 81): works made from the lore, kept beside the library. One server holds the
// works, so each test makes its own and removes it.
test.describe.configure({ mode: "serial" });

async function removeWorks(page: Page): Promise<void> {
  const res = await page.request.get(api("/studio/works"));
  expect(res.ok(), await res.text()).toBe(true);
  const { works } = (await res.json()) as { works: { id: string }[] };
  for (const w of works) await page.request.delete(api(`/studio/works/${w.id}`));
}
test.beforeEach(async ({ page }) => removeWorks(page));
test.afterEach(async ({ page }) => removeWorks(page));

/** The outline and the margin are panels when the work has little room: open one if it is shut. */
async function reveal(page: Page, button: string | RegExp): Promise<void> {
  const open = page.getByRole("button", { name: button }).last();
  if (await open.isVisible()) await open.click();
}

async function start(page: Page, title: string, kind = "Story"): Promise<void> {
  await page.goto(proj("/studio"));
  await expect(page.getByRole("heading", { level: 1, name: "Studio" })).toBeVisible();
  await page.getByRole("button", { name: "New work" }).click();
  const dialog = page.getByRole("dialog", { name: "What are you writing?" });
  await dialog.getByRole("button", { name: new RegExp(`^${kind}`) }).click();
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Start writing" }).click();
  await expect(page.getByLabel("Title of this part")).toBeVisible();
}

async function write(page: Page, text: string): Promise<void> {
  await page.locator(".st-paper .cm-content").click();
  await page.keyboard.insertText(text);
  await expect(page.locator(".st-saving")).toHaveText("Saved");
}

async function openMargin(page: Page, tab: "Lore" | "Ledger"): Promise<void> {
  await reveal(page, /^Margin/);
  await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
}

test("a work is written beside the library and quotes the entries it names", async ({ page }) => {
  await start(page, "The Lamp");
  await write(page, "Mira walks by the water at dusk.");
  await noSidewaysScroll(page);

  await openMargin(page, "Lore");
  const margin = page.getByRole("complementary", { name: "Margin" });
  await expect(margin.locator(".st-lore-card", { hasText: "Mira" })).toContainText("Canon");

  // What was written is there after a reload, and the shelf counts it.
  await page.reload();
  await expect(page.locator(".st-paper .cm-content")).toContainText("Mira walks by the water");
  await page.goto(proj("/studio"));
  const card = page.locator(".st-card", { hasText: "The Lamp" });
  await expect(card).toContainText("Story");
  await expect(card).toContainText("Outside canon");
  await expect(card).toContainText("1 part · 7 words");
  await expect(card.locator(".st-excerpt")).toHaveText("Mira walks by the water at dusk.");
  await noSidewaysScroll(page);

  // The card's menu renames the work and changes what it is; the card itself opens it.
  await card.getByRole("button", { name: "More for The Lamp" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Title").fill("The Old Lamp");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  const renamed = page.locator(".st-card", { hasText: "The Old Lamp" });
  await renamed.getByRole("button", { name: "More for The Old Lamp" }).click();
  await page.getByRole("menuitem", { name: "Book" }).click();
  await expect(renamed).toContainText("1 chapter");
  await renamed.getByRole("link", { name: "The Old Lamp" }).click();
  await expect(page.locator(".st-paper .cm-content")).toContainText("Mira walks by the water");

  // The entry says where it appears, apart from its backlinks; the library does not hold the work.
  await page.goto(entry("02 People/Mira.md"));
  await expect(page.locator(".st-appears")).toContainText("The Old Lamp");
  const found = await page.request.get(api("/search?q=dusk"));
  expect(JSON.stringify(await found.json())).not.toContain("The Old Lamp");
});

test("parts are added, named and deleted", async ({ page }) => {
  await start(page, "Two Parts");
  await page.getByLabel("Title of this part").fill("Opening");
  await page.getByLabel("Title of this part").blur();
  await reveal(page, "Outline");
  const outline = page.getByRole("navigation", { name: "Parts of Two Parts" });
  await expect(outline.getByRole("link", { name: "Opening" })).toBeVisible();
  await outline.getByRole("button", { name: "Add a part" }).click();
  await expect(outline.getByRole("listitem")).toHaveCount(2);
  await expect(outline.getByRole("link", { name: "Part 2" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(outline).toContainText("2 parts");
  await outline.getByRole("button", { name: "More for this part" }).click();
  await page.getByRole("menuitem", { name: "Move up" }).click();
  await expect(outline.getByRole("listitem").first()).toContainText("Part 1");
  await outline.getByRole("button", { name: "More for this part" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(outline.getByRole("listitem")).toHaveCount(1);
  await expect(outline.getByRole("link", { name: "Opening" })).toBeVisible();
});

test("text whose save failed survives opening another part", async ({ page }) => {
  await start(page, "The Lamp");
  await write(page, "Kept before.");
  const first = page.url();
  const [work, part] = new URL(first).pathname.split("/").slice(-2);
  const added = await page.request.post(api(`/studio/works/${work}/parts`), {
    data: { after: part },
  });
  expect(added.ok(), await added.text()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Next part" }).click();
  await expect(page).not.toHaveURL(first);
  const second = page.url();
  const editor = page.locator(".st-paper .cm-content");
  const status = page.locator(".st-saving");
  await write(page, "Two.");

  // Saves fail from here on; everything else still answers.
  let cut = true;
  await page.route("**/studio/works/*/parts/*", (route) =>
    cut && route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await editor.click();
  await page.keyboard.insertText("Typed while cut. ");
  await expect(status).toHaveText("Not saved");
  await page.getByRole("button", { name: "Previous part" }).click();
  await expect(page).toHaveURL(first);
  await expect(editor).toContainText("Kept before.");
  await expect(status).toHaveText("Another part is not saved");
  await editor.click();
  await page.keyboard.insertText("Also cut. ");
  await expect(status).toHaveText("Not saved");

  // Back in the second part, its own unsent text is on the page.
  await page.getByRole("button", { name: "Next part" }).click();
  await expect(page).toHaveURL(second);
  await expect(editor).toContainText("Typed while cut.");

  // It is tried again without a key pressed, and both parts reach the server.
  cut = false;
  await expect(status).toHaveText("Saved", { timeout: 20_000 });
  await page.reload();
  await expect(editor).toContainText("Typed while cut.");
  await page.goto(first);
  await expect(editor).toContainText("Also cut.");
});

test("a continuity read fills the ledger and the author rules", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "This changes the person's AI settings.");
  await resetPerson(page);
  await setUpAi(page, { conversation: "sample/writer" });
  await start(page, "The Bells");
  await write(page, "Mira walks by the harbour. The bells never ring there.");
  await page.getByRole("button", { name: "Check against the lore" }).first().click();
  const margin = page.getByRole("complementary", { name: "Margin" });
  const row = margin.locator(".st-ledger-row", { hasText: "bells never ring" });
  await expect(row).toContainText("Contradicts the lore");
  // An outside-canon work proposes nothing to the lore.
  await expect(row.getByRole("button", { name: "Propose to the lore" })).toHaveCount(0);
  await row.getByRole("button", { name: "Keep here only" }).click();
  await expect(row).toContainText("Answered: Keep here only");
  // What needs him shows on the shelf's card, and the ruling can be taken back.
  await row.getByRole("button", { name: "Undo" }).click();
  await expect(row).toContainText("Contradicts the lore");

  await margin.getByLabel("Standing").selectOption("canon");
  await expect(row.getByRole("button", { name: "Propose to the lore" })).toBeVisible();
  await margin.getByLabel("A note for the ledger").fill("Ask whether the bells are bronze.");
  await margin.getByRole("button", { name: "Add", exact: true }).click();
  await expect(margin.locator(".st-ledger-row", { hasText: "bronze" })).toContainText("A note");
  await resetPerson(page);
});

test("the first visit offers two ways in, and a new work is a kind and a title", async ({
  page,
}) => {
  await page.goto(proj("/studio"));
  await expect(page.getByText("Nothing on the shelf yet.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start something new" })).toBeVisible();
  await page.getByRole("button", { name: "New work" }).click();
  const dialog = page.getByRole("dialog", { name: "What are you writing?" });
  await expect(dialog.getByRole("button", { name: /^Story/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("button", { name: "Start writing" })).toBeDisabled();
  await dialog.getByRole("button", { name: /^Script/ }).click();
  await dialog.getByLabel("Title").fill("Moth Script");
  await noSidewaysScroll(page);
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title of this part")).toBeVisible();
  await expect(page.locator(".st-eyebrow")).toContainText("Scene 1 of 1");
  // The state is three steps, not a list to open.
  await page
    .getByRole("group", { name: "State of this part" })
    .getByRole("button", { name: "Final" })
    .click();
  await expect(page.getByRole("button", { name: "Final" })).toHaveAttribute("aria-pressed", "true");
});

test("bringing in shows the files first, and leaves the notes out", async ({ page }) => {
  // A book in the appendices: two chapters, an outline and notes that hold one flag.
  const folder = "99 Appendices/08 Lamp Book";
  const files: Record<string, string> = {
    [`${folder}/chapters/01 The Shore.md`]: "# The Shore\n\nMira walks by the water at dusk.\n",
    [`${folder}/chapters/02 The Hill.md`]: "# The Hill\n\nShe climbs the hill at dawn.\n",
    [`${folder}/outline.md`]: "# Outline\n\nShore, then hill.\n",
    [`${folder}/_working notes.md`]: "# Notes\n\n[H1: the lamp entry gives another colour]\n",
  };
  const ids: string[] = [];
  for (const [path, text] of Object.entries(files)) {
    const id = `lampbook${ids.length}`.padEnd(12, "0");
    const res = await page.request.put(api("/drafts"), {
      data: { id, path, kind: "create", text, revision: 0, baseBlob: "" },
    });
    // A second run on the same server finds the files there already.
    if (res.ok()) ids.push(id);
  }
  if (ids.length > 0) {
    const plan = await page.request.post(api("/publish/plan"), {
      data: { draftIds: ids, renameIds: [] },
    });
    expect(plan.ok(), await plan.text()).toBe(true);
    const { planId, merges } = (await plan.json()) as { planId: string; merges: { id: string }[] };
    const done = await page.request.post(api("/publish/confirm"), {
      data: { planId, confirmedMergeIds: merges.map((m) => m.id), message: "Add the lamp book" },
    });
    expect(done.ok(), await done.text()).toBe(true);
  }

  await page.goto(proj("/studio"));
  await page.getByRole("button", { name: /Lamp Book/ }).click();
  const dialog = page.getByRole("dialog", { name: /Bring in/ });
  await expect(dialog.getByLabel("The Shore")).toBeChecked();
  await expect(dialog.getByLabel("Outline")).not.toBeChecked();
  await expect(dialog.getByLabel(/working notes/i)).not.toBeChecked();
  await expect(dialog.getByText("This makes a copy you can edit.")).toBeVisible();
  const go = dialog.getByRole("button", { name: /^Bring in/ });
  await expect(go).toContainText("2 parts");
  // The count on the button follows the ticks.
  await dialog.getByLabel("The Hill").uncheck();
  await expect(go).toContainText("1 part");
  await dialog.getByLabel("The Hill").check();
  await noSidewaysScroll(page);
  await go.click();

  // The work is on the shelf with its two chapters, and the flag of the notes waits in the ledger.
  const card = page.locator(".st-card", { hasText: "Lamp Book" });
  await expect(card).toContainText("2 parts");
  await expect(card).toContainText("1 to rule on");
  await card.getByRole("link", { name: "Lamp Book" }).click();
  await expect(page.getByLabel("Title of this part")).toHaveValue("The Shore");
});

test("a script shows as shots with their timing, and as narration alone", async ({ page }) => {
  await start(page, "Moth Script", "Script");
  const views = page.getByRole("group", { name: "Show the script as" });
  // An empty script says how a shot is written, and starts one.
  await views.getByRole("button", { name: "Shots" }).click();
  await expect(page.getByRole("heading", { name: "No shots yet" })).toBeVisible();
  await page.getByRole("button", { name: "Add a shot" }).click();
  await expect(page.locator(".st-paper .cm-content")).toContainText("[Visual: ]");
  await page.keyboard.insertText("Slow pan over the salt flats.");
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(
    "[Audio: Wind and one low drum.]\n\nMira walks by the water at dusk, and the lamps come on one by one along the quay.\n\n**[Visual Idea: A map of the harbor.]**\n\n### Part 1\nThe harbor is older than the road.",
  );
  await expect(page.locator(".st-saving")).toHaveText("Saved");

  await views.getByRole("button", { name: "Shots" }).click();
  const shots = page.getByRole("list", { name: "Shots" }).locator(".sc-shot");
  await expect(shots).toHaveCount(2);
  await expect(shots.nth(0)).toContainText("Slow pan over the salt flats.");
  await expect(shots.nth(0)).toContainText("♪ Wind and one low drum.");
  await expect(shots.nth(0)).toContainText("Mira walks by the water at dusk");
  await expect(shots.nth(0)).toContainText("0:00");
  await expect(shots.nth(1)).toContainText("Part 1");
  await expect(shots.nth(1)).toContainText("A map of the harbor.");
  await expect(shots.nth(1)).toContainText("♪ continues");
  await expect(page.locator(".sc-sum")).toContainText("2 shots");
  // A slower voice makes it longer.
  const before = await page.locator(".sc-sum b").textContent();
  await page.getByLabel("Words a minute").fill("60");
  await expect(page.locator(".sc-sum b")).not.toHaveText(before!);
  await page.getByLabel("Words a minute").fill("150");
  await noSidewaysScroll(page);

  // A shot opens on the page where it is written.
  await shots.nth(1).getByRole("button", { name: "Show on the page" }).click();
  await expect(views.getByRole("button", { name: "Page" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".st-paper .cm-content")).toBeVisible();

  // The narration alone leaves the bracketed lines and headings out.
  await views.getByRole("button", { name: "Narration" }).click();
  const narration = page.locator(".sc-narr-text");
  await expect(narration).toContainText("Mira walks by the water at dusk");
  await expect(narration).toContainText("The harbor is older than the road.");
  await expect(narration).not.toContainText("Visual");
  await expect(narration).not.toContainText("Part 1");
  await expect(page.getByRole("button", { name: "Copy the narration" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("the last part made final closes the outline with The End", async ({ page }) => {
  await start(page, "The Bell-Founder");
  const state = page.getByRole("group", { name: "State of this part" });
  await expect(page.locator(".st-the-end")).toHaveText("");
  await state.getByRole("button", { name: "Final" }).click();
  await expect(page.locator(".st-the-end")).toHaveText("The End");
  await state.getByRole("button", { name: "Draft" }).click();
  await expect(page.locator(".st-the-end")).toHaveText("");
});
