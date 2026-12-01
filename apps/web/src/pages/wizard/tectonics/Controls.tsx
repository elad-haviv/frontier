/**
 * The controls of the Tectonic plates stage: the switch (the stage is optional), the mode, how
 * many plates, the history's length, hotspots, each plate's direction and speed, and the list of
 * what is not built yet. Nothing here runs the stage by itself; changing a value makes the stage
 * and what follows it out of date, as on every stage.
 */
import { Lock, LockOpen } from "lucide-react";
import {
  type PlateOverride,
  type PlatesSettings,
  type WorldInputs,
  platesOf,
  platesSettingsSchema,
} from "../../../wizard/index.ts";
import { Icon } from "../../../components/ui/Icon.tsx";
import { Advanced, Choice, Slider, rand } from "../Fields.tsx";
import type { ControlsProps } from "../StageControls.tsx";
import { type PlateInfo, platesOfFrame, tectonicsLines } from "./model.ts";
import {
  headingAt,
  motionDegrees,
  motionFromHeading,
  motionOf,
  poleDistance,
} from "../../../wizard/stages/plates.ts";
import { latLonToVec } from "../../../wizard/core/util.ts";

const RAD = Math.PI / 180;
const roll = () => Math.floor(Math.random() * 100000);

/** Changes the plate settings in a draft of the inputs, making them if the world has none yet. */
const mut =
  (fn: (p: PlatesSettings) => void) =>
  (d: WorldInputs): void => {
    d.stages.plates ??= platesSettingsSchema.parse({});
    fn(d.stages.plates);
  };

export const PLATES_ABOUT =
  "Divides the planet into plates that drift, collide and pull apart. It decides where mountain ranges, trenches, island chains and old basins are. It is optional: a world without it is built from the land and sea as they are.";

/** What is in the spec's tectonics section and is not built yet. */
export const PLATES_LATER = [
  "A plate splitting in two during the history, and plates fusing after a collision",
  "Stopping the history at a moment and changing a plate's direction or speed from there on",
  "Comparing alternative histories side by side (the world's version picker will do this)",
  "Evolution trees from continents that split",
] as const;

export function ComingLater() {
  return (
    <section className="ww-later-box" aria-label="Coming later">
      <h4>Coming later</h4>
      <ul>
        {PLATES_LATER.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export const compassOf = (deg: number): string =>
  COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;

export function PlatesControls({ inputs, edit, frame, empty, run }: ControlsProps) {
  const s = platesOf(inputs);
  const plates = platesOfFrame(frame ?? null);
  const lines = tectonicsLines(frame ?? null);
  if (!s.enabled) {
    return (
      <>
        <section className="ww-reads" aria-label="Tectonics is off">
          <h4>Not used in this world</h4>
          <p>
            Heights are built from the land and sea as they are. Turn tectonics on to put plates
            under them: mountains then rise where plates meet, and trenches, island chains and old
            basins follow.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              edit(
                "Use tectonics",
                mut((p) => void (p.enabled = true)),
              );
              run?.();
            }}
          >
            Use tectonics
          </button>
        </section>
        <ComingLater />
      </>
    );
  }
  const setOverride = (index: number, patch: PlateOverride, label: string, key?: string) =>
    edit(
      label,
      mut((p) => {
        p.overrides[String(index)] = { ...p.overrides[String(index)], ...patch };
      }),
      key,
    );
  return (
    <>
      <Choice
        label="How the plates are made"
        value={s.mode}
        options={[
          {
            id: "inferred",
            title: "Fit to my land",
            note: "Your land and sea is today. The plates are made up to fit it, and nothing moves.",
          },
          {
            id: "forward",
            title: "Move my land",
            note: "Your land and sea is where the history starts. The plates carry it for millions of years.",
          },
        ]}
        onChange={(v) =>
          edit(
            "Tectonics mode",
            mut((p) => void (p.mode = v)),
          )
        }
      />
      <p className="ww-hint">
        {s.mode === "inferred"
          ? "Inferred: the land and sea you made is today's. The plates and their boundaries are proposed to fit it, and nothing is moved. They are marked “inferred” on the map."
          : "Forward: the land and sea you made is where the history starts. The plates carry it for the span below, and the heights are built from where it ends up, the present."}
      </p>
      <Slider
        label="Plates"
        value={s.count}
        min={3}
        max={24}
        step={1}
        format={(v) => String(v)}
        onChange={(v) =>
          edit(
            "Number of plates",
            mut((p) => void (p.count = v)),
            "plates.count",
          )
        }
        random={() => Math.round(rand(5, 16))}
        hint="Earth has about 7 big plates and a dozen small ones."
      />
      {s.mode === "forward" && (
        <Slider
          label="History length"
          value={s.spanMyr}
          min={50}
          max={600}
          step={10}
          format={(v) => `${v} million years`}
          onChange={(v) =>
            edit(
              "History length",
              mut((p) => void (p.spanMyr = v)),
              "plates.span",
            )
          }
          random={() => Math.round(rand(100, 400) / 10) * 10}
          hint="How long the plates move the land. The time slider under the map goes from the start to the present."
        />
      )}
      <Slider
        label="Hotspots"
        value={s.hotspots}
        min={0}
        max={10}
        step={1}
        format={(v) => String(v)}
        onChange={(v) =>
          edit(
            "Hotspots",
            mut((p) => void (p.hotspots = v)),
            "plates.hotspots",
          )
        }
        random={() => Math.round(rand(2, 7))}
        hint="Plumes under the plates. Each leaves a chain of volcanic islands behind the plate's drift."
      />
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            edit(
              "Roll the plates again",
              mut((p) => {
                p.reroll = roll();
                // Only locked plates survive a new roll.
                for (const k of Object.keys(p.overrides))
                  if (!p.overrides[k]?.locked) delete p.overrides[k];
              }),
            );
            if (empty) run?.();
          }}
        >
          {empty ? "Roll the plates" : "Roll the plates again"}
        </button>
      </div>
      {empty && <p className="ww-hint">Nothing is made yet. Run this stage to see the plates.</p>}
      {lines.length > 0 && (
        <section className="ww-reads ww-did" aria-label="What the plates made">
          <h4>What the plates made</h4>
          <ul>
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      )}
      {plates.length > 0 && (
        <section className="ww-plates-list" aria-label="Each plate">
          <h4>Each plate</h4>
          <ul>
            {plates.map((pl) => (
              <PlateRow
                key={pl.index}
                plate={pl}
                override={s.overrides[String(pl.index)]}
                setOverride={(patch, label, key) => setOverride(pl.index, patch, label, key)}
                reset={() =>
                  edit(
                    `Put ${pl.name} back`,
                    mut((p) => void delete p.overrides[String(pl.index)]),
                  )
                }
              />
            ))}
          </ul>
        </section>
      )}
      <Advanced>
        <p className="ww-hint">
          Drawing plate boundaries by hand: turn the brush on (B) and paint a plate&rsquo;s area;
          then run this stage.
        </p>
        <button
          type="button"
          className="ww-ghost"
          onClick={() =>
            edit(
              "Stop using tectonics",
              mut((p) => void (p.enabled = false)),
            )
          }
        >
          Stop using tectonics
        </button>
        <p className="ww-hint">
          The heights and what follows go back to being built without plates. Run what is out of
          date to see it.
        </p>
      </Advanced>
      <ComingLater />
    </>
  );
}

function PlateRow({
  plate,
  override,
  setOverride,
  reset,
}: {
  plate: PlateInfo;
  override: PlateOverride | undefined;
  setOverride: (patch: PlateOverride, label: string, key?: string) => void;
  reset: () => void;
}) {
  const centre = latLonToVec(plate.centreLat * RAD, plate.centreLon * RAD);
  // What the plate is set to: the hand's change when there is one (the map shows it after a run).
  const set = {
    poleLat: override?.poleLat ?? plate.poleLat,
    poleLon: override?.poleLon ?? plate.poleLon,
    rateDegMyr: override?.rateDegMyr ?? plate.rateDegMyr,
  };
  const motion = motionOf(set.poleLat, set.poleLon, set.rateDegMyr);
  const head = headingAt(centre, motion);
  const phi = poleDistance(centre, motion);
  /** A motion that goes this way at this speed from the plate's centre, as the override values. */
  const heading = (azimuthDeg: number, speed: number): PlateOverride => {
    const m = motionFromHeading(centre, azimuthDeg, speed, phi);
    const d = motionDegrees(m);
    return {
      poleLat: Math.round(d.poleLat * 10) / 10,
      poleLon: Math.round(d.poleLon * 10) / 10,
      rateDegMyr: Math.round(d.rateDegMyr * 1000) / 1000,
    };
  };
  const key = `plate.${plate.index}`;
  const locked = override?.locked === true;
  return (
    <li className="ww-plate">
      <details>
        <summary>
          <span className="ww-plate-name">{plate.name}</span>
          <span className="ww-plate-sum">
            {head.speed.toFixed(1)} cm a year, {compassOf(head.azimuthDeg)}
            {locked ? " · kept" : override ? " · changed" : ""}
          </span>
        </summary>
        <div className="ww-plate-body">
          <Slider
            label={`${plate.name} direction`}
            value={Math.round(head.azimuthDeg)}
            min={0}
            max={359}
            step={1}
            format={(v) => `${v}° ${compassOf(v)}`}
            onChange={(v) =>
              setOverride(heading(v, Math.max(0.2, head.speed)), `Turn ${plate.name}`, `${key}.dir`)
            }
            random={() => Math.round(rand(0, 359))}
            hint="The way the plate's heart moves, as a compass bearing."
          />
          <Slider
            label={`${plate.name} speed`}
            value={Math.round(head.speed * 10) / 10}
            min={0.2}
            max={12}
            step={0.1}
            format={(v) => `${v.toFixed(1)} cm a year`}
            onChange={(v) =>
              setOverride(heading(head.azimuthDeg, v), `Speed of ${plate.name}`, `${key}.speed`)
            }
            random={() => Math.round(rand(1, 9) * 10) / 10}
            hint="Earth's plates move 1 to 10 cm a year."
          />
          <div className="ww-row">
            <button
              type="button"
              className="ww-ghost"
              aria-pressed={locked}
              title="A kept plate stays as it is when the plates are rolled again."
              onClick={() =>
                locked
                  ? setOverride({ locked: false }, `Release ${plate.name}`)
                  : setOverride(
                      {
                        locked: true,
                        centreLat: plate.centreLat,
                        centreLon: plate.centreLon,
                        poleLat: set.poleLat,
                        poleLon: set.poleLon,
                        rateDegMyr: set.rateDegMyr,
                      },
                      `Keep ${plate.name}`,
                    )
              }
            >
              <Icon icon={locked ? Lock : LockOpen} size="sm" />{" "}
              {locked ? "Kept when rolling" : "Keep when rolling"}
            </button>
            <button type="button" className="ww-ghost" disabled={!override} onClick={reset}>
              Put it back
            </button>
          </div>
          <p className="ww-hint">
            {Math.round(plate.share * 100)}% of the planet, {Math.round(plate.continental * 100)}%
            of it continental crust.
          </p>
        </div>
      </details>
    </li>
  );
}
