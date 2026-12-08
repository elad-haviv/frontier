import type { MapFile } from "@frontier/schema";
import { ChevronDown, Magnet } from "lucide-react";
import { type SnapTargets, TARGET_LABELS, targetsText } from "../../map/snap.ts";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu, MenuItem } from "../ui/Menu.tsx";

/**
 * Snapping in the tool's options bar (stage 49): the magnet turns it on and off, its arrow says
 * what it snaps to. It is a setting of the tools that place points, so it lives with them.
 */
export function SnapControl({
  snap,
  onSnap,
  targets,
  onTargets,
}: {
  snap: boolean;
  onSnap: (on: boolean) => void;
  targets: SnapTargets;
  onTargets: (next: SnapTargets) => void;
}) {
  return (
    <span className="map-snap" role="group" aria-label="Snapping">
      <IconButton
        label="Snapping"
        icon={Magnet}
        shortcut="map.snap"
        showLabel
        aria-pressed={snap}
        note={targetsText(snap, targets)}
        onClick={() => onSnap(!snap)}
      />
      <Menu label="Snap to" icon={ChevronDown} className="snap-targets">
        {(Object.keys(TARGET_LABELS) as (keyof SnapTargets)[]).map((k) => (
          <MenuItem
            key={k}
            checked={targets[k]}
            onSelect={() => onTargets({ ...targets, [k]: !targets[k] })}
          >
            {targets[k] ? "✓ " : ""}
            {TARGET_LABELS[k]}
          </MenuItem>
        ))}
      </Menu>
    </span>
  );
}

/** The layer that new features go into, chosen in the tool's options bar. */
export function LayerPicker({
  map,
  value,
  locked,
  onChange,
}: {
  map: MapFile;
  value: string;
  /** The layers that cannot be drawn into. */
  locked: ReadonlySet<string>;
  onChange: (id: string) => void;
}) {
  return (
    <label className="map-options-layer">
      <span>Drawing into</span>
      <select
        aria-label="Layer for new features"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {map.layers.map((l) => (
          <option key={l.id} value={l.id} disabled={locked.has(l.id)}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
