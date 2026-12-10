/**
 * Placing the shapes of an SVG file on the map (stage 52, docs/designs/stage-50-53-map-editor.md):
 * the shapes drawn in a box over the map, moved and sized like an image being placed, and a bar
 * that says what was found and where it goes: into a new layer named after the file or one that
 * is there, with a zone style and a path style. Import makes them ordinary zones and paths, as one
 * step to undo; Cancel or Escape leaves the map as it was.
 */
import { makeView, type Turned, type ViewState } from "@frontier/geo";
import type { MapFile, PlanarSpace } from "@frontier/schema";
import { FileUp } from "lucide-react";
import { useState } from "react";
import { stylesFor } from "../../map/mapStyles.ts";
import { placePoints } from "../../map/svgImport.ts";
import type { SvgRead } from "../../map/svgShapes.ts";
import { useMapStyles } from "../../map/useMapStyles.ts";
import { Icon } from "../ui/Icon.tsx";
import { ImageFrame } from "./ImageFrame.tsx";
import "./SvgImport.css";

export interface SvgImporting {
  fileName: string;
  read: SvgRead;
  box: Turned;
  layer: string;
  layerName: string;
  zoneStyle: string | null;
  pathStyle: string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the file holds, in words: "7 shapes: 5 zones, 2 paths". */
export function foundWords(read: SvgRead): string {
  const zones = read.shapes.filter((s) => s.closed).length;
  const paths = read.shapes.length - zones;
  const parts = [
    zones && plural(zones, "zone", "zones"),
    paths && plural(paths, "path", "paths"),
    read.holes && plural(read.holes, "hole", "holes"),
  ].filter(Boolean);
  const left = [
    read.skipped && `${plural(read.skipped, "picture or text", "pictures or texts")}`,
  ].filter(Boolean);
  return `${plural(read.shapes.length, "shape", "shapes")}: ${parts.join(", ")}${
    left.length ? ` (left out: ${left.join(", ")})` : ""
  }`;
}

export function SvgImport({
  map,
  importing,
  view,
  size,
  phone,
  onChange,
  onImport,
  onCancel,
}: {
  map: MapFile;
  importing: SvgImporting;
  view: ViewState;
  size: { width: number; height: number };
  phone: boolean;
  onChange: (next: SvgImporting) => void;
  onImport: () => void;
  onCancel: () => void;
}) {
  const space = map.space as PlanarSpace;
  const { styles } = useMapStyles();
  const [draft, setDraft] = useState<Turned | null>(null);
  const box = draft ?? importing.box;
  const v = makeView(view, size.width, size.height);
  const count = importing.read.shapes.length;
  const select = (
    label: string,
    value: string,
    options: { value: string; label: string }[],
    set: (value: string) => void,
  ) => (
    <label className="svg-import-field">
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const hasZones = importing.read.shapes.some((s) => s.closed);
  const hasPaths = importing.read.shapes.some((s) => !s.closed);
  const styleOptions = (kind: "zone" | "path") => [
    { value: "", label: "The layer's look" },
    ...stylesFor(styles, kind).map((s) => ({ value: s.id, label: s.name })),
  ];
  const bar = (
    <>
      <Icon icon={FileUp} size="sm" />
      <b className="image-frame-name" title={importing.fileName}>
        {importing.fileName}
      </b>
      <span className="svg-import-found">{foundWords(importing.read)}</span>
      {select(
        "Into",
        importing.layer,
        [
          { value: "new", label: `A new layer “${importing.layerName}”` },
          ...map.layers.map((l) => ({ value: l.id, label: l.name })),
        ],
        (layer) => onChange({ ...importing, layer }),
      )}
      {!phone &&
        hasZones &&
        select("Zones", importing.zoneStyle ?? "", styleOptions("zone"), (id) =>
          onChange({ ...importing, zoneStyle: id || null }),
        )}
      {!phone &&
        hasPaths &&
        select("Paths", importing.pathStyle ?? "", styleOptions("path"), (id) =>
          onChange({ ...importing, pathStyle: id || null }),
        )}
      <button type="button" className="quiet" onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className="primary" onClick={onImport}>
        {phone ? `Import ${count}` : `Import ${plural(count, "shape", "shapes")}`}
      </button>
    </>
  );
  return (
    <>
      <svg className="svg-import-shapes" width={size.width} height={size.height} aria-hidden="true">
        {importing.read.shapes.map((shape, i) => {
          const points = placePoints(space, box, shape)
            .map((p) => v.project(p))
            .filter((p) => p !== null);
          if (points.length < 2) return null;
          const at = points.map((p) => p.join(",")).join(" ");
          return shape.closed ? (
            <polygon key={i} className="is-zone" points={at} />
          ) : (
            <polyline key={i} className="is-path" points={at} />
          );
        })}
      </svg>
      <ImageFrame
        space={space}
        image={{
          id: "svg-import",
          name: importing.fileName,
          path: "",
          extent: box.extent,
          visible: true,
          ...(box.rotate ? { rotate: box.rotate } : {}),
        }}
        view={view}
        size={size}
        phone={phone}
        onPreview={(image) => setDraft(image && { extent: image.extent, rotate: image.rotate })}
        onCommit={(image) =>
          onChange({ ...importing, box: { extent: image.extent, rotate: image.rotate } })
        }
        onDone={onImport}
        onCancel={onCancel}
        bar={bar}
      />
    </>
  );
}
