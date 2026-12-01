/**
 * The planes and how they connect: each plane a point, each portal a line between two of them.
 * This universe is in the middle. Drag a plane to move it, or focus it and use the arrow keys.
 * A plane no portal reaches is ringed in amber.
 */
import { useRef } from "react";
import { type Plane, type Portal, PRIME_PLANE } from "../../../wizard/space/index.ts";
import { svgPoint } from "./Parts.tsx";

const W = 100;
const H = 64;

export function PlanesDiagram({
  planes,
  portals,
  unreachable,
  selectedPlane,
  selectedPortal,
  onSelectPlane,
  onSelectPortal,
  onMove,
}: {
  planes: readonly Plane[];
  portals: readonly Portal[];
  unreachable: ReadonlySet<string>;
  selectedPlane: string;
  selectedPortal: string;
  onSelectPlane: (id: string) => void;
  onSelectPortal: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null);
  const byId = new Map(planes.map((p) => [p.id, p]));
  const pos = (p: Plane): [number, number] => [4 + p.x * (W - 8), 4 + p.y * (H - 8)];
  return (
    <svg
      ref={svg}
      className="sp-map sp-planes"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`The planes and their portals: ${planes.length} planes, ${portals.length} portals`}
      data-testid="planes-diagram"
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !svg.current) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        d.moved = true;
        const [px, py] = svgPoint(svg.current, e);
        onMove(
          d.id,
          Math.round(Math.min(1, Math.max(0, (px - 4) / (W - 8))) * 100) / 100,
          Math.round(Math.min(1, Math.max(0, (py - 4) / (H - 8))) * 100) / 100,
        );
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) onSelectPlane(d.id);
      }}
    >
      {portals.map((q) => {
        const a = byId.get(q.a.plane);
        const b = byId.get(q.b.plane);
        if (!a || !b) return null;
        const [ax, ay] = pos(a);
        const [bx, by] = pos(b);
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const sel = q.id === selectedPortal;
        return (
          <g
            key={q.id}
            data-portal={q.id}
            data-kind={q.kind}
            className={`sp-portal${sel ? " is-selected" : ""}`}
          >
            <line x1={ax} y1={ay} x2={bx} y2={by} className={`sp-portal-line is-${q.kind}`} />
            <circle
              cx={mx}
              cy={my}
              r="2.1"
              className="sp-portal-dot"
              role="button"
              aria-label={`Portal ${q.name || q.id}`}
              onClick={() => onSelectPortal(q.id)}
            />
            <circle
              cx={mx}
              cy={my}
              r="0.8"
              className={`sp-portal-core is-${q.kind}`}
              pointerEvents="none"
            />
          </g>
        );
      })}
      {planes.map((p) => {
        const [x, y] = pos(p);
        const sel = p.id === selectedPlane;
        const prime = p.id === PRIME_PLANE;
        return (
          <g
            key={p.id}
            className={`sp-plane is-${p.kind}${sel ? " is-selected" : ""}${prime ? " is-prime" : ""}`}
            data-plane={p.id}
            role="button"
            tabIndex={0}
            aria-label={`${p.name || p.id}, ${p.kind}${prime ? ", this universe" : ""}${unreachable.has(p.id) ? ", no portal leads here" : ""}`}
            aria-pressed={sel}
            onPointerDown={(e) => {
              drag.current = { id: p.id, sx: e.clientX, sy: e.clientY, moved: false };
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => {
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
              } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectPlane(p.id);
              }
            }}
          >
            {unreachable.has(p.id) && <circle cx={x} cy={y} r="6.6" className="sp-unreach" />}
            <circle cx={x} cy={y} r={prime ? 5.4 : 4.4} className="sp-plane-body" />
            {p.kind === "pocket" && <circle cx={x} cy={y} r={2} className="sp-plane-inner" />}
            {p.kind === "dimension" && <circle cx={x} cy={y} r={7} className="sp-plane-halo" />}
            <text
              x={x}
              y={y + (prime ? 9.6 : 8.4)}
              textAnchor="middle"
              className="sp-label sp-label-plane"
            >
              {p.name || p.id}
            </text>
            {Math.abs(p.timeFlow - 1) > 0.005 && (
              <text x={x} y={y + 1} textAnchor="middle" className="sp-label sp-label-flow">
                {p.timeFlow < 1
                  ? `÷${Number((1 / p.timeFlow).toPrecision(2))}`
                  : `×${Number(p.timeFlow.toPrecision(2))}`}
              </text>
            )}
            {sel && <circle cx={x} cy={y} r={7.2} className="sp-select" />}
          </g>
        );
      })}
    </svg>
  );
}
