/** The controls of stages 9 (landmarks) and 11 (settlement sites), and what each says it does. */
import { LANDMARK_AMOUNTS, type LandmarkAmount, NAME_FLAVOURS } from "../../../wizard/index.ts";
import { FLAVOUR_LABELS } from "../../../wizard/features/names.ts";
import { settlementsSkipped } from "../../../wizard/stages/civilisations.ts";
import { Choice, Slider } from "../Fields.tsx";
import type { ControlsProps } from "../StageControls.tsx";

export const FEATURE_STAGE_ABOUT = {
  landmarks:
    "The places worth a name, picked from the world: the highest ranges, the great rivers' mouths and sources, waterfalls, islands, capes, bays, straits, the middle of the biggest desert, forest and ice cap, and glaciers, canyons, badlands, floodplains and oases from the ice, the erosion and the water. In myth mode, the world's natural wonders too. The biggest lakes and the resource deposits are listed under Places too.",
  civilisations:
    "Settlement sites only for now: where people could best live (fresh water near, a river mouth, a sheltered coast, mild and fertile ground, not too high), each marked town, city or capital candidate with the reasons.",
} as const;

const AMOUNT_WORDS: Record<LandmarkAmount, string> = {
  few: "A few",
  normal: "Normal",
  many: "Many",
};

export function LandmarkControls({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.landmarks;
  return (
    <>
      <Choice
        label="How many landmarks"
        value={s.amount}
        options={LANDMARK_AMOUNTS.map((a) => ({ id: a, title: AMOUNT_WORDS[a] }))}
        onChange={(v) =>
          edit("Landmarks: how many", (d) => {
            d.stages.landmarks.amount = v;
          })
        }
      />
      <label className="ww-select">
        <span>Names sound</span>
        <select
          aria-label="Names sound"
          value={s.nameFlavour}
          onChange={(e) =>
            edit("Names: sound", (d) => {
              d.stages.landmarks.nameFlavour = e.target.value as typeof s.nameFlavour;
            })
          }
        >
          {NAME_FLAVOURS.map((f) => (
            <option key={f} value={f}>
              {FLAVOUR_LABELS[f]}
            </option>
          ))}
        </select>
      </label>
      <p className="ww-hint">
        Names are made in the Places panel (the Name button). This only changes how they sound; it
        does not run the stage again.
      </p>
    </>
  );
}

export function CivilisationControls({ inputs, edit }: ControlsProps) {
  const s = inputs.stages.civilisations;
  const skipped = settlementsSkipped(inputs);
  return (
    <>
      {skipped && (
        <p className="ww-stale-note" role="status">
          No settlements: {skipped}
        </p>
      )}
      <Slider
        label="Settlements"
        value={s.settlements}
        min={1}
        max={60}
        step={1}
        random={() => Math.round(6 + Math.random() * 30)}
        onChange={(v) =>
          edit(
            "Settlements: how many",
            (d) => {
              d.stages.civilisations.settlements = v;
            },
            "settlements",
          )
        }
        hint="Towns, cities and capital candidates together, kept well apart."
      />
    </>
  );
}
