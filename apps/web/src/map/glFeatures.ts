/**
 * Drawing the many plain zones and paths of a map with WebGL (stage 59, part C).
 *
 * The overlay still decides what is drawn, in what order, and where each feature lands for a tap;
 * only the filling and stroking of plain zones and paths is handed here. They are gathered as
 * triangles, with their colours, and drawn in one go when something the canvas draws itself comes
 * next (an image, a patterned zone, a picked feature, the markers): the triangles are drawn on a
 * WebGL canvas of their own and laid onto the features' canvas, so the order of drawing is kept.
 *
 * Fills are cut into triangles by earcut. The triangles of a ring are kept with the ring where
 * the screen is the map moved and scaled (a flat map), or where the ring lies wholly on the side of
 * the ball in view; elsewhere they are made again for each drawing.
 */
import earcut from "earcut";
import { capOf, type Point, type Position } from "@frontier/geo";

/** Gathers triangles to draw with WebGL, and lays them onto a 2D canvas. */
export interface GlLayer {
  /** Starts a drawing of `width` by `height` screen pixels, at `ratio` device pixels to each. */
  begin(width: number, height: number, ratio: number): void;
  /** Fills a polygon: its points on the screen, and its triangles as index triples. */
  fill(points: readonly Point[], triangles: ArrayLike<number>, colour: Rgba): void;
  /** Strokes a line `width` pixels wide, joined and capped round enough to pass for the canvas's. */
  stroke(line: readonly Point[], width: number, colour: Rgba): void;
  /** Draws what was gathered onto `ctx` (in device pixels), and starts afresh. */
  flush(ctx: CanvasRenderingContext2D): void;
  /** Whether the layer can draw: false once its WebGL context is lost. */
  readonly usable: boolean;
}

/** A colour as red, green, blue and alpha, each 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** `#rrggbb` or `#rrggbbaa` as a colour, times `opacity`; null for any other way of writing one. */
export function rgbaOf(colour: string, opacity = 1): Rgba | null {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(colour);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const a = m[2] === undefined ? 1 : parseInt(m[2], 16) / 255;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a * opacity];
}

const VERTEX = `#version 300 es
in vec2 a_p;
in vec4 a_c;
uniform vec2 u_size;
out vec4 v_c;
void main() {
  v_c = a_c;
  gl_Position = vec4(a_p.x / u_size.x * 2.0 - 1.0, 1.0 - a_p.y / u_size.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 v_c;
out vec4 o;
void main() { o = v_c; }`;

/** Whether WebGL is drawn by the processor rather than a graphics card: slower than a canvas. */
const SOFTWARE = /swiftshader|llvmpipe|software|basic render|mesa offscreen/i;

/**
 * Where it is wanted: a WebGL layer, or null to draw everything on the canvas. Off where WebGL is
 * missing or drawn in software; `localStorage["frontier.glMap"]` set to "on" or "off" overrides.
 */
export function makeGlLayer(): GlLayer | null {
  let wanted: string | null = null;
  try {
    wanted = window.localStorage.getItem("frontier.glMap");
  } catch {
    // No storage: the default.
  }
  if (wanted === "off") return null;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return null;
  if (wanted !== "on") {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "",
    );
    if (SOFTWARE.test(renderer)) return null;
  }
  const program = link(gl);
  if (!program) return null;
  return new Layer(canvas, gl, program);
}

function link(gl: WebGL2RenderingContext): WebGLProgram | null {
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const v = shader(gl.VERTEX_SHADER, VERTEX);
  const f = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!v || !f) return null;
  const program = gl.createProgram()!;
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.bindAttribLocation(program, 0, "a_p");
  gl.bindAttribLocation(program, 1, "a_c");
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Each vertex: x and y as floats, then the colour as four bytes, premultiplied. */
const STRIDE = 12;

class Layer implements GlLayer {
  private data = new ArrayBuffer(STRIDE * 65536);
  private floats = new Float32Array(this.data);
  private words = new Uint32Array(this.data);
  private count = 0;
  private width = 1;
  private height = 1;
  private lost = false;
  private readonly buffer: WebGLBuffer;
  private readonly size: WebGLUniformLocation;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
    program: WebGLProgram,
  ) {
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.buffer = gl.createBuffer()!;
    this.size = gl.getUniformLocation(program, "u_size")!;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, STRIDE, 8);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  get usable(): boolean {
    return !this.lost && !this.gl.isContextLost();
  }

  begin(width: number, height: number, ratio: number): void {
    this.count = 0;
    this.width = width;
    this.height = height;
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  /** Room for `n` more vertices. */
  private room(n: number): void {
    const need = (this.count + n) * STRIDE;
    if (need <= this.data.byteLength) return;
    let size = this.data.byteLength;
    while (size < need) size *= 2;
    const next = new ArrayBuffer(size);
    new Uint8Array(next).set(new Uint8Array(this.data, 0, this.count * STRIDE));
    this.data = next;
    this.floats = new Float32Array(next);
    this.words = new Uint32Array(next);
  }

  private vertex(x: number, y: number, packed: number): void {
    const at = this.count * 3;
    this.floats[at] = x;
    this.floats[at + 1] = y;
    this.words[at + 2] = packed;
    this.count += 1;
  }

  fill(points: readonly Point[], triangles: ArrayLike<number>, colour: Rgba): void {
    const packed = pack(colour);
    if (packed === 0) return;
    this.room(triangles.length);
    for (let i = 0; i < triangles.length; i++) {
      const p = points[triangles[i]!]!;
      this.vertex(p[0], p[1], packed);
    }
  }

  stroke(line: readonly Point[], width: number, colour: Rgba): void {
    const packed = pack(colour);
    if (packed === 0) return;
    const points = cleaned(line);
    if (points.length < 2) return;
    const closed = points.length > 3 && same(points[0]!, points[points.length - 1]!);
    if (closed) points.pop();
    const n = points.length;
    const half = width / 2;
    // The two sides of the line at each point, mitred (and the mitre kept short at sharp turns).
    const left: Point[] = new Array<Point>(n);
    const right: Point[] = new Array<Point>(n);
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const before = i > 0 ? points[i - 1]! : closed ? points[n - 1]! : null;
      const after = i < n - 1 ? points[i + 1]! : closed ? points[0]! : null;
      const [ax, ay] = before ? unit(before, p) : unit(p, after!);
      const [bx, by] = after ? unit(p, after) : [ax, ay];
      // The normals of the two segments, and the mitre between them.
      let nx = -(ay + by);
      let ny = ax + bx;
      const length = Math.hypot(nx, ny);
      if (length < 1e-6) {
        nx = -ay;
        ny = ax;
      } else {
        nx /= length;
        ny /= length;
      }
      const cos = Math.max(0.5, nx * -ay + ny * ax);
      const reach = half / cos;
      left[i] = [p[0] + nx * reach, p[1] + ny * reach];
      right[i] = [p[0] - nx * reach, p[1] - ny * reach];
    }
    const segments = closed ? n : n - 1;
    this.room(segments * 6 + (closed ? 0 : 2 * CAP * 3));
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % n;
      const [l0, r0, l1, r1] = [left[i]!, right[i]!, left[j]!, right[j]!];
      this.vertex(l0[0], l0[1], packed);
      this.vertex(r0[0], r0[1], packed);
      this.vertex(l1[0], l1[1], packed);
      this.vertex(r0[0], r0[1], packed);
      this.vertex(r1[0], r1[1], packed);
      this.vertex(l1[0], l1[1], packed);
    }
    if (!closed) {
      this.cap(points[0]!, points[1]!, half, packed);
      this.cap(points[n - 1]!, points[n - 2]!, half, packed);
    }
  }

  /** A round cap at `end`, facing away from `inner`. */
  private cap(end: Point, inner: Point, half: number, packed: number): void {
    const [dx, dy] = unit(inner, end);
    const start = Math.atan2(-dx, dy);
    for (let k = 0; k < CAP; k++) {
      const a0 = start + (Math.PI * k) / CAP;
      const a1 = start + (Math.PI * (k + 1)) / CAP;
      this.vertex(end[0], end[1], packed);
      this.vertex(end[0] + Math.cos(a0) * half, end[1] + Math.sin(a0) * half, packed);
      this.vertex(end[0] + Math.cos(a1) * half, end[1] + Math.sin(a1) * half, packed);
    }
  }

  flush(ctx: CanvasRenderingContext2D): void {
    if (this.count === 0) return;
    const gl = this.gl;
    if (!this.usable) {
      this.count = 0;
      return;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.size, this.width, this.height);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Uint8Array(this.data, 0, this.count * STRIDE),
      gl.STREAM_DRAW,
    );
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    this.count = 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
  }
}

/** Triangles in a round cap. */
const CAP = 4;

/** A colour premultiplied by its alpha, as four bytes (red first in memory). */
function pack([r, g, b, a]: Rgba): number {
  const alpha = Math.max(0, Math.min(1, a));
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * alpha * 255);
  return ((Math.round(alpha * 255) << 24) | (byte(b) << 16) | (byte(g) << 8) | byte(r)) >>> 0;
}

const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** The line without points that repeat the one before them. */
function cleaned(line: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of line) if (out.length === 0 || !same(out[out.length - 1]!, p)) out.push(p);
  return out;
}

/** The unit vector from `a` to `b`. */
function unit(a: Point, b: Point): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy) || 1;
  return [dx / length, dy / length];
}

/** Earcut's triangles of one screen polygon. */
export function trianglesOf(points: readonly Point[]): number[] {
  const flat = new Array<number>(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    flat[2 * i] = points[i]![0];
    flat[2 * i + 1] = points[i]![1];
  }
  return earcut(flat);
}

/**
 * The triangles of a flat map's ring, kept with it: moving and scaling the picture changes no
 * triangle.
 */
export function flatTriangles(ring: Position[]): number[] {
  let t = flats.get(ring);
  if (!t) flats.set(ring, (t = trianglesOf(ring as unknown as Point[])));
  return t;
}

const flats = new WeakMap<Position[], number[]>();

const RAD = Math.PI / 180;

/**
 * The triangles of a ring on a globe, kept with it, or null where it cannot be: a ring reaching a
 * quarter of the way round. Made on the plane touching the globe at the ring's middle (where every
 * great circle is a straight line), they stay whole on the ball while the ring is all in view.
 */
export function globeTriangles(ring: Position[]): number[] | null {
  if (globes.has(ring)) return globes.get(ring)!;
  const { centre: c, radius } = capOf(ring);
  let made: number[] | null = null;
  if (radius < 80) {
    // Two directions across the plane at the middle.
    const up: [number, number, number] = Math.abs(c[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const e1 = normal(cross(up, c));
    const e2 = cross(c, e1);
    const plane = ring.map(([lon, lat]): Point => {
      const v = [
        Math.cos(lat * RAD) * Math.cos(lon * RAD),
        Math.cos(lat * RAD) * Math.sin(lon * RAD),
        Math.sin(lat * RAD),
      ] as const;
      const d = v[0] * c[0] + v[1] * c[1] + v[2] * c[2];
      return [
        (v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2]) / d,
        (v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2]) / d,
      ];
    });
    made = trianglesOf(plane);
  }
  globes.set(ring, made);
  return made;
}

const globes = new WeakMap<Position[], number[] | null>();

type Vector = readonly [number, number, number];
const cross = (a: Vector, b: Vector): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normal = (v: Vector): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/**
 * Whether a ring lies wholly on the side of the ball in view, centred at `lon`, `lat`: then its
 * kept triangles can be used, projected point by point.
 */
export function wholeInView(ring: Position[], lon: number, lat: number): boolean {
  const { centre: c, radius } = capOf(ring);
  const m = [
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
    Math.sin(lat * RAD),
  ];
  const angle =
    Math.acos(Math.max(-1, Math.min(1, m[0]! * c[0] + m[1]! * c[1] + m[2]! * c[2]))) / RAD;
  return angle + radius < 89;
}
