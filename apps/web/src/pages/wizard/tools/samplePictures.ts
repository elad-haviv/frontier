/**
 * Made-up map pictures for the tests (unit and browser): a painted-style coloured map with
 * lettering, a title box and a compass rose, a line-art map, and a matching height map. Nothing
 * here is anyone's real map. Each is `width` by `height` RGBA bytes, two continents on a sea.
 */

export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

type Colour = readonly [number, number, number];

const hash = (x: number, y: number): number => {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

export function makeRgba(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Colour,
): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  return { width, height, data };
}

/** Where the land is on a 200 by 100 picture: continent "a" (west), "b" (east) or open sea. */
export function landAt(x: number, y: number, w = 200, h = 100): "a" | "b" | null {
  const u = (x / w) * 200;
  const v = (y / h) * 100;
  if (((u - 60) / 35) ** 2 + ((v - 50) / 28) ** 2 < 1) return "a";
  if (((u - 150) / 25) ** 2 + ((v - 40) / 18) ** 2 < 1) return "b";
  return null;
}

/** Whether a pixel is on a coast (land with sea beside it). */
const onCoast = (x: number, y: number, w: number, h: number): boolean =>
  landAt(x, y, w, h) !== null &&
  [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(([dx, dy]) => landAt(x + dx!, y + dy!, w, h) === null);

/** Lettering: short dark strokes, like words written over the sea. */
export function inLettering(x: number, y: number, w = 200, h = 100): boolean {
  const u = Math.floor((x / w) * 200);
  const v = Math.floor((y / h) * 100);
  const word = (x0: number, y0: number, n: number) =>
    v >= y0 && v < y0 + 5 && u >= x0 && u < x0 + n * 4 && u % 4 < 2 && (u + v) % 7 !== 0;
  return word(20, 88, 12) || word(110, 78, 9);
}

/** The title box in the top left corner, in cream with dark lettering. */
export const TITLE_BOX = { x0: 4, y0: 3, x1: 56, y1: 15 } as const;

const inTitleBox = (x: number, y: number, w: number, h: number): boolean => {
  const u = (x / w) * 200;
  const v = (y / h) * 100;
  return u >= TITLE_BOX.x0 && u < TITLE_BOX.x1 && v >= TITLE_BOX.y0 && v < TITLE_BOX.y1;
};

const inCompass = (x: number, y: number, w: number, h: number): boolean => {
  const u = (x / w) * 200;
  const v = (y / h) * 100;
  return (
    (Math.abs(u - 182) < 1.2 && Math.abs(v - 86) < 8) ||
    (Math.abs(v - 86) < 1.2 && Math.abs(u - 182) < 8)
  );
};

/** A coloured, painted-style map: textured sea, green and tan land, brown mountains, ink coasts. */
export function paintedMap(width = 200, height = 100): Rgba {
  return makeRgba(width, height, (x, y) => {
    const n = (hash(x, y) - 0.5) * 14;
    if (inTitleBox(x, y, width, height)) {
      const u = Math.floor((x / width) * 200);
      const v = Math.floor((y / height) * 100);
      const ink = v >= 6 && v < 11 && u % 3 < 2 && (u + v) % 5 !== 0 && u > 8 && u < 52;
      return ink ? [70, 50, 30] : [236, 226, 200];
    }
    if (inCompass(x, y, width, height)) return [70, 50, 30];
    if (inLettering(x, y, width, height)) return [70, 50, 30];
    const land = landAt(x, y, width, height);
    if (land && onCoast(x, y, width, height)) return [74, 52, 30];
    if (land) {
      const u = (x / width) * 200;
      const v = (y / height) * 100;
      const mountain = land === "a" && ((u - 48) / 10) ** 2 + ((v - 44) / 12) ** 2 < 1;
      if (mountain) return [122 + n, 90 + n, 62 + n];
      return land === "a" ? [150 + n, 172 + n, 98 + n] : [196 + n, 178 + n, 124 + n];
    }
    return [58 + n, 108 + n, 156 + n + (y / height) * 8];
  });
}

/** Black line art on paper: only the coasts and some hatching inside the land. */
export function lineArtMap(width = 200, height = 100): Rgba {
  return makeRgba(width, height, (x, y) => {
    const land = landAt(x, y, width, height);
    if (land && onCoast(x, y, width, height)) return [20, 20, 20];
    if (land && x % 6 === 0 && y % 2 === 0) return [40, 40, 40];
    if (!land && inLettering(x, y, width, height)) return [30, 30, 30];
    return [244, 240, 232];
  });
}

/** A grey height map of the same two continents: sea dark, land rising to peaks. */
export function heightMap(width = 200, height = 100): Rgba {
  return makeRgba(width, height, (x, y) => {
    const land = landAt(x, y, width, height);
    if (!land) return [30, 30, 30];
    const u = (x / width) * 200;
    const v = (y / height) * 100;
    const [cx, cy, rx, ry] = land === "a" ? [60, 50, 35, 28] : [150, 40, 25, 18];
    const d = Math.sqrt(((u - cx!) / rx!) ** 2 + ((v - cy!) / ry!) ** 2);
    const g = Math.round(95 + (1 - d) * 140);
    return [g, g, g];
  });
}
