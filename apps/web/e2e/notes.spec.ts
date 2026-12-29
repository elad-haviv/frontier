import { expect, test } from "./test.ts";
import { entry, entryAction } from "./helpers.ts";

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
    if (title) await panel.getByRole("textbox", { name: "Title" }).fill(title);
    await panel.getByRole("textbox", { name: "Note", exact: true }).fill(text);
    await panel.getByRole("button", { name: "Save" }).click();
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
}, info) => {
  // An entry the test above leaves alone, as its menu counts the notes.
  const path = "01 Places/Harbor/Harbor.md";
  await page.goto(entry(path));
  await entryAction(page, "Private notes");
  const panel = page.getByRole("complementary", { name: "Private notes" });
  await panel.getByRole("button", { name: "Add a note" }).click();
  await panel.getByRole("textbox", { name: "Title" }).fill("הצעה לשינוי");
  await panel
    .getByRole("textbox", { name: "Note", exact: true })
    .fill("הצעה לשינוי הערך:\n\n- הרעיון המקורי: דג שעיר.\n- משהו שלא קיים.\n\nKeep the name.");
  await panel.getByRole("button", { name: "Save" }).click();
  const card = panel.locator(".note-card", { hasText: "דג שעיר" });
  await expect(card.locator("ul")).toHaveCSS("direction", "rtl");
  await expect(card.locator(".note-title span")).toHaveCSS("direction", "rtl");
  await expect(card.getByText("Keep the name.")).toHaveCSS("direction", "ltr");
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(card).toHaveCount(0);
});
