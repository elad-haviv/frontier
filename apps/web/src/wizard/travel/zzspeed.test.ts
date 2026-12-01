import { it } from "vitest";
import { updateInputs } from "../core/worldState.ts";
import { type Vec3 } from "../core/util.ts";
import { addRegionIn } from "../region/edits.ts";
import { buildRegion } from "../region/generate.ts";
import { builtSurface } from "../region/testSurface.ts";
import { type TravelWorld, planRoute } from "./model.ts";
import { travelWorldOfSurface } from "./world.ts";

function measure(label: string, w: TravelWorld, trips: number, maxKm: number) {
  const g = w.grid;
  const out: string[] = [];
  for (const mode of (process.env["MODES"] ?? "foot,horse").split(",") as (
    "foot" | "horse" | "ship"
  )[])
    for (const season of ["summer", "winter"] as const) {
      const rows = new Map<string, { km: number; days: number }>();
      let ok = 0,
        fail = 0,
        tk = 0,
        td = 0,
        sk = 0;
      let s = 12345;
      const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
      for (let t = 0; t < trips; t++) {
        const a = Math.floor(rnd() * g.count);
        const b = Math.floor(rnd() * g.count);
        const va: Vec3 = [g.x[a]!, g.y[a]!, g.z[a]!];
        const vb: Vec3 = [g.x[b]!, g.y[b]!, g.z[b]!];
        const r = planRoute(w, { from: va, to: vb, mode, season });
        if (!r.ok) {
          fail++;
          continue;
        }
        if (r.straightKm > maxKm || r.straightKm < 3) continue;
        ok++;
        tk += r.km;
        td += r.days;
        sk += r.straightKm;
        for (const row of r.breakdown) {
          const x = rows.get(row.id) ?? { km: 0, days: 0 };
          x.km += row.km;
          x.days += row.days;
          rows.set(row.id, x);
        }
      }
      out.push(
        `${label} ${mode} ${season}: ok ${ok} fail ${fail} overall ${(tk / Math.max(td, 1e-9)).toFixed(1)} km/d, detour ${(tk / Math.max(sk, 1)).toFixed(2)}; ` +
          [...rows]
            .map(
              ([k, v]) =>
                `${k} ${(v.km / Math.max(v.days, 1e-9)).toFixed(0)} (${Math.round(v.km)}km)`,
            )
            .join(", "),
      );
    }
  console.info(out.join("\n"));
}

it("speeds", async () => {
  const { inputs, surface } = await builtSurface(48213, 96);
  const sw = travelWorldOfSurface(surface, inputs)!;
  measure("surface", sw, 200, 9000);
  const towns = surface.features.filter((f) => f.kind === "settlement" && f.geom === "point");
  const centre = (towns[3] as { position: Vec3 }).position;
  for (const [km, n] of [
    [200, 96],
    [500, 144],
  ] as const) {
    const d = updateInputs(inputs, (x) => {
      addRegionIn(x, centre, km, n);
    });
    const r = buildRegion(surface, d, d.regions[0]!)!;
    measure(`region ${km}/${n}`, r.travel, 150, km);
  }
}, 600000);
