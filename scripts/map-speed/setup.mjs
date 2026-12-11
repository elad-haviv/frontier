/* global URL, console, fetch, localStorage, process */
import { chromium } from "playwright";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gen } from "./gen.mjs";
import { mkdirSync } from "node:fs";

/** Where the login, the maps made and the results are kept. */
const DIR = process.env.SPEED_DIR ?? new URL(".out", import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });

const BASE = process.env.BASE ?? "http://localhost:4100";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/p/sample/`);
await page.fill("#email", "owner@example.com");
await page.fill("#password", "browser-test-password");
await page.click("button[type=submit]");
await page.locator(".home h1").waitFor();
await page.evaluate(() => localStorage.setItem("frontier.installNotice", "1"));
await ctx.storageState({ path: `${DIR}/auth.json` });

const api = (method, path, body) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api/p/sample${path}`, {
        method,
        credentials: "same-origin",
        headers: { "content-type": "application/json", "frontier-api": "1" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 400)}`);
      return JSON.parse(text);
    },
    { method, path, body },
  );

const made = {};
for (const kind of ["sphere", "flat"]) {
  for (const size of (process.env.SIZES ?? "light,medium,heavy").split(",")) {
    const { id } = await api("POST", "/maps", {
      title: `Perf ${kind} ${size}`,
      kind,
      image: "99 Appendices/Images/Sample world.png",
    });
    const loaded = await api("GET", `/maps/${id}`);
    const map = loaded.map;
    const flat = kind === "flat" ? { width: map.space.width, height: map.space.height } : null;
    const { layers, features } = gen(kind, size, flat);
    map.layers = layers;
    map.features = features;
    await api("PUT", `/maps/${id}`, { map, revision: loaded.revision, link: [] });
    made[`${kind}-${size}`] = id;
    console.log(kind, size, id, features.length, flat ? JSON.stringify(map.space) : "");
  }
}
writeFileSync(
  `${DIR}/maps.json`,
  JSON.stringify(
    {
      ...JSON.parse(
        existsSync(`${DIR}/maps.json`) ? readFileSync(`${DIR}/maps.json`, "utf8") : "{}",
      ),
      ...made,
    },
    null,
    1,
  ),
);
await browser.close();
