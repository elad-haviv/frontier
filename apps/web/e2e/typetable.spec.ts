import { expect, type Page, test } from "./test.ts";
import { api, edit, entry, openLibrary, proj, rightPanel, tidyPeople } from "./helpers.ts";

/**
 * Stage 36: a type's entries as a table. Each run (phone, desktop) makes a type of its own with a
 * folder and three entries, as unsaved changes of the owner, and takes them away after.
 */

interface Setup {
  type: string;
  folder: string;
  drafts: string[];
}

const id = () => Math.random().toString(36).slice(2, 14).padEnd(12, "0");

async function libraryFile(page: Page, name: string) {
  const res = await page.request.get(api(`/library-files/${name}`));
  return (await res.json()) as { file: Record<string, unknown>; revision: number; blob: string };
}

/** The types and folders files, as far as these tests read them. */
type LibraryFile = Record<string, unknown> & {
  types: { name: string }[];
  folders: { path: string }[];
};

async function putLibraryFile(
  page: Page,
  name: string,
  change: (file: LibraryFile) => Record<string, unknown>,
) {
  const now = await libraryFile(page, name);
  const res = await page.request.put(api(`/library-files/${name}`), {
    data: { file: change(now.file as LibraryFile), revision: now.revision, baseBlob: now.blob },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** A type with a folder and three entries: two in the folder, one that says it is one. */
async function setUp(page: Page, tag: string): Promise<Setup> {
  const type = `beast-${tag}`;
  const folder = `07 Beasts ${tag}`;
  await putLibraryFile(page, "types", (f) => ({
    ...f,
    types: [
      ...f.types.filter(
        (t: { name: string }) => !t.name.startsWith("beast-") && t.name !== `empty-${tag}`,
      ),
      {
        name: type,
        props: [
          { key: "lair", kind: "text" },
          { key: "danger", kind: "number" },
          { key: "kin", kind: "link", to: type },
          { key: "diet", kind: "choice", options: ["meat", "grass"], value: "meat" },
        ],
        dates: ["born"],
      },
      { name: `empty-${tag}`, props: [], dates: [] },
    ],
  }));
  await putLibraryFile(page, "folders", (f) => ({
    ...f,
    folders: [
      ...f.folders.filter((l: { path: string }) => l.path !== folder),
      { path: folder, type },
    ],
  }));
  const drafts: string[] = [];
  const make = async (path: string, text: string) => {
    const draft = id();
    const res = await page.request.put(api("/drafts"), {
      data: { id: draft, kind: "create", path, text, revision: 1, baseBlob: "" },
    });
    expect(res.status(), await res.text()).toBe(200);
    drafts.push(draft);
  };
  await make(
    `${folder}/Wyrm.md`,
    '---\nlair: Cave\ndanger: 9\nkin: "[[Gnat]]"\n---\n# Wyrm\n\nOld and slow.\n',
  );
  await make(`${folder}/Gnat.md`, "---\ndanger: 1\ndiet: grass\n---\n# Gnat\n\nSmall.\n");
  await make(
    `03 Things/Stray ${tag}.md`,
    `---\ntype: ${type}\nkin: "[[Nobody Yet]]"\n---\n# Stray ${tag}\n\nWanders.\n`,
  );
  return { type, folder, drafts };
}

async function tearDown(page: Page, setup: Setup) {
  for (const d of setup.drafts) await page.request.delete(api(`/drafts/${d}`));
  // Changes made from the table to these entries are drafts too.
  const res = await page.request.get(api("/unpublished"));
  if (res.ok()) {
    const list = (await res.json()) as { drafts?: { id: string; path: string }[] };
    for (const d of list.drafts ?? []) {
      if (d.path.startsWith(setup.folder) || d.path.includes("Stray")) {
        await page.request.delete(api(`/drafts/${d.id}`));
      }
    }
  }
  await putLibraryFile(page, "folders", (f) => ({
    ...f,
    folders: f.folders.filter((l: { path: string }) => l.path !== setup.folder),
  }));
  await putLibraryFile(page, "types", (f) => ({
    ...f,
    types: f.types.filter(
      (t: { name: string }) => t.name !== setup.type && !t.name.startsWith("empty-"),
    ),
  }));
}

const names = (page: Page) => page.locator(".tt-grid tbody th.tt-name a");
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1 }).getByRole("button", { name: new RegExp(`^${name}`) });

let setup: Setup;
test.beforeEach(async ({ page }, info) => {
  setup = await setUp(page, info.project.name);
});
test.afterEach(async ({ page }) => {
  await tidyPeople(page);
  await tearDown(page, setup);
});

test("the four ways in: the entry's type, Settings, the switcher and the folder's menu", async ({
  page,
  isMobile,
}) => {
  const { type, folder } = setup;
  const stray = `03 Things/Stray ${type.slice(6)}.md`;

  // 1. An entry that says its type links to the table.
  await page.goto(entry(stray));
  await page.locator(".fields").getByRole("link", { name: type }).click();
  await expect(heading(page, type)).toBeVisible();
  await expect(page.getByText("entries that say they are one")).toBeVisible();

  // 2. Settings › Types and dates: a type's page offers its table.
  await page.goto(proj("/settings/types"));
  await page
    .locator(".types-page")
    .getByRole("button", { name: new RegExp(`^${type}`) })
    .click();
  await page
    .getByRole("group", { name: `The type ${type}` })
    .getByRole("link", { name: "See them as a table" })
    .click();
  await expect(heading(page, type)).toBeVisible();

  // 3. The quick switcher offers the type as a table, below the entries.
  await page.goto(entry(stray));
  await expect(page.locator(".entry h1").first()).toBeVisible();
  const search = page.getByRole("button", { name: /^Search/ }).first();
  await expect(async () => {
    await search.click();
    await expect(page.getByPlaceholder("Find an entry")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.getByPlaceholder("Find an entry").fill(type);
  const offer = page.getByRole("option", { name: new RegExp(`${type} table of`) });
  await expect(offer).toContainText("table of");
  await offer.click();
  await expect(heading(page, type)).toBeVisible();

  // 4. The folder that gives the type has "Show as a table" in its menu.
  await page.goto(entry(`${folder}/Wyrm.md`));
  await openLibrary(page);
  const row = page.getByRole("treeitem", { name: folder.split("/").pop()!, exact: true });
  await expect(row).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: `More for ${folder}`, exact: true }).click();
  else await row.locator(".tree-row").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show as a table" }).click();
  await expect(heading(page, type)).toBeVisible();
});

test("sorts, finds, shows only the gaps, and a change in a cell is kept as a draft", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The table itself is the desktop's; the phone has cards.");
  const { type } = setup;
  const stray = `Stray ${type.slice(6)}`;
  await page.goto(proj(`/type/${type}`));
  await expect(page.locator(".tt-count")).toHaveText(`3 ${type}s`);
  await expect(names(page)).toHaveText(["Gnat", stray, "Wyrm"]);

  // The type's value shows in grey; a link to an entry not written yet is dashed; the entry that
  // says it is one, outside the folder, says so.
  const strayRow = page.locator("tbody tr", { hasText: stray });
  await expect(strayRow.locator(".tt-given")).toHaveText("meat");
  await expect(strayRow.locator(".tt-chip.is-unwritten")).toHaveText("Nobody Yet");
  await expect(strayRow.locator(".tt-says")).toHaveText(`says ${type}`);
  await expect(page.locator("tbody tr", { hasText: "Wyrm" }).locator("a.tt-chip")).toHaveText(
    "Gnat",
  );

  // Sort: up, down; empty cells last both ways.
  const danger = page.getByRole("columnheader", { name: "danger" });
  await danger.getByRole("button").click();
  await expect(danger).toHaveAttribute("aria-sort", "ascending");
  await expect(names(page)).toHaveText(["Gnat", "Wyrm", stray]);
  await danger.getByRole("button").click();
  await expect(names(page)).toHaveText(["Wyrm", "Gnat", stray]);
  await danger.getByRole("button").click();
  await expect(names(page)).toHaveText(["Gnat", stray, "Wyrm"]);

  // Find, from the keyboard.
  await page.locator("body").click();
  await page.keyboard.press("/");
  await expect(page.getByLabel(`Find ${type}s`)).toBeFocused();
  await page.keyboard.type("cave");
  await expect(names(page)).toHaveText(["Wyrm"]);
  await page.getByLabel(`Find ${type}s`).fill("zzzz");
  await expect(page.getByText(`No ${type}s match.`)).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(names(page)).toHaveCount(3);

  // Show only: no lair yet.
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("button", { name: "Show only: no lair yet" }).click();
  await page.keyboard.press("Escape");
  await expect(names(page)).toHaveText(["Gnat", stray]);
  await expect(page.locator(".tt-count")).toHaveText(`2 of 3 ${type}s`);

  // A change in a cell: Enter keeps it, as an unsaved change of the entry.
  const gnat = page.locator("tbody tr", { has: page.locator("th a", { hasText: /^Gnat$/ }) });
  await gnat.locator("td").first().click();
  const field = page.getByRole("textbox", { name: "lair of Gnat" });
  await expect(field).toBeFocused();
  await field.fill("Marsh");
  await field.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Kept with your unsaved changes." }),
  ).toBeVisible();
  // Filled, it is no longer a gap.
  await expect(names(page)).toHaveText([stray]);
  await page.getByRole("button", { name: "Show only: no lair yet" }).click();
  await expect(gnat.locator("td").first()).toHaveText("Marsh");
  await expect(gnat.locator("th a")).toHaveClass(/is-draft/);

  // The keyboard: the arrows move, Enter changes, Escape leaves the change.
  await page.locator(".tt-grid [data-cell='0:0']").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".tt-grid [data-cell='0:1']")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "lair of Gnat" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".tt-grid [data-cell='0:1']")).toBeFocused();

  // The value is in the entry's Properties, from the save queue.
  await page.goto(edit(`${setup.folder}/Gnat.md`));
  const panel = await rightPanel(page, "Properties");
  await expect(panel.getByLabel("Value of lair")).toHaveValue("Marsh");
  await expect
    .poll(async () => {
      const res = await page.request.get(
        api(`/entries?path=${encodeURIComponent(`${setup.folder}/Gnat.md`)}`),
      );
      return ((await res.json()) as { text: string }).text;
    })
    .toContain("lair: Marsh");
});

test("on a phone, a card per entry and a sheet to change one", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The cards are the phone's.");
  const { type } = setup;
  await page.goto(proj(`/type/${type}`));
  const cards = page.getByRole("list", { name: "Entries" }).locator(".tt-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.filter({ hasText: "Wyrm" })).toContainText("lair Cave");

  // The chips: sort steps, and "No lair" shows the gaps.
  await page.getByRole("button", { name: /^Sort: name/ }).click();
  await expect(cards.first()).toContainText("Wyrm");
  await page.getByRole("button", { name: "Show only: no lair yet" }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Show only: no lair yet" }).click();

  // A tap opens the sheet: every property as a field.
  const gnat = cards.filter({ has: page.locator(".tt-card-name", { hasText: /^Gnat$/ }) });
  await gnat.click();
  const sheet = page.getByRole("dialog", { name: "Gnat" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("lair").fill("Reeds");
  await sheet.getByLabel("lair").press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Kept with your unsaved changes." }),
  ).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Open entry" })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(gnat).toContainText("lair Reeds");

  // "+" is the round button.
  await expect(page.locator(".tt-fab")).toBeVisible();
  await page.screenshot({ path: "test-results/typetable-phone.png" });
});

test("empty states: no entries, no properties, a type that is not there", async ({
  page,
}, info) => {
  const empty = `empty-${info.project.name}`;
  await page.goto(proj(`/type/${empty}`));
  await expect(page.getByRole("heading", { name: `No ${empty}s yet` })).toBeVisible();
  await expect(page.getByText(`${empty} has no properties yet`)).toBeVisible();
  await expect(page.getByRole("button", { name: `New ${empty}` }).first()).toBeVisible();

  await page.goto(proj("/type/persons-not-here"));
  await expect(
    page.getByRole("heading", { name: "There is no type “persons-not-here”" }),
  ).toBeVisible();
  await page.getByRole("link", { name: setup.type, exact: true }).click();
  await expect(heading(page, setup.type)).toBeVisible();
});

test("a reader sees the table and cannot change it", async ({ page, browser }) => {
  const made = await page.request.post(api("/invites"), { data: { role: "reader" } });
  const { code } = (await made.json()) as { code: string };
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const joined = await context.request.post(`/api/join/${code}`, {
    data: {
      name: "Rhea Reader",
      email: `reader.${Date.now()}@example.com`,
      password: "a long enough password",
    },
  });
  expect(joined.status(), await joined.text()).toBe(200);
  const r = await context.newPage();
  await r.addInitScript(() => localStorage.setItem("frontier.installNotice", "1"));
  // Ruun says she is a person, in the saved library.
  await r.goto(proj("/type/person"));
  await expect(r.getByRole("heading", { level: 1 })).toContainText("person");
  await expect(r.getByText("Ruun").first()).toBeVisible();
  await expect(r.getByRole("button", { name: "New person" })).toHaveCount(0);
  await expect(r.getByText("Change the type")).toHaveCount(0);
  if ((r.viewportSize()?.width ?? 0) >= 768) {
    const cell = r.locator("tbody tr", { hasText: "Ruun" }).locator("td").first();
    await cell.click();
    await expect(r.locator(".tt-editor")).toHaveCount(0);
  } else {
    await r.locator(".tt-card", { hasText: "Ruun" }).click();
    await expect(r.getByRole("dialog", { name: "Ruun" }).locator("input, select")).toHaveCount(0);
  }
  await context.close();
});
