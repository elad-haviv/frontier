/**
 * What the map needs to know to paint and to show locked areas: the contract between the map and
 * the brush (`MapPaint`), the hatched overlay for locked cells, and the size of the brush's ring.
 * Pure, so it is tested without a browser.
 */
import type { PixelBuffer, Vec3 } from "../../../wizard/index.ts";

/** What the map hands to the brush while the pointer paints. */
export interface MapPaint {
  /** Paints on one finger or the mouse; two fingers still pan and zoom. */
  on: boolean;
  /** The brush's radius on the sphere, radians: the ring shows it. */
  radius: number;
  /** A stroke starts (the pointer went down). */
  begin(): void;
  /** The pointer is over this point of the world; `alt` is held. */
  stamp(point: Vec3, alt: boolean): void;
  /** The stroke ended (the pointer went up, was cancelled, or a second finger came down). */
  end(): void;
}

export interface LockMask {
  /** The grid size the cells are on. */
  n: number;
  /** 1 where a locked area covers the cell. */
  cells: Uint8Array;
}

/** Per-cell RGBA for the lock mask: white where locked, black elsewhere. */
export function lockColours(cells: Uint8Array): Uint8ClampedArray {
  const c = new Uint8ClampedArray(cells.length * 4);
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i] ? 255 : 0;
    c[i * 4] = v;
    c[i * 4 + 1] = v;
    c[i * 4 + 2] = v;
    c[i * 4 + 3] = 255;
  }
  return c;
}

/** The stripe width of the hatching, in picture pixels. */
export const HATCH_PX = 4;

/**
 * Draws diagonal stripes into `target` wherever `mask` is white and the picture has anything
 * (alpha): light stripes and dark stripes alternate, so the hatching shows on sea and snow alike.
 * `scale` is the picture's pixels per CSS pixel, so the stripes keep their look at any size.
 */
export function hatchInto(target: PixelBuffer, mask: PixelBuffer, scale = 1): void {
  const { width: w, height: h, data } = target;
  const stripe = Math.max(2, Math.round(HATCH_PX * scale));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (mask.data[o]! < 128 || data[o + 3]! === 0) continue;
      const light = Math.floor((x + y) / stripe) % 2 === 0;
      if (light) {
        data[o] = data[o]! * 0.45 + 255 * 0.55;
        data[o + 1] = data[o + 1]! * 0.45 + 255 * 0.55;
        data[o + 2] = data[o + 2]! * 0.45 + 255 * 0.55;
      } else {
        data[o] = data[o]! * 0.55;
        data[o + 1] = data[o + 1]! * 0.55;
        data[o + 2] = data[o + 2]! * 0.55;
      }
    }
  }
}

/**
 * The ring that shows the brush's footprint under the pointer, in CSS pixels: a circle on the
 * globe (at its middle; the sphere foreshortens it toward the rim, which is not drawn), and on
 * the flat map an ellipse, wider the nearer a pole, as a circle on the ground really is there.
 */
export function ringSize(
  mode: "globe" | "flat",
  radius: number,
  pixelsPerRadian: number,
  lat: number,
): { rx: number; ry: number } {
  if (mode === "globe") {
    const r = pixelsPerRadian * Math.sin(Math.min(radius, Math.PI / 2));
    return { rx: r, ry: r };
  }
  const ry = pixelsPerRadian * radius;
  return { rx: ry / Math.max(0.2, Math.cos(lat)), ry };
}
