import { SquaresIntersect, SquaresSubtract, SquaresUnite, type LucideIcon } from "lucide-react";
import type { ZoneOp } from "../../map/zoneShapes.ts";

/** The icon of each zone shape tool (stage 55): the usual union, subtract and intersect marks. */
export const ZONE_OP_ICONS: Record<ZoneOp, LucideIcon> = {
  merge: SquaresUnite,
  cut: SquaresSubtract,
  overlap: SquaresIntersect,
};

export function ZoneOpIcon({ op }: { op: ZoneOp }) {
  const Icon = ZONE_OP_ICONS[op];
  return <Icon size={16} aria-hidden="true" />;
}
