/**
 * A heat map's settings (stage 57), in its panel under the layers: its unit and range, its ramp,
 * smooth or in bands, where its numbers came from with Rebuild, and Paint values.
 */
import type { HeatRamp, MapFile, MapHeat, MapImage } from "@frontier/schema";
import { Brush, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../api.ts";
import { RAMP_WORDS, rampColours, rampCss } from "../../map/heat.ts";
import { buildHeat } from "../../map/heatBuild.ts";
import { SOURCE_WORDS } from "../../map/heatSources.ts";
import { gridFile, gridName, heatGridNow, type HeatGrid, keepGrid } from "../../map/heatStore.ts";
import type { Names } from "../../map/useMapFile.ts";
import { useDialogs } from "../Dialogs.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { useToast } from "../ui/Toast.tsx";

/** Saves a heat map's grid as its picture again; answers the heat map as it now is. */
export async function saveGrid(
  map: MapFile,
  image: MapImage,
  grid: HeatGrid,
  heat: MapHeat = image.heat!,
): Promise<MapImage> {
  const file = await gridFile(grid, heat.range, gridName(map.title, image.name));
  const { path } = await api.replaceImage(image.path, file);
  const next = { ...image, path, heat };
  keepGrid(next, grid);
  return next;
}

/** What a source was, in words. */
function sourceWords(map: MapFile, heat: MapHeat): string {
  const s = heat.source;
  if (s.kind === "distance")
    return `Distance from ${map.layers.find((l) => l.id === s.layer)?.name ?? "a layer"}`;
  if (s.kind === "markers") return `${s.property} of ${s.type}`;
  return SOURCE_WORDS[s.kind];
}

export function HeatFields({
  map,
  image,
  names,
  onChange,
  onPaint,
  onClimate,
}: {
  map: MapFile;
  image: MapImage;
  names: Names;
  /** Keeps the heat map as changed; the map saves it. */
  onChange: (next: MapImage) => void;
  onPaint: () => void;
  onClimate?: (view: "temp" | "rain") => void;
}) {
  const heat = image.heat!;
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [low, setLow] = useState(String(heat.range[0]));
  const [high, setHigh] = useState(String(heat.range[1]));
  const stored = heat.range.join(",");
  useEffect(() => {
    setLow(String(heat.range[0]));
    setHigh(String(heat.range[1]));
  }, [stored]);
  const setHeat = (change: Partial<MapHeat>) =>
    onChange({ ...image, heat: { ...heat, ...change } });

  /** A new range: the grid's values kept, clamped into it, and saved against it. */
  async function newRange() {
    const lo = Number(low);
    const hi = Number(high);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi) {
      toast({ message: "The lowest value must be less than the highest." });
      return;
    }
    if (lo === heat.range[0] && hi === heat.range[1]) return;
    const grid = await heatGridNow(image);
    if (!grid) return;
    const values = grid.values.map((v) => Math.max(lo, Math.min(hi, v)));
    setBusy(true);
    try {
      const next = await saveGrid(
        map,
        image,
        { ...grid, values, version: grid.version + 1 },
        {
          ...heat,
          range: [lo, hi],
        },
      );
      onChange(next);
    } catch {
      toast({ message: "The heat map could not be saved. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function rebuild() {
    const s = heat.source;
    if (s.kind === "temperature" || s.kind === "rain") {
      onClimate?.(s.kind === "temperature" ? "temp" : "rain");
      return;
    }
    if (heat.painted) {
      const ok = await dialogs.confirm({
        title: `Rebuild ${image.name}?`,
        body: "It has been painted on since it was made. Rebuilding makes it again from where it came from, and the painting is lost.",
        action: "Rebuild",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    const built = await buildHeat(map, names, s, heat.range);
    if (typeof built === "string") {
      setBusy(false);
      toast({ message: built });
      return;
    }
    try {
      const range: [number, number] = s.kind === "blank" ? heat.range : built.range;
      const grid: HeatGrid = {
        w: built.frame.w,
        h: built.frame.h,
        values: built.values,
        version: Date.now(),
      };
      const { painted: _, ...rest } = heat;
      void _;
      onChange(await saveGrid(map, image, grid, { ...rest, range }));
    } catch {
      toast({ message: "The heat map could not be saved. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  const custom = heat.ramp === "custom";
  const stops = rampColours(heat);
  return (
    <div className="heat-fields paint-fields">
      <button type="button" className="primary heat-paint" onClick={onPaint}>
        <Icon icon={Brush} size="sm" /> Paint values
      </button>
      <label className="paint-row">
        <span>Unit</span>
        <input type="text" value={heat.unit} onChange={(e) => setHeat({ unit: e.target.value })} />
      </label>
      <div className="paint-row">
        <span>Range</span>
        <input
          type="text"
          inputMode="decimal"
          aria-label="Lowest value"
          value={low}
          onChange={(e) => setLow(e.target.value)}
          onBlur={() => void newRange()}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void newRange())}
        />
        <span aria-hidden="true">to</span>
        <input
          type="text"
          inputMode="decimal"
          aria-label="Highest value"
          value={high}
          onChange={(e) => setHigh(e.target.value)}
          onBlur={() => void newRange()}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void newRange())}
        />
      </div>
      <label className="paint-row">
        <span>Ramp</span>
        <select
          value={heat.ramp}
          onChange={(e) => {
            const ramp = e.target.value as HeatRamp;
            setHeat(ramp === "custom" ? { ramp, stops: heat.stops ?? stops } : { ramp });
          }}
        >
          {(Object.keys(RAMP_WORDS) as HeatRamp[]).map((r) => (
            <option key={r} value={r}>
              {RAMP_WORDS[r]}
            </option>
          ))}
        </select>
      </label>
      <span
        className="heat-ramp is-wide"
        style={{ background: rampCss(heat) }}
        aria-hidden="true"
      />
      {custom && (
        <ol className="paint-stops" aria-label="Ramp colours">
          {stops.map((c, i) => (
            <li key={i}>
              <input
                type="color"
                aria-label={`Ramp colour ${i + 1}`}
                value={c}
                onChange={(e) =>
                  setHeat({ stops: stops.map((s, k) => (k === i ? e.target.value : s)) })
                }
              />
              <IconButton
                label={`Remove ramp colour ${i + 1}`}
                icon={X}
                size="sm"
                className="plain"
                disabled={stops.length <= 2}
                onClick={() => setHeat({ stops: stops.filter((_, k) => k !== i) })}
              />
            </li>
          ))}
          {stops.length < 7 && (
            <li>
              <button
                type="button"
                className="quiet"
                onClick={() => setHeat({ stops: [...stops, stops[stops.length - 1]!] })}
              >
                <Icon icon={Plus} size="sm" /> Add a colour
              </button>
            </li>
          )}
        </ol>
      )}
      <label className="paint-row">
        <span>Bands</span>
        <select
          value={heat.steps ?? 0}
          onChange={(e) => {
            const n = Number(e.target.value);
            setHeat({ steps: n >= 2 ? n : undefined });
          }}
        >
          <option value={0}>Smooth</option>
          {[3, 4, 5, 6, 7, 8, 10, 12].map((n) => (
            <option key={n} value={n}>
              {n} steps
            </option>
          ))}
        </select>
      </label>
      <div className="paint-row heat-source">
        <span>Made from</span>
        <b>{sourceWords(map, heat)}</b>
        {heat.source.kind !== "blank" && (
          <button type="button" className="quiet" disabled={busy} onClick={() => void rebuild()}>
            <Icon icon={RefreshCw} size="sm" /> Rebuild
          </button>
        )}
      </div>
    </div>
  );
}
