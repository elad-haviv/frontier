/**
 * What a re-run changed, in words, for the before/after comparison. Layers are named the way the
 * person knows them, and the twelve months of a climate layer count as one.
 */
import { RESOURCE_NAMES, type ResourceId } from "../stages/resourceIds.ts";
import type { PreviewSummary } from "./protocol.ts";

const LAYER_WORDS: Record<string, string> = {
  "crust.field": "Land and sea",
  "crust.mask": "Land and sea",
  "height.v0": "Heights",
  "height.final": "Heights",
  "water.flow": "River flow",
  "water.to": "River flow",
  "water.level": "Water levels",
  "water.lake": "Lakes",
  "water.river": "Rivers",
  "biomes.class": "Biomes",
  "biomes.koppen": "Biomes",
  "climate.ice.thickness": "Ice sheets",
  "erosion.height": "Heights",
  "erosion.removed": "Rock removed",
  "erosion.deposited": "Silt laid down",
};

/** The name of a layer for a sentence: "climate.temp.03" is "Temperature". */
export function layerWords(layer: string): string {
  const known = LAYER_WORDS[layer];
  if (known) return known;
  const parts = layer.split(".");
  if (parts[0] === "climate") {
    if (parts[1] === "temp") return "Temperature";
    if (parts[1] === "precip") return "Rainfall";
    if (parts[1] === "windU" || parts[1] === "windV") return "Wind";
    if (parts[1] === "snow") return "Snow cover";
    if (parts[1] === "seaice") return "Sea ice";
  }
  if (parts[0] === "resources" && parts[1] && parts[1] in RESOURCE_NAMES) {
    return RESOURCE_NAMES[parts[1] as ResourceId];
  }
  // Any other layer: its own name, in words ("civilisations.habitability" is "Habitability").
  const own = parts
    .slice(1)
    .filter((x) => !/^\d+$/.test(x))
    .join(" ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return own ? `${own.charAt(0).toUpperCase()}${own.slice(1)}` : layer;
}

export interface PreviewWords {
  /** One sentence per thing that changed, biggest first. */
  lines: string[];
  /** Nothing changed: the same inputs gave the same world. */
  nothing: boolean;
}

/** Below this share of the surface a layer counts as unchanged (float noise, one stray cell). */
const NOTICEABLE = 0.0005;

const percent = (share: number): string => {
  const p = share * 100;
  return p >= 10 ? `${Math.round(p)}%` : p >= 1 ? `${p.toFixed(1)}%` : "under 1%";
};

/** Layers that are working values, not something the person sees: left out of the sentences. */
const INTERNAL = new Set(["crust.field", "water.to", "water.level"]);

/** A signed number with its sign: "+1.0", "−0.4". */
const signed = (v: number, digits: number): string =>
  `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(digits)}`;

export function describePreview(summary: PreviewSummary): PreviewWords {
  const share = new Map<string, number>();
  // For temperature and rain, how big the change is, not how much of the surface it touches.
  const temp = { delta: 0, n: 0 };
  const rain = { delta: 0, before: 0 };
  for (const l of summary.layers) {
    if (INTERNAL.has(l.layer)) continue;
    // A layer that did not exist before counts as wholly changed.
    const s = Number.isFinite(l.changedFraction) ? l.changedFraction : 1;
    const name = layerWords(l.layer);
    share.set(name, Math.max(share.get(name) ?? 0, s));
    if (l.meanDelta !== undefined && Number.isFinite(l.meanDelta)) {
      if (name === "Temperature") {
        temp.delta += l.meanDelta;
        temp.n++;
      } else if (name === "Rainfall" && l.meanBefore !== undefined) {
        rain.delta += l.meanDelta;
        rain.before += l.meanBefore;
      }
    }
  }
  const changed = [...share].filter(([, s]) => s >= NOTICEABLE).sort((a, b) => b[1] - a[1]);
  const lines: string[] = [];
  let climateDone = false;
  for (const [name, s] of changed) {
    const isClimate = name === "Temperature" || name === "Rainfall";
    if (isClimate && temp.n > 0) {
      // One sentence for both: "Mean +1.0 °C; rain unchanged."
      if (climateDone) continue;
      climateDone = true;
      const tempMean = temp.delta / temp.n;
      const rainShare = rain.before > 0 ? rain.delta / rain.before : 0;
      const tempText =
        share.get("Temperature")! >= NOTICEABLE && Math.abs(tempMean) >= 0.05
          ? `mean ${signed(tempMean, 1)} °C`
          : "temperature unchanged";
      const rainText =
        share.get("Rainfall") !== undefined &&
        share.get("Rainfall")! >= NOTICEABLE &&
        Math.abs(rainShare) >= 0.005
          ? `rainfall ${signed(rainShare * 100, Math.abs(rainShare) < 0.1 ? 1 : 0)}%`
          : "rain unchanged";
      const text = `${tempText}; ${rainText}.`;
      lines.push(`${text.charAt(0).toUpperCase()}${text.slice(1)}`);
      continue;
    }
    lines.push(`${name} changed over ${percent(s)} of the surface.`);
  }
  const { featuresKept: kept, featuresAdded: added, featuresRemoved: removed } = summary;
  if (added > 0 || removed > 0) {
    lines.push(`Places: ${kept} kept, ${added} new, ${removed} gone.`);
  }
  return { lines, nothing: lines.length === 0 };
}
