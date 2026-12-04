/**
 * The controls of one built stage. Each parameter has a default and a dice; the complex ones sit
 * under Advanced. Changing a value never runs anything: the stage and what depends on it turn
 * out of date, and Run (below) shows what the new value does.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  BLEND_MODES,
  NOISE_KINDS,
  NOISE_KIND_LABELS,
  NOISE_PRESETS,
  type NoiseLayer,
  type StageId,
  type WorldInputs,
  presetById,
  RESOURCE_ABUNDANCE,
  isStageLocked,
  makeGrid,
} from "../../wizard/index.ts";
import type { Frame } from "../../wizard/engine/index.ts";
import { ICE_AGE_SEA_DROP_M } from "../../wizard/stages/ice.ts";
import { erosionLines, erosionSummary } from "../../wizard/engine/index.ts";
import { depositCounts, depositLine } from "../../wizard/features/model.ts";
import { resourcePossible } from "../../wizard/stages/resources.ts";
import { RESOURCE_IDS, RESOURCE_NAMES } from "../../wizard/stages/resourceIds.ts";
import { iceFigures } from "./viewModel.ts";
import { landShareOfMask } from "../../wizard/audit/index.ts";
import { GivenChip } from "./PipelinePanel.tsx";
import { Icon } from "../../components/ui/Icon.tsx";
import { Advanced, Check, Choice, Slider, pct, rand } from "./Fields.tsx";
import {
  CivilisationControls,
  FEATURE_STAGE_ABOUT,
  LandmarkControls,
} from "./features/StageSettings.tsx";
import { LIFE_ABOUT, LifeControls } from "./LifeControls.tsx";
import { openImport, useTools } from "./tools/toolsStore.ts";
import { PLATES_ABOUT, PlatesControls } from "./tectonics/Controls.tsx";
import {
  MASK_CHOICES,
  MASK_LABELS,
  type MaskChoice,
  addLayer,
  changeLayer,
  maskChoiceOf,
  maskFor,
  moveLayer,
  removeLayer,
  withIds,
} from "./stackOps.ts";

export type Edit = (label: string, fn: (d: WorldInputs) => void, coalesce?: string) => void;

export interface ControlsProps {
  inputs: WorldInputs;
  edit: Edit;
  openPlanet: () => void;
  /** The world as drawn now, for the stages that report a number from it (the ice). */
  frame?: Frame | null;
  /** Undoes the last change (for the one-step buttons that say so). */
  undo?: () => void;
  /** The full-size run is still on its way: what depends on the peoples and species is a sketch. */
  sketch?: boolean;
  /** The stage was never run: a button that makes a new result runs the stage (see `run`). */
  empty?: boolean;
  /** Runs this stage, after whatever it reads that is not made yet. */
  run?: () => void;
  /** Makes this stage again at once, with no comparison to confirm (for a quick stage that follows a slider). */
  remake?: () => void;
  /** Takes the stage's lock off (the stage's own button for what the author gave). */
  onUnlock?: () => void;
}

/** The blend modes as people say them (the noise engine's names are camel-cased code). */
const BLEND_NAMES: Record<string, string> = {
  normal: "Normal",
  add: "Add",
  multiply: "Multiply",
  overlay: "Overlay",
  softLight: "Soft light",
  hardLight: "Hard light",
};

export const STAGE_ABOUT: Partial<Record<StageId, string>> = {
  crust:
    "Where the planet has continental crust and where it has oceanic crust. This is crust, not the coastline: the coast is where the heights meet sea level.",
  plates: PLATES_ABOUT,
  height: "Heights in metres, built from the crust, the planet's gravity and noise.",
  climate:
    "Twelve months of temperature, rain, wind, snow and ice, from the planet card and the heights. The seasons follow the tilt and the orbit, with monsoons between land and sea.",
  water: "Rivers run downhill to the sea; lakes fill the hollows.",
  erosion:
    "Running water wears the land down along the rivers, lays silt in lowlands and deltas, and steep slopes crumble. The heights it makes are the ones the stages after it read; the rivers are not drawn again.",
  biomes: "Each place is classed by its temperature, rain and height.",
  resources:
    "Where ores, coal, oil, salt, stone, fertile soil, timber, fish, fresh water and game are likely, from the ground, the climate and the rivers. A planet with little life has few of them.",
  life: LIFE_ABOUT,
  ...FEATURE_STAGE_ABOUT,
};

const roll = () => Math.floor(Math.random() * 100000);

/**
 * The land the author brought, kept exactly: its share is read from the built mask (by area) and
 * said as text, with no slider, no presets and no roll, since nothing here can change it. The two
 * ways on are to replace the picture and to unlock the stage.
 */
function GivenLand({
  inputs,
  frame,
  onUnlock,
}: {
  inputs: WorldInputs;
  frame?: Frame | null | undefined;
  onUnlock?: (() => void) | undefined;
}) {
  const onMoon = useTools().onMoon;
  const how = inputs.adopt?.given.find((g) => g.id === "crust")?.how ?? "given";
  const mask = frame?.rasters["crust.mask"];
  const share = mask && frame ? landShareOfMask(makeGrid(frame.n), mask) : null;
  const said = inputs.stages.crust.landFraction;
  const whole = (() => {
    const i = inputs.stages.crust.import;
    return (
      !!i && i.latMinDeg <= -90 && i.latMaxDeg >= 90 && i.lonMinDeg <= -180 && i.lonMaxDeg >= 180
    );
  })();
  const shown = share ?? (whole ? said : null);
  return (
    <div className="ww-given-land" data-testid="given-land">
      <p>
        <GivenChip how={how} />{" "}
        <b>Land share: {shown === null ? "from your picture" : `${(shown * 100).toFixed(1)}%`}</b>
        {shown !== null && whole ? ", from your picture" : ""}
      </p>
      {share !== null && whole && Math.abs(share - said) >= 0.002 && (
        <p className="ww-hint" data-testid="land-resampled">
          Your picture is fitted to the world&rsquo;s grid, so the built map reads{" "}
          {(share * 100).toFixed(1)}% where the picture says {(said * 100).toFixed(1)}%.
        </p>
      )}
      <p className="ww-hint">
        Kept exactly as you brought it. No preset, roll or slider changes it.
      </p>
      <div className="ww-row">
        {!onMoon && (
          <button type="button" className="ww-ghost" onClick={() => openImport("landmask")}>
            Replace the picture…
          </button>
        )}
        <button
          type="button"
          className="ww-ghost"
          onClick={() => onUnlock?.()}
          data-testid="unlock-land"
        >
          Unlock to change it
        </button>
      </div>
    </div>
  );
}

export function CrustControls({ inputs, edit, empty, run, frame, onUnlock }: ControlsProps) {
  const onMoon = useTools().onMoon;
  const s = inputs.stages.crust;
  const imp = s.source === "import" ? s.import : undefined;
  if (
    imp &&
    inputs.adopt?.given.some((g) => g.id === "crust") &&
    isStageLocked(inputs.locks, "crust")
  )
    return <GivenLand inputs={inputs} frame={frame} onUnlock={onUnlock} />;
  const wholeGlobe =
    !!imp &&
    imp.latMinDeg <= -90 &&
    imp.latMaxDeg >= 90 &&
    imp.lonMinDeg <= -180 &&
    imp.lonMaxDeg >= 180;
  return (
    <>
      <Slider
        label="Land share"
        disabled={wholeGlobe}
        value={s.landFraction}
        min={0}
        max={0.8}
        step={0.01}
        format={pct}
        onChange={(v) =>
          edit("Land share", (d) => void (d.stages.crust.landFraction = v), "crust.landFraction")
        }
        random={() => Math.round(rand(0.15, 0.5) * 100) / 100}
        hint={
          wholeGlobe
            ? "Set by the imported mask."
            : imp
              ? "Applies to the part of the globe the picture does not cover."
              : "How much of the surface is continental crust."
        }
      />
      <Choice
        label="Where the shape comes from"
        value={s.source}
        options={[
          { id: "preset", title: "A preset" },
          { id: "stack", title: "My own stack", note: "Edit the noise layers yourself (Advanced)" },
          ...(s.source === "import"
            ? [
                {
                  id: "import" as const,
                  title: "An imported mask",
                  note: "From the picture you imported",
                },
              ]
            : []),
        ]}
        onChange={(v) =>
          edit("Land source", (d) => {
            const c = d.stages.crust;
            c.source = v;
            if (v === "stack" && c.stack.length === 0)
              c.stack = withIds(presetById(c.presetId).stack);
          })
        }
      />
      {!onMoon && (
        <button type="button" className="ww-ghost" onClick={() => openImport("landmask")}>
          {s.import ? "Replace the imported mask…" : "Import a mask…"}
        </button>
      )}
      {s.source === "preset" && (
        <div className="ww-presets" role="group" aria-label="Presets">
          {NOISE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="ww-preset"
              aria-pressed={s.presetId === p.id}
              onClick={() =>
                edit("Preset", (d) => {
                  d.stages.crust.presetId = p.id;
                  d.stages.crust.landFraction = p.landFraction;
                })
              }
            >
              <strong>{p.name}</strong>
              <span>{p.blurb}</span>
            </button>
          ))}
        </div>
      )}
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            edit("Roll again", (d) => void (d.stages.crust.seedOffset = roll()));
            // On an empty world a new roll has nothing to show: it makes the land.
            if (empty) run?.();
          }}
        >
          {empty ? "Roll the land" : "Roll the land again"}
        </button>
      </div>
      {empty && (
        <p className="ww-hint">
          Nothing is made yet. Roll the land to see what these settings give.
        </p>
      )}
      {s.landFraction === 0 && s.source !== "import" && (
        <p className="ww-hint">
          All sea: Land share is 0%. Paint land with the brush, or raise Land share and roll the
          land again.
        </p>
      )}
      <Advanced>
        {s.source === "stack" ? (
          <NoiseStackEditor
            stack={s.stack}
            onChange={(stack, key) =>
              edit("Noise stack", (d) => void (d.stages.crust.stack = stack), key)
            }
          />
        ) : (
          <p className="ww-hint">
            Choose &ldquo;My own stack&rdquo; to edit the noise layers behind the preset.
          </p>
        )}
      </Advanced>
    </>
  );
}

export function HeightControls({ inputs, edit, empty, run, onUnlock }: ControlsProps) {
  const onMoon = useTools().onMoon;
  const s = inputs.stages.height;
  if (
    s.import &&
    inputs.adopt?.given.some((g) => g.id === "height") &&
    isStageLocked(inputs.locks, "height")
  )
    return (
      <div className="ww-given-land" data-testid="given-heights">
        <p>
          <GivenChip how="given" /> <b>Heights: from your height map</b>
          {s.import.name ? ` (${s.import.name})` : ""}
        </p>
        <p className="ww-hint">
          Kept exactly as you brought it. Sea level is {Math.round(inputs.planet.seaLevelM)} m,
          found in your height map. No slider or roll changes the heights.
        </p>
        <div className="ww-row">
          {!onMoon && (
            <button type="button" className="ww-ghost" onClick={() => openImport("heightmap")}>
              Replace the height map…
            </button>
          )}
          <button
            type="button"
            className="ww-ghost"
            onClick={() => onUnlock?.()}
            data-testid="unlock-heights"
          >
            Unlock to change it
          </button>
        </div>
      </div>
    );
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
        hint="1 is as tall as this planet's gravity allows at full relief."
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
          onClick={() => {
            edit("Roll again", (d) => void (d.stages.height.seedOffset = roll()));
            if (empty) run?.();
          }}
        >
          {empty ? "Roll the relief" : "Roll the relief again"}
        </button>
        {!onMoon && (
          <button type="button" className="ww-ghost" onClick={() => openImport("heightmap")}>
            {s.import ? "Replace the imported height map…" : "Import a height map…"}
          </button>
        )}
      </div>
    </>
  );
}

export function ClimateControls({ inputs, edit, openPlanet, frame, undo }: ControlsProps) {
  const s = inputs.stages.climate;
  const p = inputs.planet;
  const ice = iceFigures(frame ?? null, p.seaLevelM, s.iceAge);
  const holds = ice?.holds ?? null;
  // What this ice age adds to what the ice holds, from the ice the climate really made.
  const extra = Math.round(ice?.extra ?? 0);
  const set = extra > 0 && p.seaLevelM === -extra;
  return (
    <>
      <Slider
        label="Temperature offset"
        value={s.tempOffsetC}
        min={-20}
        max={20}
        step={0.5}
        format={(v) => `${v > 0 ? "+" : ""}${v} °C`}
        onChange={(v) =>
          edit("Temperature offset", (d) => void (d.stages.climate.tempOffsetC = v), "climate.temp")
        }
        random={() => Math.round(rand(-8, 8) * 2) / 2}
        hint="Added to every temperature, on top of the planet card."
      />
      <Slider
        label="Rain scale"
        value={s.precipScale}
        min={0.25}
        max={3}
        step={0.05}
        format={(v) => `${v.toFixed(2)}×`}
        onChange={(v) =>
          edit("Rain scale", (d) => void (d.stages.climate.precipScale = v), "climate.rain")
        }
        random={() => Math.round(rand(0.6, 1.6) * 20) / 20}
      />
      <Slider
        label="Ice age"
        value={s.iceAge}
        min={0}
        max={1}
        step={0.05}
        format={pct}
        onChange={(v) =>
          edit("Ice age", (d) => void (d.stages.climate.iceAge = v), "climate.iceAge")
        }
        random={() => Math.round(rand(0, 1) * 20) / 20}
        hint="0 is none; 100% is a glacial maximum: the whole world is colder (up to 6 °C) and ice sheets grow."
      />
      <section className="ww-reads ww-ice" aria-label="Ice and the sea">
        <h4>Ice and the sea</h4>
        <p>
          {holds === null
            ? "Run Climate to see how much sea the ice holds."
            : `The ice on this world holds back about ${holds < 1 ? "under 1" : Math.round(holds)} m of sea (Earth today: about 65 m).`}
        </p>
        <p>
          {s.iceAge > 0
            ? `This ice age locks up ${ice === null ? "some" : extra < 1 ? "under 1 m" : `about ${extra} m`} more than none. On Earth a full ice age lowered the sea by about ${ICE_AGE_SEA_DROP_M} m. The sea does not move by itself.`
            : `With no ice age the sea stays where the planet card puts it. On Earth a full ice age lowered the sea by about ${ICE_AGE_SEA_DROP_M} m.`}
        </p>
        <button
          type="button"
          className="ww-ghost"
          disabled={extra === 0 || set}
          onClick={() =>
            edit("Lower the sea for the ice age", (d) => void (d.planet.seaLevelM = -extra))
          }
        >
          {set
            ? "Sea level set for this ice age"
            : extra === 0
              ? "Lower the sea for the ice age"
              : `Lower the sea by ${extra} m`}
        </button>
        {set && undo && (
          <button type="button" className="quiet" onClick={undo}>
            Undo
          </button>
        )}
      </section>
      <section className="ww-reads" aria-label="Values read from the planet card">
        <h4>Read from the planet card</h4>
        <dl>
          <dt>Axial tilt</dt>
          <dd>{p.axialTiltDeg}&deg;</dd>
          <dt>Day</dt>
          <dd>{p.dayHours} h</dd>
          <dt>Starlight</dt>
          <dd>{p.fluxEarth}&times; Earth</dd>
          <dt>Greenhouse</dt>
          <dd>
            {p.greenhouseOffsetC > 0 ? "+" : ""}
            {p.greenhouseOffsetC} &deg;C
          </dd>
          <dt>Sea level</dt>
          <dd>{p.seaLevelM} m</dd>
        </dl>
        <button type="button" className="ww-ghost" onClick={openPlanet}>
          Open the planet card
        </button>
      </section>
    </>
  );
}

export function WaterControls({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.water;
  return (
    <Slider
      label="River threshold"
      value={s.riverThresholdPct}
      min={0.005}
      max={5}
      scale="log"
      format={(v) => `${v}% of land`}
      onChange={(v) =>
        edit("River threshold", (d) => void (d.stages.water.riverThresholdPct = v), "water.river")
      }
      random={() => Number(Math.exp(rand(Math.log(0.03), Math.log(1))).toPrecision(2))}
      hint="The smallest catchment that counts as a river. Lower gives more, smaller rivers."
    />
  );
}

export function ErosionControls({ inputs, edit, frame }: ControlsProps) {
  const s = inputs.stages.erosion;
  const x = (v: number) => `${v.toFixed(2)}×`;
  const did = frame
    ? erosionSummary(makeGrid(frame.n), (l) => frame.rasters[l], inputs.planet.seaLevelM)
    : null;
  return (
    <>
      {did && (
        <section className="ww-reads ww-did" aria-label="What erosion did">
          <h4>What erosion did</h4>
          <ul>
            {erosionLines(did).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      )}
      <Slider
        label="Strength"
        value={s.strength}
        min={0}
        max={3}
        step={0.05}
        format={x}
        onChange={(v) =>
          edit("Erosion strength", (d) => void (d.stages.erosion.strength = v), "erosion.strength")
        }
        random={() => Math.round(rand(0.4, 2) * 20) / 20}
        hint="How hard running water cuts. 0 leaves rivers alone; more digs deeper valleys and canyons."
      />
      <Slider
        label="How long"
        value={s.years}
        min={0.1}
        max={3}
        step={0.05}
        format={x}
        onChange={(v) =>
          edit("Erosion length", (d) => void (d.stages.erosion.years = v), "erosion.years")
        }
        random={() => Math.round(rand(0.5, 2) * 20) / 20}
        hint="A short run leaves mountains sharp; a long one rounds them. This is not a time in world years."
      />
      <Slider
        label="Deposition"
        value={s.deposition}
        min={0}
        max={2}
        step={0.05}
        format={x}
        onChange={(v) =>
          edit("Deposition", (d) => void (d.stages.erosion.deposition = v), "erosion.deposition")
        }
        random={() => Math.round(rand(0.5, 1.5) * 20) / 20}
        hint="How much of what is carried settles in lowlands, floodplains and deltas, and how much is lost to the sea."
      />
      <Advanced>
        <Slider
          label="Crumbling slopes"
          value={s.slopes}
          min={0}
          max={2}
          step={0.05}
          format={x}
          onChange={(v) =>
            edit("Crumbling slopes", (d) => void (d.stages.erosion.slopes = v), "erosion.slopes")
          }
          random={() => Math.round(rand(0.4, 1.6) * 20) / 20}
          hint="How fast ground steeper than it can stand falls toward the foot of the slope."
        />
        <p className="ww-hint">
          Glacial valleys and wind-blown sand are not simulated yet. Water is not run again: rivers
          keep to the valleys they already follow, which erosion deepens.
        </p>
      </Advanced>
    </>
  );
}

/** "coal, oil and gas, fertile soil or timber": a list that ends in "or". */
const orList = (items: string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;

export function ResourceControls({ inputs, edit, openPlanet, frame }: ControlsProps) {
  const s = inputs.stages.resources;
  const p = inputs.planet;
  const missing = RESOURCE_IDS.filter((r) => !resourcePossible(r, p.biosphere, inputs.mythMode));
  const counts = depositCounts((frame?.features ?? []).filter((f) => f.stage === "resources"));
  return (
    <>
      <Choice
        label="Abundance"
        value={s.abundance}
        options={RESOURCE_ABUNDANCE.map((a) => ({
          id: a,
          title: a === "scarce" ? "Scarce" : a === "rich" ? "Rich" : "Normal",
        }))}
        onChange={(v) => edit("Resource abundance", (d) => void (d.stages.resources.abundance = v))}
      />
      <p className="ww-hint">
        Scarce reads the maps lower and names fewer deposits (3 of each kind); normal names 6; rich
        names 10.
      </p>
      {counts.length > 0 && (
        <ul className="ww-hint ww-counts" aria-label="Deposits named">
          {counts.map((c) => (
            <li key={c.kind}>{depositLine(c)}</li>
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <p className="ww-stale-note" role="status">
          {p.biosphere === "none" ? "No life on this planet" : "Only microbes on this planet"}{" "}
          (Biosphere: {p.biosphere === "none" ? "None" : "Microbial"} on{" "}
          <button type="button" className="ww-link" onClick={openPlanet}>
            the planet card
          </button>
          ), so there is no {orList(missing.map((r) => RESOURCE_NAMES[r].toLowerCase()))}. Give it{" "}
          {p.biosphere === "none" ? "life" : "complex life"}, or turn on myth mode, to allow them.
        </p>
      )}
    </>
  );
}

export function BiomeControls({ inputs, edit }: ControlsProps) {
  return (
    <Choice
      label="Model"
      value={inputs.stages.biomes.model}
      options={[
        { id: "whittaker", title: "Whittaker", note: "Temperature and rain" },
        { id: "koppen", title: "Köppen", note: "The climate classes geographers use" },
      ]}
      onChange={(v) => edit("Biome model", (d) => void (d.stages.biomes.model = v))}
    />
  );
}

export const CONTROLS: Partial<Record<StageId, (p: ControlsProps) => React.JSX.Element>> = {
  crust: CrustControls,
  plates: PlatesControls,
  height: HeightControls,
  climate: ClimateControls,
  water: WaterControls,
  erosion: ErosionControls,
  biomes: BiomeControls,
  resources: ResourceControls,
  landmarks: LandmarkControls,
  life: LifeControls,
  civilisations: CivilisationControls,
};

// ---- The noise stack editor ------------------------------------------------------------------------------

function NoiseStackEditor({
  stack,
  onChange,
}: {
  stack: NoiseLayer[];
  onChange: (stack: NoiseLayer[], coalesce?: string) => void;
}) {
  return (
    <div className="ww-stack">
      <ol>
        {stack.map((l, i) => {
          const set = (patch: Partial<NoiseLayer>, key?: string) =>
            onChange(changeLayer(stack, i, patch), key ? `stack.${l.id}.${key}` : undefined);
          const mask = maskChoiceOf(l.mask);
          return (
            <li key={l.id || i} className="ww-layer">
              <div className="ww-layer-head">
                <Check label="On" checked={l.enabled} onChange={(v) => set({ enabled: v })} />
                <select
                  aria-label={`Layer ${i + 1} kind`}
                  value={l.kind}
                  onChange={(e) => set({ kind: e.target.value as NoiseLayer["kind"] })}
                >
                  {NOISE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {NOISE_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label={`Move layer ${i + 1} up`}
                  disabled={i === 0}
                  onClick={() => onChange(moveLayer(stack, i, -1))}
                >
                  <Icon icon={ArrowUp} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label={`Move layer ${i + 1} down`}
                  disabled={i === stack.length - 1}
                  onClick={() => onChange(moveLayer(stack, i, 1))}
                >
                  <Icon icon={ArrowDown} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label={`Remove layer ${i + 1}`}
                  disabled={stack.length <= 1}
                  onClick={() => onChange(removeLayer(stack, i))}
                >
                  <Icon icon={Trash2} size="sm" />
                </button>
              </div>
              <Slider
                label={`Layer ${i + 1} scale`}
                value={l.scale}
                min={0.3}
                max={8}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) => set({ scale: v }, "scale")}
              />
              <Slider
                label={`Layer ${i + 1} strength`}
                value={l.strength}
                min={0}
                max={1}
                step={0.05}
                format={pct}
                onChange={(v) => set({ strength: v }, "strength")}
              />
              <Slider
                label={`Layer ${i + 1} octaves`}
                value={l.octaves}
                min={1}
                max={8}
                step={1}
                onChange={(v) => set({ octaves: v }, "octaves")}
              />
              <Slider
                label={`Layer ${i + 1} warp`}
                value={l.warp}
                min={0}
                max={3}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) => set({ warp: v }, "warp")}
              />
              <div className="ww-row">
                <label className="ww-select">
                  <span>Blend</span>
                  <select
                    aria-label={`Layer ${i + 1} blend`}
                    value={l.blend}
                    onChange={(e) => set({ blend: e.target.value as NoiseLayer["blend"] })}
                  >
                    {BLEND_MODES.map((b) => (
                      <option key={b} value={b}>
                        {BLEND_NAMES[b] ?? b}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ww-select">
                  <span>Mask</span>
                  <select
                    aria-label={`Layer ${i + 1} mask`}
                    value={mask}
                    onChange={(e) => set({ mask: maskFor(e.target.value as MaskChoice, l.mask) })}
                  >
                    {MASK_CHOICES.map((m) => (
                      <option key={m} value={m}>
                        {MASK_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <Check label="Invert" checked={l.invert} onChange={(v) => set({ invert: v })} />
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" className="ww-ghost" onClick={() => onChange(addLayer(stack))}>
        <Icon icon={Plus} size="sm" /> Add a layer
      </button>
    </div>
  );
}
