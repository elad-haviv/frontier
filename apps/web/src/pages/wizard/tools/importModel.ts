/**
 * The pure parts of importing a picture: turning pixels into one grey channel, finding the sea,
 * the audit of what a picture implies for the world, the preview, and the `ImportRef` that goes
 * into the inputs. Decoding and uploading live in importPicture.ts; this file has no browser in it,
 * so it is tested directly.
 */
import { CRUST_LAND, CRUST_SEA, type ImportRef, importRefSchema } from "../../../wizard/index.ts";
import type { ImportPicture } from "../../../wizard/engine/index.ts";

export type { ImportPicture };

/** The longest side of a picture kept for the world, in pixels. Bigger pictures are scaled down. */
export const MAX_PICTURE_SIDE = 2048;

/** The size a picture is brought to: the same shape, the longest side no more than `max`. */
export function fitSize(
  w: number,
  h: number,
  max = MAX_PICTURE_SIDE,
): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** One grey channel, 0..1, from RGBA bytes (transparent pixels count as black). */
export function greyFromRgba(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    const y = 0.2126 * rgba[i * 4]! + 0.7152 * rgba[i * 4 + 1]! + 0.0722 * rgba[i * 4 + 2]!;
    out[i] = (y * a) / 255;
  }
  return out;
}

/** A short content hash of a picture (its size and 8-bit values), so a changed picture is a changed input. */
export function pictureHash(p: ImportPicture): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  mix(p.width);
  mix(p.width >> 8);
  mix(p.height);
  mix(p.height >> 8);
  for (let i = 0; i < p.pixels.length; i++) mix(Math.round(p.pixels[i]! * 255));
  return `${(h >>> 0).toString(16).padStart(8, "0")}-${p.width}x${p.height}`;
}

// ---- The part of the globe a picture covers ------------------------------------------------------------

export interface Box {
  latMinDeg: number;
  latMaxDeg: number;
  lonMinDeg: number;
  lonMaxDeg: number;
}

export const WORLD_BOX: Readonly<Box> = {
  latMinDeg: -90,
  latMaxDeg: 90,
  lonMinDeg: -180,
  lonMaxDeg: 180,
};

export const isWholeWorld = (b: Box): boolean =>
  b.latMinDeg <= -90 && b.latMaxDeg >= 90 && b.lonMaxDeg - b.lonMinDeg >= 360;

/** Why a box cannot be used, or null. */
export function boxProblem(b: Box): string | null {
  const nums = [b.latMinDeg, b.latMaxDeg, b.lonMinDeg, b.lonMaxDeg];
  if (nums.some((n) => !Number.isFinite(n))) return "Fill in all four edges.";
  if (b.latMinDeg < -90 || b.latMaxDeg > 90) return "Latitude goes from −90 to 90.";
  if (b.latMaxDeg - b.latMinDeg < 1) return "The south edge must be below the north edge.";
  if (b.lonMinDeg < -180 || b.lonMaxDeg > 180) return "Longitude goes from −180 to 180.";
  if (b.lonMaxDeg - b.lonMinDeg < 1) return "The west edge must be left of the east edge.";
  return null;
}

/** The share of the globe's area a box covers, 0..1. */
export function boxShare(b: Box): number {
  const d = Math.PI / 180;
  const band = (Math.sin(b.latMaxDeg * d) - Math.sin(b.latMinDeg * d)) / 2;
  return band * ((b.lonMaxDeg - b.lonMinDeg) / 360);
}

// ---- Finding the sea -----------------------------------------------------------------------------------

/** The weight of each pixel row: the area it stands for on the sphere (cos of its latitude). */
function rowWeights(h: number, box: Box): Float64Array {
  const w = new Float64Array(h);
  const d = Math.PI / 180;
  for (let y = 0; y < h; y++) {
    const lat = box.latMaxDeg - ((y + 0.5) / h) * (box.latMaxDeg - box.latMinDeg);
    w[y] = Math.max(0.0005, Math.cos(lat * d));
  }
  return w;
}

/**
 * The grey that stands for the sea's surface, found from the picture: the sea is usually the
 * biggest flat plateau of dark values, so the answer is just above the top of that peak of the
 * histogram. A picture with no clear peak gets the grey that has 70% of the area below it.
 */
export function detectSeaGrey(p: ImportPicture, box: Box = WORLD_BOX): number {
  const bins = new Float64Array(256);
  const rows = rowWeights(p.height, box);
  let total = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const b = Math.min(255, Math.max(0, Math.round(p.pixels[y * p.width + x]! * 255)));
      bins[b] = bins[b]! + rows[y]!;
      total += rows[y]!;
    }
  }
  if (total === 0) return 0.5;
  let peak = 0;
  for (let b = 1; b < 256; b++) if (bins[b]! > bins[peak]!) peak = b;
  if (bins[peak]! / total >= 0.06 && peak < 128) {
    let top = peak;
    while (top < 255 && bins[top + 1]! > bins[peak]! * 0.2) top++;
    return Math.min(1, (top + 1) / 255);
  }
  let run = 0;
  for (let b = 0; b < 256; b++) {
    run += bins[b]!;
    if (run / total >= 0.7) return Math.min(1, (b + 1) / 255);
  }
  return 0.5;
}

/** The sea level, in metres, at which the grey `seaGrey` of a picture from `blackM` to `whiteM` stands. */
export const seaLevelFor = (blackM: number, whiteM: number, seaGrey: number): number =>
  Math.round(blackM + seaGrey * (whiteM - blackM)) || 0;

/** The grey that stands for 0 m in a picture from `blackM` to `whiteM`, clamped into 0..1. */
export const greyForMetres = (blackM: number, whiteM: number, metres: number): number =>
  whiteM === blackM ? 0.5 : Math.min(1, Math.max(0, (metres - blackM) / (whiteM - blackM)));

// ---- The ImportRef ----------------------------------------------------------------------------------------

export interface RefSettings {
  kind: "landmask" | "heightmap";
  assetId: string;
  name: string;
  hash: string;
  box: Box;
  threshold: number;
  blackM: number;
  whiteM: number;
  seaGrey: number;
  smooth: boolean;
}

/** The reference the inputs keep for a picture. A height map's threshold is its sea grey. */
export function makeRef(s: RefSettings): ImportRef {
  const common = { assetId: s.assetId, name: s.name, hash: s.hash, smooth: s.smooth, ...s.box };
  return importRefSchema.parse(
    s.kind === "landmask"
      ? { ...common, kind: "landmask", threshold: s.threshold }
      : {
          ...common,
          kind: "heightmap",
          minM: s.blackM,
          maxM: s.whiteM,
          seaGrey: s.seaGrey,
          threshold: s.seaGrey,
        },
  );
}

/** The land mask a height map implies: the same picture, land where it is above the sea grey. */
export function maskFromHeightmap(ref: ImportRef): ImportRef {
  return importRefSchema.parse({
    ...ref,
    kind: "landmask",
    threshold: ref.seaGrey ?? ref.threshold,
    smooth: true,
  });
}

/** The settings a reference was made from, to open the dialog on it again. */
export function settingsOf(ref: ImportRef): Omit<RefSettings, "hash" | "name" | "assetId"> {
  return {
    kind: ref.kind,
    box: {
      latMinDeg: ref.latMinDeg,
      latMaxDeg: ref.latMaxDeg,
      lonMinDeg: ref.lonMinDeg,
      lonMaxDeg: ref.lonMaxDeg,
    },
    threshold: ref.threshold,
    blackM: ref.minM,
    whiteM: ref.maxM,
    seaGrey: ref.seaGrey ?? ref.threshold,
    smooth: ref.smooth ?? ref.kind === "heightmap",
  };
}

// ---- The audit -------------------------------------------------------------------------------------------------

export interface AuditItem {
  id: string;
  /** What it says, with the number in it. */
  text: string;
  /** "warn": probably not what you want; "note": worth knowing; "ok": plain fact. */
  level: "ok" | "note" | "warn";
}

export interface AuditInput {
  kind: "landmask" | "heightmap";
  box: Box;
  threshold: number;
  seaGrey: number;
  blackM: number;
  whiteM: number;
}

const fmtPct = (v: number): string => `${(v * 100).toFixed(v > 0 && v < 0.001 ? 2 : 1)}%`;
const fmtM = (m: number): string =>
  `${m < 0 ? "−" : ""}${Math.abs(Math.round(m)).toLocaleString("en")} m`;

/** The share of the part the picture covers that reads as land at this cut (by area, not by pixels). */
export function landShare(p: ImportPicture, box: Box, cut: number): number {
  const rows = rowWeights(p.height, box);
  let total = 0;
  let land = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      total += rows[y]!;
      if (p.pixels[y * p.width + x]! > cut) land += rows[y]!;
    }
  }
  return total > 0 ? land / total : 0;
}

/**
 * What a picture implies for the world, in a few lines with their numbers. It reads the picture
 * only: nothing is fixed for you (the spec's "audit, no auto-fix").
 */
export function auditImport(p: ImportPicture, a: AuditInput): AuditItem[] {
  const { width: w, height: h, pixels } = p;
  const cut = a.kind === "landmask" ? a.threshold : a.seaGrey;
  const rows = rowWeights(h, a.box);
  let total = 0;
  let land = 0;
  let lo = 1;
  let hi = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = pixels[y * w + x]!;
      total += rows[y]!;
      if (v > cut) land += rows[y]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const out: AuditItem[] = [];
  const share = total > 0 ? land / total : 0;
  const covered = boxShare(a.box);
  out.push({
    id: "land",
    text:
      covered >= 0.999
        ? `Land covers ${fmtPct(share)} of the world.`
        : `Land covers ${fmtPct(share)} of the part the picture covers (${fmtPct(covered)} of the world).`,
    level: share < 0.05 || share > 0.7 ? "note" : "ok",
  });

  if (a.kind === "heightmap") {
    const span = a.whiteM - a.blackM;
    out.push({ id: "highest", text: `Highest point: ${fmtM(a.blackM + hi * span)}.`, level: "ok" });
    out.push({ id: "lowest", text: `Lowest point: ${fmtM(a.blackM + lo * span)}.`, level: "ok" });

    // Banding: land pixels that are exactly as grey as all four neighbours sit on a flat step.
    let flat = 0;
    let landPixels = 0;
    const levels = new Set<number>();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = pixels[y * w + x]!;
        if (v <= cut) continue;
        landPixels++;
        const q = Math.round(v * 255);
        levels.add(q);
        const same = (xx: number, yy: number) =>
          xx < 0 || yy < 0 || xx >= w || yy >= h || Math.round(pixels[yy * w + xx]! * 255) === q;
        if (same(x - 1, y) && same(x + 1, y) && same(x, y - 1) && same(x, y + 1)) flat++;
      }
    }
    const step = Math.abs(span) / 255;
    const flatShare = landPixels > 0 ? flat / landPixels : 0;
    out.push({
      id: "flat",
      text:
        landPixels === 0
          ? "No land above the sea grey, so there is nothing to check for steps."
          : `${fmtPct(flatShare)} of the land is exactly flat, with ${levels.size} grey levels in use. An 8-bit picture steps ${fmtM(step)} at a time.`,
      level: flatShare > 0.25 || step > 40 ? "warn" : "ok",
    });
  }

  // The poles, where a flat map is stretched most: read the top and bottom 2% of rows.
  const poleRows = Math.max(1, Math.round(h * 0.02));
  const poleShare = (from: number): number => {
    let n = 0;
    let c = 0;
    for (let y = from; y < from + poleRows; y++) {
      for (let x = 0; x < w; x++) {
        n++;
        if (pixels[y * w + x]! > cut) c++;
      }
    }
    return n > 0 ? c / n : 0;
  };
  const reachesNorth = a.box.latMaxDeg >= 89.5;
  const reachesSouth = a.box.latMinDeg <= -89.5;
  const pole = (id: string, name: string, reaches: boolean, from: number) => {
    if (!reaches) {
      out.push({
        id,
        text: `The picture stops short of the ${name} pole; there it stays generated.`,
        level: "ok",
      });
      return;
    }
    const s = poleShare(from);
    out.push({
      id,
      text: `Near the ${name} pole: ${
        s === 0 ? "no land" : s < 0.3 ? "mostly sea" : s > 0.7 ? "mostly land" : "land and sea"
      } (${Math.round(s * 100)}% land).`,
      level: s >= 0.5 ? "note" : "ok",
    });
  };
  pole("north", "north", reachesNorth, 0);
  pole("south", "south", reachesSouth, h - poleRows);
  return out;
}

// ---- The preview ---------------------------------------------------------------------------------------------------

/**
 * RGBA pixels for the dialog's preview, `width` wide in the picture's own shape. A mask shows land
 * and sea in the crust colours; a height map shows its greys, with everything below the sea grey
 * tinted blue. `cut` is the threshold (mask) or the sea grey (height map).
 */
export function previewPixels(
  p: ImportPicture,
  kind: "landmask" | "heightmap",
  cut: number,
  width = 320,
): { width: number; height: number; data: Uint8ClampedArray } {
  const outW = Math.max(1, Math.min(width, p.width));
  const outH = Math.max(1, Math.round((outW * p.height) / p.width));
  const data = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(p.height - 1, Math.floor(((y + 0.5) / outH) * p.height));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(p.width - 1, Math.floor(((x + 0.5) / outW) * p.width));
      const v = p.pixels[sy * p.width + sx]!;
      const o = (y * outW + x) * 4;
      const g = Math.round(v * 255);
      const [r, gr, b] =
        kind === "landmask"
          ? v > cut
            ? CRUST_LAND
            : CRUST_SEA
          : v > cut
            ? [g, g, g]
            : [Math.round(g * 0.35), Math.round(g * 0.5 + 30), Math.round(g * 0.6 + 70)];
      data[o] = r!;
      data[o + 1] = gr!;
      data[o + 2] = b!;
      data[o + 3] = 255;
    }
  }
  return { width: outW, height: outH, data };
}
