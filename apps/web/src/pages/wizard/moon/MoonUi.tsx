/**
 * What the screen shows only for a moon's surface (FW-11): the read-only Moon card, the controls
 * of the four stages a moon has, and the "Its surface" block of a moon's editor in the solar
 * system. The numbers all come from `wizard/moon/surface.ts`; nothing here is saved on its own.
 */
import type { StageId } from "../../../wizard/index.ts";
import { type MoonSurface, ROUND_MIN_KM, isRoundMoon } from "../../../wizard/moon/surface.ts";
import type { MoonBody } from "../../../wizard/system/index.ts";
import { Choice, Slider, pct, rand } from "../Fields.tsx";
import { LandmarkControls } from "../features/StageSettings.tsx";
import type { ControlsProps } from "../StageControls.tsx";

const roll = () => Math.floor(Math.random() * 100000);

/** "29.5 days" or "7.2 hours": a length of time as people say it. */
export function spanWords(hours: number): string {
  if (hours >= 48) {
    const d = hours / 24;
    return `${d >= 100 ? Math.round(d).toLocaleString("en") : d.toFixed(1)} days`;
  }
  return `${hours >= 10 ? hours.toFixed(0) : hours.toFixed(1)} hours`;
}

const km = (v: number): string => `${Math.round(v).toLocaleString("en")} km`;

/** The moon's physical card, read from the solar system: shown, never edited on this screen. */
export function MoonCard({
  surface,
  onOpenSystem,
}: {
  surface: MoonSurface;
  onOpenSystem: () => void;
}) {
  const { moon, facts, card } = surface;
  return (
    <section
      className="ww-controls ww-moon-card"
      aria-labelledby="ww-ctl-h"
      data-testid="moon-card"
    >
      <h2 id="ww-ctl-h" tabIndex={-1}>
        Moon card
      </h2>
      <p className="ww-hint">
        What this surface is built from, read from the solar system. Change the size, the distance
        or the orbit there, and the surface follows.
      </p>
      <dl>
        <dt>Moon of</dt>
        <dd>{surface.hostLabel}</dd>
        <dt>Size</dt>
        <dd>
          {km(moon.radiusKm)} radius, {km(moon.radiusKm * 2)} across
        </dd>
        <dt>Gravity</dt>
        <dd>
          {facts.gravityMs2.toFixed(2)} m/s² ({(facts.gravityMs2 / 9.80665).toFixed(2)} g)
        </dd>
        <dt>Air</dt>
        <dd>None: the sky is black and the ground is bare</dd>
        <dt>Its day</dt>
        <dd>
          {surface.locked
            ? `Locked to ${surface.hostLabel}: one turn every ${spanWords(surface.spinHours)}`
            : `Turns every ${spanWords(surface.spinHours)}`}
          ; sunrise to sunrise {spanWords(surface.solarDayHours)}
        </dd>
        <dt>Its year</dt>
        <dd>{`${Math.round(surface.yearDays).toLocaleString("en")} days, the year of ${surface.hostLabel}`}</dd>
        <dt>Starlight</dt>
        <dd>{card.fluxEarth.toFixed(2)} × what the Earth gets</dd>
        <dt>{surface.hostLabel} in its sky</dt>
        <dd>
          {surface.planetInSkyDeg.toFixed(1)}° wide
          {surface.planetFixed
            ? ", always over the same spot, going through its phases"
            : ", crossing the sky"}
        </dd>
        {facts.heatingWm2 >= 0.001 && (
          <>
            <dt>Heat from the planet&rsquo;s pull</dt>
            <dd>{facts.heatingWm2.toFixed(facts.heatingWm2 < 0.1 ? 3 : 2)} W/m²</dd>
          </>
        )}
      </dl>
      <button type="button" className="ww-ghost" onClick={onOpenSystem}>
        Open it in the System
      </button>
    </section>
  );
}

/** What each stage does on a moon, said where a planet's words would not fit. */
export const MOON_STAGE_ABOUT: Partial<Record<StageId, string>> = {
  crust:
    "The ground of a moon: bright old highlands and dark low plains, pitted with craters of every size. Round moons keep every crater that has ever been made on them.",
  height:
    "Heights in metres from the average ground: crater bowls and rims, central peaks and the ridges of the highlands. Low gravity lets high ground stand, within what this moon's size allows.",
  climate:
    "Heat and cold. With no air to carry heat the day side bakes and the night side freezes, and the ground holds only a little of the warmth. Choose Noon or Midnight under the map to see the hottest and coldest ground at each latitude; the tilt is small, so the seasons hardly matter.",
  landmarks:
    "Craters, massifs and plains, picked from the ground. Naming the moon's landmarks comes later.",
};

function MoonGround({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.crust;
  return (
    <>
      <Slider
        label="Highlands"
        value={s.landFraction}
        min={0.3}
        max={1}
        step={0.01}
        format={pct}
        onChange={(v) =>
          edit("Highlands", (d) => void (d.stages.crust.landFraction = v), "crust.landFraction")
        }
        random={() => Math.round(rand(0.55, 0.9) * 100) / 100}
        hint="The share of the ground that is bright, old highland. The rest is dark, low plain."
      />
      <Choice
        label="Craters"
        value={s.craters ?? "normal"}
        options={[
          { id: "few", title: "Few" },
          { id: "normal", title: "Normal" },
          { id: "many", title: "Many" },
        ]}
        onChange={(v) => edit("Craters", (d) => void (d.stages.crust.craters = v))}
      />
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() =>
            edit("Roll the ground again", (d) => void (d.stages.crust.seedOffset = roll()))
          }
        >
          Roll the ground again
        </button>
      </div>
    </>
  );
}

function MoonHeights({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.height;
  return (
    <>
      <Slider
        label="Mountain scale"
        value={s.mountainScale}
        min={0}
        max={3}
        step={0.05}
        format={(v) => `${v.toFixed(2)}×`}
        onChange={(v) =>
          edit("Mountain scale", (d) => void (d.stages.height.mountainScale = v), "height.mountain")
        }
        random={() => Math.round(rand(0.4, 1.8) * 20) / 20}
        hint="1 is the usual height of the ridges in the highlands."
      />
      <Slider
        label="Roughness"
        value={s.roughness}
        min={0}
        max={2}
        step={0.05}
        format={(v) => v.toFixed(2)}
        onChange={(v) =>
          edit("Roughness", (d) => void (d.stages.height.roughness = v), "height.rough")
        }
        random={() => Math.round(rand(0.4, 1.6) * 20) / 20}
      />
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() =>
            edit("Roll the relief again", (d) => void (d.stages.height.seedOffset = roll()))
          }
        >
          Roll the relief again
        </button>
      </div>
    </>
  );
}

function MoonHeat({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.climate;
  return (
    <Slider
      label="Warmer or cooler"
      value={s.tempOffsetC}
      min={-60}
      max={60}
      step={1}
      format={(v) => `${v > 0 ? "+" : ""}${v} °C`}
      onChange={(v) =>
        edit("Warmer or cooler", (d) => void (d.stages.climate.tempOffsetC = v), "climate.offset")
      }
      hint="Moves every temperature up or down. The starlight and the day come from the solar system."
    />
  );
}

/** The controls of the four stages a moon has. */
export const MOON_CONTROLS: Partial<Record<StageId, (p: ControlsProps) => React.JSX.Element>> = {
  crust: MoonGround,
  height: MoonHeights,
  climate: MoonHeat,
  landmarks: LandmarkControls,
};

/**
 * "Its surface" in a moon's editor (System level, Moons): opens the moon as a world, or says why
 * it cannot be. A moon that is too small to be round has no surface of its own.
 */
export function SurfaceBlock({
  moon,
  planetName,
  has,
  onOpen,
}: {
  moon: MoonBody;
  planetName: string;
  /** The moon already has a surface worked on. */
  has: boolean;
  onOpen: () => void;
}) {
  const round = isRoundMoon(moon);
  const minKm = ROUND_MIN_KM[moon.type];
  return (
    <section className="ws-surface" aria-label="Its surface" data-testid="moon-surface">
      <h4>Its surface</h4>
      {round ? (
        <>
          <p className="ww-hint">
            This moon is big enough to be round, so it can be opened as a world of its own: a globe
            and a flat map, cratered ground, heights, heat and cold, and landmarks. It stays a moon
            of {planetName}, in this same world. Air and water come later.
          </p>
          <p className="ww-hint" data-testid="moon-keep-note">
            Opening it also ticks &ldquo;Keep this moon when moons are made again&rdquo; below, so
            making moons again does not throw the surface away. Untick it and the next Make moons
            removes this moon and its surface.
          </p>
          <button type="button" className="primary" onClick={onOpen}>
            {has ? "Open its surface" : "Open as a world"}
          </button>
        </>
      ) : (
        <p className="ww-hint" role="note" data-testid="moon-too-small">
          Too small to be round: gravity cannot pull a {moon.type} moon into a ball under about{" "}
          {minKm * 2} km across, so it has no surface of its own to open. Make it bigger to open it
          as a world.
        </p>
      )}
      {has && (
        <p className="ww-hint">Removing this moon also removes the work done on its surface.</p>
      )}
    </section>
  );
}
