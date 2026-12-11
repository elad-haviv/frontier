import { expect, type Page, test } from "./test.ts";
import { api, proj } from "./helpers.ts";

// Each project (phone, desktop) makes its own family, so the two runs on one server do not meet.
const family = (project: string) => {
  const s = project === "phone" ? "Phone" : "Desk";
  return {
    a: `Arlen ${s}`,
    b: `Brisa ${s}`,
    c: `Cato ${s}`,
    // Its own folder, last in the library, so the folder tree's tests do not meet these entries.
    path: (name: string) => `Zz Trees ${s}/${name}.md`,
  };
};

// Stage 63: the old relations written in Arlen's entry are copied once into the new tree.
async function seed(page: Page, f: ReturnType<typeof family>) {
  const stamp = Date.now().toString(36);
  const make = async (n: number, name: string, text: string) => {
    const res = await page.request.put(api("/drafts"), {
      data: {
        id: `tr${n}${stamp}`.slice(0, 12).padEnd(12, "0"),
        path: f.path(name),
        kind: "create",
        text,
        revision: 0,
        baseBlob: "",
      },
    });
    expect(res.ok(), await res.text()).toBe(true);
  };
  await make(
    1,
    f.a,
    `---\nrelations:\n  - what: partner\n    who: "[[${f.b}]]"\n  - what: child\n    who: "[[${f.c}]]"\n    with: "[[${f.b}]]"\n---\n# ${f.a}\n`,
  );
  await make(2, f.b, `# ${f.b}\n`);
  await make(3, f.c, `# ${f.c}\n`);
}

test("a family tree: make it, read it, add to it, compare two", async ({ page }, info) => {
  const f = family(info.project.name);
  const phone = info.project.name === "phone";
  await page.goto(proj("/"));
  await seed(page, f);

  await page.goto(proj("/trees"));
  await (
    phone
      ? page.getByRole("button", { name: /New tree/ }).first()
      : page.getByRole("button", { name: /^New tree/ }).first()
  ).click();
  const dialog = page.getByRole("dialog", { name: "New tree" });
  await dialog.getByLabel("Name").fill(`House ${f.a}`);
  await dialog.getByRole("combobox").click();
  await page.getByPlaceholder("Find an entry").fill(f.a);
  await page.getByRole("option", { name: f.a, exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: /Start from the relations already written/ }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Make the tree" }).click();
  await expect(page).toHaveURL(/\/tree\/[a-z0-9]{8}$/);

  if (phone) {
    // The phone opens on One at a time, on the tree's start.
    await expect(page.getByRole("button", { name: "One at a time" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".tr-pc.is-me")).toContainText(f.a);
    await page.locator(".tr-pc", { hasText: f.c }).click();
    await expect(page.locator(".tr-pc.is-me")).toContainText(f.c);
    await expect(page.locator(".tr-one-row").first()).toContainText(f.b);
    await page.getByRole("button", { name: "Tree", exact: true }).click();
    await expect(page.locator(`.tr-card[data-key="${f.path(f.c)}"]`)).toBeVisible();
    return;
  }

  const card = (name: string) => page.locator(`.tr-card[data-key="${f.path(name)}"]`);
  await expect(card(f.a)).toBeVisible();
  await expect(card(f.b)).toContainText("MARRIED IN");
  await card(f.c).click();
  const panel = page.getByRole("complementary", { name: "Selected" });
  await expect(panel.getByRole("heading", { name: f.c })).toBeVisible();
  await expect(panel.getByRole("button", { name: f.a, exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: f.b, exact: true })).toBeVisible();

  // Add a child by name only: kept in the tree, drawn as a dashed card; no entry changes.
  await page.locator("svg.tr-svg").focus();
  await page.keyboard.press("a");
  const picker = page.getByRole("dialog", { name: `Add a child of ${f.c}` });
  await picker.getByRole("combobox").fill("Dovey");
  await picker.getByRole("option", { name: /Just the name/ }).click();
  await expect(page.getByText(/No entry was changed\./)).toBeVisible();
  await expect(page.locator('.tr-card[data-key="?Dovey"]')).toBeVisible();
  const text = await page.request.get(api(`/entries?path=${encodeURIComponent(f.path(f.c))}`));
  expect(((await text.json()) as { text: string }).text).not.toContain("relations:");

  // How are they related: C, then pick the second.
  await page.keyboard.press("f");
  await card(f.c).click();
  await page.keyboard.press("c");
  await card(f.a).click();
  await expect(page.getByRole("status").filter({ hasText: "is" })).toContainText(
    `${f.a} is ${f.c}'s parent.`,
  );

  // The entry's In trees tab lists the tree and its ties there.
  await page.goto(`/e/${encodeURIComponent(f.path(f.a)).replace(/%2F/g, "/")}`);
  await page.getByRole("button", { name: "In trees", exact: true }).first().click();
  await expect(page.locator(".tr-in-tree")).toContainText(`House ${f.a}`);
  await expect(page.locator(".tr-in-tree .tr-written")).toContainText(f.b);
});
