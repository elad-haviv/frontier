/**
 * The planes and how they connect: each plane a point, each portal a curve between two of them
 * (bent away from any other plane it would cross). This universe is in the middle. Drag a plane to
 * move it, or drag from the edge of one plane to another to join them with a portal. From the
 * keyboard: arrow keys move between planes and portal dots, Enter reads one, Shift and the arrow
 * keys move a plane. A plane no portal reaches is ringed in amber.
 */
import { useRef, useState } from "react";
import { type Plane, type Portal, PRIME_PLANE, countOf } from "../../../wizard/space/index.ts";
import { FocusRing, svgPoint, useLabelSize, useMapNav } from "./Parts.tsx";
import {
  type Box,
  type Pt,
  bodyBox,
  chooseAbove,
  labelBox,
  portalCurve,
  portalDot,
  sampleCurve,
} from "./planesGeometry.ts";

const W = 100;
const H = 64;
const bodyR = (p: Plane): number => (p.id === PRIME_PLANE ? 5.4 : 4.4);

export function PlanesDiagram({
  planes,
  portals,
  unreachable,
  selectedPlane,
  selectedPortal,
  onSelectPlane,
  onSelectPortal,
  onMove,
  onJoin,
}: {
  planes: readonly Plane[];
  portals: readonly Portal[];
  unreachable: ReadonlySet<string>;
  selectedPlane: string;
  selectedPortal: string;
  onSelectPlane: (id: string) => void;
  onSelectPortal: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  /** Dragged from the edge of one plane to another: make a portal between them. */
  onJoin: (a: string, b: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const { style, fs: measured } = useLabelSize(svg, W, H, 13);
  const fs = measured || 2.6;
  const nav = useMapNav();
  const drag = useRef<{
    id: string;
    mode: "move" | "join";
    sx: number;
    sy: number;
    moved: boolean;
  } | null>(null);
  const [join, setJoin] = useState<{ from: string; to: Pt } | null>(null);
  const byId = new Map(planes.map((p) => [p.id, p]));
  const pos = (p: Plane): Pt => [4 + p.x * (W - 8), 4 + p.y * (H - 8)];
  const selected = portals.find((q) => q.id === selectedPortal);
  const isEnd = (id: string): boolean =>
    !!selected && (selected.a.plane === id || selected.b.plane === id);

  // Where each plane's name goes: on the side with fewer lines.
  const ends = new Map<string, Pt[]>();
  for (const q of portals) {
    const a = byId.get(q.a.plane);
    const b = byId.get(q.b.plane);
    if (!a || !b) continue;
    (ends.get(a.id) ?? ends.set(a.id, []).get(a.id)!).push(pos(b));
    (ends.get(b.id) ?? ends.set(b.id, []).get(b.id)!).push(pos(a));
  }
  // Portals between the same two planes are drawn apart.
  const pairCount = new Map<string, number>();
  const pairSeen = new Map<string, number>();
  const pairKey = (q: Portal) => [q.a.plane, q.b.plane].sort().join("|");
  for (const q of portals) pairCount.set(pairKey(q), (pairCount.get(pairKey(q)) ?? 0) + 1);
  // The curve of every portal first: the names are placed away from the lines, the dots away from the names.
  const curves = new Map<string, { a: Pt; b: Pt; curve: ReturnType<typeof portalCurve> }>();
  const seenPair = new Map<string, number>();
  for (const q of portals) {
    const a = byId.get(q.a.plane);
    const b = byId.get(q.b.plane);
    if (!a || !b) continue;
    const n = pairCount.get(pairKey(q)) ?? 1;
    const i = seenPair.get(pairKey(q)) ?? 0;
    seenPair.set(pairKey(q), i + 1);
    const spread = n > 1 ? (i - (n - 1) / 2) * 6 : 0;
    const others = planes.filter((p) => p.id !== a.id && p.id !== b.id).map(pos);
    curves.set(q.id, {
      a: pos(a),
      b: pos(b),
      curve: portalCurve(pos(a), pos(b), others, 4.4, spread),
    });
  }
  const sampled = portals.flatMap((q) => {
    const c = curves.get(q.id);
    return c ? [{ q, pts: sampleCurve(c.a, c.b, c.curve) }] : [];
  });
  const boxes = new Map<string, { box: Box; above: boolean }>();
  for (const p of planes) {
    const text = p.name || p.id;
    const touching = (q: Portal) => q.a.plane === p.id || q.b.plane === p.id;
    const above = chooseAbove(
      pos(p),
      bodyR(p),
      text,
      fs,
      ends.get(p.id) ?? [],
      sampled.filter((l) => !touching(l.q)).map((l) => l.pts),
      sampled.filter((l) => touching(l.q)).map((l) => l.pts),
    );
    boxes.set(p.id, { box: labelBox(pos(p), bodyR(p), text, fs, above), above });
  }
  // A portal's dot keeps off every name and every plane's body.
  const allBoxes = [
    ...[...boxes.values()].map((b) => b.box),
    ...planes.map((p) => bodyBox(pos(p), bodyR(p))),
  ];
  return (
    <svg
      ref={svg}
      className="sp-map sp-planes"
      style={style}
      viewBox={`0 0 ${W} ${H}`}
      role="group"
      aria-label={`The planes and their portals: ${countOf(planes.length, "plane")}, ${countOf(portals.length, "portal")}. Use the arrow keys to move between them, Enter to read one, Shift and the arrow keys to move a plane.`}
      data-testid="planes-diagram"
      {...nav.props}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !svg.current) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        d.moved = true;
        const [px, py] = svgPoint(svg.current, e);
        if (d.mode === "join") {
          setJoin({ from: d.id, to: [px, py] });
          return;
        }
        onMove(
          d.id,
          Math.round(Math.min(1, Math.max(0, (px - 4) / (W - 8))) * 100) / 100,
          Math.round(Math.min(1, Math.max(0, (py - 4) / (H - 8))) * 100) / 100,
        );
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        setJoin(null);
        if (!d) return;
        if (!d.moved) return onSelectPlane(d.id);
        if (d.mode === "join" && svg.current) {
          const [px, py] = svgPoint(svg.current, e);
          const target = planes.find(
            (p) => p.id !== d.id && Math.hypot(pos(p)[0] - px, pos(p)[1] - py) <= bodyR(p) + 2,
          );
          if (target) onJoin(d.id, target.id);
        }
      }}
    >
      {portals.map((q) => {
        const a = byId.get(q.a.plane);
        const b = byId.get(q.b.plane);
        if (!a || !b) return null;
        const cv = curves.get(q.id);
        if (!cv) return null;
        const { a: pa, b: pb, curve } = cv;
        const [mx, my] = portalDot(pa, pb, curve, allBoxes);
        const sel = q.id === selectedPortal;
        const d = curve.ctrl
          ? `M${pa[0]} ${pa[1]}Q${curve.ctrl[0]} ${curve.ctrl[1]} ${pb[0]} ${pb[1]}`
          : `M${pa[0]} ${pa[1]}L${pb[0]} ${pb[1]}`;
        return (
          <g
            key={q.id}
            data-portal={q.id}
            data-kind={q.kind}
            className={`sp-portal${sel ? " is-selected" : ""}`}
          >
            <path d={d} className={`sp-portal-line is-${q.kind}`} fill="none" />
            <g
              data-nav={q.id}
              role="button"
              tabIndex={nav.tab(q.id, false)}
              aria-label={`Portal ${q.name || q.id}`}
              aria-pressed={sel}
              onClick={() => onSelectPortal(q.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectPortal(q.id);
                }
              }}
            >
              <circle cx={mx} cy={my} r="2.1" className="sp-portal-dot" />
              <circle
                cx={mx}
                cy={my}
                r="0.8"
                className={`sp-portal-core is-${q.kind}`}
                pointerEvents="none"
              />
              <FocusRing x={mx} y={my} r={3.7} />
            </g>
          </g>
        );
      })}
      {join && byId.get(join.from) && (
        <line
          x1={pos(byId.get(join.from)!)[0]}
          y1={pos(byId.get(join.from)!)[1]}
          x2={join.to[0]}
          y2={join.to[1]}
          className="sp-join-preview"
          data-testid="join-preview"
        />
      )}
      {planes.map((p, idx) => {
        const [x, y] = pos(p);
        const sel = p.id === selectedPlane;
        const prime = p.id === PRIME_PLANE;
        const r = bodyR(p);
        const lab = boxes.get(p.id)!;
        return (
          <g
            key={p.id}
            className={`sp-plane is-${p.kind}${sel ? " is-selected" : ""}${prime ? " is-prime" : ""}${isEnd(p.id) ? " is-end" : ""}`}
            data-plane={p.id}
            data-nav={p.id}
            role="button"
            tabIndex={nav.tab(p.id, idx === 0)}
            aria-label={`${p.name || p.id}, ${p.kind}${prime ? ", this universe" : ""}${unreachable.has(p.id) ? ", no portal leads here" : ""}`}
            aria-pressed={sel}
            onPointerDown={(e) => {
              if (!svg.current) return;
              const [px, py] = svgPoint(svg.current, e);
              const edge = Math.hypot(px - x, py - y) > r + 0.4;
              drag.current = {
                id: p.id,
                mode: edge ? "join" : "move",
                sx: e.clientX,
                sy: e.clientY,
                moved: false,
              };
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                return onSelectPlane(p.id);
              }
              if (!e.shiftKey) return;
              const d: Record<string, [number, number]> = {
                ArrowLeft: [-0.02, 0],
                ArrowRight: [0.02, 0],
                ArrowUp: [0, -0.02],
                ArrowDown: [0, 0.02],
              };
              const v = d[e.key];
              if (v) {
                e.preventDefault();
                onMove(
                  p.id,
                  Math.min(1, Math.max(0, Math.round((p.x + v[0]) * 100) / 100)),
                  Math.min(1, Math.max(0, Math.round((p.y + v[1]) * 100) / 100)),
                );
              }
            }}
          >
            <circle cx={x} cy={y} r={r + 3} fill="transparent" className="sp-plane-rim" />
            {unreachable.has(p.id) && <circle cx={x} cy={y} r="6.6" className="sp-unreach" />}
            <circle cx={x} cy={y} r={r} className="sp-plane-body" />
            {p.kind === "pocket" && <circle cx={x} cy={y} r={2} className="sp-plane-inner" />}
            {p.kind === "dimension" && <circle cx={x} cy={y} r={7} className="sp-plane-halo" />}
            {Math.abs(p.timeFlow - 1) > 0.005 && (
              <text x={x} y={y + 1} textAnchor="middle" className="sp-label sp-label-flow">
                {p.timeFlow < 1
                  ? `\u00f7${Number((1 / p.timeFlow).toPrecision(2))}`
                  : `\u00d7${Number(p.timeFlow.toPrecision(2))}`}
              </text>
            )}
            {sel && <circle cx={x} cy={y} r={7.2} className="sp-select" />}
            <FocusRing x={x} y={y} r={r + 2.5} />
            <g className="sp-plane-name">
              <rect
                x={lab.box.x}
                y={lab.box.y}
                width={lab.box.w}
                height={lab.box.h}
                rx="1.5"
                className="sp-label-pill"
              />
              <text
                x={x}
                y={lab.box.y + lab.box.h / 2 + fs * 0.35}
                textAnchor="middle"
                className="sp-label sp-label-plane"
              >
                {p.name || p.id}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
