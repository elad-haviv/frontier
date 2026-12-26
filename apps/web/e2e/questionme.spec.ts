import { expect, type Page, test } from "./test.ts";
import {
  api,
  entry,
  entryAction,
  noSidewaysScroll,
  proj,
  resetPerson,
  setUpAi,
} from "./helpers.ts";

// Question me (stage 80): the author is asked about their own entries, answers before any entry is
// shown, and says what is true. The AI settings are the signed-in person's own (one account here),
// so these take turns at one size; the phone is looked at inside its test. What the person marked
// stays with them between the tests, in the order they are written here.
test.describe.configure({ mode: "serial" });

const MIRA = "02 People/Mira.md";
const HARBOR = "01 Places/Harbor/Harbor.md";
const QUAY = "01 Places/Harbor/Old Quay.md";
const TOUCHED = [MIRA, HARBOR, QUAY];
const AS_BEFORE = { reveal: "each", reading: "each", climb: true };

async function asBefore(page: Page): Promise<void> {
  await resetPerson(page, TOUCHED);
  const res = await page.request.put("/api/settings/ai", { data: { questioning: AS_BEFORE } });
  expect(res.ok(), await res.text()).toBe(true);
}

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "These change the person's AI settings.");
  await asBefore(page);
});
test.afterAll(async ({ browser }, info) => {
  if (info.project.name !== "desktop") return;
  const page = await browser.newPage({
    storageState: "test-results/.auth.json",
    baseURL: `http://localhost:${process.env.E2E_PORT ?? 3987}`,
  });
  await asBefore(page);
  await page.close();
});

const place = (page: Page) => page.locator(".qm-title small");
const question = (page: Page) => page.locator("h2.qm-text");
const sure = (page: Page, how: string) =>
  page.getByRole("group", { name: "How sure?" }).getByRole("button", { name: how });
const tap = (page: Page, name: string) => page.locator(".qm-tap", { hasText: name });
const then = (page: Page) => page.locator(".qm-then");
const next = (page: Page) => page.getByRole("button", { name: "Next question" });
const stack = (page: Page, name: string) =>
  page.locator(".qm-notes section", { has: page.getByRole("heading", { level: 2, name }) });

async function type(page: Page, words: string, how: string): Promise<void> {
  await page.getByPlaceholder("A sentence or two, in your own words").fill(words);
  await sure(page, how).click();
}

/** Starts a session from the tab as it stands, with the length named. */
async function start(page: Page, length: string): Promise<void> {
  await page.getByRole("button", { name: length }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(question(page)).toBeVisible({ timeout: 20_000 });
}

test("with no model chosen it says how to turn it on", async ({ page }) => {
  await page.goto(proj("/ask"));
  await page.getByRole("link", { name: "Question me" }).click();
  await expect(page.getByRole("heading", { name: "Questioning needs an AI model" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
});

test("asks first, shows the entry's line after, and ends in notes to act on", async ({ page }) => {
  test.setTimeout(90_000);
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(entry(MIRA));
  await entryAction(page, "Question me on this");
  await expect(page.getByText("and the entries around it")).toContainText("Mira");
  await start(page, "8 questions");

  // From the page. Nothing of the entry shows before the answer is in.
  await expect(place(page)).toHaveText("1 of 7 · From the page");
  await expect(question(page)).toHaveText("What is Mira said to be?");
  await expect(page.locator(".qm-quote")).toHaveCount(0);
  const box = page.getByPlaceholder("A sentence or two, in your own words");
  await box.fill("She lives at the harbor. She also keeps a red boat.");
  await expect(sure(page, "Guessing")).toBeEnabled();
  await page.keyboard.press("Control+Enter");
  await expect(sure(page, "Guessing")).toBeFocused();
  await sure(page, "Certain").click();
  await expect(page.locator(".qm-quote.is-you")).toContainText("You said · certain");
  await expect(page.locator(".qm-quote").nth(1)).toContainText("“Lives at Harbor.");
  await expect(page.getByText("AI reading, may be wrong:")).toBeVisible();
  await expect(tap(page, "I had it")).toHaveClass(/is-suggested/);
  // Where the line came from is told only after the tap.
  await expect(page.locator(".qm-origin")).toHaveCount(0);
  // What the answer added is kept only if the author says so, and can be taken back.
  await expect(page.locator(".qm-keep")).toContainText("“She also keeps a red boat.”");
  await page.getByRole("button", { name: "Keep as a private note" }).click();
  await expect(page.getByText("Kept as a private note.")).toBeVisible();
  await page.locator(".qm-keep").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Keep as a private note" })).toBeVisible();
  await page.keyboard.press("1");
  await expect(then(page)).toContainText("I had it. Marked as yours.");
  await expect(page.locator(".qm-origin")).toHaveCount(1);
  await expect(next(page)).toBeFocused();
  await page.keyboard.press("Enter");

  // It held, so the next is a rung up. Not knowing is an answer too, and has no reading.
  await expect(place(page)).toHaveText("2 of 7 · Why");
  await page.getByRole("button", { name: "I don’t know" }).click();
  await expect(page.locator(".qm-quote.is-you")).toContainText("I don’t know.");
  await expect(page.locator(".qm-quote").nth(1)).toContainText("A town on the grey water.");
  await expect(page.getByText("AI reading, may be wrong:")).toHaveCount(0);
  await tap(page, "Not mine yet").click();
  await expect(then(page)).toContainText("Goes to Review");
  await next(page).click();

  // A guess that differs: the tap is still the author's.
  await expect(place(page)).toHaveText("3 of 7 · In a scene");
  await type(page, "Nobody goes there.", "Guessing");
  await expect(tap(page, "Forgot it")).toHaveClass(/is-suggested/);
  await tap(page, "Mine is right").click();
  await expect(then(page)).toContainText("Goes to Rewrite");
  await next(page).click();

  // Two entries: both lines side by side, no side taken, and the ruling in the author's words.
  await expect(place(page)).toHaveText("4 of 7 · Two entries");
  await type(page, "Both, each in its way.", "Fairly sure");
  await expect(page.locator(".qm-cmp").nth(1).locator(".qm-quote")).toHaveCount(2);
  await expect(page.locator(".qm-tap.is-suggested")).toHaveCount(0);
  await page.getByLabel("How is it? Say it in your words").fill("Mira is of the Harbor.");
  await tap(page, "Both hold").click();
  await expect(then(page)).toContainText("Your ruling: “Mira is of the Harbor.”");
  await next(page).click();

  // No entry says: left for later.
  await expect(place(page)).toHaveText("5 of 7 · Your call");
  await page.getByRole("button", { name: "I never decided this" }).click();
  await expect(page.getByText("No entry says.")).toBeVisible();
  await tap(page, "Decide later").click();
  await next(page).click();

  // A mystery is not answered: it is kept open, or not.
  await expect(place(page)).toHaveText("6 of 7 · Your call");
  await expect(page.getByText("Is that on purpose?")).toBeVisible();
  await page.getByRole("button", { name: "It’s open for me too, on purpose" }).click();
  await expect(then(page)).toContainText("Kept open on purpose.");
  await next(page).click();

  await expect(place(page)).toHaveText("7 of 7 · From the page");
  await type(page, "A quiet friend.", "Certain");
  await tap(page, "I had it").click();
  await page.getByRole("button", { name: "See the notes" }).click();

  // The notes: no score, where the footing gave, and what to do, each in the author's words.
  await expect(page.getByRole("heading", { level: 1, name: "Notes: Mira" })).toBeVisible();
  await expect(page.locator(".qm-lead")).toHaveText(
    "Firm up to “From the page”. The footing gave at “Why”.",
  );
  await expect(page.locator(".qm-count")).toContainText("7 answers · 2 yours · 1 not yours yet");
  await expect(stack(page, "Said today")).toContainText("Mira is of the Harbor.");
  await expect(stack(page, "Open on purpose")).toContainText("Who was at Mira before anyone else?");

  // Review: the line is opened where it stands, then kept.
  const review = stack(page, "Review");
  await review.getByRole("link", { name: "Open at the passage" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Harbor" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => CSS.highlights.has("qm-passage"))).toBe(true);
  await page.goBack();
  await review.getByRole("button", { name: "Keep it, it’s mine now" }).click();
  await expect(review).toContainText("Kept. It is marked as yours.");

  // Rewrite: the author's own words go into the entry, as their unsaved change.
  const rewrite = stack(page, "Rewrite");
  await rewrite.getByRole("button", { name: "Draft from my words" }).click();
  await expect(rewrite.getByLabel("How it should read, in your words")).toHaveValue(
    "Nobody goes there.",
  );
  await rewrite.getByRole("button", { name: "Put my words in the entry" }).click();
  await expect(rewrite).toContainText("Your words are in the entry as an unsaved change.");

  // Decide: a ruling now, which can be undone.
  const decide = stack(page, "Decide");
  await decide.getByRole("button", { name: "Decide now" }).click();
  await decide.getByLabel("Your ruling, in your words").fill("It costs them their sleep.");
  await decide.getByRole("button", { name: "Keep my ruling" }).click();
  await expect(stack(page, "Said today")).toContainText("It costs them their sleep.");
  await page.getByRole("button", { name: "Undo: It costs them their sleep." }).click();
  await expect(stack(page, "Said today")).not.toContainText("It costs them their sleep.");

  const un = await page.request.get(api("/unpublished"));
  const { drafts } = (await un.json()) as { drafts: { path: string }[] };
  expect(drafts.map((d) => d.path)).toEqual(expect.arrayContaining([MIRA, QUAY]));

  // The entry's page says, to the author alone, what they found of its lines and what it keeps open.
  await page.goto(entry(MIRA));
  const line = page.getByTestId("question-line");
  await expect(line).toContainText("1 yours");
  await expect(line).toContainText("Open on purpose: Who was at Mira before anyone else?");

  // The session is kept on the tab, with what was asked so far.
  await line.getByRole("link", { name: "Question me" }).click();
  await expect(page.locator(".check-history li", { hasText: "Mira" })).toContainText(
    "7 answered · Notes",
  );
  await expect(page.locator(".qm-kept")).toContainText("asked so far");
});

test("on a phone a ruling is asked back, and the answers sit under the thumb", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(proj(`/ask/question?entry=${encodeURIComponent(MIRA)}`));
  await start(page, "5 questions");
  // The ruling of the session before comes first, as the question it answered.
  await expect(place(page)).toContainText("A ruling of yours");
  await expect(question(page)).toContainText("Which holds in the end");
  await page.getByPlaceholder("A sentence or two, in your own words").fill("She is of the Harbor.");
  const foot = page.locator(".qm-foot");
  const box = (await foot.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(780);
  await noSidewaysScroll(page);
  await sure(page, "Fairly sure").click();
  await expect(page.locator(".qm-quote").nth(1)).toContainText("Mira is of the Harbor.");
  await noSidewaysScroll(page);
  await tap(page, "It stands").click();
  await expect(then(page)).toContainText("Your ruling stands.");
  await expect(next(page)).toBeInViewport();
  await page.getByRole("button", { name: "Enough for today" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Notes: Mira" })).toBeVisible();
  await expect(page.locator(".qm-count")).toContainText("1 answer");
  await noSidewaysScroll(page);
});

test("the three choices are switches in Settings", async ({ page }) => {
  await setUpAi(page, { conversation: "sample/writer" });
  await page.goto(proj("/settings/ai/question-me"));
  await page.getByLabel("After the last answer, all at once").check();
  await page.getByLabel("At the end, for the notes only").check();
  await page.getByLabel("Show how hard each question is").uncheck();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("After the last answer, all at once")).toBeChecked();

  await page.goto(proj(`/ask/question?entry=${encodeURIComponent(MIRA)}`));
  await start(page, "5 questions");
  // No rung is named, and no entry is shown until every answer is in.
  await expect(place(page)).toHaveText(/^1 of \d · A ruling of yours$/);
  const count = Number(/of (\d)/.exec(await place(page).innerText())![1]);
  for (let i = 1; i <= count; i++) {
    await expect(place(page)).toContainText(`${i} of ${count}`);
    await expect(page.locator(".qm-quote")).toHaveCount(0);
    if (i > 1) await expect(place(page)).toHaveText(`${i} of ${count}`);
    const open = page.locator(".qm-choices button").first();
    if (await open.isVisible()) await open.click();
    else await type(page, `Answer ${i}.`, "Fairly sure");
  }
  // Then each is shown in turn, to say what is true of it.
  await expect(place(page)).toContainText(`1 of ${count}`);
  await expect(page.locator(".qm-quote.is-you")).toContainText("Answer 1.");
  await expect(page.getByText("AI reading, may be wrong:")).toHaveCount(0);
  await tap(page, "It stands").click();
  await next(page).click();
  await expect(place(page)).toContainText(`2 of ${count}`);
  await expect(page.locator(".qm-quote.is-you")).toContainText("Answer 2.");
});
