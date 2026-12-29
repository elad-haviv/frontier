import { expect, type Page, test } from "./test.ts";
import { entry, entryAction } from "./helpers.ts";

/** Fills in the note being written and saves it: a small box on a desktop, the full editor on a phone. */
async function fillNote(page: Page, title: string, text: string) {
  const full = page.locator(".note-editor");
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  const at = phone ? full : page.locator(".notes-panel .note-form");
  await expect(at).toBeVisible();
  if (title) await at.getByRole("textbox", { name: "Title" }).fill(title);
  if (phone) await full.locator(".cm-content").fill(text);
  else await at.getByRole("textbox", { name: "Note", exact: true }).fill(text);
  await at.getByRole("button", { name: "Save", exact: true }).click();
  await expect(at).toHaveCount(0);
}

/**
 * Stage 43: private notes on an entry. Added, followed up, kept across a reload, moved with the
 * keys, deleted and brought back with Undo; the count shows on the entry's lock.
 */
test("keeps private notes with follow-ups on an entry", async ({ page }, info) => {
  // An entry for each kind of device, so the two runs do not meet.
  const path = info.project.name === "phone" ? "02 People/Ruun.md" : "02 People/Shade.md";
  await page.goto(entry(path));
  await entryAction(page, "Private notes");
  const panel = page.getByRole("complementary", { name: "Private notes" });
  await expect(panel.getByText("Only you see these.")).toBeVisible();

  const write = async (title: string, text: string) => {
    await fillNote(page, title, text);
    await expect(panel.getByText(text)).toBeVisible();
  };

  await panel.getByRole("button", { name: "Add a note" }).click();
  await write("Secret", "She skims the weights.");
  await panel.getByRole("button", { name: "Add a note" }).click();
  await write("", "Check her age.");
  // The newest note is first.
  await expect(panel.locator(".note-list > li > .note-card").first()).toContainText(
    "Check her age.",
  );

  const secret = panel.locator(".note-card", { hasText: "She skims the weights." });
  await secret.getByRole("button", { name: "Add a follow-up" }).click();
  await write("", "Only Ruun knows.");
  await expect(panel.getByRole("list", { name: "Follow-ups to Secret" })).toContainText(
    "Only Ruun knows.",
  );

  // Kept: a reload shows them again, and the lock counts them.
  await page.reload();
  await entryAction(page, "Private notes (3)");
  await expect(panel.getByText("Only Ruun knows.")).toBeVisible();

  // Alt+Down moves the first note below the other.
  await panel.locator(".note-card", { hasText: "Check her age." }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(panel.locator(".note-list > li > .note-card").first()).toContainText("Secret");

  // One note is collapsed to its title, and stays so after a reload.
  await panel.getByRole("button", { name: "Collapse Secret" }).click();
  await expect(panel.getByText("She skims the weights.")).toHaveCount(0);
  await expect(panel.getByText("Only Ruun knows.")).toHaveCount(0);
  await expect(panel.getByText("1 follow-up", { exact: true })).toBeVisible();
  await expect(panel.getByText("Check her age.")).toBeVisible();
  await page.reload();
  await entryAction(page, "Private notes (3)");
  await expect(panel.getByRole("button", { name: "Expand Secret" })).toBeVisible();
  // All of them at once: collapsed, a note with no title shows its first line.
  await panel.getByRole("button", { name: "Collapse all" }).click();
  await expect(panel.getByRole("button", { name: "Expand Check her age." })).toBeVisible();
  await panel.getByRole("button", { name: "Expand all" }).click();
  await expect(panel.getByText("She skims the weights.")).toBeVisible();
  await expect(panel.getByText("Only Ruun knows.")).toBeVisible();

  // Delete takes the follow-ups too; Undo brings them back.
  await secret.getByRole("button", { name: "More for Secret" }).click();
  await page.getByRole("menuitem", { name: "Delete, with its follow-ups" }).click();
  await expect(panel.getByText("Only Ruun knows.")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(panel.getByText("Only Ruun knows.")).toBeVisible();
});

test("a Hebrew note goes right to left, and an English line in it left to right", async ({
  page,
}) => {
  // An entry the test above leaves alone, as its menu counts the notes.
  const path = "01 Places/Harbor/Harbor.md";
  await page.goto(entry(path));
  await entryAction(page, "Private notes");
  const panel = page.getByRole("complementary", { name: "Private notes" });
  await panel.getByRole("button", { name: "Add a note" }).click();
  await fillNote(
    page,
    "הצעה לשינוי",
    "הצעה לשינוי הערך:\n\n- הרעיון המקורי: דג שעיר.\n- משהו שלא קיים.\n\nKeep the name.",
  );
  const card = panel.locator(".note-card", { hasText: "דג שעיר" });
  await expect(card.locator("ul")).toHaveCSS("direction", "rtl");
  await expect(card.locator(".note-title span")).toHaveCSS("direction", "rtl");
  await expect(card.getByText("Keep the name.")).toHaveCSS("direction", "ltr");
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("a note opens in the full editor, and going back asks about changes (stage 86)", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await page.goto(entry("01 Places/Harbor/Harbor.md"));
  await entryAction(page, "Private notes");
  const panel = page.getByRole("complementary", { name: "Private notes" });
  await panel.getByRole("button", { name: "Add a note" }).click();
  await fillNote(page, "Prompt", "- דג שעיר.");
  const card = panel.locator(".note-card", { hasText: "Prompt" });
  const open = () => card.getByRole("button", { name: "Open Prompt in the full editor" }).click();
  const editor = page.locator(".note-editor");
  const text = editor.locator(".cm-content");
  const back = editor.getByRole("button", { name: "Back to the notes" });
  const ask = page.getByRole("dialog", { name: "Keep your changes?" });

  // It shows the note, each line going its own way, over the page and not beyond the screen.
  await open();
  await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue("Prompt");
  await expect(text.locator(".cm-line").first()).toHaveCSS("direction", "rtl");
  await expect(text).toBeFocused();
  const box = (await editor.boundingBox())!;
  const size = page.viewportSize()!;
  if (phone) {
    expect(box.width).toBeCloseTo(size.width, 0);
    expect(box.height).toBeCloseTo(size.height, 0);
  } else await expect(card).toBeInViewport();
  await expect(editor.getByRole("toolbar", { name: "Formatting" })).toBeInViewport();

  // Nothing changed: back leaves at once.
  await back.click();
  await expect(editor).toHaveCount(0);

  // Changed: it asks. Keep writing stays, and Discard leaves the note as it was.
  await open();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" New words");
  await back.click();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep writing" }).click();
  await expect(text).toContainText("New words");
  await back.click();
  await ask.getByRole("button", { name: "Discard these changes" }).click();
  await expect(editor).toHaveCount(0);
  await expect(card).not.toContainText("New words");

  // The page is left in the middle of writing: the words are there on the way back.
  await open();
  await expect(text).not.toContainText("New words");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Kept words");
  await page.waitForTimeout(600);
  await page.reload();
  await entryAction(page, "Private notes (1)");
  await open();
  await expect(editor.getByText("Your unsaved text was brought back.")).toBeVisible();
  await expect(text).toContainText("Kept words");

  // Bold from the toolbar, and Ctrl+Enter saves the note, not the entry.
  await text.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveCount(0);
  await expect(card.locator("strong")).toContainText("Kept words");

  await card.getByRole("button", { name: "More for Prompt" }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(card).toHaveCount(0);
});
