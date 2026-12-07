import { expect, type Locator, type Page, test } from "./test.ts";
import {
  discardDraft,
  edit,
  entry,
  goTo,
  newEntry,
  openEditor,
  rightPanel,
  saved,
  proj,
  keyOf,
  api,
} from "./helpers.ts";

// Canvas pixels are not read: the tests act through ?focus=, which centres a node, so once the
// layout has ended (aria-busy false) the node is in the middle of the canvas.

const HARBOR = "01 Places/Harbor/Harbor.md";
const MIRA = "02 People/Mira.md";
const graphOn = (path: string) => proj(`/graph?focus=${encodeURIComponent(path)}`);
const canvas = (page: Page) => page.locator("canvas.graph-canvas");
const card = (page: Page) => page.getByRole("region", { name: "Selected entry" });

async function settled(page: Page): Promise<void> {
  await expect(canvas(page)).toHaveAttribute("aria-busy", "false");
}

async function middle(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.locator(".graph-stage").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("CUJ 1: the whole library, hover, select and open", async ({ page, isMobile }) => {
  test.skip(isMobile, "Hover and the keyboard are for a desktop.");
  await page.goto(proj("/"));
  await goTo(page, "Graph");
  await expect(page).toHaveURL(/\/graph$/);
  await settled(page);
  await expect(canvas(page)).toHaveAttribute("aria-label", /^Graph of \d+ entries and \d+ links/);

  await page.goto(graphOn(HARBOR));
  await settled(page);
  await expect(card(page)).toContainText("Harbor");
  await expect(card(page)).toContainText("01 Places/Harbor");

  // Hovering the node shows its opening in the preview card.
  const mid = await middle(page);
  await page.mouse.move(mid.x - 20, mid.y - 20);
  await page.mouse.move(mid.x, mid.y, { steps: 4 });
  await page.mouse.move(mid.x + 1, mid.y);
  await expect(page.locator(".hover-preview")).toContainText("A town on the grey water");

  // Esc clears the selection; a click on the middle selects again.
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/graph$/);
  await page.mouse.click(mid.x, mid.y);
  await expect(card(page)).toContainText("Harbor");

  // Enter opens it; Back comes to the graph with it still selected.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(entry(HARBOR));
  await page.goBack();
  await settled(page);
  await expect(card(page)).toContainText("Harbor");
});

test("CUJ 2: find an entry with the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "The keyboard's way is for a desktop.");
  await page.goto(proj("/graph"));
  await settled(page);
  await page.keyboard.press("/");
  await expect(page.getByPlaceholder("Find an entry")).toBeFocused();
  await page.keyboard.type("quay");
  await expect(page.getByRole("option", { name: "Old Quay" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(card(page)).toContainText("Old Quay");
  await expect(page.getByRole("status").filter({ hasText: "Old Quay" })).toHaveText(
    /^Old Quay, 01 Places\/Harbor, \d+ links? out, \d+ in$/,
  );
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(entry("01 Places/Harbor/Old Quay.md"));

  // The Entries tab: down one, Enter selects it, Enter again opens it.
  await page.goto(proj("/graph"));
  await settled(page);
  const panel = await rightPanel(page, "Entries");
  const list = panel.getByRole("listbox", { name: "Entries on the graph" });
  await list.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const second = list.getByRole("option").nth(1);
  await expect(second).toHaveAttribute("aria-selected", "true");
  const name = (await second.locator(".graph-entry-name").innerText()).trim();
  await expect(card(page)).toContainText(name);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/e/.*${encodeURIComponent(name)}\\.md$`));
});

test("CUJ 3: narrow it down by folder", async ({ page }) => {
  await page.goto(proj("/graph"));
  await settled(page);
  let panel = await rightPanel(page, "Filters");
  await panel.getByRole("checkbox", { name: "03 Things" }).uncheck();
  await panel.getByRole("checkbox", { name: "99 Appendices" }).check();
  panel = await rightPanel(page, "Entries");
  await expect(panel.getByRole("option", { name: /^Session/ })).toBeVisible();
  await expect(panel.getByRole("option", { name: /^Lantern/ })).toHaveCount(0);
  await expect(panel.getByRole("option", { name: /^Harbor/ }).first()).toBeVisible();
});

test("CUJ 5: on a phone, tap to select and tap again to open, pinch to zoom", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Touch is for a phone.");
  await page.goto(proj("/"));
  await goTo(page, "Graph");
  await expect(page).toHaveURL(/\/graph$/);

  // A tap on the selected node opens it.
  await page.goto(graphOn(HARBOR));
  await settled(page);
  let mid = await middle(page);
  await page.touchscreen.tap(mid.x, mid.y);
  await expect(page).toHaveURL(entry(HARBOR));

  // Back: zoomed right out, a tap on empty space clears; zoomed in again, a tap selects.
  await page.goBack();
  await settled(page);
  await expect(card(page)).toContainText("Harbor");
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 6; i++) await zoomOut.click();
  const box = (await page.locator(".graph-stage").boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 4, box.y + box.height / 2);
  await expect(card(page)).toHaveCount(0);
  for (let i = 0; i < 6; i++) await zoomIn.click();
  mid = await middle(page);
  await page.touchscreen.tap(mid.x, mid.y);
  await expect(card(page)).toContainText("Harbor");

  // Two fingers moving apart zoom in.
  const viewKey = await keyOf(page, "frontier.graph.view");
  const zoom = () =>
    page.evaluate((key) => {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { k: number }).k : 0;
    }, viewKey);
  await expect.poll(zoom).toBeGreaterThan(0);
  const before = await zoom();
  const cdp = await page.context().newCDPSession(page);
  const fingers = (type: string, spread: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd"
          ? []
          : [
              { x: mid.x - spread, y: mid.y - 40, id: 1 },
              { x: mid.x + spread, y: mid.y - 40, id: 2 },
            ],
    });
  await fingers("touchStart", 20);
  for (const spread of [30, 45, 60, 80]) await fingers("touchMove", spread);
  await fingers("touchEnd", 80);
  await expect.poll(zoom).toBeGreaterThan(before * 2);
});

// An entry's Graph tab (14b). Lists are checked for what they hold, since other test files
// publish entries into the same library.

/** A neighbour in the list under the tab's drawing, by its exact name. */
const neighbour = (panel: Locator, name: string | RegExp) =>
  panel
    .getByRole("list", { name: "Neighbours" })
    .getByRole("link")
    .filter({
      has: panel.page().locator(".local-graph-name", {
        hasText: typeof name === "string" ? new RegExp(`^${name}$`) : name,
      }),
    });

// Another test renames Lantern to Storm Lantern and publishes it.
const LANTERN = /^(Storm )?Lantern$/;

async function graphTab(page: Page): Promise<Locator> {
  const panel = await rightPanel(page, "Graph");
  await expect(panel.locator("canvas.graph-canvas")).toHaveAttribute("aria-busy", "false");
  return panel;
}

test("CUJ 4: an entry's neighbours, at depth 1 and 2", async ({ page }) => {
  await page.goto(entry(MIRA));
  let panel = await graphTab(page);
  await expect(panel.locator("canvas.graph-canvas")).toHaveAttribute(
    "aria-label",
    /^Graph of Mira and \d+ neighbours/,
  );
  for (const name of ["Harbor", "Old Quay", "Shade", "Ledger"]) {
    await expect(neighbour(panel, name)).toBeVisible();
  }
  await expect(neighbour(panel, LANTERN)).toHaveCount(0);
  // README links to Mira, but notes about the library are left out.
  await expect(neighbour(panel, "README")).toHaveCount(0);

  await panel.getByRole("button", { name: "Depth 2" }).click();
  await expect(panel.getByRole("button", { name: "Depth 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const name of ["The Marsh", LANTERN, "Broken", "Rope"]) {
    await expect(neighbour(panel, name)).toBeVisible();
  }
  // Session, in the appendices, links to Harbor and Old Quay, but the appendices are left out.
  await expect(neighbour(panel, "Session")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("frontier.graph.depth"))).toBe("2");

  // Choosing a neighbour opens it, with the Graph tab still open and it in the middle.
  await neighbour(panel, "Old Quay").click();
  await expect(page).toHaveURL(entry("01 Places/Harbor/Old Quay.md"));
  panel = page.getByRole("tabpanel");
  await expect(page.getByRole("tab", { name: /^Graph/ })).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator("canvas.graph-canvas")).toHaveAttribute(
    "aria-label",
    /^Graph of Old Quay and/,
  );

  // "Open in full graph" selects the entry on the graph screen.
  await page.goto(entry(MIRA));
  panel = await graphTab(page);
  await panel.getByRole("link", { name: "Open in full graph" }).click();
  await expect(page).toHaveURL(/\/graph\?focus=/);
  expect(new URL(page.url()).searchParams.get("focus")).toBe(MIRA);
  await settled(page);
  await expect(card(page)).toContainText("Mira");
});

test("CUJ 6: a link just written, and a new entry, among the neighbours", async ({
  page,
}, info) => {
  // The tab opens before the queue has sent the change; the link shows once it is sent.
  await page.goto(entry(MIRA));
  // On a phone, Edit sits in the top line; on a desktop, in the bar at the top of the page.
  await page
    .locator(".sticky-line .edit-link, .phone-bar .edit-link")
    .locator("visible=true")
    .click();
  await expect(page).toHaveURL(edit(MIRA));
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nKeeps a coil of [[Rope]].");
  await page.goBack();
  await expect(page).toHaveURL(entry(MIRA));
  let panel = await graphTab(page);
  await expect(neighbour(panel, "Rope")).toBeVisible();
  await expect(neighbour(panel, "Rope")).not.toContainText("unpublished");

  // A new entry linking to Mira is among her neighbours, marked unpublished.
  const gull = `Gull ${info.project.name}`;
  await newEntry(page, "02 People", gull);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Sails past [[Mira]].\n");
  await saved(page);
  await page.goto(entry(MIRA));
  panel = await graphTab(page);
  await expect(neighbour(panel, gull)).toContainText("unpublished");

  await openEditor(page, `02 People/${gull}.md`);
  await discardDraft(page);
  await openEditor(page, MIRA);
  await discardDraft(page);
});

// Stage 37: colour and filter the graph by type or property. The test gives the folders their
// types and the person type a choice, and puts both files back after, since every other test file
// shares the library.

const PERSON = {
  name: "person",
  props: [
    { key: "allegiance", kind: "choice", options: ["Crown", "Tide Pact"], value: "Crown" },
    { key: "chattable", kind: "checkbox", value: true },
  ],
  dates: [],
};
const FOLDER_TYPES: Record<string, string> = {
  "01 Places": "place",
  "02 People": "person",
  "03 Things": "item",
};

type Line = { name?: string; path?: string; [key: string]: unknown };
type LibFile = { types?: Line[]; folders?: Line[]; [key: string]: unknown };

async function readFile(page: Page, name: string): Promise<LibFile> {
  return (await (await page.request.get(api(`/library-files/${name}`))).json()).file as LibFile;
}

async function putFile(page: Page, name: string, file: unknown): Promise<void> {
  const now = await (await page.request.get(api(`/library-files/${name}`))).json();
  const res = await page.request.put(api(`/library-files/${name}`), {
    data: { file, revision: now.revision, baseBlob: now.blob },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Runs a test with the folders typed and the types coloured as given, then puts them back. */
async function withTypes(
  page: Page,
  run: () => Promise<void>,
  colours: Record<string, string> = {},
): Promise<void> {
  const types = await readFile(page, "types");
  const folders = await readFile(page, "folders");
  const lines = [PERSON, ...["place", "item"].map((name) => ({ name, props: [], dates: [] }))].map(
    (t) => (colours[t.name] ? { ...t, color: colours[t.name] } : t),
  );
  await putFile(page, "types", { ...types, types: lines });
  const typed = Object.keys(FOLDER_TYPES);
  const own = folders.folders ?? [];
  await putFile(page, "folders", {
    ...folders,
    folders: [
      ...own.map((l) => (typed.includes(l.path!) ? { ...l, type: FOLDER_TYPES[l.path!] } : l)),
      ...typed
        .filter((p) => !own.some((l) => l.path === p))
        .map((path) => ({ path, type: FOLDER_TYPES[path] })),
    ],
  });
  try {
    await run();
  } finally {
    await putFile(page, "types", types);
    await putFile(page, "folders", folders);
  }
}

/** A legend row's tick in the Filters tab: "person, 4 entries". */
const tick = (panel: Locator, name: string) =>
  panel
    .locator(".graph-legend-rows")
    .getByRole("checkbox", { name: new RegExp(`^${name}, \\d+ entr`) });

/** The whole row of a legend tick, with its count, "Only" and colour. */
const legendRow = (panel: Locator, name: string) =>
  panel.locator(".graph-legend-row").filter({
    has: panel.page().getByRole("checkbox", { name: new RegExp(`^${name}, \\d+ entr`) }),
  });

test("CUJ 7: colour by type, hide a type and its links, Only, Show all (stage 37)", async ({
  page,
  isMobile,
}) => {
  await withTypes(page, async () => {
    await page.goto(graphOn(MIRA));
    await settled(page);
    let panel = await rightPanel(page, "Filters");
    await panel.getByLabel("Colour by").selectOption("type");
    await expect(tick(panel, "person")).toBeChecked();
    await expect(legendRow(panel, "place")).toContainText("auto");
    await expect(tick(panel, "No type")).toBeChecked();

    // Hiding places takes Harbor and Old Quay away, with Mira's links to them.
    await tick(panel, "place").uncheck();
    await expect(panel.getByRole("group", { name: "Hidden" })).toContainText("place");
    await expect(page.locator(".has-dot").locator("visible=true")).toHaveCount(1);
    await expect(page.getByRole("status").filter({ hasText: /^Mira,/ })).toHaveText(
      /^Mira, 02 People, 0 links out, \d+ in$/,
    );
    await expect(card(page)).toContainText("person · 02 People");
    panel = await rightPanel(page, "Entries");
    await expect(panel.getByRole("option", { name: /^Harbor/ })).toHaveCount(0);
    await expect(panel.getByRole("option", { name: /^Mira/ })).toContainText("person · 02 People");

    if (isMobile) {
      // On a phone, the chip under the find field says so, and opens the sheet at Filters.
      await page.getByRole("button", { name: "Hide the panel" }).click();
      const chip = page.locator(".graph-chip");
      await expect(chip).toContainText("By type · 1 hidden");
      await chip.click();
      await expect(page.getByRole("tab", { name: /^Filters/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    }

    // The choice is remembered on the device.
    await page.reload();
    await settled(page);
    panel = await rightPanel(page, "Filters");
    await expect(panel.getByLabel("Colour by")).toHaveValue("type");
    await expect(tick(panel, "place")).not.toBeChecked();

    // "Only" shows one type; on a desktop it appears on hover, on a phone it is always there.
    const person = legendRow(panel, "person");
    if (isMobile) await expect(person.getByRole("button", { name: "Only person" })).toBeVisible();
    else await person.hover();
    await person.getByRole("button", { name: "Only person" }).click();
    await expect(tick(panel, "item")).not.toBeChecked();
    panel = await rightPanel(page, "Entries");
    await expect(panel.getByRole("option", { name: /^Shade/ })).toBeVisible();
    await expect(panel.getByRole("option", { name: /^Lantern/ })).toHaveCount(0);

    // Show all brings everything back.
    panel = await rightPanel(page, "Filters");
    await panel.getByRole("button", { name: "Show all", exact: true }).click();
    await expect(panel.getByRole("group", { name: "Hidden" })).toHaveCount(0);
    await expect(tick(panel, "place")).toBeChecked();
    await expect(page.locator(".has-dot")).toHaveCount(0);

    // With every type hidden there is nothing to show, and Show all there too.
    const ticks = panel.locator(".graph-legend-rows input[type=checkbox]");
    for (let i = 0; i < (await ticks.count()); i++) await ticks.nth(i).uncheck();
    await expect(page.locator(".graph-empty")).toContainText("The filters hide every entry.");
    if (isMobile) await page.getByRole("button", { name: "Hide the panel" }).click();
    await page.locator(".graph-empty").getByRole("button", { name: "Show all" }).click();
    await settled(page);

    // Coloured by a property: the type's value holds for every person.
    panel = await rightPanel(page, "Filters");
    await panel.getByLabel("Colour by").selectOption({ label: "allegiance (person)" });
    await expect(panel).toContainText(
      "Only person entries have allegiance. The rest are “No allegiance”.",
    );
    await expect(tick(panel, "Crown")).toBeChecked();
    await expect(card(page)).toContainText("allegiance: Crown");
  });
});

test("CUJ 8: the legend on the canvas, the c key, and a type's colour (stage 37)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The canvas's legend and the keys are for a desktop.");
  const gold = "rgb(122, 90, 0)";
  const teal = "rgb(29, 107, 99)";
  await withTypes(
    page,
    async () => {
      await page.goto(proj("/graph"));
      await settled(page);
      let panel = await rightPanel(page, "Filters");
      await panel.getByLabel("Colour by").selectOption("type");

      // The legend on the canvas names the colours; a click hides a type, and shows it again.
      const legend = page.getByRole("group", { name: "Legend" });
      const swatch = (name: string) =>
        legend.getByRole("button", { name }).locator(".graph-swatch");
      await expect(swatch("place")).toHaveCSS("background-color", gold);
      await legend.getByRole("button", { name: "item" }).click();
      await expect(legend.getByRole("button", { name: "item" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(tick(panel, "item")).not.toBeChecked();
      await legend.getByRole("button", { name: "item" }).click();
      await expect(tick(panel, "item")).toBeChecked();

      // c colours by the next choice, and says so.
      await page.locator(".graph-stage").focus();
      await page.keyboard.press("c");
      await expect(panel.getByLabel("Colour by")).toHaveValue("prop:allegiance");
      await expect(page.getByRole("status").filter({ hasText: "Coloured by" })).toHaveText(
        "Coloured by allegiance",
      );
      await panel.getByLabel("Colour by").selectOption("type");

      // An owner's shortcut: the dot opens the colours, kept in the types file.
      await panel.getByRole("button", { name: "Colour of person" }).click();
      await page
        .getByRole("group", { name: "Colour of person" })
        .getByRole("button", { name: "teal" })
        .click();
      await expect
        .poll(async () => {
          const f = await readFile(page, "types");
          return f.types?.find((t) => t.name === "person")?.["color"];
        })
        .toBe("teal");
      await expect(swatch("person")).toHaveCSS("background-color", teal);

      // Settings › Types and dates shows it, and a colour chosen there reaches the graph.
      await page.goto(proj("/settings/types"));
      await page
        .locator(".types-page")
        .getByRole("button", { name: /^person/ })
        .click();
      const detail = page.getByRole("group", { name: "The type person" });
      const colours = detail.getByRole("group", { name: "Colour of person" });
      await expect(colours.getByRole("button", { name: "teal" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await colours.getByRole("button", { name: "Automatic" }).click();
      await expect(detail).toContainText("Automatic:");
      await expect(page.locator(".types-page").getByRole("status")).toContainText("Kept");
      await page.goto(proj("/graph"));
      await settled(page);
      panel = await rightPanel(page, "Filters");
      await expect(legendRow(panel, "person")).toContainText("auto");
    },
    { place: "gold" },
  );
});

test("CUJ 9: an entry's Graph tab follows the colours, not the hiding (stage 37)", async ({
  page,
}) => {
  await withTypes(page, async () => {
    await page.goto(proj("/graph"));
    await settled(page);
    const filters = await rightPanel(page, "Filters");
    await filters.getByLabel("Colour by").selectOption("type");
    await tick(filters, "place").uncheck();

    await page.goto(entry(MIRA));
    const panel = await graphTab(page);
    const colours = panel.getByRole("list", { name: "Colours" });
    for (const name of ["person", "place", "item"]) await expect(colours).toContainText(name);
    await expect(panel).toContainText("Coloured by type, as on the graph screen.");
    // Places are hidden on the screen, but Mira's neighbours here keep them.
    await expect(neighbour(panel, "Harbor")).toContainText("place · 01 Places");
  });
});

test("CUJ 10: the Selected tab, search dimming and carrying a node (stage 45)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The mouse's drag and the side bar are for a desktop.");
  await page.goto(graphOn(HARBOR));
  await settled(page);
  const mid = await middle(page);

  // A click on a node opens the Selected tab with the entry and its links.
  await page.keyboard.press("Escape");
  await page.mouse.click(mid.x, mid.y);
  const selected = page.locator(".graph-selected");
  await expect(selected.getByRole("heading", { name: "Harbor", level: 2 })).toBeVisible();
  await expect(selected.getByRole("region", { name: "Links out" })).toBeVisible();
  await expect(selected.getByRole("region", { name: "Links in" })).toBeVisible();
  const first = selected.locator(".graph-selected-row").first();
  const name = (await first.locator(".graph-selected-name").textContent())!;
  // Choosing a link picks that entry.
  await first.click();
  await expect(card(page)).toContainText(name);

  // Typing in Find counts the matches, and clearing the field ends it.
  const find = page.getByPlaceholder("Find an entry");
  await find.fill("harbor");
  await expect(page.locator(".graph-find-count")).toHaveText(/^\d+ match(es)?$/);
  await find.fill("no entry is called this");
  await expect(page.locator(".graph-find-count")).toHaveText("No match");
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page.locator(".graph-find-count")).toHaveCount(0);

  // Carrying a node by hand pins it; Re-arrange lets it go.
  await page.goto(graphOn(HARBOR));
  await settled(page);
  const at = await middle(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 6 });
  await page.mouse.up();
  const again = page.getByRole("button", { name: "Re-arrange" });
  await expect(again).toBeVisible();
  await again.click();
  await expect(again).toHaveCount(0);
});
