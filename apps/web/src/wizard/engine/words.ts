/**
 * What a re-run changed, in words, for the before/after comparison. Layers are named the way the
 * person knows them, and the twelve months of a climate layer count as one.
 */
import type { Grid, Raster } from "../core/grid.ts";
import type { StageId } from "../core/index.ts";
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
  "plates.id": "Plate map",
  "plates.crust": "Land and sea",
  "plates.boundary": "Plate boundaries",
  "plates.uplift": "Mountain building",
  "plates.trench": "Trenches",
  "plates.ridge": "Spreading ridges",
  "plates.basin": "Ancient basins",
  "plates.hot": "Hotspot chains",
  "plates.speed": "Plate motion",
  "plates.vE": "Plate motion",
  "plates.vN": "Plate motion",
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
  if (parts[0] === "plates" && parts[1] === "snap") return "The timeline";
  if (parts[0] === "life") {
    if (parts[1] === "range") return "Species ranges";
    if (parts[1] === "vegetation") return "Plant and algae cover";
    if (parts[1] === "habitability") return "Where people can live";
    if (parts[1] === "crops") return "Farming potential";
    if (parts[1] === "pasture") return "Grazing potential";
  }
  if (parts[0] === "civilisations") {
    const what = {
      state: "States",
      culture: "Cultures",
      religion: "Religions",
      population: "Population",
      people: "Peoples",
      capacity: "What the land can feed",
      habitability: "Habitability",
      road: "Roads",
    }[parts[1] ?? ""];
    if (what) return what;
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

export const percent = (share: number): string => {
  const p = share * 100;
  return p >= 10 ? `${Math.round(p)}%` : p >= 1 ? `${p.toFixed(1)}%` : "under 1%";
};

/** "12% of the surface", or "under 1% of the surface" (never "over under 1%"). */
const ofSurface = (share: number): string =>
  `${percent(share) === "under 1%" ? "on " : "over "}${percent(share)} of the surface`;

/** Layers that are working values, not something the person sees: left out of the sentences. */
const INTERNAL = new Set([
  "crust.field",
  "water.to",
  "water.level",
  "plates.start",
  "plates.activity",
  "plates.orogenyAge",
]);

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
    lines.push(`${name} changed ${ofSurface(s)}.`);
  }
  const { featuresKept: kept, featuresAdded: added, featuresRemoved: removed } = summary;
  if (added > 0 || removed > 0) {
    lines.push(`Places: ${kept} kept, ${added} new, ${removed} gone.`);
  }
  return { lines, nothing: lines.length === 0 };
}

// ---- Erosion, in metres ---------------------------------------------------------------------------

/** What erosion did, in metres: read from the heights before and after and the two erosion layers. */
export interface ErosionSummary {
  /** The deepest cut, in metres of rock taken away. */
  deepestCutM: number;
  /** The most silt laid down, in metres. */
  mostSiltM: number;
  /** The highest summit above the sea, before and after. */
  summitBeforeM: number;
  summitAfterM: number;
  /** The area-weighted mean change of the land's height: negative is lower. */
  meanLandChangeM: number;
}

/**
 * The erosion figures from the rasters of a frame, or null when erosion has not run. `height.v0`
 * is the heights before erosion and `erosion.height` the heights after it.
 */
export function erosionSummary(
  grid: Grid,
  raster: (layer: string) => Raster | undefined,
  seaLevelM: number,
): ErosionSummary | null {
  const removed = raster("erosion.removed");
  const laid = raster("erosion.deposited");
  const before = raster("height.v0");
  const after = raster("erosion.height");
  if (!removed || !laid || !before || !after) return null;
  let deepest = 0;
  let silt = 0;
  let top0 = 0;
  let top1 = 0;
  let sum = 0;
  let area = 0;
  for (let i = 0; i < grid.count; i++) {
    if (removed[i]! > deepest) deepest = removed[i]!;
    if (laid[i]! > silt) silt = laid[i]!;
    if (before[i]! > seaLevelM) {
      top0 = Math.max(top0, before[i]! - seaLevelM);
      sum += (after[i]! - before[i]!) * grid.area[i]!;
      area += grid.area[i]!;
    }
    if (after[i]! > seaLevelM) top1 = Math.max(top1, after[i]! - seaLevelM);
  }
  return {
    deepestCutM: Math.round(deepest),
    mostSiltM: Math.round(silt),
    summitBeforeM: Math.round(top0),
    summitAfterM: Math.round(top1),
    meanLandChangeM: area > 0 ? Math.round(sum / area) : 0,
  };
}

const metres = (m: number): string => `${Math.abs(Math.round(m)).toLocaleString("en")} m`;

/** "14 m lower", "3 m higher", or "about the same". */
const lowerBy = (m: number, ordinary: string): string =>
  Math.round(m) === 0 ? "about the same" : `${metres(m)} ${m < 0 ? ordinary : "higher"}`;

/** The four lines of the "What erosion did" box. */
export function erosionLines(e: ErosionSummary): string[] {
  return [
    `Deepest cut: ${metres(e.deepestCutM)}`,
    `Most silt laid down: ${metres(e.mostSiltM)}`,
    `Highest summit: ${metres(e.summitBeforeM)} \u2192 ${metres(e.summitAfterM)}`,
    `Land on average: ${lowerBy(e.meanLandChangeM, "lower")}`,
  ];
}

/** One sentence for the before/after of an erosion run. */
export function erosionSentence(e: ErosionSummary): string {
  const summits = e.summitBeforeM - e.summitAfterM;
  return [
    `Valleys up to ${metres(e.deepestCutM)} deeper`,
    summits > 0 ? `summits up to ${metres(summits)} lower` : "summits as high as before",
    `silt up to ${metres(e.mostSiltM)}`,
    `land on average ${lowerBy(e.meanLandChangeM, "lower")}`,
  ]
    .join("; ")
    .concat(".");
}

// ---- One line per stage, for a run of several ---------------------------------------------------------

export interface StageLineInput {
  stage: StageId;
  title: string;
  summary: PreviewSummary;
  /** For Erosion: what it did (from the frame after the run). */
  erosion?: ErosionSummary | null | undefined;
  /** For Biomes: the share of the surface that is land, so "of the land" is said honestly. */
  landShare?: number | undefined;
  /** For Civilisations: the planet has no life, so no settlements can be made. */
  noLife?: boolean;
}

export interface StageLine {
  line: string;
  changed: boolean;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The sentence for a made-again stage: at most two facts, the biggest first. */
export function stageLine(i: StageLineInput): StageLine {
  const { summary: s } = i;
  const facts: string[] = [];
  const share = (pred: (layer: string) => boolean) =>
    Math.max(
      0,
      ...s.layers
        .filter((l) => !INTERNAL.has(l.layer) && pred(l.layer))
        .map((l) => (Number.isFinite(l.changedFraction) ? l.changedFraction : 1)),
    );
  const places = (one: string, many: string) => {
    if (s.featuresAdded > 0) facts.push(plural(s.featuresAdded, `new ${one}`, `new ${many}`));
    if (s.featuresRemoved > 0) facts.push(`${s.featuresRemoved} gone`);
  };
  if (i.stage === "civilisations" && i.noLife) {
    return { line: `${i.title}: no life, so no settlements.`, changed: true };
  }
  if (i.stage === "climate") {
    let tDelta = 0;
    let tN = 0;
    let rDelta = 0;
    let rBefore = 0;
    for (const l of s.layers) {
      const name = layerWords(l.layer);
      if (l.meanDelta === undefined || !Number.isFinite(l.meanDelta)) continue;
      if (name === "Temperature") {
        tDelta += l.meanDelta;
        tN++;
      } else if (name === "Rainfall" && l.meanBefore !== undefined) {
        rDelta += l.meanDelta;
        rBefore += l.meanBefore;
      }
    }
    const t = tN > 0 ? tDelta / tN : 0;
    const r = rBefore > 0 ? rDelta / rBefore : 0;
    if (Math.abs(t) >= 0.05)
      facts.push(`${Math.abs(t).toFixed(1)} \u00b0C ${t < 0 ? "cooler" : "warmer"}`);
    if (Math.abs(r) >= 0.005) facts.push(`rain ${signed(r * 100, Math.abs(r) < 0.1 ? 1 : 0)}%`);
    if (facts.length === 0 && share((l) => l.startsWith("climate.")) >= NOTICEABLE) {
      facts.push(`ice and snow changed ${ofSurface(share((l) => l.startsWith("climate.")))}`);
    }
  } else if (i.stage === "erosion") {
    if (i.erosion) {
      facts.push(`valleys up to ${metres(i.erosion.deepestCutM)} deeper`);
      const summits = i.erosion.summitBeforeM - i.erosion.summitAfterM;
      if (summits > 0) facts.push(`summits up to ${metres(summits)} lower`);
    }
  } else if (i.stage === "biomes") {
    const c = share((l) => l === "biomes.class" || l === "biomes.koppen");
    if (c >= NOTICEABLE) {
      const land = i.landShare && i.landShare > 0 ? Math.min(1, c / i.landShare) : null;
      facts.push(
        land !== null
          ? `${percent(land)} of the land changed`
          : `${percent(c)} of the surface changed`,
      );
    }
  } else if (i.stage === "water") {
    places("place", "places");
  } else if (i.stage === "resources") {
    places("deposit", "deposits");
  } else if (i.stage === "life") {
    places("species", "species");
  } else if (i.stage === "civilisations") {
    // Its features are mostly the history (hundreds of events, new ones every run), so the line
    // says what the maps did: where the borders moved and how the people changed.
    const states = share((l) => l === "civilisations.state");
    const people = share((l) => l === "civilisations.population");
    if (states >= NOTICEABLE) facts.push(`borders changed ${ofSurface(states)}`);
    if (people >= NOTICEABLE) facts.push(`population changed ${ofSurface(people)}`);
  } else if (i.stage === "landmarks") {
    places("one", "ones");
    // "25 new ones" reads badly: say "25 new".
    for (let k = 0; k < facts.length; k++) facts[k] = facts[k]!.replace(/ ones?$/, "");
  }
  if (facts.length === 0) {
    // Any other stage (or one with no places to count): the biggest layer change.
    const c = share(() => true);
    if (c >= NOTICEABLE) {
      const top = [...s.layers]
        .filter((l) => !INTERNAL.has(l.layer))
        .sort(
          (a, b) =>
            (Number.isFinite(b.changedFraction) ? b.changedFraction : 1) -
            (Number.isFinite(a.changedFraction) ? a.changedFraction : 1),
        )[0];
      facts.push(`${top ? layerWords(top.layer).toLowerCase() : "it"} changed ${ofSurface(c)}`);
    }
  }
  if (facts.length === 0) return { line: `${i.title}: no change.`, changed: false };
  return { line: `${i.title}: ${facts.slice(0, 2).join(", ")}.`, changed: true };
}
