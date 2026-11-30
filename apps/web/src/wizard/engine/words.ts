/**
 * What a re-run changed, in words, for the before/after comparison. Layers are named the way the
 * person knows them, and the twelve months of a climate layer count as one.
 */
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
  }
  return layer;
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

export function describePreview(summary: PreviewSummary): PreviewWords {
  const share = new Map<string, number>();
  for (const l of summary.layers) {
    if (INTERNAL.has(l.layer)) continue;
    // A layer that did not exist before counts as wholly changed.
    const s = Number.isFinite(l.changedFraction) ? l.changedFraction : 1;
    const name = layerWords(l.layer);
    share.set(name, Math.max(share.get(name) ?? 0, s));
  }
  const changed = [...share].filter(([, s]) => s >= NOTICEABLE).sort((a, b) => b[1] - a[1]);
  const lines = changed.map(([name, s]) => `${name} changed over ${percent(s)} of the surface.`);
  const { featuresKept: kept, featuresAdded: added, featuresRemoved: removed } = summary;
  if (added > 0 || removed > 0) {
    lines.push(`Features: ${kept} kept, ${added} added, ${removed} removed.`);
  }
  return { lines, nothing: lines.length === 0 };
}
