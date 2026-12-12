import { expect, test } from "./test.ts";
import { proj, setUpAi } from "./helpers.ts";

// Stage 68: what was said in a conversation with a character can be edited, asked again and deleted.
test("stage 68: edits a message, asks again keeping both answers, and deletes a reply with undo", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "These change the person's AI settings: run at one size only (hover needs a mouse).",
  );
  await setUpAi(page, { conversation: "sample/reader" });
  await page.goto(proj("/talk/02%20People/Shade.md"));
  await page.getByRole("button", { name: "Draft a profile from the entries" }).click();
  await page.getByRole("button", { name: "Approve and start talking" }).click();
  const say = page.getByLabel("Say something to Shade");
  await say.fill("Who are your friends?");
  await say.press("Enter");
  const replies = page.locator(".talk-them:not(.is-waiting)");
  await expect(replies).toHaveCount(1);

  // Nothing shows until the pointer is over a message.
  const mine = page.locator(".talk-me").first();
  const tools = mine.locator(".talk-hover-tools");
  await expect(tools).toHaveCSS("opacity", "0");
  await mine.locator(".talk-author").hover();
  await expect(tools).toHaveCSS("opacity", "1");
  await tools.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByLabel("Edit what you said");
  await expect(edit).toHaveValue("Who are your friends?");
  await expect(replies.first()).toHaveClass(/is-dimmed/);
  await edit.fill("Who are your oldest friends?");
  await edit.press("Enter");
  await expect(page.locator(".talk-author")).toHaveText(["Who are your oldest friends?"]);
  await expect(page.locator(".talk-me .talk-stamp")).toContainText("edited");
  await expect(replies).toHaveCount(1);

  // Try again keeps the answer before: 2 / 2, and the arrow goes back to it.
  await replies.first().locator(".talk-card").hover();
  await replies.first().getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".talk-versions")).toContainText("2 / 2");
  await page.getByRole("button", { name: "The answer before" }).click();
  await expect(page.locator(".talk-versions")).toContainText("1 / 2");

  // Delete shows the other answer in its place; Undo puts it back as it was.
  await replies.first().locator(".talk-card").hover();
  await replies.first().getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".talk-versions")).toHaveCount(0);
  await expect(replies).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".talk-versions")).toContainText("1 / 2");

  await page.evaluate(async () => {
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  });
});
