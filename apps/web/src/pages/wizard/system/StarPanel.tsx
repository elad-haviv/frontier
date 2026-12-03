/** Stage 1, the star: mass is the main input, everything else follows; a second star is optional. */
import { Plus, X } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { type WorldInputs } from "../../../wizard/index.ts";
import {
  ACTIVITY,
  STAR_MARKS,
  type SystemInputs,
  type SystemSources,
  LIFE_STAGE_WORDS,
  maxAgeGyr,
  addCompanion,
  patchCompanion,
  patchStar,
  randomValue,
  removeCompanion,
  systemLimits,
  toggleStageLock,
} from "../../../wizard/system/index.ts";
import { universeAgeLimit } from "../../../wizard/space/index.ts";
import { Advanced, Check, Choice, Slider } from "../Fields.tsx";
import { HrDiagram } from "./HrDiagram.tsx";
import { type Change, ColorField, Fact, f2 } from "./Parts.tsx";

export function StarPanel({
  inputs,
  system,
  sources,
  simple,
  change,
  which,
  home = true,
}: {
  inputs: WorldInputs;
  system: SystemInputs;
  sources: SystemSources;
  simple: boolean;
  change: Change;
  which: "star" | "companion";
  /** False for another star's system: the myth switch is the whole world's, so it is left to home. */
  home?: boolean;
}) {
  const lim = systemLimits(inputs.mythMode);
  const seed = inputs.seed;
  const rnd = (key: Parameters<typeof randomValue>[0]) => () =>
    randomValue(key, seed, system, null);
  const star = sources.primary;
  const c = system.companion;
  const f = which === "companion" && sources.secondary ? sources.secondary : star;

  return (
    <div className="ws-panel" data-panel={which}>
      <h3>{which === "star" ? (c ? "Main star" : "Star") : "Second star"}</h3>
      {which === "star" ? (
        <>
          <Slider
            label="Mass"
            value={system.star.massSolar}
            min={lim.starMass[0]}
            max={lim.starMass[1]}
            scale="log"
            format={(v) => `${v} × Sun`}
            onChange={(v) =>
              change("Star mass", (s) => patchStar(s, { massSolar: v }), "system.star.mass")
            }
            random={rnd("starMass")}
            hint={
              inputs.mythMode
                ? "Myth mode: any mass, even beyond what a real star can be."
                : "Real stars run from 0.08 to about 150 times the Sun's mass."
            }
          />
          <MassMarks
            value={system.star.massSolar}
            onPick={(m) => change("Star type", (s) => patchStar(s, { massSolar: m }))}
          />
        </>
      ) : (
        c && (
          <>
            <Slider
              label="Second star mass"
              value={c.massSolar}
              min={lim.starMass[0]}
              max={lim.starMass[1]}
              scale="log"
              format={(v) => `${v} × Sun`}
              onChange={(v) =>
                change(
                  "Second star mass",
                  (s) => patchCompanion(s, { massSolar: v }),
                  "system.companion.mass",
                )
              }
              random={rnd("companionMass")}
            />
            <Slider
              label="Distance between the stars"
              value={c.separationAU}
              min={0.01}
              max={lim.semiMajorAU[1]}
              scale="log"
              format={(v) => `${v} AU`}
              onChange={(v) =>
                change(
                  "Star separation",
                  (s) => patchCompanion(s, { separationAU: v }),
                  "system.companion.sep",
                )
              }
              random={rnd("companionSeparation")}
            />
          </>
        )
      )}

      <dl className="ws-facts" aria-label="What follows from the mass">
        <Fact k="Type">
          {f.typeName}, {f.spectralType}V
        </Fact>
        <Fact k="Colour">
          <span className="ws-swatch" style={{ background: f.colour }} aria-hidden="true" />{" "}
          {Math.round(f.temperatureK).toLocaleString("en-US")} K
        </Fact>
        {which === "star" && (
          <Fact k="Habitable zone">
            {f2(sources.habitableZoneAU.inner)} to {f2(sources.habitableZoneAU.outer)} AU
          </Fact>
        )}
        {!simple && (
          <>
            <Fact k="Luminosity" title="Light given off, relative to the Sun">
              {f2(f.luminositySolar)} × Sun
            </Fact>
            <Fact k="Radius">{f2(f.radiusSolar)} × Sun</Fact>
            <Fact k="Lifetime">
              {f.lifetimeGyr >= 1
                ? `${f2(f.lifetimeGyr)} billion years`
                : `${f2(f.lifetimeGyr * 1000)} million years`}
            </Fact>
            <Fact k="Age">
              {f2(f.ageGyr)} billion years, {LIFE_STAGE_WORDS[f.lifeStage]}
            </Fact>
            {which === "star" && (
              <Fact k="Frost line" title="Beyond it, ice can form: giants build here">
                {f2(sources.frostLineAU)} AU
              </Fact>
            )}
            {f.beyondPhysics && <Fact k="Note">Beyond what a real star can be (myth mode).</Fact>}
          </>
        )}
      </dl>
      {!simple && which === "star" && (
        <p className="ws-note">
          Habitable zone: where a planet like Earth could have liquid water. Frost line: beyond it,
          water is ice and giant planets form.
        </p>
      )}

      {!simple && which === "star" && (
        <HrDiagram stars={[star, ...(sources.secondary ? [sources.secondary] : [])]} />
      )}

      {which === "star" && !simple && (
        <Advanced>
          <Slider
            label="Age"
            value={Math.min(
              star.ageGyr,
              maxAgeGyr(star.lifetimeGyr, inputs.mythMode, universeAgeLimit(inputs)),
            )}
            min={0.01}
            max={Math.max(
              0.1,
              maxAgeGyr(star.lifetimeGyr, inputs.mythMode, universeAgeLimit(inputs)),
            )}
            scale="log"
            format={(v) => `${v} Gyr`}
            onChange={(v) =>
              change("Star age", (s) => patchStar(s, { ageGyr: v }), "system.star.age")
            }
            random={() => randomValue("starAge", seed, system, null)}
            hint={`Older stars are brighter, and the habitable zone moves outward.${inputs.space?.universe.ageGyr != null ? ` No star is older than the universe, set on the Space level to ${inputs.space.universe.ageGyr} billion years.` : ""}`}
          />
          <button
            type="button"
            className="ww-ghost"
            disabled={system.star.ageGyr === null}
            onClick={() => change("Star age", (s) => patchStar(s, { ageGyr: null }))}
          >
            Automatic age
          </button>
          <Slider
            label="Metals"
            value={system.star.metallicity}
            min={-1}
            max={0.5}
            step={0.05}
            format={(v) => `${v >= 0 ? "+" : ""}${v} dex`}
            onChange={(v) =>
              change("Star metals", (s) => patchStar(s, { metallicity: v }), "system.star.met")
            }
            random={() => randomValue("starMetallicity", seed, system, null)}
            hint="More heavy elements: more rocky planets and metal (used when the disc is built, later)."
          />
          <Choice
            label="Activity"
            value={system.star.activity}
            options={ACTIVITY.map((a) => ({
              id: a,
              title:
                a === "auto" ? `Automatic (${star.activity})` : a[0]!.toUpperCase() + a.slice(1),
            }))}
            onChange={(v) => change("Star activity", (s) => patchStar(s, { activity: v }))}
          />
          <ColorField
            label="Colour"
            value={star.colour}
            automatic={system.star.color === null}
            onChange={(v) =>
              change("Star colour", (s) => patchStar(s, { color: v }), "system.star.color")
            }
          />
        </Advanced>
      )}

      {which === "companion" && c && (
        <>
          <Choice
            label="The planets circle"
            value={c.planetsOrbit}
            options={[
              { id: "auto", title: "Automatic" },
              { id: "both", title: "Both stars" },
              { id: "primary", title: "The main star" },
            ]}
            onChange={(v) =>
              change("Planets circle", (s) => patchCompanion(s, { planetsOrbit: v }))
            }
          />
          <p className="ws-note" data-testid="binary-config">
            {sources.description}
          </p>
          {!simple && (
            <Advanced>
              <Slider
                label="Eccentricity of the stars' orbit"
                value={c.eccentricity}
                min={0}
                max={0.9}
                step={0.01}
                onChange={(v) =>
                  change(
                    "Star orbit shape",
                    (s) => patchCompanion(s, { eccentricity: v }),
                    "system.companion.e",
                  )
                }
              />
              <ColorField
                label="Colour"
                value={f.colour}
                automatic={c.color === null}
                onChange={(v) =>
                  change(
                    "Second star colour",
                    (s) => patchCompanion(s, { color: v }),
                    "system.companion.color",
                  )
                }
              />
            </Advanced>
          )}
          <button
            type="button"
            className="ww-ghost"
            onClick={() => change("Remove the second star", (s) => removeCompanion(s))}
          >
            <Icon icon={X} size="sm" /> Remove the second star
          </button>
        </>
      )}

      {!simple && which === "star" && !c && (
        <button
          type="button"
          className="ww-ghost"
          onClick={() => change("Add a second star", (s) => addCompanion(s))}
        >
          <Icon icon={Plus} size="sm" /> Add a second star
        </button>
      )}
      {!simple && which === "star" && c && <p className="ws-note">{sources.description}</p>}

      {home && !simple && which === "star" && (
        <label className="ww-check ws-lock">
          <input
            type="checkbox"
            checked={system.locks.star}
            onChange={() => change("Lock the star", (s) => toggleStageLock(s, "star"))}
          />
          <span>Lock the star: Generate system leaves it alone</span>
        </label>
      )}
      {home && (
        <Check
          label="Myth mode"
          checked={inputs.mythMode}
          note="Physics limits off: any star, any orbit, any amount of light"
          onChange={(v) => change("Myth mode", (_s, d) => void (d.mythMode = v))}
        />
      )}
    </div>
  );
}

/** Named points along the mass slider. */
function MassMarks({ value, onPick }: { value: number; onPick: (m: number) => void }) {
  return (
    <div className="ws-marks" role="group" aria-label="Named stars">
      {STAR_MARKS.map((m) => {
        const near = Math.abs(Math.log(value / m.mass)) < 0.12;
        return (
          <button
            key={m.id}
            type="button"
            className={near ? "is-near" : ""}
            aria-pressed={near}
            title={`${m.mass} × Sun`}
            onClick={() => onPick(m.mass)}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
