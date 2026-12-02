/** Region and site rules: patches of the surface the author opened, and the towns drawn in detail. */
import { cellAt, makeGrid } from "../../core/grid.ts";
import { finding, whereAt } from "../helpers.ts";
import type { AuditContext, AuditRule } from "../types.ts";

const EARTH_KM = 6371;

export const regionAtSea: AuditRule = {
  id: "region.at-sea",
  level: "region",
  kind: "climate",
  needsSurface: true,
  title: "A region opened on open water",
  about: "A region centred on the sea has no towns, roads or fields to draw.",
  looksAt: (ctx) => ctx.inputs.regions.length > 0,
  check(ctx) {
    const s = ctx.surface;
    const h = s?.rasters["erosion.height"] ?? s?.rasters["height.v0"];
    if (!s || !h) return [];
    const grid = makeGrid(s.n);
    const out = [];
    for (const r of ctx.inputs.regions) {
      const c = cellAt(grid, r.centre[0], r.centre[1], r.centre[2]);
      if (c < 0 || h[c]! > ctx.inputs.planet.seaLevelM - 200) continue;
      out.push(
        finding(
          regionAtSea,
          r.id,
          "note",
          { ...whereAt(r.centre, r.name), level: "region", region: r.id },
          `${r.name} is centred on open sea.`,
          "More than 200 m of water lies above its middle, so most of what the region would show is ocean floor.",
        ),
      );
    }
    return out;
  },
};

export const regionTooWide: AuditRule = {
  id: "region.too-wide",
  level: "region",
  kind: "physics",
  title: "A region wider than the planet allows",
  about: "A flat patch wider than a tenth of the planet's circumference is visibly distorted.",
  looksAt: (ctx) => ctx.inputs.regions.length > 0,
  check(ctx) {
    const circumference = 2 * Math.PI * EARTH_KM * ctx.inputs.planet.radiusEarth;
    const out = [];
    for (const r of ctx.inputs.regions) {
      if (r.widthKm <= circumference / 10) continue;
      out.push(
        finding(
          regionTooWide,
          r.id,
          "note",
          { ...whereAt(r.centre, r.name), level: "region", region: r.id },
          `${r.name} is ${Math.round(r.widthKm).toLocaleString("en-US")} km wide on a planet only ${Math.round(circumference).toLocaleString("en-US")} km round.`,
          "A flat map of more than a tenth of the globe stretches the edges, so distances there are wrong.",
        ),
      );
    }
    return out;
  },
};

/** All the places a site can name: the settlements and forts of the map, and the author's own. */
function knownPlaceIds(ctx: AuditContext): Set<string> | null {
  const s = ctx.surface;
  if (!s) return null;
  const ids = new Set<string>();
  for (const f of s.features) ids.add(f.id);
  for (const u of ctx.inputs.userFeatures) ids.add(u.id);
  return ids;
}

export const sitePlaceMissing: AuditRule = {
  id: "site.place-missing",
  level: "site",
  kind: "reach",
  needsSurface: true,
  title: "A site whose place is gone",
  about: "A site is drawn from a place of the map; the place must still exist.",
  looksAt: (ctx) => ctx.inputs.sites.length > 0,
  check(ctx) {
    const ids = knownPlaceIds(ctx);
    if (!ids) return [];
    const out = [];
    for (const site of ctx.inputs.sites) {
      if (ids.has(site.placeId)) continue;
      // A place made with the world's simulation may be absent from a coarser or a re-made map.
      out.push(
        finding(
          sitePlaceMissing,
          site.id,
          "warning",
          { level: "site", label: site.name, site: site.id },
          `The site ${site.name} belongs to a place that is no longer on the map.`,
          "The settlement it was drawn from is not in the world's places now (a new history, or the place was deleted).",
        ),
      );
    }
    return out;
  },
};

export const siteCrowded: AuditRule = {
  id: "site.crowded",
  level: "site",
  kind: "physics",
  title: "More people than a town of that size holds",
  about: "A town of old times seldom holds more than about 30,000 people to the square kilometre.",
  looksAt: (ctx) => ctx.inputs.sites.length > 0,
  check(ctx) {
    const out = [];
    for (const site of ctx.inputs.sites) {
      if (!site.popOverride || !site.widthM) continue;
      const km2 = (site.widthM / 1000) ** 2;
      const density = site.popOverride / km2;
      if (density <= 30000) continue;
      out.push(
        finding(
          siteCrowded,
          site.id,
          "note",
          { level: "site", label: site.name, site: site.id },
          `${site.name} would hold about ${Math.round(density).toLocaleString("en-US")} people to the square kilometre.`,
          `${site.popOverride.toLocaleString("en-US")} people in ${site.widthM.toLocaleString("en-US")} m of width is denser than any old town could be packed.`,
        ),
      );
    }
    return out;
  },
};

export const PLACE_RULES: AuditRule[] = [regionAtSea, regionTooWide, sitePlaceMissing, siteCrowded];
