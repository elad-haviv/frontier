/**
 * The site in a chosen year as GeoJSON: every object that stands then (or lies in ruin), with the
 * years it stands and the state it is in. Coordinates are on the planet, from the site's own place.
 * Trees are left out (they are many and carry nothing); fields are kept as areas.
 */
import { lonLat } from "../export/geojson.ts";
import { footprint } from "./geom.ts";
import { type SiteBuild, viewAt, lifeOf } from "./build.ts";
import { fromLocal } from "./ground.ts";
import type { P } from "./schema.ts";

export interface SiteGeoJson {
  type: "FeatureCollection";
  properties: Record<string, unknown>;
  features: {
    type: "Feature";
    geometry:
      | { type: "Point"; coordinates: [number, number] }
      | { type: "LineString"; coordinates: [number, number][] }
      | { type: "Polygon"; coordinates: [number, number][][] };
    properties: Record<string, unknown>;
  }[];
}

export function siteGeoJson(
  b: SiteBuild,
  year: number,
  names: ReadonlyMap<string, string>,
): SiteGeoJson {
  const view = viewAt(b, year);
  const ll = (p: P): [number, number] => lonLat(fromLocal(b.ground.frame, p));
  const features: SiteGeoJson["features"] = [];
  for (const v of view.objects) {
    const o = v.o;
    if (o.kind === "tree") continue;
    const props: Record<string, unknown> = {
      id: o.id,
      kind: o.kind,
      stage: o.stage,
      name: names.get(o.id) ?? (typeof o.props["name"] === "string" ? o.props["name"] : null),
      state: v.state,
      built: v.built,
      ended: v.ended,
      periods: (b.spans.get(o.id) ?? []).map((s) => ({ from: s.from, to: s.to })),
      history: lifeOf(b, o.id),
    };
    if (typeof o.props["district"] === "string") props["district"] = o.props["district"];
    let geometry: SiteGeoJson["features"][number]["geometry"] | null = null;
    if (o.geom === "point" && o.at && o.size && o.kind !== "well" && o.kind !== "square") {
      const ring = footprint(o.at, o.size, o.angle ?? 0).map(ll);
      geometry = { type: "Polygon", coordinates: [[...ring, ring[0]!]] };
    } else if (o.geom === "point" && o.at) geometry = { type: "Point", coordinates: ll(o.at) };
    else if (o.geom === "path" && o.points && o.points.length >= 2)
      geometry = { type: "LineString", coordinates: o.points.map(ll) };
    else if (o.geom === "polygon" && o.points && o.points.length >= 3) {
      const ring = o.points.map(ll);
      geometry = { type: "Polygon", coordinates: [[...ring, ring[0]!]] };
    }
    if (geometry) features.push({ type: "Feature", geometry, properties: props });
  }
  return {
    type: "FeatureCollection",
    properties: {
      site: b.spec.name,
      year,
      people: view.pop,
      pattern: b.pattern,
      widthM: b.ground.widthM,
      note: "Year 0 is the present; years before are negative. Trees are not listed.",
    },
    features,
  };
}
