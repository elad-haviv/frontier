/* global PerformanceObserver, URL, console, document, performance, process, requestAnimationFrame, window */
// Measures the map page: time to first draw, frame times while panning, zooming and hovering,
// and (optionally) a CPU profile of the pan, summed by function and by file.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdirSync } from "node:fs";

/** Where the login, the maps made and the results are kept. */
const DIR = process.env.SPEED_DIR ?? new URL(".out", import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });

const BASE = "http://localhost:4100";
const maps = JSON.parse(readFileSync(`${DIR}/maps.json`, "utf8"));
const only = process.argv[2] ? process.argv[2].split(",") : null;
const PROFILE = process.env.PROFILE === "1";
const THROTTLE = Number(process.env.THROTTLE ?? 1);
const OUT = process.env.OUT ?? `${DIR}/results.json`;
const STEPS = Number(process.env.STEPS ?? 60);
const ZOOMS = Number(process.env.ZOOMS ?? 12);

const VIEWS = {
  sphere: {
    globe: "g,10,10,300",
    plate: "p,0,0,4",
    projected: "x,robinson,0,0,0,180,0,0",
    "globe-close": "g,10,10,4000",
  },
  flat: { flat: null, "flat-close": "f,1024,512,6" },
};

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-gl=angle"] });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  storageState: `${DIR}/auth.json`,
  serviceWorkers: "block",
});
// GL=on or GL=off draws the features with WebGL or without, whatever the graphics (stage 59 C).
if (process.env.GL) {
  await ctx.addInitScript((v) => window.localStorage.setItem("frontier.glMap", v), process.env.GL);
}
const results = [];

async function frames(page, act) {
  await page.evaluate(() => {
    const w = window;
    w.__frames = [];
    w.__long = 0;
    w.__stop = false;
    let last = performance.now();
    const tick = (t) => {
      w.__frames.push(t - last);
      last = t;
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    w.__obs = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__long += e.duration;
    });
    w.__obs.observe({ type: "longtask" });
  });
  const t0 = Date.now();
  await act();
  // Let the last frame land.
  await page.waitForTimeout(300);
  const wall = Date.now() - t0;
  const out = await page.evaluate(() => {
    window.__stop = true;
    window.__obs.disconnect();
    return { frames: window.__frames.slice(1), long: window.__long };
  });
  const f = out.frames.filter((x) => x > 0).sort((a, b) => a - b);
  const pct = (p) => f[Math.min(f.length - 1, Math.floor(p * f.length))] ?? 0;
  const mean = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length);
  return {
    frames: f.length,
    meanMs: +mean.toFixed(1),
    p50Ms: +pct(0.5).toFixed(1),
    p95Ms: +pct(0.95).toFixed(1),
    maxMs: +(f[f.length - 1] ?? 0).toFixed(1),
    fps: +(1000 / mean).toFixed(1),
    longTaskMs: Math.round(out.long),
    wallMs: wall,
  };
}

function summarise(profile) {
  const byFn = new Map();
  const byFile = new Map();
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0));
  }
  let total = 0;
  for (const [id, us] of dt) {
    const n = nodes.get(id);
    const name = n.callFrame.functionName || "(anonymous)";
    const file = (n.callFrame.url.split("/").pop() || n.callFrame.url || "(native)").replace(
      /-[A-Za-z0-9_-]{8}\.js$/,
      ".js",
    );
    const key = `${name} @ ${file}:${n.callFrame.lineNumber}`;
    byFn.set(key, (byFn.get(key) ?? 0) + us);
    byFile.set(file, (byFile.get(file) ?? 0) + us);
    total += us;
  }
  const top = (m, k) =>
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, k)
      .map(([n, us]) => [n, +(us / 1000).toFixed(0), +((100 * us) / total).toFixed(1)]);
  return { totalMs: Math.round(total / 1000), fns: top(byFn, 30), files: top(byFile, 10) };
}

for (const [name, id] of Object.entries(maps)) {
  const kind = name.split("-")[0];
  for (const [viewName, v] of Object.entries(VIEWS[kind])) {
    const label = `${name}/${viewName}`;
    if (only && !only.some((o) => label.includes(o))) continue;
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    if (THROTTLE > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
    const url = `${BASE}/p/sample/map/${id}${v ? `?v=${v}` : ""}`;
    const t0 = Date.now();
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector("canvas[data-names]") !== null, null, {
      timeout: 120000,
    });
    const openMs = Date.now() - t0;
    // Close any first hints that sit over the map.
    for (const b of await page.getByRole("button", { name: "Got it" }).all())
      await b.click().catch(() => {});
    await page.waitForTimeout(800);
    const box = await page.locator("canvas[data-names]").boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    if (PROFILE) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
      await cdp.send("Profiler.start");
    }
    const pan = await frames(page, async () => {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      for (let i = 1; i <= STEPS; i++) {
        await page.mouse.move(cx - i * (300 / STEPS), cy - Math.sin(i / 8) * 60);
      }
      await page.mouse.up();
    });
    let profile = null;
    if (PROFILE) {
      const { profile: p } = await cdp.send("Profiler.stop");
      profile = summarise(p);
    }
    const zoom = await frames(page, async () => {
      await page.mouse.move(cx, cy);
      for (let i = 0; i < ZOOMS; i++) {
        await page.mouse.wheel(0, i < ZOOMS / 2 ? -120 : 120);
        await page.waitForTimeout(16);
      }
    });
    const hover = await frames(page, async () => {
      for (let i = 0; i < STEPS; i++) await page.mouse.move(cx - 300 + i * (600 / STEPS), cy + 40);
    });
    const r = { label, openMs, pan, zoom, hover, throttle: THROTTLE, profile };
    results.push(r);
    writeFileSync(OUT, JSON.stringify(results, null, 1));
    console.log(
      label,
      `open ${openMs}ms | pan ${pan.fps}fps p95 ${pan.p95Ms}ms | zoom ${zoom.fps}fps p95 ${zoom.p95Ms}ms | hover ${hover.fps}fps p95 ${hover.p95Ms}`,
    );
    await page.close();
  }
}
writeFileSync(OUT, JSON.stringify(results, null, 1));
await browser.close();
