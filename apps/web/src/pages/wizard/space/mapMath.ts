/** The space maps are drawn with north up: a model y (north is positive) becomes a screen y that goes the other way. */
export const screenY = (modelY: number): number => -modelY;
/** And back, for a press or a drag on a map. */
export const modelY = (svgY: number): number => (svgY === 0 ? 0 : -svgY);

/** The angle of home on the galaxy map (degrees, 0 to 360, counter-clockwise from east) from a point of the picture. */
export function homeAngleDeg(px: number, svgY: number): number {
  return ((Math.atan2(modelY(svgY), px) * 180) / Math.PI + 360) % 360;
}
