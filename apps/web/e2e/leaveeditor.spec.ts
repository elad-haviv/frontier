import { expect, test } from "./test.ts";
import {
  answerDialog,
  api,
  discardDraft,
  edit,
  entry,
  openEditor,
  openMenu,
  proj,
  saveAsDraft,
  saved,
} from "./helpers.ts";
import type { Page } from "@playwright/test";

/** The back arrow: out of the editor, taking back only what was changed on this visit. */

const PATH = "03 Things/Ledger.md";
const back = (page: Page) => page.getByRole("button", { name: "Leave the editor" });
const isDraft = async (page: Page, path = PATH) => {
  const res = await page.request.get(api(`/entries?path=${encodeURIComponent(path)}`));
  return res.ok() ? !!((await res.json()) as { draft?: unknown }).draft : false;
};
const onEntry = (page: Page) => expect(page).toHaveURL(entry(PATH));

test("with nothing changed it leaves at once and makes no draft", async ({ page }) => {
  await openEditor(page, PATH);
  await back(page).click();
  await onEntry(page);
  expect(await isDraft(page)).toBe(false);
});

test("without an earlier draft, discarding leaves the entry with none", async ({ page }) => {
  await openEditor(page, PATH);
  await page.keyboard.type("\nWritten by mistake.");
  await saved(page);
  await back(page).click();
  // Staying keeps the text and the editor.
  await answerDialog(page, "Keep writing");
  await expect(page.locator(".cm-content")).toContainText("Written by mistake.");
  await back(page).click();
  await answerDialog(page, "Discard these changes");
  await onEntry(page);
  await expect(page.locator(".prose").first()).toBeVisible();
  await expect(page.locator(".prose").getByText("Written by mistake.")).toHaveCount(0);
  expect(await isDraft(page)).toBe(false);
});

test("an earlier draft comes back as it was, after a reload in the middle too", async ({
  page,
}) => {
  await openEditor(page, PATH);
  await page.keyboard.type("\nThe earlier draft.");
  await saveAsDraft(page);
  await expect(page.locator(".prose").getByText("The earlier draft.")).toBeVisible();

  await page.locator("a, button").and(page.getByLabel(/^Edit/)).first().click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nAdded this time.");
  await saved(page);
  await page.reload();
  await expect(page.locator(".cm-content")).toContainText("Added this time.");
  await back(page).click();
  await answerDialog(page, "Discard these changes");
  await onEntry(page);
  await expect(page.locator(".prose").getByText("The earlier draft.")).toBeVisible();
  await expect(page.locator(".prose").getByText("Added this time.")).toHaveCount(0);

  // Kept as a draft, what is added stays.
  await page.locator("a, button").and(page.getByLabel(/^Edit/)).first().click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nKept this time.");
  await back(page).click();
  await answerDialog(page, "Keep as draft");
  await onEntry(page);
  await expect(page.locator(".prose").getByText("Kept this time.")).toBeVisible();

  await page.goto(edit(PATH));
  await discardDraft(page);
});

test("a new entry that is discarded is gone", async ({ page }, info) => {
  const path = `03 Things/Never ${info.project.name}.md`;
  await page.goto(edit(path) + "?new=1");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Not to be.");
  await saved(page);
  await back(page).click();
  await answerDialog(page, "Discard these changes");
  await expect(page).toHaveURL(proj("/"));
  expect(await isDraft(page, path)).toBe(false);
  await page.goto(proj("/unpublished"));
  await expect(page.getByText(`Never ${info.project.name}`)).toHaveCount(0);
});

test("private notes are written in the editor, and saving one publishes nothing", async ({
  page,
}, info) => {
  const text = "Who owns the ledger?";
  await openEditor(page, PATH);
  await openMenu(page, "More actions");
  await page.getByRole("menuitem", { name: /^Private notes/ }).click();
  const panel = page.getByRole("complementary", { name: "Private notes" });
  await panel.getByRole("button", { name: "Add a note" }).click();
  // A phone writes in the full editor at once; a desktop goes there from the small box.
  if (info.project.name === "desktop") {
    await panel.getByRole("button", { name: "Full editor" }).click();
  }
  const editor = page.locator(".note-editor");
  await expect(editor).toBeVisible();
  // It covers the entry's own way back, so there is only one.
  if (info.project.name === "phone") {
    await expect.poll(async () => (await editor.boundingBox())?.y).toBe(0);
  }
  await editor.locator(".cm-content").click();
  await page.keyboard.type(text);
  await page.keyboard.press("Control+Enter");
  const card = panel.locator(".note-card", { hasText: text });
  await expect(card).toBeVisible();
  // Still in the entry's editor, and the note is no change to the entry.
  await expect(page).toHaveURL(edit(PATH));
  expect(await isDraft(page)).toBe(false);
  await card.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("menuitem", { name: /^Delete/ }).click();
  await expect(card).toHaveCount(0);
});
