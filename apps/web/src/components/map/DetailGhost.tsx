/**
 * While a Detail change is shown (stage 61), the lines as they were, faint and dashed under the
 * new ones, so what moved can be seen before Apply.
 */
import { makeView, type Position, type ViewState } from "@frontier/geo";

export function DetailGhost({
  lines,
  view: viewState,
  size,
}: {
  lines: readonly Position[][];
  view: ViewState;
  size: { width: number; height: number };
}) {
  const view = makeView(viewState, size.width, size.height);
  let d = "";
  for (const line of lines) {
    let open = false;
    let lx = 0;
    let ly = 0;
    for (const p of line) {
      const s = view.project(p);
      if (!s) {
        open = false;
        continue;
      }
      // Points closer than a pixel to the last one drawn add nothing to see.
      if (open && Math.abs(s[0] - lx) < 0.7 && Math.abs(s[1] - ly) < 0.7) continue;
      d += `${open ? "L" : "M"}${s[0].toFixed(1)},${s[1].toFixed(1)}`;
      open = true;
      lx = s[0];
      ly = s[1];
    }
  }
  return (
    <svg
      className="detail-ghost"
      width={size.width}
      height={size.height}
      aria-hidden="true"
      data-lines={lines.length}
    >
      <path d={d} />
    </svg>
  );
}
