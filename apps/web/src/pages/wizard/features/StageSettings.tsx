/** The controls of stages 9 (landmarks) and 11 (civilisations), and what each says it does. */
import {
  CIV_ERAS,
  type CivEra,
  LANDMARK_AMOUNTS,
  type LandmarkAmount,
  NAME_FLAVOURS,
} from "../../../wizard/index.ts";
import { FLAVOUR_LABELS } from "../../../wizard/features/names.ts";
import { civSummary, summaryLines } from "../../../wizard/features/civ.ts";
import { settlementsSkipped } from "../../../wizard/stages/civilisations.ts";
import { Advanced, Choice, Slider, pct } from "../Fields.tsx";
import type { ControlsProps } from "../StageControls.tsx";

export const FEATURE_STAGE_ABOUT = {
  landmarks:
    "The places worth a name, picked from the world: ranges, river mouths and sources, waterfalls, islands, capes, bays and straits; deserts, forests and ice caps; glaciers, canyons, badlands, floodplains and oases. In myth mode, natural wonders too.",
  civilisations:
    "One history, run forward from the first settlement to now. Peoples grow and spread over the land by what it can feed, found settlements that grow from hamlet to city, and raise states whose borders stop at ridges, deserts and seas. Cultures split, faiths spread, roads and sea lanes join the places that trade, and wars, falls, plagues and voyages are written down as events.",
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
        {inputs.body
          ? "Naming the moon's landmarks comes later. This only changes how the names will sound."
          : "Names are made in the Places panel (the Name button). This only changes how they sound; it does not run the stage again."}
      </p>
    </>
  );
}

const ERA_WORDS: Record<CivEra, { title: string; note: string }> = {
  tribal: { title: "Tribal", note: "Villages and tribes; few cities" },
  bronze: { title: "Bronze", note: "The first cities and kingdoms" },
  iron: { title: "Iron", note: "Empires and long roads" },
  medieval: { title: "Medieval", note: "Feudal states, great cities" },
  renaissance: { title: "Renaissance", note: "Trading powers, big capitals" },
};

export function CivilisationControls({ inputs, edit, frame, sketch }: ControlsProps) {
  const s = inputs.stages.civilisations;
  const skipped = settlementsSkipped(inputs);
  const summary = frame ? civSummary(frame.features) : null;
  const set = (label: string, key: string, fn: (d: typeof inputs.stages.civilisations) => void) =>
    edit(label, (d) => fn(d.stages.civilisations), key);
  return (
    <>
      {skipped && (
        <p className="ww-stale-note" role="status">
          No one lives here: {skipped}
        </p>
      )}
      <Slider
        label="Peoples"
        value={s.peoples}
        min={1}
        max={12}
        step={1}
        random={() => Math.round(2 + Math.random() * 6)}
        onChange={(v) => set("Peoples: how many", "peoples", (c) => void (c.peoples = v))}
        hint="How many peoples begin, each in a homeland of its own (fewer if the land has no room). More can arise later when a people sails or marches to a new shore. Each people brings its own culture, so more peoples mean more states, more splits and more wars."
      />
      <Slider
        label="Settlements"
        value={s.settlements}
        min={1}
        max={80}
        step={1}
        random={() => Math.round(6 + Math.random() * 40)}
        onChange={(v) =>
          set("Settlements: how many", "settlements", (c) => void (c.settlements = v))
        }
        hint="The most places standing at once: hamlets, towns, cities and capitals together, kept well spread over the land that can be lived on. A place that is destroyed or abandoned stays as a ruin and gives its room to a new one, so the history can hold more than this."
      />
      <Slider
        label="Years of history"
        value={s.years}
        min={300}
        max={8000}
        step={100}
        format={(v) => `${v.toLocaleString("en")} years`}
        random={() => Math.round((800 + Math.random() * 4000) / 100) * 100}
        onChange={(v) => set("Years of history", "years", (c) => void (c.years = v))}
        hint="How long the history runs, from the first settlement to now. A longer history has more rise and fall: states, splits of culture and faith, and larger cities."
      />
      <Choice
        label="How far technology gets"
        twoRows
        value={s.era}
        options={CIV_ERAS.map((e) => ({
          id: e,
          title: ERA_WORDS[e].title,
          note: ERA_WORDS[e].note,
        }))}
        onChange={(v) => set("Era", "era", (c) => void (c.era = v))}
      />
      <p className="ww-hint">
        {ERA_WORDS[s.era].note}. This is the ceiling by the present; a people that starts late or
        lives on poor land may not reach it.
      </p>
      <Advanced>
        <Slider
          label="Aggressiveness"
          value={s.aggressiveness}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) =>
            set("Aggressiveness", "aggressiveness", (c) => void (c.aggressiveness = v))
          }
          hint="How violent the world is: how often states go to war and conquer one another, and how often plagues, famines and invasions strike. At 0 the world is mostly at peace; at 100% there is war on some border almost all the time."
        />
        <Slider
          label="Magic"
          value={s.magic}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => set("Magic", "magic", (c) => void (c.magic = v))}
          hint="Magic as a kind of technology. Above 0 the same land feeds more people, peoples spread farther, technology can reach higher than the era says, and states grow stronger. At 0 there is none."
        />
        <Slider
          label="Trade"
          value={s.trade}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => set("Trade", "trade", (c) => void (c.trade = v))}
          hint="How much trade matters. Ports and crossroads grow larger, technology and faiths pass more easily between places that are near, and more goods move along the routes."
        />
      </Advanced>
      <section className="ww-civ-summary" aria-label="What this run made">
        <h3>What this run made</h3>
        {sketch ? (
          <p className="ww-hint" role="status">
            Working out the full history…
          </p>
        ) : summary ? (
          <ul>
            {summaryLines(summary).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="ww-hint">Run the stage to see what it makes.</p>
        )}
      </section>
      <p className="ww-later-note">
        <b>Coming later:</b> your own peoples and what each needs, events you add by hand, provinces
        and vassals.
      </p>
    </>
  );
}
