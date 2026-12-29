import { expect, test } from "./test.ts";
import { answerDialog, api, lastMessage, noSidewaysScroll, onMain, proj } from "./helpers.ts";
import type { Page } from "@playwright/test";

/** The list of unpublished changes (stage 88): only the changed words, and Approve on each change. */

const LONG = "03 Things/Long.md";
const ROPE = "03 Things/Rope.md";

/** Saves an entry's text with a line added at its end, as an unpublished change. */
async function addLine(page: Page, path: string, line: string) {
  const got = await page.request.get(api(`/entries?path=${encodeURIComponent(path)}`));
  const entry = (await got.json()) as {
    text: string;
    draft: { id: string; revision: number } | null;
  };
  const res = await page.request.put(api("/drafts"), {
    data: {
      id: entry.draft?.id ?? Math.random().toString(36).slice(2, 12).padEnd(12, "0"),
      path,
      kind: "edit",
      text: `${entry.text.trimEnd()}\n\n${line}\n`,
      revision: entry.draft?.revision ?? 0,
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

test("shows only the changed words, approves one change and leaves the other", async ({
  page,
}, info) => {
  const word = `amber${info.project.name}`;
  await addLine(page, LONG, `A line in ${word}.`);
  await addLine(page, ROPE, "Left waiting.");
  await page.goto(proj("/unpublished"));

  const row = page.locator(".changes > li", { hasText: "Long" });
  const rope = page.locator(".changes > li", { hasText: "Rope" });
  await row.locator("summary").click();
  await expect(row.locator(".changed-words ins")).toContainText(word);
  await expect(row.getByRole("link", { name: "Review" })).toBeVisible();
  await noSidewaysScroll(page);

  // The switch goes back to whole lines, and the device keeps the choice.
  await page.getByRole("radio", { name: "Whole lines" }).check();
  await expect(row.locator(".diff-add").last()).toContainText(word);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Whole lines" })).toBeChecked();
  await page.getByRole("radio", { name: "Whole lines" }).press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "Only the changes" })).toBeChecked();

  // What was unticked stays so after another change is approved.
  await rope.getByRole("checkbox").uncheck();
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".ui-toast")).toContainText("Long is published.");
  await expect(row).toHaveCount(0);
  await expect(rope.getByRole("checkbox")).not.toBeChecked();
  expect(onMain(LONG)).toContain(word);
  expect(onMain(ROPE)).not.toContain("Left waiting.");
  expect(lastMessage()).toBe("Edit Long");

  await rope.getByRole("button", { name: "Discard" }).click();
  await answerDialog(page, "Discard");
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
});

test("a change written on since it was shown is not published unseen", async ({ page }) => {
  await addLine(page, ROPE, "First.");
  await page.goto(proj("/unpublished"));
  const row = page.locator(".changes > li", { hasText: "Rope" });
  await expect(row).toBeVisible();
  await addLine(page, ROPE, "Second.");
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".ui-toast")).toContainText("Read it again before publishing");
  expect(onMain(ROPE)).not.toContain("Second.");
  await row.locator("summary").click();
  await expect(row.locator(".changed-words")).toContainText("Second.");
  await row.getByRole("button", { name: "Discard" }).click();
  await answerDialog(page, "Discard");
  await expect(row).toHaveCount(0);
});
