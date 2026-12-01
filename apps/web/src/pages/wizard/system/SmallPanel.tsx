/**
 * Stage 6: belts of asteroids or icy bodies, and comets. A belt is a band between two distances
 * (drag its two handles in the orbit view, or type them); a comet is a long ellipse with a closest
 * point and a time of return. What they do to the sky and the surface is worked out beside them:
 * returns go into the calendar, and the planet's share of meteors is a number.
 */
import { Plus, Trash2 } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { type WorldInputs } from "../../../wizard/index.ts";
import {
  BELT_MATERIALS,
  type Belt,
  type Clock,
  type Comet,
  type SystemInputs,
  type SystemSources,
  addBelt,
  addComet,
  beltLabel,
  cometLabel,
  cometReturns,
  dateOf,
  dayWords,
  deriveBelt,
  deriveComet,
  generateSmallInto,
  meteorIndex,
  meteorWords,
  patchBelt,
  patchComet,
  removeBelt,
  removeComet,
  toggleStageLock,
} from "../../../wizard/system/index.ts";
import { Advanced, Choice, Slider } from "../Fields.tsx";
import { type Change, Fact, NumberField, f2 } from "./Parts.tsx";

export function SmallPanel({
  inputs,
  system,
  sources,
  clock,
  selId,
  onSelect,
  change,
  simple,
  hostLabel,
}: {
  inputs: WorldInputs;
  system: SystemInputs;
  sources: SystemSources;
  clock: Clock | null;
  selId: string;
  onSelect: (id: string) => void;
  change: Change;
  simple: boolean;
  hostLabel: string;
}) {
  const myth = inputs.mythMode;
  const belt = system.belts.find((b) => b.id === selId) ?? null;
  const comet = belt ? null : (system.comets.find((c) => c.id === selId) ?? null);
  const bf = belt ? deriveBelt(system, belt, sources) : null;
  const cf = comet ? deriveComet(system, comet, sources) : null;
  const firstBack =
    comet && cf && clock
      ? cometReturns(system, comet, 0, cf.periodYears * 3 + 1, sources)[0]
      : undefined;
  const nextBack =
    firstBack !== undefined && clock
      ? ` Next back in year ${dateOf(clock, firstBack * 8766).year}.`
      : "";
  const setBelt = (id: string, label: string, patch: Partial<Belt>, key?: string) =>
    change(label, (s) => patchBelt(s, id, patch), key ? `${key}.${id}` : undefined);
  const setComet = (id: string, label: string, patch: Partial<Comet>, key?: string) =>
    change(label, (s) => patchComet(s, id, patch), key ? `${key}.${id}` : undefined);
  const meteor = meteorIndex(system, system.hostId);
  const nothing = system.belts.length === 0 && system.comets.length === 0;

  return (
    <div className="ws-panel" data-panel="small">
      <h3>Belts and comets</h3>
      <div className="ws-actions">
        <button
          type="button"
          className="ww-ghost"
          disabled={system.locks.small}
          title={
            system.locks.small
              ? "Small bodies are locked"
              : "Make belts and comets from the seed. Locked ones stay."
          }
          onClick={() =>
            change("Make belts and comets", (s, d) => {
              generateSmallInto(d.seed, s);
              s.edited.small = false;
            })
          }
        >
          Make belts and comets
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            let made = "";
            change("Add a belt", (s) => {
              made = addBelt(s);
            });
            if (made) onSelect(made);
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a belt
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            let made = "";
            change("Add a comet", (s, d) => {
              made = addComet(s, d.seed);
            });
            if (made) onSelect(made);
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a comet
        </button>
      </div>
      {nothing && (
        <p className="ws-hint" data-testid="no-small">
          No belts or comets
          {system.made.small
            ? ". That is a result too."
            : " yet. Many systems have them; Make picks them from the seed, or add one by hand."}
        </p>
      )}
      {!nothing && (
        <ul className="ws-moon-list" aria-label="Belts and comets" data-testid="small-list">
          {system.belts.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                data-small-id={b.id}
                aria-current={selId === b.id ? "true" : undefined}
                className={selId === b.id ? "is-selected" : ""}
                onClick={() => onSelect(b.id)}
              >
                <i
                  className="ws-ring-dot"
                  style={{ borderColor: b.material === "icy" ? "#a9c3d2" : "#9c8f7c" }}
                  aria-hidden="true"
                />
                <span className="ws-body-name">{beltLabel(system, b)}</span>
                <span className="ws-body-sub">
                  {f2(b.innerAU)} to {f2(b.outerAU)} AU{b.locked ? " · locked" : ""}
                </span>
              </button>
            </li>
          ))}
          {system.comets.map((c) => {
            const f = deriveComet(system, c, sources);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  data-small-id={c.id}
                  aria-current={selId === c.id ? "true" : undefined}
                  className={selId === c.id ? "is-selected" : ""}
                  onClick={() => onSelect(c.id)}
                >
                  <i style={{ background: "#cfe6ff" }} aria-hidden="true" />
                  <span className="ws-body-name">{cometLabel(system, c)}</span>
                  <span className="ws-body-sub">
                    back every {f2(f.periodYears)} years{c.locked ? " · locked" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {belt && bf && (
        <div className="ws-edit" data-testid="belt-edit">
          <h4>{beltLabel(system, belt)}</h4>
          {bf.warnings.map((w) => (
            <p key={w} className="ws-warning" role="note">
              {w}
            </p>
          ))}
          <Slider
            label="Inner edge"
            value={belt.innerAU}
            min={0.05}
            max={myth ? 5000 : 300}
            scale="log"
            format={(v) => `${v} AU`}
            onChange={(v) => setBelt(belt.id, "Belt inner edge", { innerAU: v }, "belt.in")}
          />
          <Slider
            label="Outer edge"
            value={belt.outerAU}
            min={0.06}
            max={myth ? 6000 : 400}
            scale="log"
            format={(v) => `${v} AU`}
            onChange={(v) => setBelt(belt.id, "Belt outer edge", { outerAU: v }, "belt.out")}
            hint={`The frost line is at ${f2(sources.frostLineAU)} AU: past it the belt can hold ice.`}
          />
          <Slider
            label="How crowded"
            value={belt.density}
            min={0}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setBelt(belt.id, "Belt density", { density: v }, "belt.dens")}
          />
          <Choice
            label="Made of"
            value={belt.material}
            options={BELT_MATERIALS.map((m) => ({
              id: m,
              title: m === "rocky" ? "Rock" : m === "metallic" ? "Metal" : "Ice",
            }))}
            onChange={(m) => setBelt(belt.id, "Belt material", { material: m })}
          />
          {!simple && (
            <Advanced>
              <div className="ws-name">
                <label htmlFor="ws-belt-name">Name</label>
                <input
                  id="ws-belt-name"
                  type="text"
                  value={belt.name}
                  maxLength={40}
                  placeholder={beltLabel(system, { ...belt, name: "" })}
                  onChange={(e) =>
                    setBelt(belt.id, "Belt name", { name: e.target.value }, "belt.name")
                  }
                />
              </div>
              <div className="ws-nums">
                <NumberField
                  label="Inner"
                  unit="AU"
                  value={belt.innerAU}
                  min={0.005}
                  max={5000}
                  onCommit={(v) => setBelt(belt.id, "Belt inner edge", { innerAU: v })}
                />
                <NumberField
                  label="Outer"
                  unit="AU"
                  value={belt.outerAU}
                  min={0.006}
                  max={6000}
                  onCommit={(v) => setBelt(belt.id, "Belt outer edge", { outerAU: v })}
                />
              </div>
            </Advanced>
          )}
          <dl className="ws-facts" aria-label="What follows from this belt">
            <Fact k="Goes round in">
              {f2(bf.innerPeriodYears)} to {f2(bf.outerPeriodYears)} years
            </Fact>
            <Fact k="Where">
              {bf.beyondFrost
                ? "Past the frost line: cold, with ice"
                : "Inside the frost line: dry rock and metal"}
            </Fact>
          </dl>
          <div className="ws-actions">
            <label className="ww-check">
              <input
                type="checkbox"
                checked={belt.locked}
                onChange={(e) => setBelt(belt.id, "Lock a belt", { locked: e.target.checked })}
              />
              <span>Keep this belt when belts are made again</span>
            </label>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => {
                change("Remove a belt", (s) => removeBelt(s, belt.id));
                onSelect("");
              }}
            >
              <Icon icon={Trash2} size="sm" /> Remove belt
            </button>
          </div>
        </div>
      )}

      {comet && cf && (
        <div className="ws-edit" data-testid="comet-edit">
          <h4>{cometLabel(system, comet)}</h4>
          {cf.warnings.map((w) => (
            <p key={w} className="ws-warning" role="note">
              {w}
            </p>
          ))}
          <Slider
            label="Size of the orbit"
            value={comet.semiMajorAU}
            min={1}
            max={myth ? 5000 : 500}
            scale="log"
            format={(v) => `${v} AU`}
            onChange={(v) => setComet(comet.id, "Comet orbit", { semiMajorAU: v }, "comet.a")}
          />
          <Slider
            label="How stretched"
            value={comet.eccentricity}
            min={0.3}
            max={0.995}
            step={0.001}
            format={(v) => `${v}`}
            onChange={(v) => setComet(comet.id, "Comet shape", { eccentricity: v }, "comet.e")}
            hint="Close to 1 is a very long ellipse: a tail near the star, a long trip out."
          />
          <Slider
            label="Last at its closest"
            value={Math.min(comet.sincePerihelionYears, cf.periodYears)}
            min={0}
            max={cf.periodYears}
            step={Math.max(0.01, cf.periodYears / 500)}
            format={(v) => `${f2(v)} years before the start`}
            onChange={(v) =>
              setComet(comet.id, "Comet timing", { sincePerihelionYears: v }, "comet.since")
            }
            hint={`Where it is on its orbit when the clock starts: this sets when it comes back.${nextBack}`}
          />
          {!simple && (
            <Advanced>
              <Slider
                label="Turn the ellipse"
                value={comet.periapsisDeg}
                min={0}
                max={360}
                step={1}
                format={(v) => `${v}°`}
                onChange={(v) =>
                  setComet(comet.id, "Comet direction", { periapsisDeg: v }, "comet.peri")
                }
              />
              <div className="ws-nums">
                <NumberField
                  label="Nucleus"
                  unit="km"
                  value={comet.radiusKm}
                  min={0.05}
                  max={500}
                  onCommit={(v) => setComet(comet.id, "Comet size", { radiusKm: v })}
                />
              </div>
              <div className="ws-name">
                <label htmlFor="ws-comet-name">Name</label>
                <input
                  id="ws-comet-name"
                  type="text"
                  value={comet.name}
                  maxLength={40}
                  placeholder={cometLabel(system, { ...comet, name: "" })}
                  onChange={(e) =>
                    setComet(comet.id, "Comet name", { name: e.target.value }, "comet.name")
                  }
                />
              </div>
            </Advanced>
          )}
          <dl className="ws-facts" aria-label="What follows from this comet">
            <Fact k="Comes back every">{f2(cf.periodYears)} Earth years</Fact>
            <Fact k="Closest and farthest">
              {f2(cf.perihelionAU)} AU and {f2(cf.aphelionAU)} AU from the star
            </Fact>
            {clock && (
              <Fact k="Returns">
                {cometReturns(system, comet, 0, cf.periodYears * 3 + 1, sources)
                  .slice(0, 4)
                  .map((y) => dayWords(dateOf(clock, y * 8766)))
                  .join("; ") || "not within the first centuries"}
              </Fact>
            )}
          </dl>
          <div className="ws-actions">
            <label className="ww-check">
              <input
                type="checkbox"
                checked={comet.locked}
                onChange={(e) => setComet(comet.id, "Lock a comet", { locked: e.target.checked })}
              />
              <span>Keep this comet when comets are made again</span>
            </label>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => {
                change("Remove a comet", (s) => removeComet(s, comet.id));
                onSelect("");
              }}
            >
              <Icon icon={Trash2} size="sm" /> Remove comet
            </button>
          </div>
        </div>
      )}

      <p className="ws-note" data-testid="meteor-rate">
        {hostLabel} gets {meteorWords(meteor)} (index {meteor.toFixed(1)}; 1 is about
        Earth&rsquo;s): belts near its orbit, comets that cross it and its rings raise it.
      </p>
      {!simple && (
        <label className="ww-check ws-lock">
          <input
            type="checkbox"
            checked={system.locks.small}
            onChange={() => change("Lock the small bodies", (s) => toggleStageLock(s, "small"))}
          />
          <span>Lock belts and comets: Generate system leaves them alone</span>
        </label>
      )}
      <p className="ws-hint ws-later" data-testid="small-later">
        Coming later: dwarf planets inside the belts, the cloud of comets at the system&rsquo;s
        edge, orbits tilted out of the plane, and the meteor rate feeding the surface&rsquo;s events
        tool.
      </p>
    </div>
  );
}
