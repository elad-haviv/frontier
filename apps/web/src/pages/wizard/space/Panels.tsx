/** The panels of stages 1, 2, 4 and 8 of the space level: the universe, the galaxy, special objects and cosmic events. */
import { Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { type WorldInputs } from "../../../wizard/index.ts";
import { editSystem, patchStar } from "../../../wizard/system/index.ts";
import {
  EVENT_KINDS,
  FORCE_SOURCES,
  FORCE_SPREADS,
  GALAXY_SHAPES,
  OBJECT_KINDS,
  type MakeContext,
  type NeighbourStar,
  type SpaceInputs,
  type SpaceStageRow,
  USUAL_UNIVERSE_AGE_GYR,
  addEvent,
  addForce,
  addObject,
  eventFacts,
  galaxyFacts,
  homePosition,
  lyWords,
  makeContextOf,
  makeFrom,
  makeStage,
  objectFacts,
  patchEvent,
  patchForce,
  patchGalaxy,
  patchObject,
  removeEvent,
  removeForce,
  removeObject,
  setEntry,
  setUniverse,
  universeAgeGyr,
  durationWords,
} from "../../../wizard/space/index.ts";
import { Choice, Slider } from "../Fields.tsx";
import { Seg } from "../Seg.tsx";
import { NumberField } from "../system/Parts.tsx";
import { Fact } from "../system/Parts.tsx";
import { ObjectSymbol } from "./GalaxyMap.tsx";
import {
  BackToMap,
  ComingLater,
  MoreRows,
  EntryBox,
  type SpaceChange,
  TextField,
} from "./Parts.tsx";

export interface PanelProps {
  inputs: WorldInputs;
  space: SpaceInputs;
  ctx: MakeContext;
  stars: readonly NeighbourStar[];
  rows: readonly SpaceStageRow[];
  change: SpaceChange;
}

/** The buttons every stage has: make it from the seed (or again), and run again what follows. */
export function StageActions({
  stage,
  rows,
  change,
  what,
  emptied = false,
}: {
  stage: SpaceStageRow["id"];
  rows: readonly SpaceStageRow[];
  change: SpaceChange;
  /** What "make" does here, in a few words. */
  what: string;
  /** True when every item of a made stage was deleted: the button then reads as for a stage not made. */
  emptied?: boolean;
}) {
  const row = rows.find((r) => r.id === stage)!;
  const made = row.status !== "empty";
  const again = made && !emptied;
  const later = rows.filter((r) => rows.indexOf(r) > rows.indexOf(row) && r.status === "stale");
  return (
    <div className="sp-actions" data-testid={`actions-${stage}`}>
      {row.status === "empty" && (
        <p className="ws-hint" data-testid="skeleton-note">
          Not made yet: what you see is the automatic skeleton, worked out from the seed and not
          saved.
        </p>
      )}
      {row.status === "stale" && (
        <p className="sp-stale" role="status" data-testid="stale-note">
          Out of date. {row.why}
        </p>
      )}
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          disabled={row.locked}
          title={
            row.locked
              ? "Locked: it is left alone"
              : `Make from the seed: ${what}. Your own work and locked things stay.`
          }
          onClick={() =>
            change(
              `${made ? "Make again" : "Make"}: ${row.short}`,
              (s, d) => void makeStage(s, stage, makeContextFor(d, s), made),
            )
          }
        >
          {again ? "Make again" : "Make it for me"}
        </button>
        {later.length > 0 && (
          <button
            type="button"
            className="ww-ghost"
            title={`Run again: ${later.map((l) => l.short).join(", ")}`}
            onClick={() =>
              change(
                "Run again what follows",
                (s, d) => void makeFrom(s, stage, makeContextFor(d, s)),
              )
            }
          >
            Update the {later.length} {later.length === 1 ? "stage" : "stages"} this changed
          </button>
        )}
      </div>
    </div>
  );
}

/** The context to make a stage with, from the draft being edited. */
function makeContextFor(d: WorldInputs, s: SpaceInputs): MakeContext {
  return makeContextOf({ ...d, space: s });
}

const dexWords = (v: number): string =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}`;

// ---- 1. The universe ---------------------------------------------------------------------------------------------------------

export function UniversePanel({ inputs, space, rows, change, ctx }: PanelProps) {
  const myth = inputs.mythMode;
  const mythPlane = space.planes.some((p) => p.physics === "myth" || p.kind !== "universe");
  const kindWords = myth
    ? "Mythological: a space with places and paths between them, and no laws of physics to keep."
    : mythPlane && space.portals.length > 0
      ? "Physical, with portals to other planes: a galaxy of real stars joined to places that follow no physics."
      : "Physical: a galaxy, stars and objects that keep to the laws of physics.";
  const age = universeAgeGyr(space);
  const homeAge = ctx.home.ageGyr;
  const id = useId();
  return (
    <div className="ws-panel" data-panel="universe">
      <h3>The universe and its laws</h3>
      <StageActions
        stage="universe"
        rows={rows}
        change={change}
        what="a creation story and a first force, in myth mode"
      />
      <Choice
        label="Kind of cosmology"
        value={myth ? "myth" : "physical"}
        options={[
          {
            id: "physical",
            title: "Physical",
            note: "A galaxy, stars and objects that follow physics.",
          },
          {
            id: "myth",
            title: "Mythological",
            note: "An empty space with points and paths between them; no physics to keep.",
          },
        ]}
        onChange={(v) => change("Cosmology kind", (_s, d) => void (d.mythMode = v === "myth"))}
      />
      <p className="ws-hint" data-testid="cosmology-kind">
        {kindWords} This is the same switch as Myth mode on every other screen: it is kept once, for
        the whole world.
      </p>
      <Slider
        label="Age of the universe"
        value={age}
        min={1}
        max={30}
        step={0.1}
        format={(v) => `${v.toFixed(1)} billion years`}
        onChange={(v) =>
          change("Age of the universe", (s) => setUniverse(s, { ageGyr: v }), "space.age")
        }
        hint={
          space.universe.ageGyr === null
            ? `The usual age, ${USUAL_UNIVERSE_AGE_GYR} billion years. No star can be older, and life has only this long to appear.`
            : `No star can be older than this. The home star is ${homeAge.toFixed(1)} billion years old${homeAge > age - 0.3 ? ": older than the universe allows." : "."}`
        }
      />
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          disabled={space.universe.ageGyr === null}
          onClick={() => change("Usual age", (s) => setUniverse(s, { ageGyr: null }))}
        >
          Use the usual {USUAL_UNIVERSE_AGE_GYR}
        </button>
      </div>
      {homeAge > age - 0.3 && !myth && (
        <p className="sp-warn" role="status" data-testid="age-warning">
          The home star is older than the universe allows. Set its age lower on the solar system
          screen, or turn on Myth mode.
        </p>
      )}

      <h4 id={`${id}-forces`}>Fantasy forces</h4>
      <p className="ws-hint">
        Magic, mana or anything else written into nature: where it comes from and how it spreads.
        Planes can set each one differently.
      </p>
      {space.universe.forces.length === 0 && (
        <p className="ws-hint sp-empty" data-testid="empty-forces">
          No forces: this universe has only ordinary physics.
        </p>
      )}
      <ul className="sp-cards" aria-labelledby={`${id}-forces`}>
        {space.universe.forces.map((f) => (
          <li key={f.id} className="sp-card" data-force={f.id}>
            <TextField
              label="Name"
              value={f.name}
              onCommit={(v) => change("Force name", (s) => patchForce(s, f.id, { name: v }))}
            />
            <label className="sp-sel">
              <span>Where it comes from</span>
              <select
                value={f.source}
                onChange={(e) =>
                  change("Force source", (s) =>
                    patchForce(s, f.id, { source: e.target.value as typeof f.source }),
                  )
                }
              >
                {FORCE_SOURCES.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="sp-sel">
              <span>How it spreads</span>
              <select
                value={f.spread}
                onChange={(e) =>
                  change("Force spread", (s) =>
                    patchForce(s, f.id, { spread: e.target.value as typeof f.spread }),
                  )
                }
              >
                {FORCE_SPREADS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
            <Slider
              label="Strength"
              value={f.strength}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) =>
                change(
                  "Force strength",
                  (s) => patchForce(s, f.id, { strength: v }),
                  `space.force.${f.id}`,
                )
              }
            />
            <button
              type="button"
              className="ww-ghost"
              onClick={() => change("Remove a force", (s) => removeForce(s, f.id))}
            >
              <Icon icon={Trash2} size="sm" /> Remove {f.name || "force"}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="ww-ghost"
        onClick={() => change("Add a force", (s) => void addForce(s))}
      >
        <Icon icon={Plus} size="sm" /> Add a force
      </button>

      <h4>Creation story</h4>
      {myth ? (
        <TextField
          label="How the cosmos began"
          value={space.universe.creation}
          multiline
          maxLength={2000}
          onCommit={(v) => change("Creation story", (s) => setUniverse(s, { creation: v }))}
        />
      ) : (
        <p className="ws-hint">
          Turn on Myth mode to tell how the cosmos began and which powers run it.
        </p>
      )}
      <ComingLater id="universe">
        constants of nature changed within limits (a stronger pull of gravity) with what each
        changes below, fantasy forces reaching every level below, linking the creation story and its
        powers to the gods of the religions stage, several galaxies in one universe, and an
        AI-written cosmology.
      </ComingLater>
    </div>
  );
}

// ---- 2. The galaxy ----------------------------------------------------------------------------------------------------------

export function GalaxyPanel({
  inputs,
  space,
  rows,
  change,
  ctx,
  onHomeFocus,
}: PanelProps & { onHomeFocus: (on: boolean) => void }) {
  const g = space.galaxy;
  const facts = useMemo(() => galaxyFacts(g, inputs.seed), [g, inputs.seed]);
  const arms = g.shape === "spiral" || g.shape === "barred";
  const homeMet = inputs.system?.star.metallicity ?? 0;
  void ctx;
  return (
    <div className="ws-panel" data-panel="galaxy">
      <h3>The galaxy</h3>
      <StageActions
        stage="galaxy"
        rows={rows}
        change={change}
        what="a shape, a size and home's place in it"
      />
      <TextField
        label="Name"
        value={g.name}
        placeholder="Unnamed galaxy"
        onCommit={(v) => change("Galaxy name", (s) => patchGalaxy(s, { name: v }))}
      />
      <Choice
        label="Shape"
        value={g.shape}
        options={GALAXY_SHAPES.map((o) => ({ id: o.id, title: o.title, note: o.about }))}
        onChange={(v) => change("Galaxy shape", (s) => patchGalaxy(s, { shape: v }))}
        twoRows
      />
      <Slider
        label="Size across"
        value={g.diameterLy}
        min={10000}
        max={1000000}
        scale="log"
        format={(v) => `${Math.round(v).toLocaleString("en-US")} light-years`}
        onChange={(v) =>
          change(
            "Galaxy size",
            (s) => patchGalaxy(s, { diameterLy: Math.round(v / 100) * 100 }),
            "space.size",
          )
        }
        hint="The Milky Way is about 100,000 light-years across."
      />
      <div onFocus={() => onHomeFocus(true)} onBlur={() => onHomeFocus(false)}>
        <Slider
          label="Home's distance from the centre"
          value={g.homeRadius}
          min={0.05}
          max={0.95}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}% of the way out`}
          onChange={(v) =>
            change("Home's place", (s) => patchGalaxy(s, { homeRadius: v }), "space.home")
          }
          hint={facts.homeSentence}
        />
      </div>
      {arms && (
        <>
          <Slider
            label="Arms"
            value={g.arms}
            min={2}
            max={6}
            step={1}
            onChange={(v) => change("Galaxy arms", (s) => patchGalaxy(s, { arms: Math.round(v) }))}
          />
          <Slider
            label="Core size"
            value={g.coreSize}
            min={0.1}
            max={0.6}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) =>
              change("Galaxy core", (s) => patchGalaxy(s, { coreSize: v }), "space.core")
            }
          />
        </>
      )}
      {arms && (
        <details className="ww-advanced">
          <summary>Advanced</summary>
          <div className="ww-advanced-body">
            <Slider
              label="How tightly the arms wind"
              value={g.tightness}
              min={0}
              max={1}
              step={0.01}
              format={(v) => (v > 0.66 ? "tight" : v < 0.33 ? "loose" : "medium")}
              onChange={(v) =>
                change("Arm winding", (s) => patchGalaxy(s, { tightness: v }), "space.wind")
              }
            />
            <NumberField
              label="Home's angle round the centre"
              value={g.homeAngleDeg}
              min={0}
              max={360}
              unit="°"
              onCommit={(v) =>
                change("Home's angle", (s) => patchGalaxy(s, { homeAngleDeg: Math.round(v) }))
              }
            />
          </div>
        </details>
      )}
      <dl className="ws-facts" aria-label="Facts about the galaxy" data-testid="galaxy-facts">
        <Fact k="Size">{facts.sizeSentence}</Fact>
        <Fact
          k="Habitable band"
          title="Enough heavy elements for rocky planets, and not too much radiation"
        >
          {Math.round(facts.habitable.inner).toLocaleString("en-US")} to{" "}
          {Math.round(facts.habitable.outer).toLocaleString("en-US")} light-years from the centre
        </Fact>
        <Fact k="Home" title="Inside the habitable band or not">
          {Math.round(facts.homeRadiusLy).toLocaleString("en-US")} light-years out,{" "}
          {facts.homeInBand ? "inside the band" : "outside the band"}
        </Fact>
        <Fact k="Iron at home" title="Heavy elements where home is, against the Sun">
          {dexWords(facts.homeMetallicity)} dex
        </Fact>
        <Fact k="Stars being born" title="Against the Sun's neighbourhood">
          {facts.homeStarFormation.toFixed(2)}× the Sun's neighbourhood
        </Fact>
        <Fact k="Crowding" title="How many stars lie near home, against the Sun's neighbourhood">
          {facts.homeDensity.toFixed(2)}× the Sun's neighbourhood
        </Fact>
      </dl>
      <h4>Zones</h4>
      <ul className="sp-zones" aria-label="Zones of the galaxy">
        {facts.zones.map((z) => (
          <li key={z.id}>
            <b>{z.name}</b>, {z.from.toLocaleString("en-US")} to {z.to.toLocaleString("en-US")}{" "}
            light-years out. {z.about}
          </li>
        ))}
      </ul>
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          disabled={Math.abs(homeMet - facts.homeMetallicity) < 0.005}
          title="Writes the heavy-metal (iron) content of home's place into the home star on the solar system screen"
          onClick={() =>
            change("Home star's iron from the galaxy", (_s, d) =>
              editSystem(d, (sys) =>
                patchStar(sys, { metallicity: Math.max(-2, Math.min(1, facts.homeMetallicity)) }),
              ),
            )
          }
        >
          Use {dexWords(facts.homeMetallicity)} for how much heavy metal the home star has
        </button>
      </div>
      <p className="ws-hint">
        The home star now has {dexWords(homeMet)}. The galaxy says what a star born here would have.
      </p>
      <ComingLater id="galaxy">
        a stack of noise layers and density brushes to shape the arms, dragging an arm's handles, a
        picture to read the density map from, zones as hand-shaped polygons (they are rings now),
        metal-richness and star formation as maps by place, and more than one galaxy.
      </ComingLater>
    </div>
  );
}

// ---- 4. Special objects ------------------------------------------------------------------------------------------------------

export function ObjectsPanel({
  inputs,
  space,
  rows,
  change,
  selected,
  onSelect,
}: PanelProps & { selected: string; onSelect: (id: string) => void }) {
  const o = space.objects.find((x) => x.id === selected) ?? null;
  const home = homePosition(space.galaxy);
  const names = new Map(space.universe.forces.map((f) => [f.id, f.name]));
  const facts = o ? objectFacts(o, home, names) : null;
  void inputs;
  return (
    <div className="ws-panel" data-panel="objects">
      <h3>Special objects</h3>
      <StageActions
        stage="objects"
        rows={rows}
        change={change}
        what="nebulae, clusters, black holes, pulsars, remnants and dark clouds"
        emptied={space.objects.length === 0}
      />
      {space.objects.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-objects">
          No special objects yet. Make them from the seed, or add one of your own.
        </p>
      ) : (
        <div
          className="sp-grouped"
          aria-label="Special objects"
          role="list"
          data-testid="object-list"
        >
          {OBJECT_KINDS.map((k) => {
            const of = space.objects.filter((x) => x.kind === k.id);
            if (of.length === 0) return null;
            return (
              <section key={k.id} className="sp-group" role="listitem">
                <h4 className="sp-list-h">
                  <ObjectSymbol kind={k.id} /> {k.id === "nebula" ? "Nebulae" : `${k.title}s`}{" "}
                  <span className="sp-count">{of.length}</span>
                </h4>
                <ul className="sp-list" aria-label={`${k.title}s`}>
                  {of.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        className={x.id === selected ? "is-selected" : ""}
                        aria-current={x.id === selected ? "true" : undefined}
                        onClick={() => onSelect(x.id)}
                      >
                        <span>{x.name || "Unnamed"}</span>
                        <span className="sp-sub">{k.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            change("Add an object", (s) => {
              const id = addObject(s, {
                name: "Crack in space",
                kind: "fantasy",
                x: Math.round(home.x + 400),
                y: Math.round(home.y + 300),
                size: 40,
              });
              queueMicrotask(() => onSelect(id));
            });
          }}
        >
          <Icon icon={Plus} size="sm" /> Add an object
        </button>
      </div>
      {o && (
        <div className="sp-card" data-testid="object-card">
          <BackToMap />
          <TextField
            label="Name"
            value={o.name}
            onCommit={(v) => change("Object name", (s) => patchObject(s, o.id, { name: v }))}
          />
          <label className="sp-sel">
            <span>Kind</span>
            <select
              value={o.kind}
              onChange={(e) =>
                change("Object kind", (s) =>
                  patchObject(s, o.id, { kind: e.target.value as typeof o.kind }),
                )
              }
            >
              {OBJECT_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.title}
                </option>
              ))}
            </select>
          </label>
          <p className="ws-hint">{OBJECT_KINDS.find((k) => k.id === o.kind)?.about}</p>
          <div className="sp-pair">
            <NumberField
              label="East of the centre"
              value={o.x}
              min={-1e6}
              max={1e6}
              unit="light-years"
              digits={6}
              onCommit={(v) =>
                change("Object place", (s) => patchObject(s, o.id, { x: Math.round(v) }))
              }
            />
            <NumberField
              label="North of the centre"
              value={o.y}
              min={-1e6}
              max={1e6}
              unit="light-years"
              digits={6}
              onCommit={(v) =>
                change("Object place", (s) => patchObject(s, o.id, { y: Math.round(v) }))
              }
            />
          </div>
          <NumberField
            label="Size across"
            value={o.size}
            min={0.01}
            max={100000}
            unit="light-years"
            onCommit={(v) => change("Object size", (s) => patchObject(s, o.id, { size: v }))}
          />
          {(o.kind === "fantasy" || space.universe.forces.length > 0) && (
            <label className="sp-sel">
              <span>A source of</span>
              <select
                value={o.force}
                onChange={(e) =>
                  change("Object source", (s) => patchObject(s, o.id, { force: e.target.value }))
                }
              >
                <option value="">Nothing</option>
                {space.universe.forces.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name || f.id}
                  </option>
                ))}
              </select>
            </label>
          )}
          <TextField
            label="Note"
            value={o.note}
            multiline
            maxLength={400}
            onCommit={(v) => change("Object note", (s) => patchObject(s, o.id, { note: v }))}
          />
          <div className="sp-buttons">
            <button
              type="button"
              className="ww-ghost"
              aria-pressed={o.locked}
              onClick={() =>
                change(o.locked ? "Unlock an object" : "Lock an object", (s) =>
                  patchObject(s, o.id, { locked: !o.locked }),
                )
              }
            >
              <Icon icon={o.locked ? Lock : LockOpen} size="sm" /> {o.locked ? "Locked" : "Lock"}
            </button>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => change("Remove an object", (s) => removeObject(s, o.id))}
            >
              <Icon icon={Trash2} size="sm" /> Remove
            </button>
          </div>
          <EntryBox
            name={o.name}
            kind={OBJECT_KINDS.find((k) => k.id === o.kind)?.title.toLowerCase() ?? "object"}
            facts={[...(facts?.sentences ?? [])]}
            note={o.note}
            worldName={inputs.name}
            path={o.entry}
            onLink={(p) =>
              change("Link an entry", (s) => setEntry(s, { kind: "object", id: o.id }, p))
            }
          />
        </div>
      )}
      <ComingLater id="objects">
        the real effect of a close object on the systems near it (a bright nebula in their sky is
        shown in words only; a close supernova's danger to the air is said in the Events stage), a
        nebula's shape and colour by hand, and nebulae and clouds as polygons.
      </ComingLater>
    </div>
  );
}

// ---- 8. Cosmic events -----------------------------------------------------------------------------------------------------------

export function EventsPanel({
  inputs,
  space,
  rows,
  change,
  stars,
  selected,
  onSelect,
}: PanelProps & { selected: string; onSelect: (id: string) => void }) {
  const e = space.events.find((x) => x.id === selected) ?? null;
  const facts = e ? eventFacts(e, stars) : null;
  const ordered = [...space.events].sort((a, b) => b.yearsAgo - a.yearsAgo);
  return (
    <div className="ws-panel" data-panel="events">
      <h3>Cosmic time and events</h3>
      <StageActions
        stage="events"
        rows={rows}
        change={change}
        what="a few events: a supernova, a cloud, a burst of radiation"
        emptied={space.events.length === 0}
      />
      <p className="ws-hint">
        The universe is {universeAgeGyr(space).toFixed(1)} billion years old. Events are on one line
        of time, far past to far future.
      </p>
      {space.events.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-events">
          No cosmic events. Make a few from the seed or add one: a supernova, a collision of
          galaxies, a portal that opens.
        </p>
      ) : (
        <>
          <ul className="sp-list" aria-label="Cosmic events">
            {ordered.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  className={x.id === selected ? "is-selected" : ""}
                  aria-current={x.id === selected ? "true" : undefined}
                  onClick={() => onSelect(x.id)}
                >
                  <span>{x.name || "Unnamed"}</span>
                  <span className="sp-sub">
                    {x.yearsAgo >= 0
                      ? `${durationWords(x.yearsAgo)} ago`
                      : `in ${durationWords(-x.yearsAgo)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <MoreRows count={space.events.length} />
        </>
      )}
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          onClick={() =>
            change("Add an event", (s) => {
              const id = addEvent(s, {
                name: "A new event",
                kind: "supernova",
                ly: 120,
                yearsAgo: 100000,
              });
              queueMicrotask(() => onSelect(id));
            })
          }
        >
          <Icon icon={Plus} size="sm" /> Add an event
        </button>
      </div>
      {e && facts && (
        <div className="sp-card" data-testid="event-card">
          <BackToMap />
          <TextField
            label="Name"
            value={e.name}
            onCommit={(v) => change("Event name", (s) => patchEvent(s, e.id, { name: v }))}
          />
          <label className="sp-sel">
            <span>Kind</span>
            <select
              value={e.kind}
              onChange={(ev) =>
                change("Event kind", (s) =>
                  patchEvent(s, e.id, { kind: ev.target.value as typeof e.kind }),
                )
              }
            >
              {EVENT_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.title}
                </option>
              ))}
            </select>
          </label>
          <p className="ws-hint">{EVENT_KINDS.find((k) => k.id === e.kind)?.about}</p>
          <label className="sp-sel">
            <span>Where</span>
            <select
              value={e.starId}
              onChange={(ev) =>
                change("Event place", (s) => patchEvent(s, e.id, { starId: ev.target.value }))
              }
            >
              <option value="">A distance from home</option>
              {stars
                .filter((s) => !s.home)
                .slice(0, 80)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({lyWords(s.distLy)})
                  </option>
                ))}
            </select>
          </label>
          {!e.starId && (
            <NumberField
              label="Distance from home"
              value={e.ly}
              min={0}
              max={1e7}
              unit="light-years"
              onCommit={(v) => change("Event distance", (s) => patchEvent(s, e.id, { ly: v }))}
            />
          )}
          <WhenRow
            key={e.id}
            yearsAgo={e.yearsAgo}
            onCommit={(v) => change("Event time", (s) => patchEvent(s, e.id, { yearsAgo: v }))}
          />
          <p className="ws-hint" data-testid="event-seen">
            {facts.sentences[1]}
            {facts.seenYearsAgo > 1e4
              ? ` That is long before ${inputs.name}'s people: they never saw it.`
              : ""}
          </p>
          <TextField
            label="Note"
            value={e.note}
            multiline
            maxLength={400}
            onCommit={(v) => change("Event note", (s) => patchEvent(s, e.id, { note: v }))}
          />
          <ul className="sp-sentences" aria-label="What it means for home">
            {facts.sentences
              .filter((_, i) => i !== 1)
              .map((t) => (
                <li key={t}>{t}</li>
              ))}
          </ul>
          <div className="sp-buttons">
            <button
              type="button"
              className="ww-ghost"
              aria-pressed={e.locked}
              onClick={() =>
                change(e.locked ? "Unlock an event" : "Lock an event", (s) =>
                  patchEvent(s, e.id, { locked: !e.locked }),
                )
              }
            >
              <Icon icon={e.locked ? Lock : LockOpen} size="sm" /> {e.locked ? "Locked" : "Lock"}
            </button>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => change("Remove an event", (s) => removeEvent(s, e.id))}
            >
              <Icon icon={Trash2} size="sm" /> Remove
            </button>
          </div>
          <EntryBox
            name={e.name}
            kind="cosmic event"
            facts={facts.sentences}
            note={e.note}
            worldName={inputs.name}
            path={e.entry}
            onLink={(p) =>
              change("Link an entry", (s) => setEntry(s, { kind: "event", id: e.id }, p))
            }
          />
        </div>
      )}
      <ComingLater id="events">
        stars that are born, age and die by themselves on a slider through millions of years, the
        state of the galaxy at a chosen time, a new star appearing in the sky view of a near world,
        and an event passing down to the world's own timeline, marking religions and the air as "Out
        of date".
      </ComingLater>
    </div>
  );
}

const WHEN_UNITS = [
  { id: "y", text: "years", f: 1 },
  { id: "ky", text: "thousand years", f: 1e3 },
  { id: "my", text: "million years", f: 1e6 },
  { id: "by", text: "billion years", f: 1e9 },
] as const;

/** When something happens: a number, its unit and "ago | from now", in one row. */
function WhenRow({
  yearsAgo,
  onCommit,
}: {
  yearsAgo: number;
  onCommit: (yearsAgo: number) => void;
}) {
  const abs = Math.abs(yearsAgo);
  const best = [...WHEN_UNITS].reverse().find((u) => abs >= u.f) ?? WHEN_UNITS[0];
  const [unit, setUnit] = useState<(typeof WHEN_UNITS)[number]["id"]>(best.id);
  const u = WHEN_UNITS.find((x) => x.id === unit) ?? WHEN_UNITS[0];
  const future = yearsAgo < 0;
  const sign = future ? -1 : 1;
  return (
    <div className="sp-when" role="group" aria-label="When">
      <NumberField
        label="When"
        value={Number((abs / u.f).toPrecision(6))}
        min={0}
        max={1e10 / u.f}
        digits={6}
        onCommit={(v) => onCommit(sign * Math.round(v * u.f))}
      />
      <select
        aria-label="Unit of time"
        value={unit}
        onChange={(ev) => setUnit(ev.target.value as typeof unit)}
      >
        {WHEN_UNITS.map((x) => (
          <option key={x.id} value={x.id}>
            {x.text}
          </option>
        ))}
      </select>
      <Seg
        label="Before or after now"
        items={[
          { id: "ago", text: "ago", on: !future, onClick: () => onCommit(abs || 1) },
          { id: "from", text: "from now", on: future, onClick: () => onCommit(-(abs || 1)) },
        ]}
      />
    </div>
  );
}
