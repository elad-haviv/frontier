import { expect, type Page, test } from "./test.ts";
import { entry, entryAction, noSidewaysScroll, proj, resetPerson, setUpAi } from "./helpers.ts";

// Checking a text against the lore (stage 77). The AI settings are the signed-in person's own (one
// account here), so these take turns at one size; the phone is looked at inside its test.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "These change the person's AI settings.");
  await resetPerson(page, [NOTE]);
});
test.afterAll(async ({ browser }, info) => {
  if (info.project.name !== "desktop") return;
  const page = await browser.newPage({
    storageState: "test-results/.auth.json",
    baseURL: `http://localhost:${process.env.E2E_PORT ?? 3987}`,
  });
  await resetPerson(page, [NOTE]);
  await page.close();
});

const NOTE = "02 People/Mira.md";
const TEXT = [
  "# The Lamp",
  "Mira walks by the harbour. The bells never ring there.",
  "Old Teshet waits by the door. The tide never turns.",
].join("\n\n");

const mark = (page: Page, words: string) => page.locator(".check-mark", { hasText: words });

async function checkText(page: Page): Promise<void> {
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(proj("/ask"));
  await page.getByRole("link", { name: "Check a text" }).click();
  await page.getByLabel("Your text").fill(TEXT);
  await expect(page.getByText("1 passage to check")).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("heading", { level: 1, name: "The Lamp" })).toBeVisible();
}

test("with no model chosen it says how to turn it on", async ({ page }) => {
  await page.goto(proj("/ask/check"));
  await expect(page.getByText("Checking needs an AI model")).toBeVisible();
  await page.getByLabel("Your text").fill(TEXT);
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeDisabled();
});

test("marks what contradicts, puts wording in and takes it back", async ({ page }) => {
  await checkText(page);
  await expect(page.getByText("2 to look at")).toBeVisible();
  const list = page.getByRole("complementary", { name: "Findings" });
  await expect(list.locator(".check-card")).toHaveCount(2);
  const bells = list.locator(".check-card", { hasText: "bells never ring" });
  await expect(bells).toContainText("Contradicts the lore");

  await bells.getByRole("button", { name: "Use this" }).click();
  await expect(mark(page, "The bells always ring there.")).toHaveClass(/is-fixed/);
  await expect(page.getByText("1 to look at")).toBeVisible();
  await list
    .locator(".check-card", { hasText: "tide never turns" })
    .getByRole("button", { name: "It’s intended" })
    .click();
  await expect(page.getByText("All looked at")).toBeVisible();
  await bells.getByRole("button", { name: "Undo" }).click();
  await expect(mark(page, "The bells never ring there.")).toBeVisible();

  // The keyboard opens a mark, and the list follows it to its tab.
  await mark(page, "Old Teshet").focus();
  await page.keyboard.press("Enter");
  await expect(list.getByRole("button", { name: "New 1" })).toHaveAttribute("aria-pressed", "true");
  await list.getByRole("button", { name: "Draft an entry" }).click();
  await expect(page.getByLabel("A question or an idea")).toHaveValue(
    "Teshet: Old Teshet waits by the door.",
  );

  // It is kept, with what was decided, until it is deleted.
  await page.getByRole("link", { name: "Check a text" }).click();
  const past = page.locator(".check-history li", { hasText: "The Lamp" });
  await expect(past).toContainText("1 to look at");
  await past.getByRole("button", { name: "Delete the check of The Lamp" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(past).toHaveCount(0);
});

test("on a phone a finding comes up from the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await checkText(page);
  await page.getByRole("button", { name: "Next" }).click();
  const sheet = page.getByRole("complementary", { name: "Finding" });
  await expect(sheet).toContainText("The bells never ring there.");
  await expect(mark(page, "The bells never ring there.")).toBeInViewport();
  await noSidewaysScroll(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(mark(page, "The bells never ring there.")).toBeFocused();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(sheet).toContainText("The tide never turns.");
});

test("an entry is checked from its menu", async ({ page }) => {
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(entry(NOTE));
  await entryAction(page, "Check against the lore");
  await expect(page.getByText("Checking the entry Mira against the others")).toBeVisible();
  await expect(page.getByLabel("The entry's text")).not.toHaveValue("");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mira" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
});
