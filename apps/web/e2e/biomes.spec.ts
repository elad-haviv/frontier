import { expect, type Page, test } from "./test.ts";
import {
  type Feature,
  cleanUp,
  click,
  makeMap,
  onMap,
  open,
  saved,
  stored,
  upload,
} from "./pathsHelpers.ts";
import { pickTool } from "./mapTools.ts";

/**
 * Biome zones (stage 21): a biome on a zone, drawn by hand or found, its pattern and legend, what
 * it does to a route, the owner's own biomes, and Suggest biomes from the terrain. The map is the
 * Find paths fixture (fixtures/make-find-paths.mjs: 600 × 400, a position is a pixel and a km): a
 * mainland from x = 100 to 430, an island from x = 490, and a height map rising east. On a map
 * that is the "Map of this place" of a zone on a globe, the latitude follows the zone (stage 41).
 */

test.describe.configure({ mode: "serial" });

type Zone = Feature & { biome?: string; pattern?: boolean; layer: string };
const SHOTS = process.env.BIOME_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const zones = async (page: Page) =>
  (await stored(page)).features.filter((f) => f.kind === "zone") as Zone[];
const layersOf = async (page: Page) =>
  (await page.evaluate(async () => {
    const id = location.pathname.split("/").pop();
    return (await (await fetch(`${API}/maps/${id}`)).json()).map.layers;
  })) as { id: string; name: string }[];

/** Chooses a biome in a picker by typing part of its name. */
async function chooseBiome(page: Page, picker: ReturnType<Page["getByRole"]>, name: string) {
  await picker.click();
  await page.getByPlaceholder("Find a biome").fill(name);
  await page.keyboard.press("Enter");
}

const resetLibrary = (page: Page) =>
  page.evaluate(async () => {
    const json = { "content-type": "application/json" };
    for (const [name, file] of [
      ["map-styles", { version: 1, styles: [] }],
      ["biomes", { version: 1, biomes: [] }],
    ] as const) {
      const lib = await (await fetch(`${API}/library-files/${name}`)).json();
      await fetch(`${API}/library-files/${name}`, {
        method: "PUT",
        headers: json,
        body: JSON.stringify({ file, revision: lib.revision, baseBlob: lib.blob }),
      });
    }
  });

test("draws a desert by hand in the Biomes layer, and a cart's route through it is slower", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Clicks and hover need a mouse");
  const id = await makeMap(page, "Tharn", { heights: true });
  await resetLibrary(page);
  await open(page, id);

  // The Zone tool's bar has the biome picker: new zones in a biome go to the Biomes layer.
  await page.getByRole("button", { name: "Zone", exact: true }).click();
  const picker = page.getByRole("combobox", { name: /^Biome: No biome/ });
  await chooseBiome(page, picker, "Desert (sand)");
  await expect(page.getByRole("combobox", { name: "Biome: Desert (sand)" })).toBeVisible();
  await expect(page.locator(".map-draw-hint")).toContainText("Drawing into Biomes");
  for (const p of [
    [110, 130],
    [425, 130],
    [425, 360],
    [110, 360],
  ] as [number, number][])
    await click(page, p);
  await shot(page, "d-drawing");
  await page.keyboard.press("Enter");
  await saved(page);
  const [desert] = await zones(page);
  expect(desert).toMatchObject({ biome: "desert-sand", style: "biodsand" });
  const layers = await layersOf(page);
  // Right over the map's picture, under every other layer.
  expect(layers.map((l) => l.name).slice(0, 2)).toEqual(["Base map", "Biomes"]);
  expect(desert!.layer).toBe(layers[1]!.id);
  // Its usual style was added to the library.
  const styles = await page.evaluate(
    async () => (await (await fetch(`${API}/library-files/map-styles`)).json()).file.styles,
  );
  expect(styles.map((s: { id: string }) => s.id)).toContain("biodsand");

  // The legend card names it; the hover tag gives what it does to travel.
  const card = page.getByRole("region", { name: "Biomes legend" });
  await expect(card).toContainText("Desert (sand)");
  await page.keyboard.press("v");
  const on = await onMap(page, [300, 300]);
  await page.mouse.move(on.x, on.y);
  await expect(page.locator(".map-tooltip")).toContainText("cart 0.35×");
  await shot(page, "d-desert");

  // A route by cart through it: the bar says what the biomes added, and the km in it.
  await pickTool(page, "Find paths");
  const paths = page.getByRole("group", { name: "Find paths" });
  await paths.getByRole("button", { name: "Route", exact: true }).click();
  await expect(paths).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
  await paths.getByRole("button", { name: "Cart", exact: true }).click();
  await click(page, [150, 200]);
  await click(page, [400, 300]);
  await expect(paths.getByRole("status")).toContainText("from biomes", { timeout: 20_000 });
  await expect(paths.getByRole("status")).toContainText("+");
  await expect(paths.locator(".paths-biomes")).toContainText("Desert (sand)");
  await shot(page, "d-route");
  await cleanUp(page, [id]);
});

test("gives a zone a biome in its Edit tab, with the owner's own biome", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "The Styles tab is tried at desktop size");
  const id = await makeMap(page, "Blight", {
    features: [
      {
        id: "zrealm01",
        kind: "zone",
        points: [
          [150, 80],
          [300, 80],
          [300, 250],
          [150, 250],
        ],
        label: "The Withering",
      },
    ],
  });
  await resetLibrary(page);
  await open(page, id);
  // The owner's own biome, made in the Styles tab.
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("tab", { name: "Styles" }).click();
  const section = page.getByRole("tabpanel").getByRole("region", { name: "Biomes" });
  await section.getByRole("button", { name: "Biomes", exact: true }).click();
  await section.getByRole("button", { name: "Add the usual biomes" }).click();
  await section.getByRole("button", { name: "New biome" }).click();
  const form = page.locator("form.biome-form");
  await form.getByLabel("Name").fill("Blightlands");
  await form.getByLabel("Behaves like").selectOption({ label: "Volcanic / wasteland" });
  await form.getByRole("radio", { name: "thorns" }).click();
  await form.getByLabel("Cart").fill("0.3");
  await form.getByLabel("Rivers").selectOption({ label: "Rivers lose water and can dry out" });
  await form.getByRole("button", { name: "Done" }).click();
  await expect
    .poll(async () =>
      page.evaluate(async () => (await (await fetch(`${API}/library-files/biomes`)).json()).file),
    )
    .toMatchObject({
      biomes: [{ name: "Blightlands", like: "wasteland", pattern: "thorns", rivers: "dry" }],
    });

  // The zone keeps its look and takes the biome's meaning.
  await click(page, [220, 160]);
  await page.getByRole("tab", { name: "Edit feature" }).click();
  await chooseBiome(page, page.getByRole("combobox", { name: /^Biome:/ }), "Blightlands");
  await expect(page.locator(".biome-meaning")).toContainText("cart 0.3×");
  await expect(page.locator(".biome-explore")).toContainText("The Withering");
  await page.getByLabel("Draw its pattern").uncheck();
  await saved(page);
  const [zone] = await zones(page);
  expect(zone!.biome).toMatch(/^[a-z0-9]{8}$/);
  expect(zone!.pattern).toBe(false);
  await shot(page, "d-edit");
  await cleanUp(page, [id]);
});

test("suggests biomes from the terrain, moves the rain shadow with the wind, accepts one and all", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Clicks and hover need a mouse");
  const id = await makeMap(page, "Suggested", { heights: true });
  await resetLibrary(page);
  await open(page, id);
  await page.keyboard.press("b");
  const bar = page.getByRole("group", { name: "Suggest biomes" });
  await expect(bar).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  const count = async () => Number(await bar.getAttribute("data-ghosts"));
  await expect.poll(count).toBeGreaterThan(0);
  await shot(page, "d-suggest");
  const before = await bar.getByRole("status").textContent();

  // The wind from the east: the suggestion changes.
  await bar.getByRole("radio", { name: "From the east" }).click();
  await expect(bar.getByRole("status")).not.toHaveText(before ?? "", { timeout: 20_000 });
  // The temperature view draws the field behind it, with a scale in the legend.
  await page.keyboard.press("2");
  await expect(page.getByRole("region", { name: "Temperature" })).toBeVisible();
  await shot(page, "d-temp");
  // Kept as a heat map (stage 57): an image of the map, in °C, made from the temperature.
  await bar.getByRole("button", { name: "Keep as a heat map" }).click();
  await expect
    .poll(async () => {
      const m = (await stored(page)) as unknown as {
        images: { name: string; heat?: { unit: string; source: { kind: string } } }[];
      };
      const heat = m.images.find((i) => i.heat);
      return heat ? [heat.name, heat.heat!.unit, heat.heat!.source.kind] : null;
    })
    .toEqual(["Temperature", "°C", "temperature"]);
  await page.keyboard.press("1");

  // A click on a ghost accepts it as a zone in the Biomes layer.
  await bar.getByRole("button", { name: "List" }).click();
  const first = page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Accept / })
    .first();
  await expect(first).toBeVisible();
  const n = await count();
  await first.click();
  await saved(page);
  let made = await zones(page);
  expect(made).toHaveLength(1);
  expect(made[0]!.biome).toBeTruthy();
  expect((await layersOf(page))[0]!.name).toBe("Biomes");
  await expect.poll(count).toBeLessThan(n);
  const kept = await stored(page);
  expect((kept as unknown as { climate: { wind: string } }).climate.wind).toBe("E");

  // Undo takes it back; Accept all takes every ghost at once.
  await page.keyboard.press("Control+z");
  await saved(page);
  expect(await zones(page)).toHaveLength(0);
  await expect.poll(count).toBeGreaterThan(0);
  const all = await count();
  await bar.getByRole("button", { name: "Accept all" }).click();
  await saved(page);
  made = await zones(page);
  expect(made.length).toBe(all);
  await expect.poll(count).toBe(0);
  await shot(page, "d-accepted");
  await cleanUp(page, [id]);
});

test("on a phone, a tap accepts a suggestion and Options opens the world's settings", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "The phone's strip");
  const id = await makeMap(page, "Pocket", { heights: true });
  await resetLibrary(page);
  await open(page, id);
  await pickTool(page, "Suggest biomes");
  const bar = page.getByRole("group", { name: "Suggest biomes" });
  await expect(bar).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  await expect.poll(async () => Number(await bar.getAttribute("data-ghosts"))).toBeGreaterThan(0);
  await bar.getByRole("button", { name: "Options" }).click();
  await expect(bar.getByRole("radiogroup", { name: "Prevailing wind, from" })).toBeVisible();
  await shot(page, "p-options");
  await bar.getByRole("button", { name: "Options" }).click();
  // A tap on the land accepts the ghost there, with Undo in the toast.
  const at = await onMap(page, [250, 200]);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.getByText(/^Accepted: /)).toBeVisible();
  await saved(page);
  expect(await zones(page)).toHaveLength(1);
  await shot(page, "p-accepted");
  await cleanUp(page, [id]);
});

type Pair = [number, number];
/** A zone on a globe from `south` to `north`, a few degrees wide, so its band is just that. */
const band = (south: number, north: number): Pair[] => [
  [5, south],
  [8, south],
  [8, north],
  [5, north],
];

/** Makes a globe with a zone named Ostmark whose "Map of this place" is `child`. */
async function globeWith(page: Page, child: string, points: Pair[]): Promise<string> {
  const image = await upload(page, "find-paths.png");
  return page.evaluate(
    async ({ image, child, points }) => {
      const json = { "content-type": "application/json" };
      const made = await fetch(`${API}/maps`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ title: "Globe of tests", kind: "sphere", image }),
      });
      const { id } = (await made.json()) as { id: string };
      const loaded = await (await fetch(`${API}/maps/${id}`)).json();
      const map = loaded.map;
      map.features = [
        {
          id: "ostzone",
          kind: "zone",
          layer: map.layers[0].id,
          points,
          entry: null,
          label: "Ostmark",
          child,
        },
      ];
      const put = await fetch(`${API}/maps/${id}`, {
        method: "PUT",
        headers: json,
        body: JSON.stringify({ map, revision: loaded.revision, baseBlob: loaded.blob }),
      });
      if (!put.ok) throw new Error(await put.text());
      return id;
    },
    { image, child, points },
  );
}

/** Moves the globe's zone, as someone working on the globe would. */
const moveZone = (page: Page, globe: string, points: Pair[]) =>
  page.evaluate(
    async ({ globe, points }) => {
      const loaded = await (await fetch(`${API}/maps/${globe}`)).json();
      const map = loaded.map;
      map.features[0].points = points;
      const put = await fetch(`${API}/maps/${globe}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ map, revision: loaded.revision, baseBlob: loaded.blob }),
      });
      if (!put.ok) throw new Error(await put.text());
    },
    { globe, points },
  );

type Climate = { lat: number; span: number | null; from?: string };
const climateOf = async (page: Page) =>
  (await stored(page)) as unknown as { climate: Climate | null };

/** Turns Suggest biomes off and on, which reads the globe again, and waits for its answer. */
async function suggestAgain(page: Page) {
  const bar = page.getByRole("group", { name: "Suggest biomes" });
  if (await bar.isVisible()) {
    await page.keyboard.press("v");
    await expect(bar).toBeHidden();
  }
  await page.keyboard.press("b");
  await expect(bar).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  return bar;
}

test("on a map of a place on a globe, the latitude and span follow the globe's zone", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "The bar's popover; the phone has its own test");
  const id = await makeMap(page, "Ostmark", { heights: true });
  await resetLibrary(page);
  await open(page, id);

  // Not on a globe yet: the slider, and a quiet note that says how to place it.
  let bar = await suggestAgain(page);
  await expect(bar.getByRole("slider", { name: "Latitude" })).toBeVisible();
  const note = bar.getByText("Not placed on a globe");
  await note.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "A place on a globe whose “Map of this place” is Ostmark gives the latitude and span.",
  );

  // A zone on the globe from 36° N to 46° N: the button reads 41° N and 10° from the globe.
  const globe = await globeWith(page, id, band(36, 46));
  bar = await suggestAgain(page);
  const button = bar.getByRole("button", {
    name: "Latitude 41 degrees north, span 10 degrees, from Globe of tests. Change",
  });
  await expect(button).toBeVisible();
  await expect(button).toContainText("41° N");
  await expect(bar.getByRole("slider", { name: "Latitude" })).toHaveCount(0);
  await shot(page, "d-globe-button");

  // Its popover says where it was read, with the scale's own span (400 km is 3.6°) beside it.
  await button.press("Enter");
  const pop = page.getByRole("dialog", { name: "Where Ostmark lies" });
  await expect(pop).toContainText("Read from the Ostmark zone on Globe of tests");
  await expect(pop).toContainText("36° N to 46° N");
  await expect(pop).toContainText("This map's scale gives 3.6°");
  await expect(pop.getByRole("radio", { name: "Follow the globe" })).toBeFocused();
  await expect(pop.getByRole("link", { name: /Open Globe of tests at Ostmark/ })).toBeVisible();
  await shot(page, "d-globe-popover");
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await expect(button).toBeFocused();

  // Accepting keeps the latitude and span as used, and that they followed the globe.
  await expect.poll(async () => Number(await bar.getAttribute("data-ghosts"))).toBeGreaterThan(0);
  await bar.getByRole("button", { name: "List" }).click();
  await page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Accept / })
    .first()
    .click();
  await saved(page);
  let kept = (await climateOf(page)).climate!;
  expect(kept.from).toBe("globe");
  expect(kept.lat).toBeCloseTo(41, 0);
  expect(kept.span).toBeCloseTo(10, 0);

  // The zone moved north on the globe: the next time the tool opens, the latitude follows.
  await moveZone(page, globe, band(56, 66));
  bar = await suggestAgain(page);
  const north = bar.getByRole("button", { name: /^Latitude 61 degrees north, span 10 degrees/ });
  await expect(north).toBeVisible();

  // Set by hand brings the slider back, from the globe's values, with the way back after it.
  await north.click();
  await page.getByRole("radio", { name: "Set by hand" }).click();
  const slider = bar.getByRole("slider", { name: "Latitude" });
  await expect(slider).toBeFocused();
  await expect(slider).toHaveValue("61");
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveValue("60");
  const back = bar.getByRole("button", { name: "Follow Globe of tests (61° N)" });
  await expect(back).toBeVisible();
  await shot(page, "d-globe-by-hand");
  // Accepted by hand: kept without "from".
  await page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Accept / })
    .first()
    .click();
  await saved(page);
  kept = (await climateOf(page)).climate!;
  expect(kept.from).toBeUndefined();
  expect(kept.lat).toBe(60);
  // A climate set by hand stays so the next time, with the way back to the globe.
  bar = await suggestAgain(page);
  await expect(bar.getByRole("slider", { name: "Latitude" })).toHaveValue("60");
  await bar.getByRole("button", { name: "Follow Globe of tests (61° N)" }).click();
  await expect(bar.getByRole("button", { name: /^Latitude 61 degrees north/ })).toBeVisible();
  await page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Accept / })
    .first()
    .click();
  await saved(page);
  expect((await climateOf(page)).climate!.from).toBe("globe");

  // The globe can't be read: what was kept with the map, in amber, as last read.
  await page.route(`**/maps/${id}`, (route) =>
    route.request().method() === "GET" ? route.abort() : route.continue(),
  );
  bar = await suggestAgain(page);
  const lastRead = bar.getByRole("button", { name: /^Latitude 61 degrees north.*as last read/ });
  await expect(lastRead).toBeVisible();
  await expect(lastRead).toHaveClass(/is-stale/);
  await lastRead.click();
  await expect(page.getByRole("dialog", { name: "Where Ostmark lies" })).toContainText(
    "isn't on this device just now",
  );
  await page.unroute(`**/maps/${id}`);
  await cleanUp(page, [id, globe]);
});

test("on a phone, the globe's latitude is a row in Options, and the count is not cut off", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "The phone's strip");
  const id = await makeMap(page, "Pocket", { heights: true });
  const globe = await globeWith(page, id, band(-8, 2));
  await resetLibrary(page);
  await open(page, id);
  await pickTool(page, "Suggest biomes");
  const bar = page.getByRole("group", { name: "Suggest biomes" });
  await expect(bar).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  await expect.poll(async () => Number(await bar.getAttribute("data-ghosts"))).toBeGreaterThan(0);
  // The count over "suggested", whole.
  const count = bar.getByRole("status").locator("b");
  await expect(count).toHaveText(/^\d+$/);
  const words = (await bar.getByRole("status").boundingBox())!;
  const options = (await bar.getByRole("button", { name: "Options" }).boundingBox())!;
  expect(words.x + words.width).toBeLessThanOrEqual(options.x);
  const fits = await bar
    .getByRole("status")
    .evaluate((e) => e.scrollWidth <= e.clientWidth && e.textContent!.endsWith("suggested"));
  expect(fits).toBe(true);
  await bar.getByRole("button", { name: "Options" }).click();
  const row = bar.getByRole("button", { name: /^Latitude 3 degrees south, span 10 degrees/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("from Globe of tests");
  await expect(bar).toContainText("Read from the Ostmark zone on Globe of tests");
  await shot(page, "p-globe-row");
  await bar.getByRole("radio", { name: "Set by hand" }).click();
  await expect(bar.getByRole("slider", { name: "Latitude" })).toHaveValue("-3");
  await cleanUp(page, [id, globe]);
});

test("two accepted neighbours share their points along their border", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Once is enough");
  const id = await makeMap(page, "Shared", { heights: true });
  await resetLibrary(page);
  await open(page, id);
  const bar = await suggestAgain(page);
  await expect.poll(async () => Number(await bar.getAttribute("data-ghosts"))).toBeGreaterThan(1);
  const key = (p: Pair) => `${p[0]},${p[1]}`;
  /** The most points any other zone shares with this one. */
  const mostShared = (z: Zone, all: Zone[]) => {
    const mine = new Set(z.points!.map(key));
    return Math.max(
      0,
      ...all
        .filter((o) => o.id !== z.id)
        .map((o) => o.points!.filter((p) => mine.has(key(p))).length),
    );
  };
  // One first; then, with the wind changed, the rest: the first still shares its border.
  await bar.getByRole("button", { name: "List" }).click();
  await page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Accept / })
    .first()
    .click();
  await saved(page);
  const [first] = await zones(page);
  const before = await bar.getByRole("status").textContent();
  await bar.getByRole("radio", { name: "From the east" }).click();
  await expect(bar.getByRole("status")).not.toHaveText(before ?? "", { timeout: 20_000 });
  await bar.getByRole("button", { name: "Accept all" }).click();
  await saved(page);
  const all = await zones(page);
  expect(all.length).toBeGreaterThan(2);
  const firstZone = all.find((z) => z.id === first!.id)!;
  expect(mostShared(firstZone, all)).toBeGreaterThanOrEqual(4);
  // Ghosts of one suggestion: every zone that meets another shares whole stretches of points.
  const counts = all.map((z) => mostShared(z, all));
  expect(Math.max(...counts)).toBeGreaterThanOrEqual(5);
  await cleanUp(page, [id]);
});
