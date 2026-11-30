/**
 * The planet card: the one place a planet's physical values live. Changing a value marks the
 * stages that read it out of date; nothing is re-run by itself.
 */
import { type WorldInputs, maxMountainM } from "../../wizard/index.ts";
import { Check, Choice, Slider, rand } from "./Fields.tsx";
import type { Edit } from "./StageControls.tsx";

type Num =
  | "radiusEarth"
  | "gravityG"
  | "axialTiltDeg"
  | "dayHours"
  | "fluxEarth"
  | "eccentricity"
  | "greenhouseOffsetC";

const r2 = (v: number) => Math.round(v * 100) / 100;

export function PlanetCard({ inputs, edit }: { inputs: WorldInputs; edit: Edit }) {
  const p = inputs.planet;
  const num = (
    key: Num,
    label: string,
    min: number,
    max: number,
    step: number,
    unit: string,
    random: [number, number],
    scale: "linear" | "log" = "linear",
  ) => (
    <Slider
      label={label}
      value={p[key]}
      min={min}
      max={max}
      step={step}
      scale={scale}
      format={(v) => `${v}${unit}`}
      onChange={(v) => edit(label, (d) => void (d.planet[key] = v), `planet.${key}`)}
      random={() => r2(rand(random[0], random[1]))}
    />
  );
  return (
    <div className="ww-planet">
      <p className="ww-hint">
        Changing a value marks the stages that read it as out of date. Nothing is re-run until you
        do.
      </p>
      {num("radiusEarth", "Radius", 0.1, 5, 0.05, " × Earth", [0.6, 1.6], "log")}
      {num("gravityG", "Gravity", 0.1, 5, 0.05, " g", [0.5, 1.6], "log")}
      <p className="ww-hint">
        {inputs.mythMode
          ? "No limit (myth mode)."
          : `Tallest mountain this gravity allows: about ${maxMountainM(p, false).toLocaleString()} m.`}
      </p>
      {num("axialTiltDeg", "Axial tilt", 0, 90, 0.5, "°", [0, 45])}
      {num("dayHours", "Day length", 1, 1000, 1, " h", [10, 60], "log")}
      <Choice
        label="Spin direction"
        value={p.spin}
        options={[
          { id: "prograde", title: "Prograde", note: "West to east, as Earth" },
          { id: "retrograde", title: "Retrograde", note: "East to west" },
        ]}
        onChange={(v) => edit("Spin direction", (d) => void (d.planet.spin = v))}
      />
      {num("fluxEarth", "Stellar flux", 0.1, 5, 0.05, " × Earth", [0.7, 1.3], "log")}
      {num("eccentricity", "Eccentricity", 0, 0.5, 0.005, "", [0, 0.2])}
      {num("greenhouseOffsetC", "Greenhouse offset", -50, 100, 1, " °C", [-10, 30])}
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
