/**
 * Drawing the site map: a town plan in Frontier's paper colours, from a built site and a view of it
 * in one year. Works on any 2D canvas context (the screen's and the export's), in metres: the view
 * says where the middle is and how many pixels make a metre.
 */
import { clamp as clampN } from "../core/util.ts";
import { footprint, pointInPoly, toPath } from "./geom.ts";
import { type SiteBuild, type SiteView, type ViewObject } from "./build.ts";
import { DISTRICT_KIND, STYLES } from "./kinds.ts";
import type { LiveState } from "./time.ts";
import type { P, SiteObject } from "./schema.ts";
import { BIOME_RGB } from "../render/palettes.ts";

export type SiteLayer = "plan" | "ground" | "districts" | "landuse";
export const SITE_LAYERS: readonly { id: SiteLayer; title: string }[] = [
  { id: "plan", title: "Town plan" },
  { id: "ground", title: "Ground" },
  { id: "districts", title: "Districts" },
  { id: "landuse", title: "Land use" },
];

export interface SiteViewport {
  /** The metre at the middle of the canvas. */
  cx: number;
  cy: number;
  /** Pixels to a metre. */
  ppm: number;
  w: number;
  h: number;
}

export interface DrawOptions {
  layer: SiteLayer;
  streets: boolean;
  buildings: boolean;
  labels: boolean;
  selected: string | null;
  names: ReadonlyMap<string, string>;
  /** Draw the scale bar, north mark and year (the export wants them on the picture). */
  frame?: { title: string } | undefined;
}

const toScreen = (vp: SiteViewport, p: P): P => [
  vp.w / 2 + (p[0] - vp.cx) * vp.ppm,
  vp.h / 2 - (p[1] - vp.cy) * vp.ppm,
];
export const toMetres = (vp: SiteViewport, x: number, y: number): P => [
  vp.cx + (x - vp.w / 2) / vp.ppm,
  vp.cy - (y - vp.h / 2) / vp.ppm,
];

type Ctx = CanvasRenderingContext2D;

// ---- The ground picture ---------------------------------------------------------------------------------------------

const pictures = new WeakMap<SiteBuild, Map<string, HTMLCanvasElement>>();

const mixc = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
  a[0]! + (b[0]! - a[0]!) * t,
  a[1]! + (b[1]! - a[1]!) * t,
  a[2]! + (b[2]! - a[2]!) * t,
];

const masks = new WeakMap<SiteBuild, HTMLCanvasElement>();
/** Opaque where there is sea or lake, clear on land (the river is not cut out). */
function waterMask(b: SiteBuild): HTMLCanvasElement {
  const had = masks.get(b);
  if (had) return had;
  const g = b.ground;
  const N = 256;
  const el = document.createElement("canvas");
  el.width = N;
  el.height = N;
  const c = el.getContext("2d")!;
  const img = c.createImageData(N, N);
  for (let py = 0; py < N; py++)
    for (let px = 0; px < N; px++) {
      const gx = Math.min(g.n - 1, Math.floor(((px + 0.5) / N) * g.n));
      const gy = Math.min(g.n - 1, Math.floor(((N - 1 - py + 0.5) / N) * g.n));
      img.data[(py * N + px) * 4 + 3] = g.water[gy * g.n + gx] === 1 ? 255 : 0;
    }
  c.putImageData(img, 0, 0);
  masks.set(b, el);
  return el;
}

function groundPicture(b: SiteBuild, kind: "plan" | "ground"): HTMLCanvasElement {
  let map = pictures.get(b);
  if (!map) {
    map = new Map();
    pictures.set(b, map);
  }
  const had = map.get(kind);
  if (had) return had;
  const g = b.ground;
  const N = 512;
  const el = document.createElement("canvas");
  el.width = N;
  el.height = N;
  const ctx = el.getContext("2d");
  if (!ctx) return el;
  const img = ctx.createImageData(N, N);
  const bio = BIOME_RGB[g.biome] ?? [150, 170, 120];
  // Paper-soft land: the biome's colour pulled towards a warm paper tone.
  const land = mixc(bio, [226, 220, 190], 0.62);
  const hi = mixc(bio, [200, 186, 150], 0.55);
  const n = g.n;
  const at = (x: number, y: number): number =>
    g.rel[Math.max(0, Math.min(n - 1, y)) * n + Math.max(0, Math.min(n - 1, x))]!;
  // The sea as a soft field (the mask blurred twice), so its edge is a curve and not a staircase.
  const soft = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) soft[k] = g.water[k] === 1 ? 1 : 0;
  for (let pass = 0; pass < 2; pass++) {
    const copy = soft.slice();
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
            sum += copy[yy * n + xx]!;
            cnt++;
          }
        soft[y * n + x] = sum / cnt;
      }
  }
  const wat = (x: number, y: number): number =>
    soft[Math.max(0, Math.min(n - 1, y)) * n + Math.max(0, Math.min(n - 1, x))]!;
  const smooth = (x: number, y: number, f: (a: number, b: number) => number): number => {
    const fx = Math.max(0, Math.min(n - 1.001, x - 0.5));
    const fy = Math.max(0, Math.min(n - 1.001, y - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    return (
      f(x0, y0) * (1 - tx) * (1 - ty) +
      f(x0 + 1, y0) * tx * (1 - ty) +
      f(x0, y0 + 1) * (1 - tx) * ty +
      f(x0 + 1, y0 + 1) * tx * ty
    );
  };
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const gx = ((px + 0.5) / N) * n;
      const gy = ((N - 1 - py + 0.5) / N) * n;
      const w = smooth(gx, gy, wat);
      const h = smooth(gx, gy, at);
      // A light from the north-west.
      const dx = smooth(gx + 1, gy, at) - smooth(gx - 1, gy, at);
      const dy = smooth(gx, gy + 1, at) - smooth(gx, gy - 1, at);
      // Slope in metres per metre over two cells, lit from the north-west.
      const lit = (-dx + dy) / (2 * g.cell);
      const shade = clampN(1 + lit * (kind === "ground" ? 2.4 : 0.9), 0.84, 1.14);
      let c: [number, number, number];
      if (w > 0.5) {
        const depth = clampN(-h / 8, 0, 1);
        c = mixc([142, 190, 214], [58, 112, 158], depth);
        // A pale rim where the water is shallow.
        if (w < 0.62) c = mixc(c, [196, 222, 232], 0.5);
      } else {
        const t = clampN(h / 60, 0, 1);
        c = mixc(land, hi, t * 0.7);
        if (kind === "ground") c = mixc(c, [150, 130, 100], clampN(h / 120, 0, 0.6));
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
        if (w > 0.3) c = mixc(c, [214, 204, 170], (w - 0.3) / 0.2);
      }
      const o = (py * N + px) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  map.set(kind, el);
  return el;
}

// ---- Colours ----------------------------------------------------------------------------------------------------------

const KIND_ROOF: Record<string, string> = {
  temple: "#a98bd0",
  chapel: "#a98bd0",
  shrine: "#b99bd8",
  keep: "#80858f",
  palace: "#d1b25e",
  "market-hall": "#d9a441",
  "town-hall": "#c9a56b",
  guildhall: "#c08a5a",
  "mine-head": "#6d5a48",
  smelter: "#8a5a40",
  lighthouse: "#ede6d4",
  watchtower: "#80858f",
  mill: "#a88c62",
  barracks: "#7e848f",
  warehouse: "#9b8260",
  barn: "#c4a76d",
  granary: "#c9b27c",
  stable: "#b09468",
  inn: "#a35f46",
  smithy: "#7a6a5e",
  workshop: "#9a7d5a",
  manor: "#8d6d4c",
};

const shadeHex = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const r = clampN(Math.round(((n >> 16) & 255) * k), 0, 255);
  const g = clampN(Math.round(((n >> 8) & 255) * k), 0, 255);
  const b = clampN(Math.round((n & 255) * k), 0, 255);
  return `rgb(${r},${g},${b})`;
};

const hashOf = (id: string): number => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 1000;
};

function buildingColours(
  b: SiteBuild,
  o: SiteObject,
  state: LiveState,
): { fill: string; edge: string; dash: boolean } {
  const style = STYLES.find((s) => s.id === b.intake.style) ?? STYLES[0]!;
  const roof = KIND_ROOF[o.kind] ?? style.roof;
  const k = 0.9 + 0.2 * hashOf(o.id);
  const fill = shadeHex(roof, k);
  const edge = style.edge;
  switch (state) {
    case "burnt":
      return { fill: "#3a2f2c", edge: "#c2551c", dash: false };
    case "damaged":
      return { fill, edge: "#b32d1f", dash: true };
    case "empty":
      return { fill: shadeHex(roof, 1.28), edge: "#8a7f6c", dash: true };
    case "abandoned":
      return { fill: "#a39a88", edge: "#6e675b", dash: true };
    case "ruined":
      return { fill: "#b9b1a2", edge: "#7b7466", dash: true };
    case "overgrown":
      return { fill: "#92a77c", edge: "#6a7e58", dash: true };
    default:
      return { fill, edge, dash: false };
  }
}

const CROP: Record<string, [string, string]> = {
  grain: ["#e2d28a", "#c8b565"],
  meadow: ["#a9c47e", "#8fae62"],
  orchard: ["#9db572", "#6f9a4e"],
  garden: ["#b6cf8c", "#7fa65a"],
};

// ---- The picture ------------------------------------------------------------------------------------------------------

function poly(ctx: Ctx, vp: SiteViewport, pts: readonly P[], close = true): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const q = toScreen(vp, p);
    if (i === 0) ctx.moveTo(q[0], q[1]);
    else ctx.lineTo(q[0], q[1]);
  });
  if (close) ctx.closePath();
}

function rect(ctx: Ctx, vp: SiteViewport, o: SiteObject, grow = 0): void {
  poly(ctx, vp, footprint(o.at!, [o.size![0] + grow, o.size![1] + grow], o.angle ?? 0));
}

const widthPx = (m: number, vp: SiteViewport, min: number): number => Math.max(min, m * vp.ppm);

export function drawSite(
  ctx: Ctx,
  b: SiteBuild,
  view: SiteView,
  vp: SiteViewport,
  o: DrawOptions,
): void {
  const g = b.ground;
  ctx.save();
  ctx.fillStyle = "#cfd6c0";
  ctx.fillRect(0, 0, vp.w, vp.h);
  // Ground.
  const pic = groundPicture(b, o.layer === "ground" ? "ground" : "plan");
  const tl = toScreen(vp, [-g.half, g.half]);
  const side = g.widthM * vp.ppm;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(pic, tl[0], tl[1], side, side);

  const objs = view.objects;
  const byKind = (k: string): ViewObject[] => objs.filter((v) => v.o.kind === k);

  // River (a stroke, so it is crisp at every zoom), then the quay and piers beside the water.
  if (g.river) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    poly(ctx, vp, g.river.points, false);
    ctx.strokeStyle = "#9ac2d8";
    ctx.lineWidth = widthPx(g.river.width + 5, vp, 3);
    ctx.stroke();
    poly(ctx, vp, g.river.points, false);
    ctx.strokeStyle = "#5f9cc0";
    ctx.lineWidth = widthPx(g.river.width, vp, 2);
    ctx.stroke();
  }

  const showAll = o.layer === "plan" || o.layer === "landuse" || o.layer === "districts";
  const dim = o.layer === "districts" ? 0.55 : 1;
  if (o.layer === "ground") {
    drawContours(ctx, b, vp);
  }

  if (showAll) {
    // Fields and trees.
    for (const v of byKind("field")) {
      const f = v.o;
      const [c1, c2] = CROP[String(f.props["crop"])] ?? CROP["grain"]!;
      const fade = v.state === "standing" ? 1 : 0.5;
      ctx.globalAlpha = (o.layer === "landuse" ? 0.95 : 0.82) * fade * dim;
      rect(ctx, vp, f);
      ctx.fillStyle = c1;
      ctx.fill();
      ctx.globalAlpha = 0.5 * dim;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1;
      ctx.stroke();
      if (vp.ppm * f.size![0] > 22) {
        // Furrows.
        const ang = f.angle ?? 0;
        const steps = Math.max(3, Math.floor(f.size![1] / 4));
        ctx.beginPath();
        for (let k = 1; k < steps; k++) {
          const t = (k / steps - 0.5) * f.size![1];
          const ax = f.at![0] - (Math.cos(ang) * f.size![0]) / 2 - Math.sin(ang) * t;
          const ay = f.at![1] - (Math.sin(ang) * f.size![0]) / 2 + Math.cos(ang) * t;
          const bx = ax + Math.cos(ang) * f.size![0];
          const by = ay + Math.sin(ang) * f.size![0];
          const a = toScreen(vp, [ax, ay]);
          const bb = toScreen(vp, [bx, by]);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(bb[0], bb[1]);
        }
        ctx.strokeStyle = c2;
        ctx.globalAlpha = 0.45 * dim;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const v of byKind("tree")) {
      const t = v.o;
      const p = toScreen(vp, t.at!);
      const r = Math.max(1.4, t.size![1] * vp.ppm);
      ctx.globalAlpha = (o.layer === "landuse" ? 0.95 : 0.8) * dim;
      ctx.fillStyle = o.layer === "landuse" ? "#4f7d4a" : "#6f9462";
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 5) {
        ctx.strokeStyle = "#47703f";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  // Districts, kept to the land: painted on a layer of their own, with the water cut out.
  if (o.layer === "districts") {
    const lay = document.createElement("canvas");
    lay.width = Math.max(1, Math.round(vp.w));
    lay.height = Math.max(1, Math.round(vp.h));
    const lc = lay.getContext("2d");
    if (lc) {
      for (const v of objs) {
        if (v.o.kind !== "district" || !v.o.points) continue;
        const kind = DISTRICT_KIND.get(String(v.o.props["district"]));
        poly(lc, vp, v.o.points);
        lc.fillStyle = kind?.colour ?? "#999";
        lc.globalAlpha = v.state === "standing" ? 0.5 : 0.28;
        lc.fill();
        lc.globalAlpha = 0.9;
        lc.strokeStyle = shadeHex(kind?.colour ?? "#999999", 0.6);
        lc.lineWidth = 1.5;
        lc.setLineDash([6, 4]);
        lc.stroke();
        lc.setLineDash([]);
      }
      lc.globalAlpha = 1;
      lc.globalCompositeOperation = "destination-out";
      lc.drawImage(waterMask(b), tl[0], tl[1], side, side);
      ctx.drawImage(lay, 0, 0, vp.w, vp.h);
    }
  }

  // Streets: a wider line in the colour of the road, over a darker one.
  if (o.streets && showAll) {
    const e = view.extent;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const streets = objs.filter((v) => v.o.kind === "street" && v.o.points);
    for (const pass of [0, 1] as const) {
      for (const v of streets) {
        const cls = String(v.o.props["class"]);
        const w0 = Number(v.o.props["width"] ?? 5);
        // A path becomes a street as the town grows.
        const grown = cls === "main" ? 1 : clampN(0.45 + e * 1.4, 0.45, 1);
        const old = v.state === "abandoned" || v.state === "ruined" || v.state === "overgrown";
        poly(ctx, vp, v.o.points!, false);
        ctx.globalAlpha = old ? 0.5 : 1;
        if (old) ctx.setLineDash([5, 5]);
        if (pass === 0) {
          ctx.strokeStyle = "#7d6e50";
          ctx.lineWidth = widthPx(w0 * grown + 1.6, vp, 1.8);
        } else {
          ctx.strokeStyle = old
            ? v.state === "overgrown"
              ? "#9bb084"
              : "#c9bfa6"
            : cls === "main" || e > 0.4
              ? "#eadfc2"
              : "#d6c79d";
          ctx.lineWidth = widthPx(w0 * grown, vp, 1);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }
  }

  // Harbour works.
  for (const v of objs) {
    const ob = v.o;
    if (ob.kind === "quay" && ob.points) {
      poly(ctx, vp, ob.points, false);
      ctx.strokeStyle = "#6b5f4a";
      ctx.lineWidth = widthPx(4, vp, 3);
      ctx.stroke();
      ctx.strokeStyle = "#cdbf9a";
      ctx.lineWidth = widthPx(2.4, vp, 1.5);
      ctx.stroke();
    } else if (ob.kind === "pier" && ob.points) {
      poly(ctx, vp, ob.points, false);
      ctx.lineCap = "butt";
      ctx.strokeStyle = "#5b5040";
      ctx.lineWidth = widthPx(Number(ob.props["width"] ?? 4.5) + 1, vp, 3);
      ctx.stroke();
      ctx.strokeStyle = "#b79f78";
      ctx.lineWidth = widthPx(Number(ob.props["width"] ?? 4.5), vp, 2);
      ctx.stroke();
      ctx.lineCap = "round";
    } else if (ob.kind === "boat" && ob.at && ob.size) {
      const p = toScreen(vp, ob.at);
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(-(ob.angle ?? 0));
      ctx.fillStyle = "#7a5a3a";
      ctx.strokeStyle = "#3c2c1c";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        Math.max(2, (ob.size[0] * vp.ppm) / 2),
        Math.max(1, (ob.size[1] * vp.ppm) / 2),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Squares.
  for (const v of byKind("square")) {
    const s = v.o;
    const p = toScreen(vp, s.at!);
    ctx.fillStyle = "#e6dcc0";
    ctx.strokeStyle = "#8a7a58";
    ctx.lineWidth = 1;
    if (s.props["round"] === true) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], (s.size![0] / 2) * vp.ppm, 0, Math.PI * 2);
    } else rect(ctx, vp, s);
    ctx.fill();
    ctx.stroke();
  }
  // Bridges and fords.
  for (const v of objs) {
    const ob = v.o;
    if ((ob.kind !== "bridge" && ob.kind !== "ford") || !ob.points) continue;
    const old = v.state !== "standing";
    poly(ctx, vp, ob.points, false);
    ctx.lineCap = "butt";
    ctx.globalAlpha = old ? 0.5 : 1;
    if (ob.kind === "bridge") {
      ctx.strokeStyle = "#5b5040";
      ctx.lineWidth = widthPx(Number(ob.props["width"] ?? 6) + 1.6, vp, 3);
      ctx.stroke();
      ctx.strokeStyle = ob.props["material"] === "stone" ? "#cfc7b4" : "#a98c5e";
      ctx.lineWidth = widthPx(Number(ob.props["width"] ?? 6), vp, 2);
      ctx.stroke();
    } else {
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = "#cdbf9a";
      ctx.lineWidth = widthPx(4, vp, 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = "round";
  }

  // Buildings.
  const sel = o.selected;
  if (o.buildings && showAll) {
    for (const v of objs) {
      const ob = v.o;
      if (ob.geom !== "point" || !ob.size || !ob.at) continue;
      if (
        ob.kind === "square" ||
        ob.kind === "well" ||
        ob.kind === "boat" ||
        ob.kind === "field" ||
        ob.kind === "tree" ||
        ob.kind === "gate" ||
        ob.kind === "tower"
      )
        continue;
      const col = buildingColours(b, ob, v.state);
      ctx.globalAlpha = o.layer === "districts" ? 0.55 : 1;
      rect(ctx, vp, ob);
      ctx.fillStyle = col.fill;
      ctx.fill();
      ctx.strokeStyle = col.edge;
      ctx.lineWidth = ob.props["landmark"] === true ? 1.5 : 0.9;
      if (col.dash) ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (v.state === "burnt" && vp.ppm * ob.size[0] > 6) {
        const p = toScreen(vp, ob.at);
        ctx.fillStyle = "#e0782a";
        ctx.beginPath();
        ctx.arc(p[0], p[1], Math.max(1.5, ob.size[0] * vp.ppm * 0.16), 0, Math.PI * 2);
        ctx.fill();
      }
      // A ridge line on the bigger roofs.
      if (vp.ppm * ob.size[1] > 12 && v.state === "standing") {
        const c = Math.cos(ob.angle ?? 0);
        const s = Math.sin(ob.angle ?? 0);
        const a = toScreen(vp, [ob.at[0] - (c * ob.size[0]) / 2, ob.at[1] - (s * ob.size[0]) / 2]);
        const bb = toScreen(vp, [ob.at[0] + (c * ob.size[0]) / 2, ob.at[1] + (s * ob.size[0]) / 2]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(bb[0], bb[1]);
        ctx.strokeStyle = col.edge;
        ctx.globalAlpha = 0.45;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const v of byKind("well")) {
      const p = toScreen(vp, v.o.at!);
      ctx.fillStyle = "#6fa3c4";
      ctx.strokeStyle = "#4a4a4a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p[0], p[1], Math.max(2, 2.2 * vp.ppm), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Walls, towers, gates.
  if (showAll) {
    for (const v of objs) {
      const ob = v.o;
      if (ob.kind === "wall" && ob.points) {
        const thick = Number(ob.props["thickness"] ?? 3);
        const dmg = v.state === "damaged";
        const old = v.state === "abandoned" || v.state === "ruined" || v.state === "overgrown";
        ctx.lineJoin = "round";
        poly(ctx, vp, ob.points, false);
        ctx.strokeStyle = old ? "#8c8579" : "#4b4a4e";
        ctx.lineWidth = widthPx(thick + 1.2, vp, 2.5);
        if (dmg || old) ctx.setLineDash([9, 5]);
        ctx.stroke();
        poly(ctx, vp, ob.points, false);
        ctx.strokeStyle = old ? "#bdb6a8" : dmg ? "#b9956f" : "#b6b0a6";
        ctx.lineWidth = widthPx(thick, vp, 1.4);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const v of objs) {
      const ob = v.o;
      if (ob.kind === "gate" && ob.at) {
        const p = toScreen(vp, ob.at);
        const old = v.state !== "standing";
        ctx.save();
        ctx.translate(p[0], p[1]);
        ctx.rotate(-(ob.angle ?? 0));
        const w = Math.max(5, 11 * vp.ppm);
        const h = Math.max(4, 7.5 * vp.ppm);
        ctx.fillStyle = old ? "#bdb6a8" : "#a89f90";
        ctx.strokeStyle = "#4b4a4e";
        ctx.lineWidth = 1.2;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = "#6e5a3c";
        ctx.fillRect(-w * 0.18, -h / 2, w * 0.36, h);
        ctx.restore();
      } else if (ob.kind === "tower" && ob.at) {
        const p = toScreen(vp, ob.at);
        ctx.beginPath();
        ctx.arc(p[0], p[1], Math.max(2.4, 4.2 * vp.ppm), 0, Math.PI * 2);
        ctx.fillStyle = v.state === "standing" ? "#a89f90" : "#bdb6a8";
        ctx.fill();
        ctx.strokeStyle = "#4b4a4e";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  // The picked object.
  if (sel) {
    const v = objs.find((x) => x.o.id === sel);
    if (v) {
      ctx.strokeStyle = "#e8590c";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([]);
      const ob = v.o;
      if (ob.geom === "point" && ob.at && ob.size) {
        if (ob.kind === "square" && ob.props["round"] === true) {
          const p = toScreen(vp, ob.at);
          ctx.beginPath();
          ctx.arc(p[0], p[1], (ob.size[0] / 2) * vp.ppm + 3, 0, Math.PI * 2);
        } else rect(ctx, vp, ob, 3 / Math.max(vp.ppm, 0.01));
        ctx.stroke();
      } else if (ob.geom === "point" && ob.at) {
        const p = toScreen(vp, ob.at);
        ctx.beginPath();
        ctx.arc(p[0], p[1], Math.max(8, 6 * vp.ppm), 0, Math.PI * 2);
        ctx.stroke();
      } else if (ob.points) {
        poly(ctx, vp, ob.points, ob.geom === "polygon");
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
    }
  }

  // Names.
  if (o.labels) drawLabels(ctx, b, view, vp, o);
  if (o.frame) drawFrame(ctx, b, view, vp, o.frame.title);
  ctx.restore();
}

function drawContours(ctx: Ctx, b: SiteBuild, vp: SiteViewport): void {
  const g = b.ground;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < g.rel.length; i++) {
    if (g.water[i] === 1) continue;
    lo = Math.min(lo, g.rel[i]!);
    hi = Math.max(hi, g.rel[i]!);
  }
  if (!(hi > lo + 1)) return;
  const step = hi - lo > 80 ? 10 : hi - lo > 30 ? 5 : hi - lo > 12 ? 2 : 1;
  const n = g.n;
  ctx.strokeStyle = "rgba(110,84,52,0.55)";
  ctx.lineWidth = 0.8;
  // Marching squares, one segment per crossing.
  ctx.beginPath();
  for (let lvl = Math.ceil(lo / step) * step; lvl <= hi; lvl += step) {
    for (let j = 0; j < n - 1; j++)
      for (let i = 0; i < n - 1; i++) {
        const v = [
          g.rel[j * n + i]!,
          g.rel[j * n + i + 1]!,
          g.rel[(j + 1) * n + i + 1]!,
          g.rel[(j + 1) * n + i]!,
        ];
        const pts: P[] = [];
        for (let k = 0; k < 4; k++) {
          const a = v[k]!;
          const c = v[(k + 1) % 4]!;
          if (a < lvl === c < lvl) continue;
          const t = (lvl - a) / (c - a);
          const corner = [
            [i, j],
            [i + 1, j],
            [i + 1, j + 1],
            [i, j + 1],
          ] as const;
          const [x0, y0] = corner[k]!;
          const [x1, y1] = corner[(k + 1) % 4]!;
          pts.push([
            -g.half + (x0 + (x1 - x0) * t + 0.5) * g.cell,
            -g.half + (y0 + (y1 - y0) * t + 0.5) * g.cell,
          ]);
        }
        if (pts.length >= 2) {
          const a = toScreen(vp, pts[0]!);
          const c = toScreen(vp, pts[1]!);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(c[0], c[1]);
        }
      }
  }
  ctx.stroke();
}

function drawLabels(
  ctx: Ctx,
  b: SiteBuild,
  view: SiteView,
  vp: SiteViewport,
  o: DrawOptions,
): void {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = (text: string, p: P, size: number, colour = "#2d2a24"): void => {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(247,243,232,0.9)";
    ctx.strokeText(text, p[0], p[1]);
    ctx.fillStyle = colour;
    ctx.fillText(text, p[0], p[1]);
  };
  if (o.layer === "districts") {
    const dplaced: P[] = [];
    for (const v of view.objects) {
      if (v.o.kind !== "district" || !v.o.at) continue;
      const nm = o.names.get(v.o.id) ?? String(v.o.props["name"] ?? "");
      const q = toScreen(vp, v.o.at);
      let y = q[1];
      for (
        let k = 0;
        k < 6 && dplaced.some((r) => Math.abs(r[0] - q[0]) < 110 && Math.abs(r[1] - y) < 15);
        k++
      )
        y += 15;
      dplaced.push([q[0], y]);
      label(nm, [q[0], y], 13, "#2d2a24");
    }
    return;
  }
  const placed: P[] = [];
  const free = (p: P): boolean =>
    placed.every((q) => Math.abs(q[0] - p[0]) > 70 || Math.abs(q[1] - p[1]) > 16);
  for (const v of view.objects) {
    const ob = v.o;
    const named =
      ob.props["landmark"] === true ||
      ob.kind === "gate" ||
      ob.kind === "square" ||
      ob.kind === "bridge";
    if (!named || ob.kind === "well" || (!ob.at && !ob.points)) continue;
    const at = ob.at ?? ob.points![Math.floor(ob.points!.length / 2)]!;
    const q = toScreen(vp, at);
    if (q[0] < 0 || q[1] < 0 || q[0] > vp.w || q[1] > vp.h) continue;
    // Small things are named only when the view is close enough to read them.
    const big =
      ob.kind === "square" ||
      ob.kind === "keep" ||
      ob.kind === "palace" ||
      ob.kind === "temple" ||
      ob.kind === "gate";
    if (!big && vp.ppm < 0.5) continue;
    if (vp.ppm < 0.18) continue;
    const p: P = [
      q[0],
      q[1] - (ob.size ? (Math.max(ob.size[0], ob.size[1]) * vp.ppm) / 2 + 8 : 10),
    ];
    if (!free(p)) continue;
    placed.push(p);
    let nm = o.names.get(ob.id) ?? String(ob.props["name"] ?? "");
    if (v.state === "ruined" || v.state === "overgrown") nm = `${nm} (ruin)`;
    if (nm) label(nm, p, 11);
  }
}

function drawFrame(ctx: Ctx, b: SiteBuild, view: SiteView, vp: SiteViewport, title: string): void {
  const km = niceLength(110 / vp.ppm);
  const bw = km * vp.ppm;
  const bx = 16;
  const by = vp.h - 18;
  ctx.fillStyle = "rgba(247,243,232,0.9)";
  ctx.fillRect(bx - 8, by - 20, bw + 76, 34);
  ctx.fillStyle = "#2d2a24";
  ctx.fillRect(bx, by, bw, 3);
  ctx.fillRect(bx, by - 4, 2, 8);
  ctx.fillRect(bx + bw - 2, by - 4, 2, 8);
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(km >= 1000 ? `${km / 1000} km` : `${km} m`, bx + bw + 8, by + 3);
  ctx.fillText("N ↑", bx, by - 8);
  ctx.font = "700 16px system-ui, sans-serif";
  const t = `${title}  ·  ${view.year >= 0 ? "now" : `${(-view.year).toLocaleString("en")} years ago`}`;
  const w = ctx.measureText(t).width;
  ctx.fillStyle = "rgba(247,243,232,0.92)";
  ctx.fillRect(12, 12, w + 20, 30);
  ctx.fillStyle = "#2d2a24";
  ctx.fillText(t, 22, 33);
  void b;
}

function niceLength(m: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  const k = m / p;
  return (k >= 5 ? 5 : k >= 2 ? 2 : 1) * p;
}

// ---- Picking ---------------------------------------------------------------------------------------------------------------

const PICK_ORDER = [
  "landmark",
  "building",
  "gate",
  "tower",
  "bridge",
  "wall",
  "street",
  "district",
] as const;

/** The object under a point of the map (metres), if any. `slackM` is how far off still counts. */
export function pickAt(view: SiteView, p: P, slackM: number, layer: SiteLayer): ViewObject | null {
  let best: { v: ViewObject; rank: number; d: number } | null = null;
  const consider = (v: ViewObject, rank: number, d: number): void => {
    if (!best || rank < best.rank || (rank === best.rank && d < best.d)) best = { v, rank, d };
  };
  for (const v of view.objects) {
    const o = v.o;
    if (o.kind === "tree" || o.kind === "field") continue;
    if (layer === "districts") {
      if (o.kind === "district" && o.points && pointInPoly(p, o.points)) consider(v, 0, 0);
      continue;
    }
    if (o.kind === "district") continue;
    if (o.geom === "point" && o.at) {
      const r = o.size ? Math.max(o.size[0], o.size[1]) / 2 : 3;
      const dx = p[0] - o.at[0];
      const dy = p[1] - o.at[1];
      const c = Math.cos(-(o.angle ?? 0));
      const s = Math.sin(-(o.angle ?? 0));
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      const hw = (o.size ? o.size[0] : 6) / 2 + slackM;
      const hd = (o.size ? o.size[1] : 6) / 2 + slackM;
      if (o.kind === "square") continue;
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hd)
        consider(
          v,
          o.props["landmark"] === true ? 0 : o.kind === "gate" || o.kind === "tower" ? 2 : 1,
          Math.hypot(dx, dy) / Math.max(1, r),
        );
    } else if (o.points && o.geom === "path") {
      const w = Number(o.props["width"] ?? o.props["thickness"] ?? 4);
      const d = toPath(p, o.points);
      if (d <= w / 2 + slackM)
        consider(
          v,
          o.kind === "bridge" || o.kind === "ford"
            ? 3
            : o.kind === "wall"
              ? 4
              : o.kind === "street"
                ? 5
                : 3,
          d,
        );
    }
  }
  void PICK_ORDER;
  return (best as { v: ViewObject } | null)?.v ?? null;
}
