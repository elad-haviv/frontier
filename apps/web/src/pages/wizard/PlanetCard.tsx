/**
 * The planet card: the one place a planet's physical values live. Most of them now come from the
 * solar system (stage 4 of that level): the card shows them and sends you there to change them.
 * The values that belong to the surface alone (greenhouse offset, biosphere) are edited here.
 * Changing a value marks the stages that read it out of date; nothing is re-run by itself.
 */
import { type WorldInputs, maxMountainM } from "../../wizard/index.ts";
import { Check, Choice, Slider, rand } from "./Fields.tsx";
import type { Edit } from "./StageControls.tsx";

const r2 = (v: number) => Math.round(v * 100) / 100;
const show = (v: number, digits = 3) => String(Number(v.toPrecision(digits)));

export function PlanetCard({
  inputs,
  edit,
  openSystem,
}: {
  inputs: WorldInputs;
  edit: Edit;
  /** Opens the solar-system level, where the values that come from it are edited. */
  openSystem: () => void;
}) {
  const p = inputs.planet;
  // A world saved before the flag existed falls back to the old sign: a very long day.
  const locked = p.tidallyLocked ?? p.dayHours >= 50000;
  const fromSystem: { k: string; v: string }[] = [
    { k: "Radius", v: `${show(p.radiusEarth)} × Earth` },
    { k: "Gravity", v: `${show(p.gravityG)} g` },
    { k: "Axial tilt", v: `${show(p.axialTiltDeg)}°` },
    {
      k: "Day length",
      v: `${show(p.dayHours)} h${locked ? " (tidally locked: the day is the year)" : ""}`,
    },
    { k: "Spin direction", v: p.spin === "prograde" ? "Prograde" : "Retrograde" },
    { k: "Starlight", v: `${show(p.fluxEarth)} × Earth` },
    { k: "Eccentricity", v: show(p.eccentricity) },
    ...(p.yearDays !== undefined ? [{ k: "Year", v: `${show(p.yearDays)} days` }] : []),
    { k: "Tidal locking", v: locked ? "Locked" : "Not locked" },
    // Only once the solar system's moons stage has been made or edited (older worlds have none).
    ...(p.tideRangeM !== undefined
      ? [{ k: "Tides", v: `${show(p.tideRangeM)} m at new and full moon (wears coasts)` }]
      : []),
  ];
  return (
    <div className="ww-planet">
      <p className="ww-hint">
        Changing a value marks the stages that read it as out of date. Nothing is re-run until you
        do.
      </p>
      <section aria-labelledby="ww-card-sys" className="ww-card-sys">
        <h3 id="ww-card-sys">From the solar system</h3>
        <dl className="ww-card-list" data-testid="card-from-system">
          {fromSystem.map((r) => (
            <div key={r.k}>
              <dt>{r.k}</dt>
              <dd>{r.v}</dd>
            </div>
          ))}
        </dl>
        <p className="ww-hint">
          {inputs.mythMode
            ? "No mountain limit (myth mode)."
            : `Tallest mountain this gravity allows: about ${maxMountainM(p, false).toLocaleString()} m.`}
        </p>
        <button type="button" className="ww-ghost" onClick={openSystem}>
          Edit in System
        </button>
      </section>
      <Slider
        label="Greenhouse offset"
        value={p.greenhouseOffsetC}
        min={-50}
        max={100}
        step={1}
        format={(v) => `${v} °C`}
        onChange={(v) =>
          edit(
            "Greenhouse offset",
            (d) => void (d.planet.greenhouseOffsetC = v),
            "planet.greenhouseOffsetC",
          )
        }
        random={() => r2(rand(-10, 30))}
      />
      <Choice
        label="Biosphere"
        value={p.biosphere}
        options={[
          { id: "none", title: "None" },
          { id: "microbial", title: "Microbial" },
          { id: "complex", title: "Complex" },
        ]}
        onChange={(v) => edit("Biosphere", (d) => void (d.planet.biosphere = v))}
      />
      <Check
        label="Myth mode (physics limits off)"
        checked={inputs.mythMode}
        note="Lets mountains and worlds break the rules of physics"
        onChange={(v) => edit("Myth mode", (d) => void (d.mythMode = v))}
      />
    </div>
  );
}
