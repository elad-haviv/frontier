/**
 * Stage 39: organising the Maps page. Pins (the person's own, also in Working on), tags in the map's
 * file with a row of chips that filters, Duplicate…, and selecting maps to act on them together:
 * a tick on a desktop, a long press on a phone.
 */
import { expect, type Locator, type Page, test } from "./test.ts";
import { openSideBar, proj } from "./helpers.ts";

/** Makes star maps, which need no image, and returns their ids. */
async function make(page: Page, titles: string[]) {
  return page.evaluate(async (titles) => {
    const ids: string[] = [];
    for (const title of titles) {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, kind: "stars" }),
      });
      ids.push(((await res.json()) as { id: string }).id);
    }
    return ids;
  }, titles);
}

/** Deletes the maps given and every map pin, so a test leaves nothing behind. */
async function tidy(page: Page, ids: string[]) {
  await page.evaluate(async (ids) => {
    for (const id of ids) await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const pins = (await (await fetch(`${API}/pins`)).json()) as { pins: { map?: string }[] };
    for (const p of pins.pins) {
      if (p.map) await fetch(`${API}/pins?map=${p.map}`, { method: "DELETE" });
    }
  }, ids);
}

const allIds = (page: Page) =>
  page.evaluate(async () =>
    ((await (await fetch(`${API}/maps`)).json()) as { maps: { id: string }[] }).maps.map(
      (m) => m.id,
    ),
  );

const card = (page: Page, title: string): Locator =>
  page.locator(".map-card").filter({ has: page.getByRole("link", { name: title, exact: true }) });

async function menu(page: Page, title: string, item: string | RegExp) {
  await card(page, title)
    .getByRole("button", { name: `Actions for ${title}` })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** On a phone a long press on a card starts selecting; on a desktop its tick does. */
async function startSelecting(page: Page, title: string, phone: boolean) {
  if (phone) {
    const link = card(page, title).getByRole("link", { name: title, exact: true });
    const box = (await link.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
  } else {
    await card(page, title).hover();
    await page.getByRole("checkbox", { name: `Select ${title}` }).click();
  }
}

test("a pinned map leads under Pinned, is in Working on, and stays pinned after a reload", async ({
  page,
}, info) => {
  const tag = info.project.name;
  await page.goto(proj("/maps"));
  const ids = await make(page, [`Pin A ${tag}`, `Pin B ${tag}`]);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Pinned/ })).toHaveCount(0);

  await menu(page, `Pin B ${tag}`, /^Pin to top/);
  await expect(page.locator(".ui-toast")).toContainText(`Pinned “Pin B ${tag}”`);
  const pinned = page.getByRole("region", { name: "Pinned" });
  await expect(pinned).toBeVisible();
  await expect(card(page, `Pin B ${tag}`).getByRole("img", { name: "Pinned" })).toBeVisible();
  await expect(pinned.locator(".map-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: /^All maps/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("region", { name: "Pinned" })).toContainText(`Pin B ${tag}`);
  // The pin is in Working on too, with a link to the map.
  await openSideBar(page);
  const working = page.getByRole("region", { name: "Working on" });
  await working.getByRole("link", { name: `Pin B ${tag}` }).click();
  await expect(page).toHaveURL(new RegExp(`/map/${ids[1]}`));

  await page.goto(proj("/maps"));
  await menu(page, `Pin B ${tag}`, "Unpin");
  await expect(page.getByRole("region", { name: "Pinned" })).toHaveCount(0);
  await tidy(page, ids);
});

test("tags are given from Tags…, shown on the cards, and the tag row filters", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const word = `Marsh${tag}`;
  await page.goto(proj("/maps"));
  const ids = await make(page, [`Tag A ${tag}`, `Tag B ${tag}`, `Tag C ${tag}`]);
  await page.reload();

  await menu(page, `Tag A ${tag}`, /^Tags…/);
  const field = page.getByRole("textbox", { name: "Find or make a tag" });
  await expect(field).toBeFocused();
  await field.fill(word);
  await expect(page.getByRole("button", { name: `Make the tag “${word}”` })).toBeVisible();
  await field.press("Enter");
  await expect(page.getByRole("checkbox", { name: new RegExp(`^${word}`) })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("button", { name: "Done" }).click();
  await expect(card(page, `Tag A ${tag}`).locator(".map-tags")).toContainText(word);

  // The second map takes the tag already used: it is offered with a tick.
  await menu(page, `Tag B ${tag}`, /^Tags…/);
  await page.getByRole("checkbox", { name: new RegExp(`^${word}`) }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(card(page, `Tag B ${tag}`).locator(".map-tags")).toContainText(word);

  // The tag row filters, with the count of maps on each chip.
  const row = page.getByRole("group", { name: "Tags" });
  await row.getByRole("button", { name: new RegExp(`^${word} 2`) }).click();
  await expect(page.locator(".map-card")).toHaveCount(2);
  await expect(card(page, `Tag C ${tag}`)).toHaveCount(0);
  await row.getByRole("button", { name: /^All/ }).click();
  await expect(card(page, `Tag C ${tag}`)).toBeVisible();

  // The tags are in the maps' files, so they are there after a reload.
  await page.reload();
  await expect(card(page, `Tag B ${tag}`).locator(".map-tags")).toContainText(word);
  await tidy(page, ids);
});

test("Duplicate… copies a map, and the maps lying under it when asked", async ({ page }, info) => {
  const tag = info.project.name;
  await page.goto(proj("/maps"));
  // A globe with one globe under it.
  const [top, low] = await page.evaluate(async (tag) => {
    const make = async (title: string, under: string | null) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, kind: "sphere", image: "99 Appendices/Images/map one.png" }),
      });
      const { id } = (await res.json()) as { id: string };
      if (under) {
        const got = (await (await fetch(`${API}/maps/${id}`)).json()) as {
          map: Record<string, unknown>;
          revision: number;
        };
        got.map.under = under;
        await fetch(`${API}/maps/${id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ map: got.map, revision: got.revision }),
        });
      }
      return id;
    };
    const top = await make(`Ezob ${tag}`, null);
    return [top, await make(`Under ${tag}`, top)];
  }, tag);
  const before = await allIds(page);
  await page.reload();

  // Without the layers: one new map.
  await menu(page, `Ezob ${tag}`, "Duplicate…");
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("textbox", { name: "Title of the copy" });
  await expect(title).toHaveValue(`Ezob ${tag} (copy)`);
  await expect(
    dialog.getByRole("checkbox", { name: /Also copy the 1 map lying under it/ }),
  ).not.toBeChecked();
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator(".ui-toast")).toContainText(`Made “Ezob ${tag} (copy)”.`);
  await expect(card(page, `Ezob ${tag} (copy)`)).toBeVisible();
  expect((await allIds(page)).length).toBe(before.length + 1);

  // With them: the copy and its layer, which lies under the copy.
  await menu(page, `Ezob ${tag}`, "Duplicate…");
  await title.fill(`Ezob 610 ${tag}`);
  await dialog.getByRole("checkbox", { name: /Also copy the 1 map lying under it/ }).check();
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator(".ui-toast")).toContainText(`Made “Ezob 610 ${tag}” and 1 layer.`);
  await expect(card(page, `Ezob 610 ${tag}`)).toHaveClass(/deck-1/);
  const after = await allIds(page);
  expect(after.length).toBe(before.length + 3);
  await tidy(page, after.filter((id) => !before.includes(id)).concat([low!, top!]));
});

test("three maps are selected and deleted together", async ({ page }, info) => {
  const tag = info.project.name;
  const phone = tag === "phone";
  await page.goto(proj("/maps"));
  const ids = await make(page, [`Sel A ${tag}`, `Sel B ${tag}`, `Sel C ${tag}`, `Sel D ${tag}`]);
  await page.reload();

  await startSelecting(page, `Sel A ${tag}`, phone);
  if (phone) {
    // The top bar counts; taps select instead of opening.
    await expect(page.locator(".maps-phone-selhead")).toContainText("1 selected");
    await card(page, `Sel B ${tag}`).getByRole("link").click();
    await card(page, `Sel C ${tag}`).getByRole("link").click();
    await expect(page.locator(".maps-phone-selhead")).toContainText("3 selected");
    await expect(page).toHaveURL(/\/maps$/);
    await page
      .getByRole("toolbar", { name: "Selected maps" })
      .getByRole("button", { name: "Delete" })
      .click();
  } else {
    const bar = page.getByRole("toolbar", { name: "Selected maps" });
    await expect(bar).toContainText("1 map selected");
    // Once one is selected a click anywhere on a card selects it.
    await card(page, `Sel B ${tag}`).getByRole("link").click();
    await card(page, `Sel C ${tag}`).getByRole("link").click();
    await expect(bar).toContainText("3 maps selected");
    await expect(page.getByRole("checkbox", { name: `Select Sel C ${tag}` })).toBeChecked();
    // Duplicate is there for one map only.
    await expect(bar.getByRole("button", { name: "Duplicate…" })).toHaveCount(0);
    await bar.getByRole("button", { name: "Delete…" }).click();
  }
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Delete 3 maps?");
  await dialog.getByRole("button", { name: "Delete 3 maps" }).click();
  await expect(card(page, `Sel A ${tag}`)).toHaveCount(0);
  await expect(card(page, `Sel C ${tag}`)).toHaveCount(0);
  await expect(card(page, `Sel D ${tag}`)).toBeVisible();
  // The selection ended with the deletion.
  await expect(page.getByRole("toolbar", { name: "Selected maps" })).toHaveCount(0);
  const left = await allIds(page);
  expect(left).toContain(ids[3]);
  expect(left).not.toContain(ids[0]);
  await tidy(page, [ids[3]!]);
});

test("a selection is pinned from its bar, and unticking the last ends it", async ({
  page,
}, info) => {
  const tag = info.project.name;
  const phone = tag === "phone";
  await page.goto(proj("/maps"));
  const ids = await make(page, [`Bar A ${tag}`, `Bar B ${tag}`]);
  await page.reload();
  await startSelecting(page, `Bar A ${tag}`, phone);
  await card(page, `Bar B ${tag}`).getByRole("link").click();
  const bar = page.getByRole("toolbar", { name: "Selected maps" });
  await bar.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(page.locator(".ui-toast")).toContainText(
    "Pinned 2 maps. They are in Working on too.",
  );
  await expect(page.getByRole("region", { name: "Pinned" }).locator(".map-card")).toHaveCount(2);
  await expect(bar.getByRole("button", { name: "Unpin", exact: true })).toBeVisible();
  // Unticking both ends the selection.
  await card(page, `Bar A ${tag}`).getByRole("link").click();
  await card(page, `Bar B ${tag}`).getByRole("link").click();
  await expect(bar).toHaveCount(0);
  await tidy(page, ids);
});

test("on a desktop the keys select, pin and tag the focused map, and Escape ends the selection", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "Keys are a desktop's.");
  const tag = info.project.name;
  await page.goto(proj("/maps"));
  const ids = await make(page, [`Key A ${tag}`, `Key B ${tag}`]);
  await page.reload();
  const link = card(page, `Key A ${tag}`).getByRole("link", { name: `Key A ${tag}` });
  await link.focus();
  await page.keyboard.press("x");
  const bar = page.getByRole("toolbar", { name: "Selected maps" });
  await expect(bar).toContainText("1 map selected");
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  await link.focus();
  await page.keyboard.press("p");
  await expect(page.getByRole("region", { name: "Pinned" })).toContainText(`Key A ${tag}`);
  await card(page, `Key A ${tag}`)
    .getByRole("link", { name: `Key A ${tag}` })
    .focus();
  await page.keyboard.press("t");
  await expect(page.getByRole("textbox", { name: "Find or make a tag" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Find or make a tag" })).toHaveCount(0);

  // Ctrl+A on a card selects every map shown.
  await card(page, `Key B ${tag}`)
    .getByRole("link", { name: `Key B ${tag}` })
    .focus();
  await page.keyboard.press("Control+a");
  await expect(bar).toContainText(`${(await allIds(page)).length} maps selected`);
  await page.getByRole("button", { name: "End selection (Esc)" }).click();
  await expect(bar).toHaveCount(0);
  await tidy(page, ids);
});

test("the list view has a tick column and a Tags column, the kind under the name", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "The columns are a desktop's.");
  const tag = info.project.name;
  await page.goto(proj("/maps"));
  const ids = await make(
    page,
    Array.from({ length: 5 }, (_, i) => `Row ${i} ${tag}`),
  );
  await page.reload();
  await page.getByRole("button", { name: "List" }).click();
  const head = page.locator(".maps-list-head");
  await expect(head).toContainText("Tags");
  await expect(head).not.toContainText("Kind");
  const row = page.locator(".map-row").filter({ hasText: `Row 2 ${tag}` });
  await expect(row.locator(".map-sub")).toContainText("Star map ·");
  await row.getByRole("checkbox", { name: `Select Row 2 ${tag}` }).click();
  await expect(row).toHaveClass(/selected/);
  await page.getByRole("button", { name: "End selection (Esc)" }).click();
  await page.getByRole("button", { name: "Grid of cards" }).click();
  await tidy(page, ids);
});
