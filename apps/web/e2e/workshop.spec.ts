import { expect, type Page, test } from "./test.ts";
import { api, noSidewaysScroll, proj, resetPerson } from "./helpers.ts";

// Workshop (stage 90): brainstorm boards kept beside the library. A chat's part is played by the
// same routes its tools call.
test.describe.configure({ mode: "serial" });

const MIRA = "02 People/Mira.md";
async function clear(page: Page): Promise<void> {
  const res = await page.request.get(api("/boards"));
  expect(res.ok(), await res.text()).toBe(true);
  const { boards } = (await res.json()) as { boards: { id: string }[] };
  for (const b of boards) await page.request.delete(api(`/boards/${b.id}`));
  await resetPerson(page, [MIRA, "The Toll.md"]);
}
test.beforeEach(async ({ page }) => clear(page));
test.afterEach(async ({ page }) => clear(page));

async function board(page: Page, cards: object[] = []): Promise<string> {
  const made = await page.request.post(api("/boards"), {
    data: { title: "The mist", question: "What waits there?", groups: ["Canyons", "In the air"] },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = ((await made.json()) as { board: { id: string } }).board;
  if (cards.length) await add(page, id, cards);
  return id;
}
async function add(page: Page, id: string, cards: object[]): Promise<void> {
  const res = await page.request.post(api(`/boards/${id}/cards`), { data: { cards } });
  expect(res.ok(), await res.text()).toBe(true);
}
const card = (page: Page, text: string) => page.locator(".ws-one .ws-card", { hasText: text });
const isPhone = (page: Page) => page.viewportSize()!.width < 768;

test("the first visit starts a board, by hand or in a chat", async ({ page }) => {
  await page.goto(proj("/workshop"));
  await expect(page.getByRole("heading", { name: "Think out loud. Keep it here." })).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Start in chat" }).click();
  const talk = page.getByRole("dialog", { name: "Start in chat" });
  await expect(talk.getByRole("link", { name: "Open in Claude" })).toHaveAttribute(
    "href",
    /^https:\/\/claude\.ai\/new\?q=I%20want%20to%20brainstorm/,
  );
  await talk.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "New board" }).click();
  const dialog = page.getByRole("dialog", { name: "New board" });
  await dialog.getByLabel("Name").fill("The lamps");
  await dialog.getByRole("button", { name: "Make the board" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The lamps" })).toBeVisible();
  await expect(page.getByText("Nothing on the board yet.")).toBeVisible();

  await page.getByRole("button", { name: "Card", exact: true }).click();
  const card1 = page.getByRole("dialog", { name: "New card" });
  await card1.getByLabel("One thought").fill("הן נדלקות לבד");
  await card1.getByRole("button", { name: "Add the card" }).click();
  await expect(card(page, "הן נדלקות לבד")).toContainText("You");

  await page.goto(proj("/workshop"));
  await expect(page.locator(".ws-board-card", { hasText: "The lamps" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("cards come in while the board is open, and are chosen and set aside", async ({ page }) => {
  const id = await board(page, [{ text: "A spider in the nets", group: "Canyons" }]);
  await page.goto(proj(`/workshop/${id}`));
  await expect(card(page, "A spider")).toBeVisible();
  await add(page, id, [{ text: "A bird that sings", group: "In the air", by: "app" }]);
  await expect(card(page, "A bird that sings")).toBeVisible();
  await noSidewaysScroll(page);

  await card(page, "A spider").click();
  const panel = page.locator(".ws-panel");
  await panel.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(card(page, "A spider")).toContainText("Chosen");
  await panel.getByRole("button", { name: "Close" }).click();

  await card(page, "A bird").click();
  await panel.getByRole("button", { name: "Set aside" }).click();
  await panel.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "More about this board" }).click();
  await page.getByRole("menuitem", { name: "Hide set aside" }).click();
  await expect(card(page, "A bird")).toHaveCount(0);

  // The panel moves a card to another group, where there is no dragging.
  await card(page, "A spider").click();
  await panel.getByLabel("Group").selectOption({ label: "In the air" });
  await expect(
    page.getByRole("region", { name: "In the air" }).locator(".ws-card", { hasText: "A spider" }),
  ).toBeVisible();
});

test("a card goes into an entry as an unpublished change", async ({ page }) => {
  const id = await board(page, [{ text: "The lamps know her name.", group: "Canyons" }]);
  await page.request.patch(api(`/boards/${id}`), { data: { entries: [MIRA] } });
  await page.goto(proj(`/workshop/${id}`));
  await card(page, "The lamps know").click();
  await page.getByRole("button", { name: "Put in the world…" }).click();
  const dialog = page.getByRole("dialog", { name: "Put in the world" });
  await dialog.getByLabel("Under").selectOption({ label: "A new heading…" });
  await dialog.getByRole("textbox", { name: "New heading" }).fill("The lamps");
  await dialog.getByRole("button", { name: "Add as an unpublished change" }).click();
  await expect(card(page, "The lamps know")).toContainText("Waiting to publish");
  await page.locator(".ws-panel").getByRole("link", { name: "Mira" }).click();
  await expect(page.getByRole("heading", { name: "The lamps" })).toBeVisible();
  await expect(page.getByText("The lamps know her name.")).toBeVisible();

  // Thrown away, the card is only chosen again.
  await resetPerson(page, [MIRA]);
  await page.goto(proj(`/workshop/${id}`));
  await expect(card(page, "The lamps know").locator(".ws-standing")).toHaveText("Chosen");
});

test("a card becomes a new entry", async ({ page }) => {
  const id = await board(page, [{ text: "It takes one soul for every flight." }]);
  await page.goto(proj(`/workshop/${id}`));
  await card(page, "It takes one soul").click();
  await page.getByRole("button", { name: "Put in the world…" }).click();
  await page.getByRole("button", { name: "A new entry instead" }).click();
  const name = page.getByRole("dialog", { name: "New entry" });
  await name.getByLabel("Name").fill("The Toll");
  await name.getByRole("button", { name: "Use this name" }).click();
  const dialog = page.getByRole("dialog", { name: "Put in the world" });
  await expect(dialog).toContainText("The Toll");
  await dialog.getByRole("button", { name: "Add as an unpublished change" }).click();
  await expect(card(page, "It takes one soul")).toContainText("Waiting to publish");
});

test("the log says where a chat stopped, and shows its cards", async ({ page }) => {
  const id = await board(page, [{ text: "A spider" }]);
  await page.request.post(api(`/boards/${id}/sessions`), {
    data: { summary: "The spider is not cruel.", stopped: "Why does it take the fallen?" },
  });
  await page.goto(proj(`/workshop/${id}`));
  await page.getByRole("button", { name: "Sessions" }).click();
  const log = page.locator(".ws-session");
  await expect(log).toContainText("Where you stopped: Why does it take the fallen?");
  await log.getByRole("button", { name: "Add a link to the chat" }).click();
  const ask = page.getByRole("dialog", { name: "A link to the chat" });
  await ask.getByLabel("Address").fill("https://claude.ai/chat/abc");
  await ask.getByRole("button", { name: "Save" }).click();
  await expect(log.getByRole("link", { name: "Open the chat" })).toBeVisible();
});

test("tasks come from a chat, are ticked off, and are gathered on the shelf", async ({ page }) => {
  const id = await board(page, [{ text: "A spider" }]);
  await page.goto(proj(`/workshop/${id}`));
  await expect(card(page, "A spider")).toBeVisible();
  const tasks = page.getByRole("region", { name: "Tasks" });
  await expect(tasks).toHaveCount(0);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(tasks).toContainText("Any chat you open later can go on from it.");

  const res = await page.request.post(api(`/boards/${id}/tasks`), {
    data: { tasks: [{ text: "למה הוא לוקח אותם", state: "now" }, { text: "Name the canyon" }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  await expect(tasks.getByRole("list", { name: "Working on now" })).toContainText("למה הוא");
  await tasks.getByLabel("Add a task").fill("Write the toll");
  await page.keyboard.press("Enter");
  await expect(tasks.getByRole("list", { name: "To do" }).locator("li")).toHaveCount(2);
  await noSidewaysScroll(page);

  await tasks.getByRole("button", { name: "Actions for Name the canyon" }).click();
  await page.getByRole("menuitem", { name: "Work on it now" }).click();
  await expect(tasks.getByRole("list", { name: "Talked about, still open" })).toContainText("למה");
  await tasks.getByRole("checkbox", { name: "Done: Name the canyon" }).click();
  await expect(tasks.getByText("Done (1)")).toBeVisible();

  await tasks.getByRole("button", { name: "Go one by one" }).click();
  const talk = page.getByRole("dialog", { name: "Continue in chat" });
  await expect(talk.getByLabel("Your first message")).toHaveValue(/my open tasks one by one/);
  await talk.getByRole("button", { name: "Cancel" }).click();

  await page.goto(proj("/workshop"));
  const open = page.getByRole("region", { name: "Open tasks" });
  await expect(open.locator("li")).toHaveCount(2);
  await noSidewaysScroll(page);
  await open.getByRole("checkbox", { name: "Done: Write the toll" }).click();
  await expect(open.locator("li")).toHaveCount(1);
  await open.getByRole("link", { name: /למה הוא/ }).click();
  await expect(tasks).toContainText("למה הוא לוקח אותם");
});

test("cards are filtered by kind and state, and listed by kind", async ({ page }) => {
  const id = await board(page, [
    { text: "Who lit it?", kind: "question", group: "Canyons" },
    { text: "A spider", group: "Canyons", state: "chosen" },
    { text: "A bird", group: "In the air" },
  ]);
  await page.goto(proj(`/workshop/${id}`));
  const sift = page.getByRole("group", { name: "Filter the cards" });
  await sift.getByRole("button", { name: /Question/ }).click();
  await expect(page.locator(".ws-one .ws-card")).toHaveCount(1);
  // The groups with none are out of the way.
  await expect(page.getByRole("region", { name: "In the air" })).toHaveCount(0);
  await expect(card(page, "Who lit it?")).toBeInViewport();
  await sift.getByRole("button", { name: /Idea/ }).click();
  await expect(page.locator(".ws-one .ws-card")).toHaveCount(3);
  await sift.getByLabel("State").selectOption({ label: "Chosen" });
  await expect(page.locator(".ws-one .ws-card")).toHaveText(/A spider/);
  await sift.getByRole("button", { name: "Show all" }).click();
  if (!isPhone(page)) await page.getByRole("button", { name: "List", exact: true }).click();
  await sift.getByLabel("Order").selectOption({ label: "By kind" });
  await expect(page.getByRole("region", { name: "Idea" }).locator(".ws-card")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Question" })).toContainText("Who lit it?");
  await noSidewaysScroll(page);
});

test("dragging moves cards and groups, and Shift selects for a chat", async ({ page }) => {
  test.skip(isPhone(page), "The canvas is for a wider screen.");
  const id = await board(page, [
    { text: "First", group: "Canyons" },
    { text: "Second", group: "In the air" },
  ]);
  await page.goto(proj(`/workshop/${id}`));
  const air = page.getByRole("region", { name: "In the air" });
  await card(page, "First").dragTo(card(page, "Second"));
  await expect(air.locator(".ws-card .ws-text")).toHaveText(["First", "Second"]);
  await expect(page.locator(".ws-panel")).toHaveCount(0);

  const canvas = page.locator(".ws-canvas");
  await card(page, "First").dragTo(canvas, { targetPosition: { x: 200, y: 330 } });
  await expect(page.locator(".ws-card.is-loose")).toHaveText(/First/);
  const before = (await air.boundingBox())!;
  await air
    .getByRole("heading")
    .dragTo(canvas, { targetPosition: { x: before.x + 60, y: 200 }, force: true });
  await expect.poll(async () => (await air.boundingBox())!.y).toBeGreaterThan(before.y + 60);

  // What was moved is where it was put after a reload.
  await page.reload();
  await expect(page.locator(".ws-card.is-loose")).toHaveText(/First/);

  await card(page, "First").click({ modifiers: ["Shift"] });
  await card(page, "Second").click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: "Talk about 2 cards" }).click();
  const talk = page.getByRole("dialog", { name: "Continue in chat" });
  await talk.getByRole("button", { name: /Argue against it/ }).click();
  await expect(talk.getByLabel("Your first message")).toHaveValue(
    /Open the board “The mist” in Frontier\. Argue against .* Stay with these cards: “Second”, “First”\./,
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await expect(page.locator(".ws-standing.is-chosen")).toHaveCount(2);
});
