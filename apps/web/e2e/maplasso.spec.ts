import { expect, type Page, test } from "./test.ts";
import { proj } from "./helpers.ts";

/**
 * Ways of drawing (stage 71): held down, Path and Zone list Points, Freehand and Magnetic. A
 * freehand path is traced; a magnetic zone sticks to the ink of a picture as the pointer moves
 * roughly along it, on a desktop with the mouse and on a phone with a finger. The picture is made
 * here: 600 × 400 paper with a dark ring of radius 120 round its middle (a position is a pixel).
 */

const RING = { x: 300, y: 200, r: 120 };

type Feature = { id: string; kind: string; points?: [number, number][] };

/** Draws the ring, uploads it and makes a flat map of it; returns the map's id. */
async function makeMap(page: Page, title: string): Promise<string> {
  if (!page.url().startsWith("http")) await page.goto(proj("/maps"));
  return page.evaluate(
    async ({ title, ring }) => {
      const c = document.createElement("canvas");
      c.width = 600;
      c.height = 400;
      const x = c.getContext("2d")!;
      x.fillStyle = "#efe4c8";
      x.fillRect(0, 0, 600, 400);
      x.beginPath();
      x.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      x.strokeStyle = "#3b2f24";
      x.lineWidth = 3;
      x.stroke();
      const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/png"));
      const form = new FormData();
      form.append("file", blob, "ring.png");
      const { path } = (await (
        await fetch(`${API}/images`, { method: "POST", body: form })
      ).json()) as { path: string };
      const made = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, kind: "flat", image: path }),
      });
      return ((await made.json()) as { id: string }).id;
    },
    { title, ring: RING },
  );
}

const features = (page: Page) =>
  page.evaluate(async () => {
    const id = location.pathname.split("/").pop();
    const r = (await (await fetch(`${API}/maps/${id}`)).json()) as {
      map: { features: Feature[] };
    };
    return r.map.features;
  });

const cleanUp = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    await fetch(`${API}/maps/${id}`, { method: "DELETE" });
    const un = await (await fetch(`${API}/unpublished`)).json();
    for (const d of un.drafts) await fetch(`${API}/drafts/${d.id}`, { method: "DELETE" });
  }, id);

async function open(page: Page, id: string) {
  await page.goto(proj(`/map/${id}?edit=1`));
  await expect(page.locator(".map-top")).toBeVisible();
  await expect(page).toHaveURL(/v=/);
  await page.waitForTimeout(300);
}

/** Where a position of the flat map is on the page, from the view in the address. */
async function onMap(page: Page, [x, y]: [number, number]) {
  await page.waitForTimeout(100);
  const box = (await page.locator(".map-top").boundingBox())!;
  const v = decodeURIComponent(new URL(page.url()).searchParams.get("v") ?? "").split(",");
  const [, vx, vy, k] = v.map(Number);
  return { x: box.x + box.width / 2 + (x - vx!) * k!, y: box.y + box.height / 2 + (y - vy!) * k! };
}

/** A point of the ring `off` map pixels outside it, at an angle in degrees. */
const around = (deg: number, off = 0): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [RING.x + (RING.r + off) * Math.cos(a), RING.y + (RING.r + off) * Math.sin(a)];
};
const offRing = ([x, y]: [number, number]) => Math.abs(Math.hypot(x - RING.x, y - RING.y) - RING.r);

/** Chooses a way of drawing from a tool's held list (here by a right-click, as holding does). */
async function drawBy(page: Page, tool: "Path" | "Zone", way: string) {
  await page
    .getByRole("toolbar", { name: "Map tools" })
    .getByRole("button", { name: tool, exact: true })
    .click({ button: "right" });
  await expect(page.getByRole("menu", { name: tool })).toBeVisible();
  await page.getByRole("menuitem", { name: new RegExp(`^${way}`) }).click();
  await expect(
    page
      .getByRole("toolbar", { name: `${tool} options` })
      .getByRole("button", { name: way, exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
}

test("traces a freehand path, and a magnetic zone that sticks to the ink", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Hovering needs a mouse");
  const id = await makeMap(page, "Ring");
  await open(page, id);

  // Freehand path: a wavy line traced keeps far fewer points than the stroke.
  await drawBy(page, "Path", "Freehand");
  const a = await onMap(page, [60, 40]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    const q = await onMap(page, [60 + i * 12, 40 + 15 * Math.sin(i / 4)]);
    await page.mouse.move(q.x, q.y);
  }
  await page.mouse.up();
  await expect
    .poll(async () => (await features(page)).filter((f) => f.kind === "path").length)
    .toBe(1);
  const path = (await features(page)).find((f) => f.kind === "path")!;
  expect(path.points!.length).toBeGreaterThan(3);
  expect(path.points!.length).toBeLessThan(30);

  // Magnetic zone: a click a little off the ring starts on it; the pointer goes round about 4
  // pixels outside (within reach), and Enter closes the zone along the ring.
  await page.keyboard.press("Escape");
  await drawBy(page, "Zone", "Magnetic");
  const start = await onMap(page, around(0, 3));
  await page.mouse.click(start.x, start.y);
  for (let deg = 4; deg <= 330; deg += 4) {
    const q = await onMap(page, around(deg, 4));
    await page.mouse.move(q.x, q.y, { steps: 2 });
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await features(page)).filter((f) => f.kind === "zone").length)
    .toBe(1);
  const zone = (await features(page)).find((f) => f.kind === "zone")!;
  expect(zone.points!.length).toBeGreaterThan(8);
  // Every point lies on the ink, not where the pointer went.
  expect(Math.max(...zone.points!.map(offRing))).toBeLessThan(4);

  await cleanUp(page, id);
});

test("on a phone, a finger drags the magnetic line along the ink", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "Touch");
  const id = await makeMap(page, "Ring on a phone");
  await open(page, id);
  const tools = page.getByRole("toolbar", { name: "Map tools" });
  // Held down, the Zone button lists the ways.
  const zb = (await tools.getByRole("button", { name: "Zone", exact: true }).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  await touch("touchStart", zb.x + zb.width / 2, zb.y + zb.height / 2);
  await expect(page.getByRole("menu", { name: "Zone" })).toBeVisible();
  await touch("touchEnd");
  await page.getByRole("menuitem", { name: /^Magnetic/ }).click();

  // One drag round half the ring, a lift, and a second drag on round; then Finish.
  const drag = async (from: number, to: number) => {
    const s = await onMap(page, around(from, 5));
    await touch("touchStart", s.x, s.y);
    for (let deg = from + 5; deg <= to; deg += 5) {
      const q = await onMap(page, around(deg, 5));
      await touch("touchMove", q.x, q.y);
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(200);
    await touch("touchEnd");
    await page.waitForTimeout(200);
  };
  await drag(180, 270);
  await drag(270, 350);
  await page
    .getByRole("toolbar", { name: "Zone options" })
    .getByRole("button", { name: "Finish zone" })
    .click();
  await expect
    .poll(async () => (await features(page)).filter((f) => f.kind === "zone").length)
    .toBe(1);
  const zone = (await features(page)).find((f) => f.kind === "zone")!;
  expect(Math.max(...zone.points!.map(offRing))).toBeLessThan(5);

  await cleanUp(page, id);
});
