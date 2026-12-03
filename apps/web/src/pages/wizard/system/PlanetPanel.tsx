/** Stages 3 and 4 for one planet: its orbit, size and type, then its planet card; and what its surface gets. */
import { Plus, Trash2 } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { type WorldInputs } from "../../../wizard/index.ts";
import {
  PLANET_TYPES,
  PLANET_TYPE_NAMES,
  type PlanetBody,
  type SystemInputs,
  type SystemSources,
  SURFACE_TYPES,
  derivePlanet,
  fluxInRange,
  orbitRangeAU,
  patchPlanet,
  planetColor,
  radiusFromMass,
  randomValue,
  kmWords,
  moveIntoHabitableZone,
  habitableMiddleAU,
  readoutSentence,
  tempWords,
  removePlanet,
  setHost,
  toggleStageLock,
  warningsFor,
} from "../../../wizard/system/index.ts";
import { Advanced, Check, Choice, Slider } from "../Fields.tsx";
import { type Change, ColorField, Fact, NumberField, f2 } from "./Parts.tsx";

const MASS_RANGE: Record<PlanetBody["type"], [number, number]> = {
  rocky: [0.05, 12],
  ocean: [0.3, 20],
  "ice-giant": [5, 60],
  "gas-giant": [30, 4000],
};

export function PlanetPanel({
  inputs,
  system,
  sources,
  planet,
  simple,
  stage,
  change,
  hostLabel,
  onRemoved,
  onAdd,
  onOpenCard,
  home = true,
  confirmRemove,
}: {
  inputs: WorldInputs;
  system: SystemInputs;
  sources: SystemSources;
  planet: PlanetBody;
  simple: boolean;
  /** Which stage's controls to show: the planet's orbit and size (3) or its planet card (4). */
  stage: "planets" | "card";
  change: Change;
  hostLabel: string;
  onRemoved: () => void;
  onAdd: () => void;
  onOpenCard: () => void;
  /**
   * False for a planet of another star's system: none of them is the world being built, so there is
   * no "this world", no planet card, no surface range on the orbit and no myth switch (that is the
   * whole world's, set at home).
   */
  home?: boolean;
  /** Asked before a planet that has moons or rings goes (another star's system only). */
  confirmRemove?: (planetName: string, moons: number, rings: number) => Promise<boolean>;
}) {
  const myth = inputs.mythMode;
  const seed = inputs.seed;
  const f = derivePlanet(system, planet, sources);
  const isHost = home && planet.id === system.hostId;
  const id = planet.id;
  const [aLo, aHi] = orbitRangeAU(system, planet, myth, home);
  const eMax = myth ? 0.95 : isHost ? 0.5 : 0.9;
  const [mLo, mHi] = myth ? [0.001, 20000] : MASS_RANGE[planet.type];
  // In another star's system a step names the planet: "planet d distance".
  const stepName = (label: string) =>
    home ? label : `Planet ${planet.name || id} ${label.replace(/^planet /i, "").toLowerCase()}`;
  const set = (label: string, patch: Partial<PlanetBody>, key?: string) =>
    change(stepName(label), (s) => patchPlanet(s, id, patch), key ? `${key}.${id}` : undefined);
  const rnd = (key: Parameters<typeof randomValue>[0]) => () =>
    randomValue(key, seed, system, planet);
  const warnings = warningsFor(system, id);
  const outOfRange = isHost && !myth && !fluxInRange(f.fluxMean);
  const name = isHost ? hostLabel : planet.name || id;

  return (
    <div className="ws-panel" data-panel="planet">
      <h3>
        {name}
        {isHost && <span className="ws-tag">this world</span>}
      </h3>
      <p className="ws-readout" role="status" data-testid="readout">
        {readoutSentence(system, planet)}
      </p>
      {warnings.map((w) => (
        <p key={w} className="ws-warning" role="note">
          {w}
        </p>
      ))}
      {isHost && f.zone !== "inside" && (
        <div className="ws-warning" role="note" data-testid="zone-warning">
          <p>
            {hostLabel} is {f.zone === "too-hot" ? "too hot" : "too cold"} for liquid water.
            {outOfRange &&
              ` It gets ${f2(f.fluxMean)} × Earth's starlight; the surface climate is tuned for 0.1 to 5 (turn on myth mode to go beyond).`}
          </p>
          <button
            type="button"
            className="ww-ghost ws-move"
            onClick={() =>
              change(
                "Move into the habitable zone",
                (s, d) => void moveIntoHabitableZone(s, id, d.mythMode),
              )
            }
          >
            Move {hostLabel} into the habitable zone ({habitableMiddleAU(system)} AU)
          </button>
        </div>
      )}

      {(simple || stage === "planets") && (
        <>
          <Slider
            label="Distance from the star"
            value={planet.semiMajorAU}
            min={aLo}
            max={aHi}
            scale="log"
            format={(v) => `${v} AU`}
            onChange={(v) => set("Planet distance", { semiMajorAU: v }, "system.dist")}
            random={rnd("distance")}
            hint={
              isHost && !myth
                ? `Allowed: ${f2(aLo)}–${f2(aHi)} AU, where it gets 0.1–5 × Earth's starlight.${
                    outOfRange ? " It is outside that range now." : ""
                  } Myth mode lifts this.`
                : `From ${f2(aLo)} to ${f2(aHi)} AU.`
            }
          />
          <Slider
            label="Mass"
            value={planet.massEarth}
            min={mLo}
            max={mHi}
            scale="log"
            format={(v) => `${v} × Earth`}
            onChange={(v) => set("Planet mass", { massEarth: v }, "system.mass")}
            random={rnd("mass")}
          />
          <Choice
            label="Type"
            value={planet.type}
            options={PLANET_TYPES.map((t) => ({
              id: t,
              title: PLANET_TYPE_NAMES[t],
              ...(isHost && !SURFACE_TYPES.includes(t)
                ? { note: "The world being built must be rocky or an ocean world" }
                : {}),
            }))}
            onChange={(t) => {
              if (isHost && !SURFACE_TYPES.includes(t)) return;
              set("Planet type", {
                type: t,
                ...(planet.radiusEarth !== null ? { radiusEarth: null } : {}),
              });
            }}
          />
          {!simple && (
            <Advanced>
              <Slider
                label="Eccentricity"
                value={planet.eccentricity}
                min={0}
                max={eMax}
                step={0.005}
                format={(v) => `${v}`}
                onChange={(v) => set("Orbit shape", { eccentricity: v }, "system.ecc")}
                random={rnd("eccentricity")}
                hint="From a circle (0) to a long ellipse. An eccentric orbit gives strong seasons."
              />
              <div className="ws-nums">
                <NumberField
                  label="Distance"
                  unit="AU"
                  value={planet.semiMajorAU}
                  min={aLo}
                  max={aHi}
                  onCommit={(v) => set("Planet distance", { semiMajorAU: v })}
                />
                <NumberField
                  label="Closest"
                  unit="AU"
                  value={f.perihelionAU}
                  min={aLo * (1 - planet.eccentricity)}
                  max={f.aphelionAU}
                  onCommit={(v) => {
                    const far = f.aphelionAU;
                    set("Orbit shape", {
                      semiMajorAU: Math.max(aLo, (v + far) / 2),
                      eccentricity: Math.min(eMax, Math.max(0, (far - v) / (far + v))),
                    });
                  }}
                />
                <NumberField
                  label="Farthest"
                  unit="AU"
                  value={f.aphelionAU}
                  min={f.perihelionAU}
                  max={aHi * (1 + planet.eccentricity)}
                  onCommit={(v) => {
                    const near = f.perihelionAU;
                    set("Orbit shape", {
                      semiMajorAU: Math.min(aHi, (v + near) / 2),
                      eccentricity: Math.min(eMax, Math.max(0, (v - near) / (v + near))),
                    });
                  }}
                />
              </div>
              <Slider
                label="Turn the ellipse"
                value={planet.periapsisDeg}
                min={0}
                max={360}
                step={1}
                format={(v) => `${v}°`}
                onChange={(v) => set("Orbit direction", { periapsisDeg: v }, "system.peri")}
              />
              <label className="ww-check">
                <input
                  type="checkbox"
                  checked={planet.radiusEarth === null}
                  onChange={(e) =>
                    set("Planet radius", {
                      radiusEarth: e.target.checked ? null : Number(f.radiusEarth.toPrecision(3)),
                    })
                  }
                />
                <span>
                  Radius from the mass and type ({f2(radiusFromMass(planet.type, planet.massEarth))}{" "}
                  × Earth)
                </span>
              </label>
              {planet.radiusEarth !== null && (
                <Slider
                  label="Radius"
                  value={planet.radiusEarth}
                  min={0.1}
                  max={myth ? 25 : planet.type === "gas-giant" ? 25 : 8}
                  scale="log"
                  format={(v) => `${v} × Earth`}
                  onChange={(v) => set("Planet radius", { radiusEarth: v }, "system.radius")}
                />
              )}
              <ColorField
                label="Colour"
                value={planetColor(planet)}
                automatic={planet.color === null}
                onChange={(v) => set("Planet colour", { color: v }, "system.color")}
              />
              {!isHost && (
                <div className="ws-name">
                  <label htmlFor={`ws-name-${id}`}>Name</label>
                  <input
                    id={`ws-name-${id}`}
                    type="text"
                    value={planet.name}
                    maxLength={40}
                    onChange={(e) => set("Planet name", { name: e.target.value }, "system.name")}
                  />
                </div>
              )}
            </Advanced>
          )}

          {!simple && (
            <>
              <div className="ws-actions">
                {home && !isHost && (
                  <button
                    type="button"
                    className="ww-ghost"
                    disabled={!SURFACE_TYPES.includes(planet.type)}
                    title={
                      SURFACE_TYPES.includes(planet.type)
                        ? "Build this world's surface on this planet"
                        : "Only a rocky or ocean planet can have a surface"
                    }
                    onClick={() => change("Choose the world", (s) => void setHost(s, id))}
                  >
                    Make this the world
                  </button>
                )}
                <button
                  type="button"
                  className="ww-ghost"
                  disabled={isHost || system.planets.length <= 1}
                  title={
                    isHost
                      ? "This is the world you are building. Make another planet the world first."
                      : "Remove this planet"
                  }
                  onClick={async () => {
                    // Never a step for a change that is refused.
                    if (isHost || system.planets.length <= 1) return;
                    const moons = system.moons.filter((m) => m.hostId === id).length;
                    const rings = system.rings.filter((r) => r.hostId === id).length;
                    if (!home && moons + rings > 0 && confirmRemove) {
                      if (!(await confirmRemove(planet.name || id, moons, rings))) return;
                    }
                    change(home ? "Remove a planet" : stepName("Removed"), (s) => {
                      removePlanet(s, id, !home);
                    });
                    onRemoved();
                  }}
                >
                  <Icon icon={Trash2} size="sm" /> Remove planet
                </button>
                <button type="button" className="ww-ghost" onClick={onAdd}>
                  <Icon icon={Plus} size="sm" /> Add a planet
                </button>
              </div>
              {home && (
                <>
                  <p className="ws-note">
                    One world holds one surface for now: the planet marked &ldquo;this world&rdquo;
                    is the one the Surface level builds. Other planets are drawn here but have no
                    surface yet.
                  </p>
                  <label className="ww-check ws-lock">
                    <input
                      type="checkbox"
                      checked={system.locks.planets}
                      onChange={() =>
                        change("Lock the planets", (s) => toggleStageLock(s, "planets"))
                      }
                    />
                    <span>Lock the planets: Generate system leaves them alone</span>
                  </label>
                </>
              )}
            </>
          )}
        </>
      )}

      {home && (simple || stage === "card") && (
        <>
          <Slider
            label="Axial tilt"
            value={planet.axialTiltDeg}
            min={0}
            max={90}
            step={0.5}
            format={(v) => `${v}°`}
            onChange={(v) => set("Axial tilt", { axialTiltDeg: v }, "system.tilt")}
            random={rnd("tilt")}
            hint="No tilt, no seasons. A big tilt gives extreme seasons."
          />
          {f.lock.tidallyLocked ? (
            <p className="ws-note">
              Day length: {f2(f.dayHours)} h. A tidally locked planet turns once per orbit, so its
              day is its year.
            </p>
          ) : (
            <Slider
              label="Day length"
              value={planet.dayHours}
              min={1}
              max={1000}
              scale="log"
              format={(v) => `${v} h`}
              onChange={(v) => set("Day length", { dayHours: v }, "system.day")}
              random={rnd("day")}
              hint={
                f.lock.state === "resonance"
                  ? `In a 3:2 resonance the day is ${f2(f.dayHours)} h.`
                  : `${f2(f.daysPerYear)} days in a year.`
              }
            />
          )}
          {!simple && (
            <Advanced>
              <Choice
                label="Spin direction"
                value={planet.spin}
                options={[
                  { id: "prograde", title: "Prograde", note: "West to east, as Earth" },
                  { id: "retrograde", title: "Retrograde", note: "East to west" },
                ]}
                onChange={(v) => set("Spin direction", { spin: v })}
              />
              <Choice
                label="Tidal locking"
                value={planet.lock}
                options={[
                  { id: "auto", title: "Automatic" },
                  { id: "locked", title: "Locked" },
                  { id: "free", title: "Not locked" },
                ]}
                onChange={(v) => set("Tidal locking", { lock: v })}
              />
              <p className="ws-note">
                Estimate:{" "}
                {Number.isFinite(f.lock.timeGyr)
                  ? `it would lock in about ${f2(f.lock.timeGyr)} billion years; the star is ${f2(sources.primary.ageGyr)} billion years old.`
                  : "giant planets do not lock."}
              </p>
            </Advanced>
          )}
          {!simple && (
            <dl className="ws-facts" aria-label="Derived values">
              <Fact k="Gravity" title="From the mass and the radius">
                {f2(f.gravityG)} g (radius {f2(f.radiusEarth)} × Earth)
              </Fact>
              <Fact k="Year">
                {f2(f.periodDays)} Earth days ({f2(f.periodYears)} years)
              </Fact>
            </dl>
          )}
          {simple ? null : isHost ? (
            <p className="ws-note">
              These values go straight to this world&rsquo;s planet card.{" "}
              <button type="button" className="ws-link" onClick={onOpenCard}>
                Open the planet card
              </button>{" "}
              for the sea level, atmosphere offset and life.
            </p>
          ) : (
            <p className="ws-note">This planet has no surface yet.</p>
          )}
        </>
      )}

      {!simple && (
        <dl className="ws-facts" aria-label="What this planet receives">
          <Fact k="Starlight">
            {f2(f.fluxMean)} × Earth&rsquo;s ({f2(f.fluxAphelion)}–{f2(f.fluxPerihelion)} over the
            year)
          </Fact>
          <Fact k="Temperature">
            Without air: {tempWords(f.eqTempK)}
            {planet.eccentricity > 0.02 &&
              `, from ${tempWords(f.eqTempAphelionK)} to ${tempWords(f.eqTempPerihelionK)} over the year`}
            . Air warms Earth&rsquo;s from −18 °C to about +15 °C
            {home ? "; set this world\u2019s greenhouse on the planet card." : "."}
          </Fact>
          <Fact k="Moons">
            Moons can orbit out to: {kmWords(f.hillAU * 149597870.7)} (Earth&rsquo;s: 1.5 million
            km)
          </Fact>
        </dl>
      )}
      {home && (
        <Check
          label="Myth mode"
          checked={myth}
          note="Physics limits off: any star, any orbit, any amount of light"
          onChange={(v) => change("Myth mode", (_s, d) => void (d.mythMode = v))}
        />
      )}
    </div>
  );
}
