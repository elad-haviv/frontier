import { expect, type Page, test } from "./test.ts";
import { api, edit, entry, proj } from "./helpers.ts";

// Stage 84, micro-interactions: what the app shows as things happen. Each project (phone, desktop)
// works in its own folder, last in the library, so other tests do not meet its entries.
const pathOf = (project: string, name: string) => `Zz Motion ${project}/${name} ${project}.md`;

async function draft(page: Page, path: string, text: string): Promise<string> {
  const id = `mo${Date.now().toString(36)}`.slice(0, 12).padEnd(12, "0");
  const res = await page.request.put(api("/drafts"), {
    data: {
      id,
      path,
      kind: "create",
      text,
      revision: 0,
      baseBlob: "",
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return id;
}

test("the browser's tab has the page's name, and a link to a heading marks where it landed", async ({
  page,
}, info) => {
  const path = pathOf(info.project.name, "Landing");
  const long = Array.from({ length: 30 }, (_, i) => `Line ${i} of the market.`).join("\n\n");
  await page.goto(proj("/"));
  await expect(page).toHaveTitle("Home · Frontier");
  const id = await draft(page, path, `# Landing\n\n${long}\n\n## The eel market\n\n${long}\n`);

  await page.goto(`${entry(path)}#The%20eel%20market`);
  const heading = page.locator(".prose h2", { hasText: "The eel market" });
  await expect(heading).toHaveClass(/is-landed/);
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page).toHaveTitle(`Landing ${info.project.name} · Frontier`);
  await expect(heading).not.toHaveClass(/is-landed/);
  // Never published: it must not wait among the changes other tests look at.
  expect((await page.request.delete(api(`/drafts/${id}`))).ok()).toBe(true);
});

test("what was just published dries to ink, and a stub that has grown says so once", async ({
  page,
}, info) => {
  const path = pathOf(info.project.name, "Ink");
  await page.goto(proj("/"));
  await draft(page, path, "# Ink\n\nA short start.\n");
  const publish = async () => {
    await page.getByRole("button", { name: /^Publish(, hold for more)?$/ }).click();
    await expect(page.locator(".entry h1").first()).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Published." })).toBeVisible();
  };
  await page.goto(edit(path));
  await page.locator(".cm-content").click();
  await publish();
  await expect(page.locator(".entry-grown")).toHaveCount(0);

  await page.goto(edit(path));
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(`\n${"The eels sing at night. ".repeat(20)}\n`);
  await publish();
  const wet = page.locator(".prose .is-wet-ink");
  await expect(wet).toHaveCount(1);
  await expect(wet).toContainText("The eels sing");
  await expect(page.locator(".entry-grown")).toContainText("No longer a stub.");
  await expect(page.locator(".entry-grown")).toContainText(/left in/);
  await expect(wet).toHaveCount(0);

  // Read again, it is an entry like any other.
  await page.reload();
  await expect(page.locator(".prose")).toContainText("The eels sing");
  await expect(page.locator(".entry-grown, .is-wet-ink")).toHaveCount(0);
});

test("a picture opens from its place on the page and goes back to it", async ({ page }) => {
  await page.goto(entry("03 Things/Gallery.md"));
  const picture = page.locator(".prose .figure img").first();
  await expect
    .poll(() => picture.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  /** Clicks, and says what moves in the frames after it. */
  const during = (selector: string) =>
    page.evaluate(async (s) => {
      document.querySelector<HTMLElement>(s)!.click();
      const seen = new Set<string>();
      for (let i = 0; i < 30; i++) {
        await new Promise(requestAnimationFrame);
        for (const a of document.getAnimations()) {
          const el = (a.effect as KeyframeEffect).target;
          if (el?.matches(".lightbox-ghost")) seen.add("back");
          else if (el?.matches(".lightbox-stage img")) seen.add("in");
        }
      }
      return [...seen];
    }, selector);
  await picture.scrollIntoViewIfNeeded();
  await page.mouse.click(1, 1);
  expect(await during(".prose .figure")).toEqual(["in"]);
  expect(await during(".lightbox-bar button")).toEqual(["back"]);
  await expect(page.locator(".lightbox, .lightbox-ghost")).toHaveCount(0);
});

test.describe("with less motion asked for", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("a picture opens and closes at once", async ({ page }) => {
    await page.goto(entry("03 Things/Gallery.md"));
    await page.locator(".prose .figure").first().click();
    await expect(page.locator(".lightbox")).toBeVisible();
    const left = await page.evaluate(() => {
      document.querySelector<HTMLElement>(".lightbox-bar button")!.click();
      return new Promise<number>((done) =>
        requestAnimationFrame(() => done(document.querySelectorAll(".lightbox-ghost").length)),
      );
    });
    expect(left).toBe(0);
    await expect(page.locator(".lightbox")).toHaveCount(0);
  });
});
