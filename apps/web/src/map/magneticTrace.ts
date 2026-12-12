/**
 * The page's side of the magnetic lasso (stage 71): which picture is under the line, where a
 * position is in that picture's pixels, and the live line from the last point to the pointer,
 * asked of the worker (`findAreas/worker.ts`, request "wire") one at a time, the newest pointer
 * winning. The points it settles on are handed to the page, which adds them to the sketch.
 */
import type { Position, View } from "@frontier/geo";
import type { Point } from "./gesture.ts";
import type { MapImage } from "@frontier/schema";
import { openPicture, wireTo } from "./findAreas/client.ts";
import type { Px } from "./findAreas/contour.ts";
import { type ImageFrame, toPosition, toPx } from "./findAreas/frame.ts";
import { settleAt } from "./magnetic.ts";

export interface TracePicture {
  image: MapImage;
  url: string;
}

interface Opened extends TracePicture {
  frame: ImageFrame | null;
  failed: boolean;
}

/** How far (screen pixels) the pointer looks for an edge, at first; the Reach slider changes it. */
export const DEFAULT_REACH = 12;
export const REACH_RANGE = [4, 40] as const;

/** Turns (dx, dy) about the origin by `deg` clockwise, on a screen-like map (y down). */
function turn([dx, dy]: Position, deg: number): Position {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [dx * c - dy * s, dx * s + dy * c];
}

/** A picture's pixel, from a position: a turned picture (flat maps) is turned back first. */
export function positionToPx(image: MapImage, frame: ImageFrame, p: Position): Px | null {
  let q = p;
  if (!frame.sphere && image.rotate) {
    const [x0, y0, x1, y1] = frame.extent;
    const mid: Position = [(x0 + x1) / 2, (y0 + y1) / 2];
    const t = turn([p[0] - mid[0], p[1] - mid[1]], -image.rotate);
    q = [mid[0] + t[0], mid[1] + t[1]];
  }
  if (frame.sphere) {
    let lon = q[0];
    while (lon < frame.extent[0]) lon += 360;
    while (lon >= frame.extent[0] + 360) lon -= 360;
    q = [lon, q[1]];
  }
  const px = toPx(frame, q);
  if (px[0] < -0.5 || px[1] < -0.5 || px[0] > frame.w - 0.5 || px[1] > frame.h - 0.5) return null;
  return px;
}

/** A position, from a picture's pixel: the inverse of `positionToPx`. */
export function pxToPosition(image: MapImage, frame: ImageFrame, px: Px): Position {
  const q = toPosition(frame, px);
  if (frame.sphere || !image.rotate) return q;
  const [x0, y0, x1, y1] = frame.extent;
  const mid: Position = [(x0 + x1) / 2, (y0 + y1) / 2];
  const t = turn([q[0] - mid[0], q[1] - mid[1]], image.rotate);
  return [mid[0] + t[0], mid[1] + t[1]];
}

interface Ask {
  view: View;
  at: Point;
  reach: number;
  straight: boolean;
}

export class MagneticTrace {
  private pictures: Opened[] = [];
  private sphere = false;
  /** The live line: positions after the sketch's last point, the last where the pointer stuck. */
  wire: Position[] = [];
  /** The sketch's length at each point laid down (by a click, or by itself), first to last. */
  anchors: number[] = [];
  /** Where the pointer is on the screen, for the reach ring. */
  pointer: Point | null = null;
  private busy = false;
  private next: Ask | null = null;
  private generation = 0;

  constructor(
    private readonly onChange: () => void,
    /** The sketch now, and a way to add points to it. */
    private readonly sketch: { now: () => Position[]; add: (points: Position[]) => void },
  ) {}

  /** The pictures shown, topmost last: those not yet looked at are opened. */
  setPictures(list: readonly TracePicture[], sphere: boolean): void {
    this.sphere = sphere;
    const kept = new Map(this.pictures.map((p) => [p.image.id + p.url, p]));
    this.pictures = list.map((t) => {
      const was = kept.get(t.image.id + t.url);
      if (was) return { ...was, image: t.image };
      const opened: Opened = { ...t, frame: null, failed: false };
      const round = sphere && t.image.extent[2] - t.image.extent[0] >= 359.999;
      openPicture({ type: "open", url: t.url, round }).then(
        (o) => {
          opened.frame = { extent: opened.image.extent, sphere, w: o.w, h: o.h };
          this.onChange();
        },
        () => {
          opened.failed = true;
          this.onChange();
        },
      );
      return opened;
    });
  }

  /** Whether any picture shown can be read. */
  get readable(): boolean {
    return this.pictures.some((p) => p.frame);
  }
  /** Whether a picture is still being looked at. */
  get reading(): boolean {
    return this.pictures.some((p) => !p.frame && !p.failed);
  }

  /** Starts again: no live line, no points laid down. */
  reset(): void {
    this.generation++;
    this.wire = [];
    this.anchors = [];
    this.next = null;
  }

  /** The topmost picture with a position in it, with its frame and the pixel there. */
  private pictureAt(p: Position): { pic: Opened; frame: ImageFrame; px: Px } | null {
    for (let i = this.pictures.length - 1; i >= 0; i--) {
      const pic = this.pictures[i]!;
      if (!pic.frame) continue;
      const frame = { ...pic.frame, extent: pic.image.extent, sphere: this.sphere };
      const px = positionToPx(pic.image, frame, p);
      if (px) return { pic, frame, px };
    }
    return null;
  }

  /** Screen pixels to the working copy's pixels, near a pixel of a picture. */
  private toPicturePixels(
    view: View,
    under: ReturnType<MagneticTrace["pictureAt"]>,
    screen: number,
  ) {
    if (!under) return screen;
    const { pic, frame, px } = under;
    const a = view.project(pxToPosition(pic.image, frame, px));
    const b = view.project(pxToPosition(pic.image, frame, [px[0] + 1, px[1]]));
    const k = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 1;
    return Math.min(200, screen / Math.max(1e-3, k));
  }

  /**
   * Where a line starts: the edge within reach of the press, or the press itself with no picture
   * there. Null off the globe.
   */
  async start(view: View, at: Point, reach: number): Promise<Position | null> {
    const p = view.unproject(at.x, at.y);
    if (!p) return null;
    const under = this.pictureAt(p);
    if (!under) return p;
    try {
      const r = await wireTo({
        type: "wire",
        url: under.pic.url,
        from: under.px,
        to: under.px,
        reach: this.toPicturePixels(view, under, reach),
        straight: false,
        eps: 0.6,
      });
      return pxToPosition(under.pic.image, under.frame, r.to);
    } catch {
      return p;
    }
  }

  /**
   * The line from `from` to `to` along the edges, both left out, for closing a zone back to its
   * first point. A straight run when they lie in different pictures or in none.
   */
  async between(from: Position, to: Position): Promise<Position[]> {
    const a = this.pictureAt(from);
    const bPx = a ? positionToPx(a.pic.image, a.frame, to) : null;
    if (!a || !bPx) return [];
    try {
      const r = await wireTo({
        type: "wire",
        url: a.pic.url,
        from: a.px,
        to: bPx,
        reach: 0,
        straight: false,
        eps: 0.6,
      });
      return r.points.slice(1, -1).map((q) => pxToPosition(a.pic.image, a.frame, q));
    } catch {
      return [];
    }
  }

  /**
   * The pointer moved: the live line is asked for again, from the sketch's last point. With
   * `straight` (Alt held) it runs straight to the pointer. Points settle by themselves as the line
   * grows long.
   */
  follow(view: View, at: Point, reach: number, straight: boolean): void {
    this.pointer = at;
    this.next = { view, at, reach, straight };
    if (!this.busy) void this.ask();
  }

  private async ask(): Promise<void> {
    const job = this.next;
    this.next = null;
    if (!job) return;
    const sketch = this.sketch.now();
    const last = sketch[sketch.length - 1];
    const target = job.view.unproject(job.at.x, job.at.y);
    if (!last || !target) {
      this.wire = [];
      this.onChange();
      return;
    }
    const under = this.pictureAt(last);
    const goal = under ? positionToPx(under.pic.image, under.frame, target) : null;
    if (!under || !goal || job.straight) {
      this.wire = [target];
      this.onChange();
      return;
    }
    const generation = this.generation;
    this.busy = true;
    try {
      const r = await wireTo({
        type: "wire",
        url: under.pic.url,
        from: under.px,
        to: goal,
        reach: this.toPicturePixels(job.view, under, job.reach),
        straight: false,
        eps: 0.6,
      });
      if (generation !== this.generation) return;
      // The line's first point is the sketch's last: it is not drawn twice.
      let wire = r.points.slice(1).map((q) => pxToPosition(under.pic.image, under.frame, q));
      const screen = [last, ...wire].map((q) => job.view.project(q));
      if (screen.every((q) => q)) {
        const k = settleAt(screen as [number, number][]);
        if (k !== null) {
          // [last, ...wire][k] is wire[k - 1]: the points up to it settle.
          this.sketch.add(wire.slice(0, k));
          this.anchors.push(this.sketch.now().length);
          wire = wire.slice(k);
        }
      }
      this.wire = wire;
      this.onChange();
    } catch {
      this.wire = [target];
      this.onChange();
    } finally {
      this.busy = false;
      if (this.next) void this.ask();
    }
  }

  /** The live line now, settled: no answer still on its way will change it. */
  settle(): Position[] {
    this.generation++;
    this.next = null;
    const wire = this.wire;
    this.wire = [];
    return wire;
  }

  /**
   * A click or tap: the line from the sketch's last point to the edge within reach of `at`, its
   * first point left out, its last where it stuck. Straight with `straight` or with no picture.
   */
  async lineTo(view: View, at: Point, reach: number, straight: boolean): Promise<Position[]> {
    this.settle();
    const sketch = this.sketch.now();
    const last = sketch[sketch.length - 1];
    const target = view.unproject(at.x, at.y);
    if (!target) return [];
    if (!last) return [target];
    const under = this.pictureAt(last);
    const goal = under ? positionToPx(under.pic.image, under.frame, target) : null;
    if (!under || !goal || straight) return [target];
    try {
      const r = await wireTo({
        type: "wire",
        url: under.pic.url,
        from: under.px,
        to: goal,
        reach: this.toPicturePixels(view, under, reach),
        straight: false,
        eps: 0.6,
      });
      return r.points.slice(1).map((q) => pxToPosition(under.pic.image, under.frame, q));
    } catch {
      return [target];
    }
  }

  /** The pictures' own images, for the loupe, loaded once each. */
  private images = new Map<string, HTMLImageElement>();

  /**
   * What the loupe shows round a point of the screen (stage 71, phone): the part of the picture
   * under the finger, `zoom` times larger, to fill a circle of radius `r`. Null with no picture
   * there, or while its image loads.
   */
  loupe(
    view: View,
    at: Point,
    r: number,
    zoom: number,
  ): { image: HTMLImageElement; sx: number; sy: number; sw: number; sh: number } | null {
    const p = view.unproject(at.x, at.y);
    const under = p ? this.pictureAt(p) : null;
    if (!under) return null;
    let image = this.images.get(under.pic.url);
    if (!image) {
      image = new Image();
      image.onload = () => this.onChange();
      image.src = under.pic.url;
      this.images.set(under.pic.url, image);
    }
    if (!image.complete || image.naturalWidth === 0) return null;
    const k = image.naturalWidth / under.frame.w;
    const perPx = this.toPicturePixels(view, under, 1);
    const half = (r / zoom) * perPx * k;
    return {
      image,
      sx: (under.px[0] + 0.5) * k - half,
      sy: (under.px[1] + 0.5) * k - half,
      sw: 2 * half,
      sh: 2 * half,
    };
  }

  /** Backspace: the sketch back to the point laid down before the last one. */
  takeBack(sketch: Position[]): Position[] {
    this.wire = [];
    while (this.anchors.length > 0 && this.anchors[this.anchors.length - 1]! >= sketch.length) {
      this.anchors.pop();
    }
    return sketch.slice(0, this.anchors[this.anchors.length - 1] ?? 0);
  }
}
