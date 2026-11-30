/**
 * What the world says about a place, in plain lines: used for the skeleton entry of a feature and
 * as the facts the AI is given when it drafts one. Pure: it reads rasters at a point.
 */
import { BIOME_NAMES } from "../render/palettes.ts";
import type { RenderWorld } from "../render/views.ts";
import { type Vec3, cellAt, vecToLatLon } from "../core/index.ts";
import { type FeatureRow, kindWords } from "../features/model.ts";
import { roundSig } from "../core/util.ts";
import { civFactLines, isCivRow, isRouteKind, isTerritoryKind } from "../features/civ.ts";

const EARTH_KM = 6371;
const RAD = 180 / Math.PI;

/** "41° N, 22° E". */
export function whereWords(p: Vec3): string {
  const { lat, lon } = vecToLatLon(p);
  const ns = `${Math.abs(Math.round(lat * RAD))}° ${lat >= 0 ? "N" : "S"}`;
  const ew = `${Math.abs(Math.round(lon * RAD))}° ${lon >= 0 ? "E" : "W"}`;
  return `${ns}, ${ew}`;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

/** The height, climate and biome at a point, one line each. */
export function groundFacts(world: RenderWorld, p: Vec3): string[] {
  const c = cellAt(world.grid, p[0], p[1], p[2]);
  const out: string[] = [];
  const h = (world.raster("erosion.height") ?? world.raster("height.v0"))?.[c];
  if (h !== undefined) {
    const up = h - world.seaLevelM;
    out.push(
      up > 0
        ? `Height: about ${round(up, 10).toLocaleString("en")} m above the sea`
        : `Depth: about ${round(-up, 10).toLocaleString("en")} m below the sea`,
    );
  }
  const t = world.raster("climate.temp.mean")?.[c];
  const r = world.raster("climate.precip.annual")?.[c];
  if (t !== undefined && r !== undefined) {
    out.push(
      `Climate: ${Math.round(t)} °C on average, ${round(r, 10).toLocaleString("en")} mm of rain or snow a year`,
    );
  }
  const b = world.raster("biomes.class")?.[c];
  if (b !== undefined && BIOME_NAMES[b]) out.push(`Biome: ${BIOME_NAMES[b]}`);
  return out;
}

const bearing = (from: Vec3, to: Vec3): string => {
  const a = vecToLatLon(from);
  const b = vecToLatLon(to);
  const dLon = b.lon - a.lon;
  const y = Math.sin(dLon) * Math.cos(b.lat);
  const x = Math.cos(a.lat) * Math.sin(b.lat) - Math.sin(a.lat) * Math.cos(b.lat) * Math.cos(dLon);
  const deg = (Math.atan2(y, x) * RAD + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][
    Math.round(deg / 45) % 8
  ]!;
};

/** The named places nearest this one, with how far and which way. */
export function nearbyFacts(
  row: Pick<FeatureRow, "id" | "position">,
  others: readonly FeatureRow[],
  radiusKm: number,
  count = 4,
): string[] {
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return (
    others
      // Territories and routes have no one place to be near.
      .filter((o) => o.id !== row.id && o.name && !isTerritoryKind(o.kind) && !isRouteKind(o.kind))
      .map((o) => ({ o, d: Math.acos(Math.max(-1, Math.min(1, dot(o.position, row.position)))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map(
        ({ o, d }) =>
          `Near: ${o.name} (${kindWords(o.kind).singular.toLowerCase()}), about ${round(d * radiusKm, 10).toLocaleString("en")} km ${bearing(row.position, o.position)}`,
      )
  );
}

/** "9 million km²", "45,000 km²", "820 km²": an area to two figures, never "9,027,100". */
export function areaText(km2: number): string {
  const v = roundSig(km2, 2);
  if (v >= 1e6)
    return `${(v / 1e6).toLocaleString("en", { maximumFractionDigits: 1 })} million km²`;
  return `${v.toLocaleString("en")} km²`;
}

/** "30 cm", "1.8 m", "28 m": a length to two figures, in centimetres under a metre. */
export function lengthText(m: number): string {
  if (m < 1) return `${roundSig(m * 100, 2).toLocaleString("en")} cm`;
  return `${roundSig(m, 2).toLocaleString("en")} m`;
}

const DOING: Record<string, string> = {
  burrower: "burrowing",
  climber: "climbing",
  hopper: "hopping",
  trekker: "trekking",
  stalker: "stalking",
  ambusher: "ambushing",
  browser: "browsing",
  swarm: "swarming",
};

/** "A burrowing grazer, on land", "A tall grass, on land", "A reef hunter (predator), in the sea". */
function kindLine(role: string, form: string, where: string): string {
  const doing = DOING[form];
  const roleWord = role === "producer" ? "" : role;
  if (!form) return `${role === "producer" ? "A plant or alga" : `A ${role}`}, ${where}`;
  if (role === "producer") return `A ${form}, ${where}`;
  if (form === roleWord) return `A ${form}, ${where}`;
  if (doing) return `A ${doing} ${roleWord}, ${where}`;
  return `A ${form} (${roleWord}), ${where}`;
}

/** What a species' feature says about it: its place in the food chain, its build, its range and its food. */
export function speciesFacts(row: FeatureRow, all: readonly FeatureRow[]): string[] {
  const p = row.props;
  const out: string[] = [];
  const role = typeof p["role"] === "string" ? p["role"] : "";
  const where = p["habitat"] === "sea" ? "in the sea" : "on land";
  const form = typeof p["form"] === "string" ? p["form"] : "";
  out.push(kindLine(role, form, where));
  if (typeof p["reasons"] === "string" && p["reasons"]) out.push(`Habitat: ${p["reasons"]}`);
  const area = typeof p["areaKm2"] === "number" ? p["areaKm2"] : null;
  if (area !== null) {
    out.push(area > 0 ? `Range: about ${areaText(area)}` : "Range: none (no place fits it)");
  }
  const size = typeof p["sizeM"] === "number" ? p["sizeM"] : null;
  const at1g = typeof p["sizeAt1gM"] === "number" ? p["sizeAt1gM"] : null;
  if (size !== null) {
    const build = typeof p["build"] === "string" ? p["build"] : "of an Earth-like build";
    const how = build === "of an Earth-like build" ? "built much as on Earth" : build;
    const dim = role === "producer" ? "tall" : "long";
    out.push(
      `Size: ${lengthText(size)} ${dim}, ${how}${at1g !== null && at1g !== size ? ` (${lengthText(at1g)} at Earth's gravity)` : ""}`,
    );
  }
  if (typeof p["massKg"] === "number")
    out.push(`Mass: about ${p["massKg"].toLocaleString("en")} kg`);
  if (typeof p["eats"] === "string" && p["eats"]) out.push(`Lives on: ${p["eats"]}`);
  const ids = Array.isArray(p["eatsIds"]) ? (p["eatsIds"] as unknown[]) : [];
  const names = ids.flatMap((id) => {
    const o = all.find((r) => r.id === id);
    return o?.name ? [o.name] : [];
  });
  if (names.length > 0) out.push(`Eats: ${names.join(", ")}`);
  if (p["domesticable"] === true) out.push("People could keep it");
  if (typeof p["origin"] === "string" && p["origin"] !== "native") {
    const note =
      typeof p["originNote"] === "string" && p["originNote"] ? `: ${p["originNote"]}` : "";
    out.push(
      `Origin: ${p["origin"] === "arrived" ? "came from elsewhere" : "made by someone"}${note}`,
    );
  }
  return out;
}

/** Every line of fact about a feature: where it is, what it is, the ground, and its neighbours. */
export function featureFacts(
  row: FeatureRow,
  world: RenderWorld,
  all: readonly FeatureRow[],
  radiusEarth = 1,
): string[] {
  const p = row.props;
  if (p["species"] === true) {
    return [
      ...speciesFacts(row, all),
      `Began near: ${whereWords(row.position)}`,
      ...groundFacts(world, row.position),
    ];
  }
  if (isCivRow(row)) {
    // A state, people, culture, religion, settlement or route of the civilisations stage: what it is
    // and its history first, then (for a place) the ground it stands on and what is near.
    return [
      `Where: ${whereWords(row.position)}`,
      ...civFactLines(row, all),
      ...(row.geom === "point" ? groundFacts(world, row.position) : []),
      ...(row.geom === "point" || row.kind === "state"
        ? nearbyFacts(row, all, EARTH_KM * radiusEarth)
        : []),
    ];
  }
  const lines = [`Where: ${whereWords(row.position)}`];
  const num = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : null);
  if (typeof p["size"] === "string") lines.push(`Size: ${String(p["size"]).replace(/-/g, " ")}`);
  if (typeof p["reasons"] === "string" && p["reasons"]) lines.push(`Sited for: ${p["reasons"]}`);
  const area = num("areaKm2");
  if (area !== null) lines.push(`Area: about ${areaText(area)}`);
  const len = num("length") ?? num("lengthKm");
  if (len !== null) lines.push(`Length: about ${round(len, 10).toLocaleString("en")} km`);
  const drop = num("dropM");
  if (drop !== null) lines.push(`Drop: about ${round(drop, 10).toLocaleString("en")} m`);
  const depth = num("depthM");
  if (depth !== null) lines.push(`Cut: about ${round(depth, 10).toLocaleString("en")} m deep`);
  const thick = num("thicknessM");
  if (thick !== null) lines.push(`Ice: about ${round(thick, 10).toLocaleString("en")} m thick`);
  if (typeof p["what"] === "string") lines.push(`Known as ${p["what"]}`);
  if (typeof p["resource"] === "string" && typeof p["richness"] === "string") {
    lines.push(`Resource: ${p["resource"]}, a ${p["richness"]} deposit`);
  }
  if (p["navigable"] === true) lines.push("Navigable by boat");
  if (p["salt"] === true) lines.push("A salt lake");
  lines.push(...groundFacts(world, row.position));
  lines.push(...nearbyFacts(row, all, EARTH_KM * radiusEarth));
  return lines;
}
