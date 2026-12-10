/**
 * The frame around what is picked on the map (stage 58, docs/designs/stage-58-shape-editing.md):
 * whole paths, zones, markers and labels, or, in points, the points picked. A corner sizes it
 * keeping its proportions (Shift stretches, Alt sizes about the pivot), a side stretches it one
 * way, the round knob turns it about the pivot (Shift: steps of 15°), and the pivot itself can be
 * dragged. The frame stays upright on the screen and fits what it goes round again after each
 * change. Moving is not the frame's: a drag on what is picked moves it, as before.
 */
import { makeView, type Point, type Position, sizeAbout, turnAbout } from "@frontier/geo";
import type { MapFile } from "@frontier/schema";
import { type PointerEvent as ReactPointerEvent, type RefObject, useRef, useState } from "react";
import { type Drawn, type Picked, type Pull, reshapeMap } from "../../map/reshape.ts";
import { axisAt, type ShapeEdit } from "../../map/useShapeEdit.ts";
import "./ShapeFrame.css";

/** The handles at the corners and the middles of the sides, as signs across and down. */
const HANDLES: [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];
const WHERE: Record<string, string> = {
  "-1,-1": "top left corner",
  "0,-1": "top side",
  "1,-1": "top right corner",
  "1,0": "right side",
  "1,1": "bottom right corner",
  "0,1": "bottom side",
  "-1,1": "bottom left corner",
  "-1,0": "left side",
};

type Handle = "turn" | "pivot" | [number, number];

interface Drag {
  handle: Handle;
  map: MapFile;
  drawn: ReadonlyMap<string, Drawn>;
  target: Picked;
  box: [number, number, number, number];
  pivot: Position;
  pivotScreen: Point;
  angle: number;
  pull: Pull | null;
  began: boolean;
}

export function ShapeFrame({
  edit,
  map,
  mapRef,
  view: viewState,
  size,
  phone,
  change,
  beginStep,
}: {
  edit: ShapeEdit;
  map: MapFile;
  mapRef: RefObject<MapFile | null>;
  view: Parameters<typeof makeView>[0];
  size: { width: number; height: number };
  phone: boolean;
  change: (next: MapFile, remember?: boolean) => void;
  beginStep: () => void;
}) {
  const view = makeView(viewState, size.width, size.height);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  /** What the drag has done so far, written by the pointer: an angle or a size. */
  const [said, setSaid] = useState<{ at: Point; words: string } | null>(null);
  const kind = map.space.kind === "sphere" ? "sphere" : "flat";

  const box = edit.frameBox(view);
  const pivot = edit.pivotAt(view);
  const pivotScreen = pivot ? view.project(pivot) : null;
  if (!box || !pivot || !pivotScreen) return null;

  const pad = phone ? 22 : 10;
  const [x0, y0, x1, y1] = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const knobGap = phone ? 44 : 28;
  const handleSize = phone ? 22 : 9;
  const knobSize = phone ? 13 : 7;
  // The middles of the sides only where there is room for them clear of the corners.
  const room = phone ? 130 : 60;
  const handles = HANDLES.filter(
    ([hx, hy]) => !((hx === 0 && x1 - x0 < room) || (hy === 0 && y1 - y0 < room)),
  );
  const handleAt = ([hx, hy]: [number, number]): Point => [
    hx < 0 ? x0 : hx > 0 ? x1 : mx,
    hy < 0 ? y0 : hy > 0 ? y1 : my,
  ];

  const at = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const angleAt = (s: Point, c: Point) => (Math.atan2(s[1] - c[1], s[0] - c[0]) * 180) / Math.PI;

  function start(e: ReactPointerEvent, handle: Handle) {
    if (e.button !== 0 || !box || !pivot || !pivotScreen) return;
    const now = mapRef.current;
    if (!now) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = {
      handle,
      map: now,
      drawn: edit.drawn,
      target: edit.target,
      box,
      pivot,
      pivotScreen,
      angle: angleAt(at(e), pivotScreen),
      pull: edit.pullOf(view),
      began: false,
    };
  }

  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const s = at(e);
    if (d.handle === "pivot") {
      const p = view.unproject(s[0], s[1]);
      if (p) edit.setPivot(p);
      return;
    }
    let reshape: ((p: Position) => Position) | null = null;
    if (d.handle === "turn") {
      let a = angleAt(s, d.pivotScreen) - d.angle;
      a = ((((a + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      const degrees = Math.round(a * 10) / 10;
      reshape = (p) => turnAbout(kind, d.pivot, p, degrees);
      setSaid({ at: s, words: `${Math.round(degrees)}°` });
    } else {
      const [hx, hy] = d.handle;
      const [bx0, by0, bx1, by1] = [d.box[0] - pad, d.box[1] - pad, d.box[2] + pad, d.box[3] + pad];
      // Sized from the opposite side or corner, or from the pivot with Alt.
      const ax = e.altKey ? d.pivotScreen[0] : hx > 0 ? bx0 : hx < 0 ? bx1 : (bx0 + bx1) / 2;
      const ay = e.altKey ? d.pivotScreen[1] : hy > 0 ? by0 : hy < 0 ? by1 : (by0 + by1) / 2;
      const hxAt = hx > 0 ? bx1 : bx0;
      const hyAt = hy > 0 ? by1 : by0;
      const ratio = (to: number, from: number, anchor: number) =>
        Math.abs(from - anchor) < 1 ? 1 : (to - anchor) / (from - anchor);
      let sx = hx !== 0 ? ratio(s[0], hxAt, ax) : 1;
      let sy = hy !== 0 ? ratio(s[1], hyAt, ay) : 1;
      if (hx !== 0 && hy !== 0 && !e.shiftKey) {
        const k = Math.abs(sx) >= Math.abs(sy) ? sx : sy;
        sx = k;
        sy = k;
      }
      const anchor = view.unproject(ax, ay) ?? d.pivot;
      const axis = axisAt(kind, view, anchor);
      reshape = (p) => sizeAbout(kind, anchor, p, sx, sy, axis);
      const pc = (v: number) => `${Math.round(Math.abs(v) * 100)}%`;
      setSaid({ at: s, words: sx === sy ? pc(sx) : `${pc(sx)} × ${pc(sy)}` });
    }
    if (!d.began) {
      d.began = true;
      beginStep();
    }
    change(reshapeMap(d.map, d.drawn, d.target, reshape, d.pull), false);
  }

  function end() {
    drag.current = null;
    setSaid(null);
  }

  const knob: Point = [mx, y0 - knobGap];
  const ev = (handle: Handle) => ({
    onPointerDown: (e: ReactPointerEvent) => start(e, handle),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  });

  return (
    <svg
      ref={svg}
      className="shape-frame"
      width={size.width}
      height={size.height}
      role="group"
      aria-label="Frame of what is picked"
    >
      <rect className="shape-frame-box" x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
      <line className="shape-frame-stalk" x1={mx} y1={y0} x2={knob[0]} y2={knob[1]} />
      <circle
        className="shape-frame-knob"
        cx={knob[0]}
        cy={knob[1]}
        r={knobSize}
        role="button"
        aria-label="Turn: drag round the pivot (Shift: steps of 15°)"
        data-handle="turn"
        {...ev("turn")}
      />
      {handles.map((h) => {
        const [x, y] = handleAt(h);
        const key = h.join(",");
        return (
          <rect
            key={key}
            className="shape-frame-handle"
            data-handle={key}
            x={x - handleSize / 2}
            y={y - handleSize / 2}
            width={handleSize}
            height={handleSize}
            role="button"
            aria-label={`Size from the ${WHERE[key]}`}
            {...ev(h)}
          />
        );
      })}
      <g
        className="shape-frame-pivot"
        role="button"
        aria-label="Pivot: drag to turn and size about another place"
        data-handle="pivot"
        {...ev("pivot")}
      >
        <circle cx={pivotScreen[0]} cy={pivotScreen[1]} r={phone ? 10 : 6} />
        <path
          d={`M${pivotScreen[0] - 4} ${pivotScreen[1]}h8M${pivotScreen[0]} ${pivotScreen[1] - 4}v8`}
        />
      </g>
      {said && (
        <text className="shape-frame-said" x={said.at[0] + 14} y={said.at[1] - 10}>
          {said.words}
        </text>
      )}
    </svg>
  );
}
