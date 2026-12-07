import sharp from "sharp";
import { expect, type Page, test } from "./test.ts";
import { openMenu, proj } from "./helpers.ts";

/**
 * Path and zone names on the map (stage 42): a river named along its line and a realm at its
 * centre, a marsh too small to name until zoomed in, a biome zone with no name that writes
 * nothing; Layers › Names and N; the feature's own switch, kept in the map file; a style's
 * Lettering; and the saved picture, whose names grow with it.
 */

const IMAGE = "99 Appendices/Images/map one.png";

type Stored = {
  features: { id: string; nameOnMap?: boolean }[];
};

/** A flat map with a river, a realm, a small marsh and an unnamed taiga, as fractions of it. */
const makeMap = (page: Page, title: string) =>
  page.evaluate(
    async ({ title, image }) => {
      const json = { "content-type": "application/json" };
      const made = await fetch(`${API}/maps`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ title, kind: "flat", image }),
      });
      const { id } = (await made.json()) as { id: string };
      const loaded = await (await fetch(`${API}/maps/${id}`)).json();
      const map = loaded.map;
      const { width, height } = map.space;
      const at = (x: number, y: number) => [x * width, y * height];
      const feature = (fid: string, kind: string, label: string | null, points: number[][]) => ({
        id: fid,
        kind,
        layer: map.layers[0].id,
        points: points.map(([x, y]) => at(x!, y!)),
        entry: null,
        label,
        child: null,
      });
      const square = (x: number, y: number, side: number) => [
        [x, y],
        [x + side, y],
        [x + side, y + side * (width / height)],
        [x, y + side * (width / height)],
      ];
      map.features = [
        feature("realm001", "zone", "Western Realm", square(0.12, 0.08, 0.3)),
        feature("mire0001", "zone", "Mirelands", square(0.75, 0.12, 0.012)),
        { ...feature("taiga001", "zone", null, square(0.62, 0.3, 0.2)), biome: "taiga" },
        feature("river001", "path", "Saltwash", [
          [0.1, 0.72],
          [0.5, 0.75],
          [0.9, 0.7],
        ]),
      ];
      await fetch(`${API}/maps/${id}`, {
        method: "PUT",
        headers: json,
        body: JSON.stringify({ map, revision: loaded.revision, baseBlob: loaded.blob }),
      });
      return id;
    },
    { title, image: IMAGE },
  );

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

const stored = (page: Page, id: string) =>
  page.evaluate(
    async (id) => ((await (await fetch(`${API}/maps/${id}`)).json()) as { map: Stored }).map,
    id,
  );

/** The names written on the features' canvas, which the canvas lists for the tests. */
const written = async (page: Page) =>
  ((await page.locator(".map-top").getAttribute("data-names")) ?? "").split("|").filter(Boolean);

async function open(page: Page, id: string, query = "") {
  await page.goto(proj(`/map/${id}${query}`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
}

/** Opens the side bar's Layers tab, through the Layers button when the bar is folded. */
async function layers(page: Page) {
  if ((await page.getByRole("tab", { name: "Layers" }).count()) === 0) {
    await page.getByRole("button", { name: "Layers", exact: true }).click();
  }
  await page.getByRole("tab", { name: "Layers" }).click();
  return page.getByRole("tabpanel");
}

test("names the river and the realm, hides them with N and in Layers, and a feature turns its own off", async ({
  page,
}, info) => {
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Names ${info.project.name} ${Date.now().toString(36)}`);
  await page.evaluate(() => localStorage.removeItem("frontier:map-names"));
  await open(page, id);

  // The river along its line, the realm in spaced capitals; the marsh is too small at the whole
  // map, and the taiga has no name.
  await expect.poll(() => written(page)).toContain("Saltwash");
  await expect.poll(() => written(page)).toContain("WESTERN REALM");
  expect(await written(page)).not.toContain("MIRELANDS");
  expect((await written(page)).length).toBe(2);

  // Layers › Names: Places always, Paths and zones on this device.
  const panel = await layers(page);
  const names = panel.getByRole("group", { name: "Names on the map" });
  await expect(names.getByRole("checkbox", { name: "Places" })).toBeDisabled();
  const both = names.getByRole("checkbox", { name: "Paths and zones" });
  await expect(both).toBeChecked();
  await both.uncheck();
  await expect.poll(() => written(page)).toEqual([]);
  await both.check();
  await expect.poll(() => written(page)).toContain("Saltwash");

  if (info.project.name === "desktop") {
    // N, from the map, says what it did.
    await page.locator(".map-frame").focus();
    await page.keyboard.press("n");
    await expect(page.locator(".map-said")).toHaveText("Names of paths and zones hidden");
    await expect.poll(() => written(page)).toEqual([]);
    await expect(both).not.toBeChecked();
    // Remembered on this device.
    await page.reload();
    await expect(page.locator(".map-top")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await written(page)).toEqual([]);
    await page.locator(".map-frame").focus();
    await page.keyboard.press("n");
    await expect(page.locator(".map-said")).toHaveText("Names of paths and zones shown");
    await expect.poll(() => written(page)).toContain("Saltwash");
  }

  // The marsh's card says it is too small here; zoomed in on it, it is named.
  await open(page, id, "?f=mire0001");
  const card = page.getByRole("complementary", { name: "Selected place" });
  await expect(card.getByRole("checkbox", { name: "Write the name on the map" })).toBeChecked();
  // The selected feature is always named.
  await expect.poll(() => written(page)).toContain("MIRELANDS");
  await card.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => written(page)).not.toContain("MIRELANDS");

  // The taiga has no name: its switch cannot be turned and the card says why.
  await open(page, id, "?f=taiga001");
  await expect(
    card.getByText("This zone has no name, so nothing is written. The legend explains its biome."),
  ).toBeVisible();
  await expect(card.getByRole("checkbox", { name: "Write the name on the map" })).toBeDisabled();

  // The realm turns its own name off: kept in the map file, and it is no longer written.
  await open(page, id, "?f=realm001");
  await expect(card.getByText("Written at this zoom.")).toBeVisible();
  await card.getByRole("checkbox", { name: "Write the name on the map" }).uncheck();
  await expect
    .poll(async () => (await stored(page, id)).features.find((f) => f.id === "realm001")?.nameOnMap)
    .toBe(false);
  await expect(card.getByText("Not written on the map.")).toBeVisible();
  await card.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => written(page)).not.toContain("WESTERN REALM");

  // And back on, from the Edit feature tab.
  await open(page, id, "?f=realm001&edit=1");
  const edit = page.getByRole("complementary", { name: "Edit the selected feature" });
  await edit.getByRole("checkbox", { name: "Write the name on the map" }).check();
  await expect
    .poll(async () => (await stored(page, id)).features.find((f) => f.id === "realm001"))
    .not.toHaveProperty("nameOnMap");
  await expect.poll(() => written(page)).toContain("WESTERN REALM");

  await cleanUp(page, id);
});

test("a style's Lettering, preset on the usual styles", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Styles are edited at desktop size");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Lettering ${Date.now().toString(36)}`);
  await open(page, id, "?edit=1");
  if ((await page.getByRole("tab", { name: "Styles" }).count()) === 0) {
    await page.getByRole("button", { name: "Layers", exact: true }).click();
  }
  await page.getByRole("tab", { name: "Styles" }).click();
  const styles = page.getByRole("tabpanel");
  const usual = styles.getByRole("button", { name: "Add the usual styles" });
  if (await usual.count()) await usual.click();
  await styles.getByRole("button", { name: "More for Realm" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const realm = styles.getByRole("group", { name: "The look of Realm" });
  const lettering = realm.getByRole("radiogroup", { name: "Lettering" });
  await expect(lettering.getByRole("radio", { name: "Spaced capitals" })).toBeChecked();
  await lettering.getByRole("radio", { name: "Italic" }).click();
  await expect(lettering.getByRole("radio", { name: "Italic" })).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const res = await fetch(`${API}/library-files/map-styles`);
        const file = (await res.json()) as {
          file: { styles: { id: string; lettering?: string }[] };
        };
        return file.file.styles.find((s) => s.id === "strrealm")?.lettering;
      }),
    )
    .toBe("italic");
  // Put back, for the other tests.
  await lettering.getByRole("radio", { name: "Spaced capitals" }).click();
  await expect(page.locator(".save-saved")).toBeVisible();
  await cleanUp(page, id);
});

test("the saved picture writes the names as on screen, larger at twice the size", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "One size of screen is enough for the picture");
  await page.goto(proj("/maps"));
  const id = await makeMap(page, `Pictured names ${Date.now().toString(36)}`);
  await page.evaluate(() => localStorage.removeItem("frontier:map-names"));
  await open(page, id);
  await expect.poll(() => written(page)).toContain("Saltwash");

  const save = async (label: string) => {
    await openMenu(page, "More actions");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: label }).click(),
    ]);
    const png = Buffer.concat(await (await download.createReadStream()).toArray());
    return sharp(png).raw().toBuffer({ resolveWithObject: true });
  };
  const pictures = async () => ({
    one: await save("Save a picture at screen size"),
    two: await save("Save a picture at twice the size"),
  });
  const on = await pictures();
  await page.locator(".map-frame").focus();
  await page.keyboard.press("n");
  await expect.poll(() => written(page)).toEqual([]);
  const off = await pictures();

  /** How wide the part is where the two pictures differ: the realm's name. */
  const spread = (a: typeof on.one, b: typeof on.one) => {
    const { width, height, channels } = a.info;
    let [left, right] = [width, 0];
    // The upper half, where only the realm is named.
    for (let y = 0; y < height / 2; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * channels;
        if (Math.abs(a.data[i]! - b.data[i]!) + Math.abs(a.data[i + 1]! - b.data[i + 1]!) > 60) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
    return right - left;
  };
  const one = spread(on.one, off.one);
  const two = spread(on.two, off.two);
  expect(one).toBeGreaterThan(50);
  expect(two / one).toBeGreaterThan(1.8);
  expect(two / one).toBeLessThan(2.2);

  await page.keyboard.press("n");
  await cleanUp(page, id);
});
