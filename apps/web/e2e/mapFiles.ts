import { deflateSync } from "node:zlib";
import {
  type Rgba,
  heightMap,
  landAt,
  lineArtMap,
  makeRgba,
  paintedMap,
} from "../src/pages/wizard/tools/samplePictures.ts";

/** An RGB PNG of made-up map pictures, for the map-file import tests. */
export function pngOfRgba(p: Rgba): Buffer {
  const { width: w, height: h, data } = p;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = data[(y * w + x) * 4]!;
      raw[o + 1] = data[(y * w + x) * 4 + 1]!;
      raw[o + 2] = data[(y * w + x) * 4 + 2]!;
    }
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const v of b) c = table[(c ^ v) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, d: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const body = Buffer.concat([Buffer.from(type), d]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const paintedPng = (w = 400, h = 200): Buffer => pngOfRgba(paintedMap(w, h));
export const lineArtPng = (w = 400, h = 200): Buffer => pngOfRgba(lineArtMap(w, h));
export const heightPng = (w = 400, h = 200): Buffer => pngOfRgba(heightMap(w, h));
/** A plain white-on-black land mask of the same two continents, or of the second one only. */
export const maskPng = (w = 400, h = 200, only?: "a" | "b"): Buffer =>
  pngOfRgba(
    makeRgba(w, h, (x, y) => {
      const l = landAt(x, y, w, h);
      return l && (!only || l === only) ? [255, 255, 255] : [0, 0, 0];
    }),
  );
