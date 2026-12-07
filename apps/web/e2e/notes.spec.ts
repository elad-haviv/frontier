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

  // Delete takes the follow-ups too; Undo brings them back.
  await secret.getByRole("button", { name: "More for Secret" }).click();
  await page.getByRole("menuitem", { name: "Delete, with its follow-ups" }).click();
  await expect(panel.getByText("Only Ruun knows.")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(panel.getByText("Only Ruun knows.")).toBeVisible();
});
