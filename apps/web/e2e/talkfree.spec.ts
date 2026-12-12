import { expect, test } from "./test.ts";
import { proj, setUpAi } from "./helpers.ts";

// Stage 70: a character keeps to canon unless the author lets it improvise, per conversation.
test("stage 70: stays in canon by default, and marks lines Invented once free to improvise", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "These change the person's AI settings: run at one size only.",
  );
  await setUpAi(page, { conversation: "sample/reader" });
  await page.goto(proj("/talk/02%20People/Shade.md"));
  await page.getByRole("button", { name: "Draft a profile from the entries" }).click();
  await page.getByRole("button", { name: "Approve and start talking" }).click();
  const mode = page.getByRole("switch");
  await expect(mode).not.toBeChecked();
  await expect(page.locator(".talk-mode")).toHaveText("Stay in canon");

  const bodies: { free?: boolean }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/characters/say/stream")) bodies.push(r.postDataJSON());
  });
  const say = page.getByLabel("Say something to Shade");
  await say.fill("Where do you sleep?");
  await say.press("Enter");
  const replies = page.locator(".talk-them:not(.is-waiting)");
  await expect(replies).toHaveCount(1);
  await expect(replies.first().locator(".talk-chip.is-improvised")).toHaveText(/Improvised/);
  await expect(page.locator(".talk-free-note")).toHaveCount(0);

  // Free to improvise only when asked: the note shows, and new invented lines are amber.
  await page.locator(".talk-mode").click();
  await expect(mode).toBeChecked();
  await expect(page.locator(".talk-free-note")).toBeVisible();
  await say.fill("Make up a memory.");
  await say.press("Enter");
  await expect(replies).toHaveCount(2);
  await expect(replies.nth(1).locator(".talk-chip.is-invented")).toHaveText(/Invented/);
  // The first answer keeps its canon mark.
  await expect(replies.first().locator(".talk-chip.is-improvised")).toHaveCount(1);
  expect(bodies.map((b) => b.free)).toEqual([false, true]);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS });

  // It is remembered for this conversation, and a new one starts in canon.
  await page.reload();
  await expect(page.getByRole("switch")).toBeChecked();
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await expect(page.getByRole("switch")).not.toBeChecked();

  await page.evaluate(async () => {
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  });
});
