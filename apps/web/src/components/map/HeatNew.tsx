/**
 * The "New heat map" sheet (stage 57): its name and unit, where its numbers start from, and the
 * ramp it is drawn through. Make builds the grid, keeps it as a 16-bit grey picture in the
 * library, and adds the heat map to the current layer.
 */
import {
  HEAT_RAMPS,
  type HeatRamp,
  type HeatSource,
  type MapFile,
  type MapHeat,
  type MapImage,
  type TypeTableResponse,
} from "@frontier/schema";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../api.ts";
import { RAMP_WORDS, rampCss } from "../../map/heat.ts";
import { buildHeat, kmPerUnitOf, lengthWords } from "../../map/heatBuild.ts";
import { heatFrame, SOURCE_WORDS } from "../../map/heatSources.ts";
import { gridFile, gridName, type HeatGrid, keepGrid } from "../../map/heatStore.ts";
import { newItemId } from "../../map/viewUrl.ts";
import type { Names } from "../../map/useMapFile.ts";
import { DialogFrame } from "../Dialogs.tsx";
import "./HeatBrush.css";

type Kind = HeatSource["kind"];

export function HeatNew({
  map,
  names,
  layer,
  onMade,
  onCancel,
  onClimate,
}: {
  map: MapFile;
  names: Names;
  /** The layer it goes into. */
  layer: string;
  onMade: (image: MapImage) => void;
  onCancel: () => void;
  /** Opens Suggest biomes on its temperature or rain, where it is kept as a heat map. */
  onClimate?: (view: "temp" | "rain") => void;
}) {
  const terrain = map.space.kind !== "sphere" ? (map.terrain ?? null) : null;
  const frame = useMemo(() => heatFrame(map), [map]);
  const [kind, setKind] = useState<Kind>(terrain ? "height" : "blank");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [low, setLow] = useState("0");
  const [high, setHigh] = useState("100");
  const [ramp, setRamp] = useState<HeatRamp>("heat");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // From markers: a type of the markers' entries, one of its number properties, and a radius.
  const markerTypes = useMemo(() => {
    const types = new Set<string>();
    for (const f of map.features) {
      const type = f.kind === "marker" && f.entry ? names[f.entry]?.type : undefined;
      if (type) types.add(type);
    }
    return [...types].sort();
  }, [map.features, names]);
  const [type, setType] = useState(markerTypes[0] ?? "");
  const [table, setTable] = useState<TypeTableResponse | null>(null);
  const [property, setProperty] = useState("");
  const [radius, setRadius] = useState("");
  useEffect(() => {
    if (kind !== "markers" || !type) return;
    let stale = false;
    setTable(null);
    api.typeTable(type).then(
      (t) => {
        if (stale) return;
        setTable(t);
        setProperty(t.columns.find((c) => c.kind === "number")?.key ?? "");
      },
      () => !stale && setProblem("The type's entries could not be read."),
    );
    return () => {
      stale = true;
    };
  }, [kind, type]);
  const numbers = table?.columns.filter((c) => c.kind === "number") ?? [];

  // Distance: a layer with paths or markers.
  const lineLayers = map.layers.filter((l) =>
    map.features.some((f) => f.layer === l.id && f.kind !== "label"),
  );
  const [from, setFrom] = useState(lineLayers[0]?.id ?? "");

  const kinds: Kind[] = ["blank", "height", "temperature", "rain", "markers", "distance"];
  const reason = (k: Kind): string | null =>
    k === "height" && !terrain
      ? "This map has no height map."
      : k === "markers" && markerTypes.length === 0
        ? "No marker here is an entry of a type."
        : k === "distance" && lineLayers.length === 0
          ? "There are no paths or markers yet."
          : null;
  const unitWords = lengthWords(map, frame);

  const defaultName = (): string =>
    kind === "height"
      ? "Height"
      : kind === "markers"
        ? property || "Markers"
        : kind === "distance"
          ? `Distance from ${map.layers.find((l) => l.id === from)?.name ?? "a layer"}`
          : "Heat map";

  async function make() {
    if (kind === "temperature" || kind === "rain") {
      onClimate?.(kind === "temperature" ? "temp" : "rain");
      return;
    }
    setProblem(null);
    let source: HeatSource;
    let blank: [number, number] = [0, 100];
    if (kind === "blank") {
      const lo = Number(low);
      const hi = Number(high);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi) {
        setProblem("The lowest value must be less than the highest.");
        return;
      }
      blank = [lo, hi];
      source = { kind: "blank" };
    } else if (kind === "height") source = { kind: "height" };
    else if (kind === "markers") {
      const r = Number(radius);
      if (!table || !property) {
        setProblem("Choose a number to spread.");
        return;
      }
      if (!Number.isFinite(r) || r <= 0) {
        setProblem("The radius must be more than nothing.");
        return;
      }
      // Typed in km on a map with a scale; kept in the map's own units.
      source = { kind: "markers", type, property, layer: null, radius: r / kmPerUnitOf(frame) };
    } else source = { kind: "distance", layer: from };
    setBusy(true);
    const built = await buildHeat(map, names, source, blank);
    if (typeof built === "string") {
      setBusy(false);
      setProblem(built);
      return;
    }
    const { values, range } = built;
    const theUnit = unit.trim() || built.unit;
    const heat: MapHeat = { unit: theUnit, range, ramp, source };
    const title = name.trim() || defaultName();
    try {
      const grid: HeatGrid = { w: frame.w, h: frame.h, values, version: 1 };
      const file = await gridFile(grid, range, gridName(map.title, title));
      const { path } = await api.upload(file);
      const image: MapImage = {
        id: newItemId(),
        name: title,
        path,
        extent: frame.extent,
        visible: true,
        layer,
        opacity: 0.75,
        heat,
      };
      keepGrid(image, grid);
      onMade(image);
    } catch {
      setProblem("The heat map could not be saved. Check the connection and try again.");
      setBusy(false);
    }
  }

  const climate = kind === "temperature" || kind === "rain";
  return (
    <DialogFrame
      title="New heat map"
      className="heat-new"
      onCancel={onCancel}
      onSubmit={() => void make()}
    >
      <fieldset className="heat-sources">
        <legend>Start from</legend>
        {kinds.map((k) => {
          const why = reason(k);
          return (
            <label key={k} className={why ? "is-off" : ""} title={why ?? undefined}>
              <input
                type="radio"
                name="heat-source"
                checked={kind === k}
                disabled={why !== null}
                onChange={() => setKind(k)}
              />
              <span>{SOURCE_WORDS[k]}</span>
              {why && <small>{why}</small>}
            </label>
          );
        })}
      </fieldset>
      {climate && (
        <p className="dialog-body">
          Temperature and rain are worked out by Suggest biomes. It opens on the{" "}
          {kind === "temperature" ? "temperature" : "rain"}, where <b>Keep as a heat map</b> keeps
          it.
        </p>
      )}
      {!climate && (
        <>
          <label className="dialog-field">
            <span>Name</span>
            <input
              type="text"
              value={name}
              placeholder={defaultName()}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {kind === "markers" && (
            <>
              <label className="dialog-field">
                <span>Markers of the type</span>
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  {markerTypes.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="dialog-field">
                <span>Their number</span>
                <select
                  value={property}
                  disabled={numbers.length === 0}
                  onChange={(e) => setProperty(e.target.value)}
                >
                  {numbers.length === 0 && (
                    <option value="">{table ? "No number properties" : "Reading…"}</option>
                  )}
                  {numbers.map((c) => (
                    <option key={c.key}>{c.key}</option>
                  ))}
                </select>
              </label>
              <label className="dialog-field">
                <span>Spread over a radius of ({unitWords})</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={radius}
                  onChange={(e) => setRadius(e.target.value)}
                />
              </label>
            </>
          )}
          {kind === "distance" && (
            <label className="dialog-field">
              <span>From the paths and markers of</span>
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                {lineLayers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="dialog-field">
            <span>Unit</span>
            <input
              type="text"
              value={unit}
              placeholder={kind === "blank" ? "e.g. mm a year" : "worked out"}
              onChange={(e) => setUnit(e.target.value)}
            />
          </label>
          {kind === "blank" && (
            <div className="heat-range">
              <label className="dialog-field">
                <span>Lowest</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={low}
                  onChange={(e) => setLow(e.target.value)}
                />
              </label>
              <label className="dialog-field">
                <span>Highest</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={high}
                  onChange={(e) => setHigh(e.target.value)}
                />
              </label>
            </div>
          )}
          <RampPicker ramp={ramp} onChange={setRamp} />
        </>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {climate ? "Open Suggest biomes" : busy ? "Making…" : "Make"}
        </button>
      </p>
    </DialogFrame>
  );
}

/** The ramps, each with its colours. */
export function RampPicker({
  ramp,
  onChange,
}: {
  ramp: HeatRamp;
  onChange: (ramp: HeatRamp) => void;
}) {
  return (
    <fieldset className="heat-ramps">
      <legend>Ramp</legend>
      {HEAT_RAMPS.filter((r) => r !== "custom").map((r) => (
        <label key={r} className={ramp === r ? "is-on" : ""}>
          <input type="radio" name="heat-ramp" checked={ramp === r} onChange={() => onChange(r)} />
          <span
            className="heat-ramp"
            style={{ background: rampCss({ ramp: r }) }}
            aria-hidden="true"
          />
          <span>{RAMP_WORDS[r]}</span>
        </label>
      ))}
    </fieldset>
  );
}
