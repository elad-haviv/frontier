/** The panels of stages 3, 5, 6 and 7 of the space level: the stars, the sky and its constellations, routes and travel, and the planes. */
import { Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  CROWDS,
  PLANE_KINDS,
  PLANE_PHYSICS,
  PORTAL_KINDS,
  PORTAL_LEVELS,
  PORTAL_TRIGGERS,
  PRIME_PLANE,
  TRAVEL_MODES,
  type Constellation,
  type NeighbourStar,
  type Plane,
  type Portal,
  type SkyField,
  HOME_CULTURE,
  type PeoplesView,
  type SpaceInputs,
  addConstellation,
  addCulture,
  choiceFor,
  countWords,
  ensurePeopleCulture,
  makeContextOf,
  makePeopleSet,
  skyChoices,
  addLane,
  addPlane,
  defaultPortalEnds,
  addPortal,
  defineSystem,
  forgetSystem,
  starOutsideMap,
  starStepLabel,
  lyWords,
  patchConstellation,
  patchLane,
  patchNeighbour,
  patchPlane,
  patchPortal,
  patchStarsSettings,
  planeWarnings,
  portalOpenWords,
  portalOpenings,
  portalsOf,
  removeConstellation,
  removeLane,
  removeNeighbour,
  removePlane,
  removePortal,
  setEntry,
  setRoutes,
  starSentence,
  timeFlowWords,
  toggleLine,
  travelBetween,
  countOf,
  travelWarnings,
  unreachablePlanes,
} from "../../../wizard/space/index.ts";
import { deriveClock } from "../../../wizard/system/index.ts";
import { PLANET_TYPE_NAMES } from "../../../wizard/system/index.ts";
import { Check, Choice, Slider } from "../Fields.tsx";
import { Fact, NumberField } from "../system/Parts.tsx";
import { type StarFilter } from "./NeighbourMap.tsx";
import { matchesFilter } from "./NeighbourMap.tsx";
import { type PanelProps, StageActions } from "./Panels.tsx";
import { BackToMap, ComingLater, MoreRows, EntryBox, TextField } from "./Parts.tsx";

/** The star types, in plain words: each chip stands for one or two spectral classes. */
const STAR_GROUPS = [
  { id: "blue", text: "Blue giants", classes: ["O", "B"], colour: "#9bb0ff" },
  { id: "white", text: "White", classes: ["A", "F"], colour: "#f2f4ff" },
  { id: "yellow", text: "Yellow (like the Sun)", classes: ["G"], colour: "#fff1c9" },
  { id: "orange", text: "Orange dwarfs", classes: ["K"], colour: "#ffc98a" },
  { id: "red", text: "Red dwarfs", classes: ["M"], colour: "#ff9a7a" },
] as const;
const f1 = (v: number): string =>
  v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 2 : 1 });

// ---- 3. Stars and the neighbourhood ---------------------------------------------------------------------------------------------

export function StarsPanel({
  inputs,
  space,
  rows,
  change,
  stars,
  selected,
  onSelect,
  filter,
  onFilter,
  placing,
  onPlacing,
  onSystem,
  onOpenSystem,
}: PanelProps & {
  onSystem: () => void;
  /** Open another star's system on the System screen. */
  onOpenSystem: (starId: string) => void;
  selected: string;
  onSelect: (id: string) => void;
  filter: StarFilter;
  onFilter: (f: StarFilter) => void;
  placing: boolean;
  onPlacing: (v: boolean) => void;
}) {
  const star = stars.find((s) => s.id === selected) ?? null;
  const shown = stars.filter((s) => matchesFilter(s, filter));
  const defined = stars.filter((s) => s.defined && !s.home).length;
  const sys = star ? space.systems[star.id] : undefined;
  return (
    <div className="ws-panel" data-panel="stars">
      <h3>Stars and the neighbourhood</h3>
      <StageActions
        stage="stars"
        rows={rows}
        change={change}
        what="the stars around home, with their types and ages"
      />
      <Slider
        label="Reach of the neighbourhood"
        value={space.stars.radiusLy}
        min={5}
        max={60}
        step={1}
        format={(v) => `${v} light-years`}
        onChange={(v) =>
          change(
            "Neighbourhood reach",
            (s) => patchStarsSettings(s, { radiusLy: Math.round(v) }),
            "space.reach",
          )
        }
        hint="A bubble of stars round home. Stars keep their place when it grows."
      />
      <Choice
        label="How crowded"
        value={space.stars.crowd}
        options={CROWDS.map((c) => ({ id: c.id, title: c.title }))}
        onChange={(v) =>
          change("Neighbourhood crowding", (s) => patchStarsSettings(s, { crowd: v }))
        }
      />
      <p className="ws-hint" data-testid="star-count">
        {countOf(stars.length, "star")} within {space.stars.radiusLy} light-years (home included);{" "}
        {defined} with a system of their own. Red dwarfs are the commonest, as in real life.
      </p>
      <fieldset className="sp-filters" aria-label="Filter the stars">
        <legend>Show only</legend>
        <div className="sp-chips">
          {STAR_GROUPS.map((g) => {
            const on = g.classes.every((c) => filter.classes.includes(c));
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                className="sp-chip"
                onClick={() =>
                  onFilter({
                    ...filter,
                    classes: on
                      ? filter.classes.filter((x) => !(g.classes as readonly string[]).includes(x))
                      : [...new Set([...filter.classes, ...g.classes])],
                  })
                }
              >
                <i style={{ background: g.colour }} aria-hidden="true" /> {g.text}
              </button>
            );
          })}
        </div>
        <label className="sp-sel">
          <span>Age</span>
          <select
            value={filter.age}
            onChange={(e) => onFilter({ ...filter, age: e.target.value as StarFilter["age"] })}
          >
            <option value="any">Any age</option>
            <option value="young">Under 1 billion years</option>
            <option value="mid">1 to 5 billion years</option>
            <option value="old">Over 5 billion years</option>
          </select>
        </label>
        <Check
          label="Could hold life"
          checked={filter.life}
          onChange={(v) => onFilter({ ...filter, life: v })}
          note="A calm star with time enough, not near its end"
        />
      </fieldset>
      <button
        type="button"
        className={`ww-ghost${placing ? " is-on" : ""}`}
        aria-pressed={placing}
        onClick={() => onPlacing(!placing)}
        title="Then press in the map where the star goes"
      >
        {placing ? "Press in the map…" : "Place a star"}
      </button>
      {shown.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-stars">
          No star matches. Take a filter off.
        </p>
      ) : (
        <>
          <h4 className="sp-list-h">Nearest first</h4>
          <ul className="sp-list sp-stars" aria-label="Stars" data-testid="star-list">
            {shown.slice(0, 120).map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  data-star-id={s.id}
                  className={s.id === selected ? "is-selected" : ""}
                  aria-current={s.id === selected ? "true" : undefined}
                  onClick={() => onSelect(s.id)}
                >
                  <i style={{ background: s.colour }} aria-hidden="true" />
                  <span>{s.home ? `${inputs.name}'s star (home)` : s.name}</span>
                  <span className="sp-sub">
                    {s.typeName}, {s.home ? "home" : lyWords(s.distLy)}
                    {s.defined && !s.home ? ", has a system" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <MoreRows count={Math.min(shown.length, 120)} />
        </>
      )}
      {star && (
        <div className="sp-card" data-testid="star-card">
          <BackToMap />
          <h4>{star.home ? "The home star" : star.name}</h4>
          {!star.home && (
            <TextField
              label="Name"
              value={star.name}
              onCommit={(v) => change("Star name", (s) => patchNeighbour(s, star.id, { name: v }))}
            />
          )}
          <dl className="ws-facts" aria-label="The star">
            <Fact k="Type">
              {star.typeName} ({star.spectral})
            </Fact>
            <Fact k="Distance">{star.home ? "Home" : lyWords(star.distLy)}</Fact>
            <Fact k="Surface">
              {Math.round(star.tempK - 273.15).toLocaleString("en-US")} °C (the Sun: 5,500 °C)
            </Fact>
            <Fact k="Brightness">{f1(star.luminosity)} × the Sun</Fact>
            <Fact k="Mass">{f1(star.massSolar)} × the Sun</Fact>
            <Fact k="Age">{f1(star.ageGyr)} billion years</Fact>
          </dl>
          <p className="ws-hint">{starSentence(star)}</p>
          {!star.home && (
            <>
              <Slider
                label="Mass"
                value={star.massSolar}
                min={0.08}
                max={150}
                scale="log"
                format={(v) => `${v} × Sun`}
                onChange={(v) =>
                  change(
                    "Star mass",
                    (s) => patchNeighbour(s, star.id, { massSolar: v }),
                    `space.star.${star.id}`,
                  )
                }
              />
              <div className="sp-pair">
                <NumberField
                  label="East of home"
                  value={star.x}
                  min={-200}
                  max={200}
                  unit="light-years"
                  onCommit={(v) =>
                    change("Star place", (s) => patchNeighbour(s, star.id, { x: v }))
                  }
                />
                <NumberField
                  label="North of home"
                  value={star.y}
                  min={-200}
                  max={200}
                  unit="light-years"
                  onCommit={(v) =>
                    change("Star place", (s) => patchNeighbour(s, star.id, { y: v }))
                  }
                />
              </div>
              <TextField
                label="Note"
                value={star.note}
                multiline
                maxLength={400}
                onCommit={(v) =>
                  change("Star note", (s) => patchNeighbour(s, star.id, { note: v }))
                }
              />
            </>
          )}
          <div className="sp-system" data-testid="star-system">
            {star.home ? (
              <>
                <p className="ws-hint">This is the solar system you are building.</p>
                <button
                  type="button"
                  className="ww-ghost"
                  data-testid="open-home-system"
                  onClick={onSystem}
                >
                  Open the solar system &rsaquo;
                </button>
              </>
            ) : sys ? (
              <>
                <h5>Its system</h5>
                <button
                  type="button"
                  className="ww-ghost"
                  data-testid="open-star-system"
                  onClick={() => onOpenSystem(star.id)}
                >
                  Open its system &rsaquo;
                </button>
                <ul className="sp-sentences" aria-label="Planets of this star">
                  {sys.planets.map((p) => (
                    <li key={p.id}>
                      {PLANET_TYPE_NAMES[p.type]}, {Number(p.semiMajorAU.toPrecision(2))} times
                      Earth's distance from the Sun
                    </li>
                  ))}
                  <li>
                    {countOf(sys.moons.length, "moon")}, {countOf(sys.belts.length, "belt")},{" "}
                    {countOf(sys.comets.length, "comet")}
                  </li>
                </ul>
                <p className="ws-hint">
                  Made from this star's mass and age and the iron at home's place. Its star's mass
                  and age are kept in the system. Open it to change the star and its planets.
                </p>
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() =>
                    change(starStepLabel(star.name, "Forget its system"), (s) =>
                      forgetSystem(s, star.id),
                    )
                  }
                >
                  Forget this system
                </button>
                {starOutsideMap(sys) && (
                  <p className="ws-hint" data-testid="forget-rounds">
                    This star's mass or age is more than the map can hold (0.08 to 150 times the
                    Sun; up to 1,000 billion years). Forgetting the system rounds it to the nearest.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="ws-hint">
                  No system yet: it exists only when you make it. Its star's mass and age are used.
                </p>
                <button
                  type="button"
                  className="ww-ghost"
                  data-testid="make-and-open-system"
                  onClick={() => {
                    change(starStepLabel(star.name, "Make its system"), (s, d) =>
                      defineSystem(s, star, d.seed, d.mythMode),
                    );
                    onOpenSystem(star.id);
                  }}
                >
                  Make its system and open it &rsaquo;
                </button>
              </>
            )}
          </div>
          {!star.home && (
            <div className="sp-buttons">
              <button
                type="button"
                className="ww-ghost"
                onClick={() =>
                  change("Remove a star", (s) => {
                    removeNeighbour(s, star.id);
                    queueMicrotask(() => onSelect(""));
                  })
                }
              >
                <Icon icon={Trash2} size="sm" /> Remove star
              </button>
            </div>
          )}
          {!star.home && (
            <EntryBox
              name={star.name}
              kind="star"
              facts={[starSentence(star), `${lyWords(star.distLy)} from home.`]}
              note={star.note}
              worldName={inputs.name}
              path={star.entry}
              onLink={(p) =>
                change("Link an entry", (s) => setEntry(s, { kind: "star", id: star.id }, p))
              }
            />
          )}
        </div>
      )}
      <ComingLater id="stars">
        brown dwarfs, white dwarfs and double stars in the neighbourhood, stars drawn from a density
        map of the whole galaxy rather than a bubble round home, the stars of a million-star view,
        and changing the moons and belts of another star's system (shown there, not yet changed).
      </ComingLater>
    </div>
  );
}

// ---- 5. The sky and constellations ------------------------------------------------------------------------------------------------

export function SkyPanel({
  inputs,
  space,
  rows,
  change,
  field,
  cultureId,
  peoples,
  onCulture,
  selected,
  onSelect,
  from,
  onFrom,
  to,
  onTo,
  onOpenSky,
}: PanelProps & {
  field: SkyField;
  /** The set shown: a set's id, or `people:<id>` for a people of the History that has none yet. */
  cultureId: string;
  peoples: PeoplesView;
  onCulture: (id: string) => void;
  selected: string;
  onSelect: (id: string) => void;
  from: string;
  onFrom: (id: string) => void;
  to: string;
  onTo: (id: string) => void;
  onOpenSky: () => void;
}) {
  const choices = useMemo(
    () => skyChoices(space.sky.cultures, space.sky.constellations, peoples),
    [space.sky.cultures, space.sky.constellations, peoples],
  );
  const current = choiceFor(choices, cultureId) ?? choices.shared;
  const isShared = current.cultureId === HOME_CULTURE.id;
  const list = current.cultureId
    ? space.sky.constellations.filter((c) => c.cultureId === current.cultureId)
    : [];
  const isKept = choices.kept.some((k) => k.value === current.value);
  /** The set of the person shown, made on the spot for a people of the History that has none yet. */
  const setOf = (s: SpaceInputs): string =>
    current.people ? ensurePeopleCulture(s, current.people, peoples.peoples) : current.cultureId!;
  const c = list.find((x) => x.id === selected) ?? null;
  const bright = useMemo(
    () => [...field.stars].sort((a, b) => a.mag - b.mag).slice(0, 60),
    [field],
  );
  const label = (id: string) => {
    const s = field.stars.find((x) => x.id === id);
    return s ? `${s.name || `Star ${id}`} (brightness ${s.mag.toFixed(1)})` : id;
  };
  const hasLine = c
    ? c.lines.some(([a, b]) => (a === from && b === to) || (a === to && b === from))
    : false;
  return (
    <div className="ws-panel" data-panel="sky">
      <h3>The sky and constellations</h3>
      <StageActions
        stage="sky"
        rows={rows}
        change={change}
        what="a sky from home's place in the galaxy, and a first set of constellations"
        emptied={space.sky.constellations.length === 0}
      />
      <p className="ws-hint" data-testid="sky-sentence">
        {field.stars.length} stars can be seen from home. Where home lies in the galaxy sets how
        crowded the sky is and how bright its band. The same stars can be joined into different
        figures by different peoples.
      </p>
      <button type="button" className="ww-ghost" onClick={onOpenSky} data-testid="open-sky">
        See this sky from the world
      </button>
      <label className="sp-sel">
        <span>Whose constellations</span>
        <select
          value={current.value}
          onChange={(e) => onCulture(e.target.value)}
          data-testid="whose-constellations"
        >
          <option value={choices.shared.value}>
            {choices.shared.name} {countWords(choices.shared.count)}
          </option>
          {choices.history.length > 0 && (
            <optgroup label="From this world's history">
              {choices.history.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.name} {countWords(k.count)}
                </option>
              ))}
            </optgroup>
          )}
          {choices.added.length > 0 && (
            <optgroup label="Added by you">
              {choices.added.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.name} {countWords(k.count)}
                </option>
              ))}
            </optgroup>
          )}
          {choices.kept.length > 0 && (
            <optgroup label="Kept from an earlier history">
              {choices.kept.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.name} ({k.count}), kept
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {isKept && (
        <p className="ws-hint sp-kept" data-testid="kept-note">
          {current.name} is no longer among the peoples of this world&rsquo;s history. Its
          constellations are kept here, and nothing is deleted.
        </p>
      )}
      {isShared && (
        <p className="ws-hint" data-testid="shared-line">
          &ldquo;{HOME_CULTURE.name}&rdquo; is the set every people of this world knows. Make again,
          above, remakes only that set. Each people&rsquo;s own set has its own button.
        </p>
      )}
      {peoples.status === "absent" && (
        <p className="ws-hint" data-testid="peoples-note">
          Build the world to list its peoples.
        </p>
      )}
      {peoples.status === "building" && (
        <p className="ws-hint" data-testid="peoples-note">
          The world is still being built. Its peoples are listed when it is done.
        </p>
      )}
      {choices.sketch && (
        <p className="ws-hint" data-testid="peoples-note">
          These peoples come from a quick sketch of the history, not the full-size one. Run the
          History again to list the real ones.
        </p>
      )}
      {peoples.status === "known" && !choices.sketch && choices.history.length === 0 && (
        <p className="ws-hint" data-testid="peoples-note">
          This world&rsquo;s history has no peoples yet.
        </p>
      )}
      {list.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-constellations">
          {isShared
            ? "No constellations are shared by all peoples yet. Make them from the seed with the button above, or add one and join stars with lines."
            : `${current.name} has no constellations yet. Make a first set from the seed, or add one and join stars with lines.`}
        </p>
      ) : (
        <>
          <ul className="sp-list" aria-label="Constellations">
            {list.map((k) => (
              <li key={k.id}>
                <button
                  type="button"
                  className={k.id === selected ? "is-selected" : ""}
                  aria-current={k.id === selected ? "true" : undefined}
                  onClick={() => onSelect(k.id)}
                >
                  <span>{k.name || "Unnamed"}</span>
                  <span className="sp-sub">{countOf(k.stars.length, "star")}</span>
                </button>
              </li>
            ))}
          </ul>
          <MoreRows count={list.length} />
        </>
      )}
      {!isShared && !isKept && (
        <div className="sp-buttons">
          <button
            type="button"
            className="ww-ghost"
            data-testid={list.length === 0 ? "make-first-set" : "make-set-again"}
            disabled={choices.sketch && list.length === 0}
            title={
              choices.sketch && list.length === 0
                ? "Wait for the full-size history: this people is only in its sketch"
                : undefined
            }
            onClick={() =>
              change(
                list.length === 0
                  ? `Make a first set for ${current.name}`
                  : `Make again for ${current.name}`,
                (s, d) => {
                  const id = setOf(s);
                  makePeopleSet(s, makeContextOf({ ...d, space: s }), id, list.length > 0);
                  queueMicrotask(() => {
                    onCulture(id);
                    onSelect("");
                  });
                },
              )
            }
          >
            {list.length === 0
              ? `Make a first set for ${current.name}`
              : `Make again for ${current.name}`}
          </button>
        </div>
      )}
      <button
        type="button"
        className="ww-ghost"
        onClick={() =>
          change("Add a constellation", (s) => {
            const set = setOf(s);
            const id = addConstellation(s, set, { name: "A new figure" });
            queueMicrotask(() => {
              onCulture(set);
              onSelect(id);
            });
          })
        }
      >
        <Icon icon={Plus} size="sm" /> Add a constellation
      </button>
      {c && (
        <ConstellationCard
          c={c}
          inputsName={inputs.name}
          change={change}
          bright={bright}
          label={label}
          from={from}
          to={to}
          onFrom={onFrom}
          onTo={onTo}
          hasLine={hasLine}
        />
      )}
      <AddCulture
        onAdd={(name) =>
          change("Add a people", (s) => {
            const id = addCulture(s, name);
            queueMicrotask(() => onCulture(id));
          })
        }
      />
      <ComingLater id="sky">
        a suggestion from the AI that reads each people's myths, the sky seen from other worlds of
        the neighbourhood (each world's sky differs), a map of the sky for each world, and the
        constellations used as dates and omens by the calendar of each culture.
      </ComingLater>
    </div>
  );
}

function AddCulture({ onAdd }: { onAdd: (name: string) => void }) {
  return (
    <details className="ww-advanced">
      <summary>+ Add a people</summary>
      <div className="ww-advanced-body">
        <TextField
          label="Name of the people"
          value=""
          placeholder="The sea-folk"
          onCommit={(v) => v && onAdd(v)}
        />
      </div>
    </details>
  );
}

function ConstellationCard({
  c,
  inputsName,
  change,
  bright,
  label,
  from,
  to,
  onFrom,
  onTo,
  hasLine,
}: {
  c: Constellation;
  inputsName: string;
  change: PanelProps["change"];
  bright: { id: string; name: string; mag: number }[];
  label: (id: string) => string;
  from: string;
  to: string;
  onFrom: (id: string) => void;
  onTo: (id: string) => void;
  hasLine: boolean;
}) {
  return (
    <div className="sp-card" data-testid="constellation-card">
      <BackToMap />
      <TextField
        label="Name"
        value={c.name}
        onCommit={(v) =>
          change("Constellation name", (s) => patchConstellation(s, c.id, { name: v }))
        }
      />
      <TextField
        label="The myth behind it"
        value={c.myth}
        multiline
        maxLength={1000}
        onCommit={(v) =>
          change("Constellation myth", (s) => patchConstellation(s, c.id, { myth: v }))
        }
      />
      <fieldset className="sp-join">
        <legend>Join two stars</legend>
        <p className="ws-hint">
          Press a bright star in the chart, then another, to draw or take away a line. Or choose
          them here.
        </p>
        <label className="sp-sel">
          <span>From</span>
          <select value={from} onChange={(e) => onFrom(e.target.value)}>
            <option value="">Choose a star</option>
            {bright.map((s) => (
              <option key={s.id} value={s.id}>
                {label(s.id)}
              </option>
            ))}
          </select>
        </label>
        <label className="sp-sel">
          <span>To</span>
          <select value={to} onChange={(e) => onTo(e.target.value)}>
            <option value="">Choose a star</option>
            {bright.map((s) => (
              <option key={s.id} value={s.id}>
                {label(s.id)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="ww-ghost"
          disabled={!from || !to || from === to}
          data-testid="join-stars"
          onClick={() =>
            change(hasLine ? "Take a line away" : "Join two stars", (s) =>
              toggleLine(s, c.id, from, to),
            )
          }
        >
          {hasLine ? "Take the line away" : "Join them"}
        </button>
      </fieldset>
      <p className="ws-hint">
        {countOf(c.stars.length, "star")}, {countOf(c.lines.length, "line")}.
      </p>
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={c.locked}
          onClick={() =>
            change(c.locked ? "Unlock a constellation" : "Lock a constellation", (s) =>
              patchConstellation(s, c.id, { locked: !c.locked }),
            )
          }
        >
          <Icon icon={c.locked ? Lock : LockOpen} size="sm" /> {c.locked ? "Locked" : "Lock"}
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => change("Remove a constellation", (s) => removeConstellation(s, c.id))}
        >
          <Icon icon={Trash2} size="sm" /> Remove
        </button>
      </div>
      <EntryBox
        name={c.name}
        kind="constellation"
        facts={[`${countOf(c.stars.length, "star")} joined by ${countOf(c.lines.length, "line")}.`]}
        note={c.myth}
        worldName={inputsName}
        path={c.entry}
        onLink={(p) =>
          change("Link an entry", (s) => setEntry(s, { kind: "constellation", id: c.id }, p))
        }
      />
    </div>
  );
}

// ---- 6. Routes and travel ----------------------------------------------------------------------------------------------------------------

export function RoutesPanel({
  space,
  rows,
  change,
  stars,
  from,
  to,
  onFrom,
  onTo,
}: PanelProps & {
  from: string;
  to: string;
  onFrom: (id: string) => void;
  onTo: (id: string) => void;
}) {
  const r = space.routes;
  const a = stars.find((s) => s.id === from);
  const b = stars.find((s) => s.id === to);
  const names = new Map(stars.map((s) => [s.id, s.home ? "Home" : s.name]));
  const trip = a && b ? travelBetween(space, a, b, (id) => names.get(id) ?? id) : null;
  const warns = trip ? travelWarnings(space, trip) : [];
  const places = stars.filter((s) => s.home || s.defined || s.added || s.edited);
  const hasLane =
    a && b
      ? space.routes.lanes.some(
          (l) => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id),
        )
      : false;
  const option = (s: NeighbourStar) => (
    <option key={s.id} value={s.id}>
      {s.home ? "Home" : s.name} ({s.home ? "here" : lyWords(s.distLy)})
    </option>
  );
  return (
    <div className="ws-panel" data-panel="routes">
      <h3>Routes and travel</h3>
      <StageActions
        stage="routes"
        rows={rows}
        change={change}
        what="lanes or gates between the stars that matter: home, the ones with a system, and likely worlds"
      />
      <Choice
        label="How the world travels between stars"
        value={r.mode}
        options={TRAVEL_MODES.map((m) => ({ id: m.id, title: m.title, note: m.about }))}
        onChange={(v) => change("Travel mode", (s) => setRoutes(s, { mode: v }))}
        twoRows
      />
      <p className="ws-hint">{TRAVEL_MODES.find((m) => m.id === r.mode)?.about}</p>
      {r.mode === "sublight" && (
        <Slider
          label="Ship speed"
          value={r.speedC}
          min={0.001}
          max={1}
          scale="log"
          format={(v) => `${Number((v * 100).toPrecision(2))}% of the speed of light`}
          onChange={(v) => change("Ship speed", (s) => setRoutes(s, { speedC: v }), "space.speed")}
          hint="Nothing real goes faster than light; 0.2 is already far beyond any engine we have."
        />
      )}
      {(r.mode === "jump" || r.mode === "gates") && (
        <>
          {r.mode === "jump" && (
            <Slider
              label="Longest jump"
              value={r.jumpLy}
              min={1}
              max={60}
              step={1}
              format={(v) => `${v} light-years`}
              onChange={(v) =>
                change("Jump length", (s) => setRoutes(s, { jumpLy: Math.round(v) }), "space.jump")
              }
            />
          )}
          <NumberField
            label={r.mode === "jump" ? "Days for one jump" : "Days to pass one gate"}
            value={r.jumpDays}
            min={0.01}
            max={3650}
            unit="days"
            onCommit={(v) => change("Jump time", (s) => setRoutes(s, { jumpDays: v }))}
          />
        </>
      )}
      {r.mode === "magic" && (
        <NumberField
          label="Days a ritual takes"
          value={r.ritualDays}
          min={0.01}
          max={3650}
          unit="days"
          onCommit={(v) => change("Ritual time", (s) => setRoutes(s, { ritualDays: v }))}
        />
      )}

      <fieldset className="sp-trip-tool" aria-label="Travel times">
        <legend>Travel times</legend>
        <label className="sp-sel">
          <span>From</span>
          <select value={from} onChange={(e) => onFrom(e.target.value)} data-testid="trip-from">
            <option value="">Choose a star</option>
            <optgroup label="Places">{places.map(option)}</optgroup>
            <optgroup label="Other stars">
              {stars
                .filter((s) => !places.includes(s))
                .slice(0, 80)
                .map(option)}
            </optgroup>
          </select>
        </label>
        <label className="sp-sel">
          <span>To</span>
          <select value={to} onChange={(e) => onTo(e.target.value)} data-testid="trip-to">
            <option value="">Choose a star</option>
            <optgroup label="Places">{places.map(option)}</optgroup>
            <optgroup label="Other stars">
              {stars
                .filter((s) => !places.includes(s))
                .slice(0, 80)
                .map(option)}
            </optgroup>
          </select>
        </label>
        {trip ? (
          <div className="sp-trip" data-testid="trip" aria-live="polite">
            <p>
              <b>{lyWords(trip.distLy)} apart.</b>
            </p>
            <p>{trip.words}</p>
            <p>{trip.delayWords}</p>
            {warns.map((w) => (
              <p key={w} className="sp-warn">
                {w}
              </p>
            ))}
          </div>
        ) : (
          <p className="ws-hint">
            Choose two stars to see how long the trip takes and how long a message takes.
          </p>
        )}
        <div className="sp-buttons">
          <button
            type="button"
            className="ww-ghost"
            disabled={!a || !b || a.id === b.id}
            onClick={() =>
              a &&
              b &&
              change(hasLane ? "Remove a lane" : "Add a lane", (s) => {
                if (hasLane) {
                  const l = s.routes.lanes.find(
                    (x) => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id),
                  );
                  if (l) removeLane(s, l.id);
                } else addLane(s, a.id, b.id, r.mode === "gates" ? "gate" : "lane");
              })
            }
          >
            {hasLane
              ? "Remove the lane between them"
              : r.mode === "gates"
                ? "Build a gate between them"
                : "Draw a lane between them"}
          </button>
        </div>
      </fieldset>
      {space.routes.lanes.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-lanes">
          {r.mode === "jump" || r.mode === "gates"
            ? "No lanes yet. Make them from the seed or draw one between two stars."
            : "This way of travelling needs no lanes: ships and rituals go straight."}
        </p>
      ) : (
        <>
          <ul className="sp-list" aria-label="Lanes">
            {space.routes.lanes.map((l) => (
              <li key={l.id} className="sp-lane-row">
                <span>
                  {names.get(l.a) ?? l.a} to {names.get(l.b) ?? l.b}
                  <span className="sp-sub">
                    {l.kind === "gate" ? "gate" : "lane"},{" "}
                    {lyWords(
                      Math.hypot(
                        ...(["x", "y", "z"] as const).map(
                          (k) =>
                            (stars.find((s) => s.id === l.a)?.[k] ?? 0) -
                            (stars.find((s) => s.id === l.b)?.[k] ?? 0),
                        ),
                      ),
                    )}
                  </span>
                </span>
                <button
                  type="button"
                  className="ww-icon"
                  aria-pressed={l.locked}
                  aria-label={l.locked ? "Unlock this lane" : "Lock this lane"}
                  onClick={() =>
                    change("Lock a lane", (s) => patchLane(s, l.id, { locked: !l.locked }))
                  }
                >
                  <Icon icon={l.locked ? Lock : LockOpen} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Remove this lane"
                  onClick={() => change("Remove a lane", (s) => removeLane(s, l.id))}
                >
                  <Icon icon={Trash2} size="sm" />
                </button>
              </li>
            ))}
          </ul>
          <MoreRows count={space.routes.lanes.length} />
        </>
      )}
      <ComingLater id="routes">
        interstellar civilisations spreading from the home world with borders and centres of rule,
        painting the areas they hold, routes and areas changing along the historical timeline, and
        stations as points on the map.
      </ComingLater>
    </div>
  );
}

// ---- 7. Planes and portals -----------------------------------------------------------------------------------------------------------------

export function PlanesPanel({
  inputs,
  space,
  rows,
  change,
  stars,
  state,
  selectedPlane,
  onSelectPlane,
  selectedPortal,
  onSelectPortal,
  places,
}: PanelProps & {
  state: { frame: unknown };
  selectedPlane: string;
  onSelectPlane: (id: string) => void;
  selectedPortal: string;
  onSelectPortal: (id: string) => void;
  /** Named places of the surface, for the end of a portal on the world. */
  places: { id: string; name: string }[];
}) {
  const plane = space.planes.find((p) => p.id === selectedPlane) ?? null;
  const portal = space.portals.find((q) => q.id === selectedPortal) ?? null;
  const unreachable = unreachablePlanes(space);
  const planeName = (id: string) => space.planes.find((p) => p.id === id)?.name || id;
  void state;
  return (
    <div className="ws-panel" data-panel="planes">
      <h3>Planes and parallel worlds</h3>
      <StageActions
        stage="planes"
        rows={rows}
        change={change}
        what="a few planes and the portals that join them"
      />
      <p className="ws-hint">
        This universe is one plane. Others may be other universes, realms beside it, folds of it or
        small worlds someone made. A portal joins a place in one to a place in another.
      </p>
      {unreachable.map((p) => (
        <div key={p.id} className="sp-warn-row">
          <p className="sp-warn" role="status" data-testid="unreachable">
            No portal leads to {p.name || p.id}, so nobody can reach it.
          </p>
          <button
            type="button"
            className="ww-ghost"
            data-testid="add-portal-to-unreached"
            onClick={() =>
              change("Add a portal", (s) => {
                const id = addPortal(s, PRIME_PLANE, p.id);
                queueMicrotask(() => onSelectPortal(id));
              })
            }
          >
            Add a portal from this universe to {p.name || p.id}
          </button>
        </div>
      ))}
      <ul className="sp-list" aria-label="Planes" data-testid="plane-list">
        {space.planes.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              data-plane-id={p.id}
              className={p.id === selectedPlane ? "is-selected" : ""}
              aria-current={p.id === selectedPlane ? "true" : undefined}
              onClick={() => onSelectPlane(p.id)}
            >
              <span>{p.name || p.id}</span>
              <span className="sp-sub">
                {PLANE_KINDS.find((k) => k.id === p.kind)?.title},{" "}
                {countOf(portalsOf(space, p.id).length, "portal")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <MoreRows count={space.planes.length} />
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          data-testid="add-plane"
          onClick={() =>
            change("Add a plane", (s) => {
              const id = addPlane(s, { name: "A new plane" });
              queueMicrotask(() => onSelectPlane(id));
            })
          }
        >
          <Icon icon={Plus} size="sm" /> Add a plane
        </button>
      </div>
      <h4>Portals</h4>
      {space.portals.length === 0 ? (
        <p className="ws-hint sp-empty" data-testid="empty-portals">
          No portals. A portal joins a place in one plane to a place in another: at a galaxy, a
          star, a planet or a place on the surface.
        </p>
      ) : (
        <>
          <ul className="sp-list sp-list-wrap" aria-label="Portals" data-testid="portal-list">
            {space.portals.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  data-portal-id={q.id}
                  className={q.id === selectedPortal ? "is-selected" : ""}
                  aria-current={q.id === selectedPortal ? "true" : undefined}
                  onClick={() => onSelectPortal(q.id)}
                >
                  <span>{q.name || q.id}</span>
                  <span className="sp-sub">
                    {planeName(q.a.plane)} to {planeName(q.b.plane)},{" "}
                    {PORTAL_KINDS.find((k) => k.id === q.kind)?.title.toLowerCase()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <MoreRows count={space.portals.length} />
        </>
      )}
      <PortalAdder
        space={space}
        change={change}
        onAdded={onSelectPortal}
        selectedPlane={selectedPlane}
      />
      {plane && (
        <PlaneCard
          plane={plane}
          space={space}
          change={change}
          worldName={inputs.name}
          warnings={planeWarnings(space, plane)}
          onSelectPortal={onSelectPortal}
          onAddPortal={(id) => onSelectPortal(id)}
          onGone={() => onSelectPlane(PRIME_PLANE)}
        />
      )}
      {portal && (
        <PortalCard
          portal={portal}
          space={space}
          change={change}
          worldName={inputs.name}
          stars={stars}
          places={places}
          inputs={inputs}
          onGone={() => onSelectPortal("")}
        />
      )}
      <ComingLater id="planes">
        a species from another dimension linked to the plane and portal it came through, portals
        drawn as points on the maps of the galaxy, the system and the surface, an AI proposal for a
        multiverse from the religions and myths that exist, and plane laws that change the surface's
        physics.
      </ComingLater>
    </div>
  );
}

function PortalAdder({
  space,
  change,
  onAdded,
  selectedPlane,
}: {
  space: PanelProps["space"];
  change: PanelProps["change"];
  onAdded: (id: string) => void;
  selectedPlane: string;
}) {
  const ends = defaultPortalEnds(space, selectedPlane);
  const name = (id: string) => space.planes.find((p) => p.id === id)?.name || id;
  return (
    <div className="sp-buttons">
      <button
        type="button"
        className="ww-ghost"
        data-testid="add-portal"
        disabled={!ends}
        title={
          ends
            ? `A portal between ${name(ends[0])} and ${name(ends[1])}`
            : "Add a second plane first"
        }
        onClick={() =>
          ends &&
          change("Add a portal", (s) => {
            const id = addPortal(s, ends[0], ends[1]);
            queueMicrotask(() => onAdded(id));
          })
        }
      >
        <Icon icon={Plus} size="sm" />{" "}
        {ends ? `Add a portal: ${name(ends[0])} to ${name(ends[1])}` : "Add a portal"}
      </button>
    </div>
  );
}

function PlaneCard({
  plane,
  space,
  change,
  worldName,
  warnings,
  onSelectPortal,
  onAddPortal,
  onGone,
}: {
  onAddPortal: (id: string) => void;
  plane: Plane;
  space: PanelProps["space"];
  change: PanelProps["change"];
  worldName: string;
  warnings: string[];
  onSelectPortal: (id: string) => void;
  onGone: () => void;
}) {
  const prime = plane.id === PRIME_PLANE;
  const links = portalsOf(space, plane.id);
  return (
    <div className="sp-card" data-testid="plane-card">
      <BackToMap />
      <h4>{plane.name || plane.id}</h4>
      {defaultPortalEnds(space, plane.id) && (
        <button
          type="button"
          className="ww-ghost"
          data-testid="add-portal-to-plane"
          onClick={() => {
            const ends = defaultPortalEnds(space, plane.id);
            if (!ends) return;
            change("Add a portal", (s) => {
              const id = addPortal(s, ends[0], ends[1]);
              queueMicrotask(() => onAddPortal(id));
            });
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a portal to this plane
        </button>
      )}
      <TextField
        label="Name"
        value={plane.name}
        onCommit={(v) => change("Plane name", (s) => patchPlane(s, plane.id, { name: v }))}
      />
      <label className="sp-sel">
        <span>Kind</span>
        <select
          value={plane.kind}
          disabled={prime}
          onChange={(e) =>
            change("Plane kind", (s) =>
              patchPlane(s, plane.id, { kind: e.target.value as Plane["kind"] }),
            )
          }
        >
          {PLANE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.title}
            </option>
          ))}
        </select>
      </label>
      <p className="ws-hint">{PLANE_KINDS.find((k) => k.id === plane.kind)?.about}</p>
      {!prime && (
        <>
          <Slider
            label="How fast time runs there"
            value={Math.log10(plane.timeFlow)}
            min={-3}
            max={3}
            step={0.05}
            format={(v) =>
              Math.abs(v) < 0.03
                ? "same as home"
                : v < 0
                  ? `${Number((10 ** -v).toPrecision(2))}× slower`
                  : `${Number((10 ** v).toPrecision(2))}× faster`
            }
            onChange={(v) =>
              change(
                "Plane time",
                (s) =>
                  patchPlane(s, plane.id, {
                    timeFlow: Math.abs(v) < 0.03 ? 1 : Number((10 ** v).toPrecision(3)),
                  }),
                `space.flow.${plane.id}`,
              )
            }
            hint={timeFlowWords(plane.timeFlow)}
          />
          <Choice
            label="Laws of nature"
            value={plane.physics}
            options={PLANE_PHYSICS.map((o) => ({ id: o.id, title: o.title }))}
            onChange={(v) => change("Plane laws", (s) => patchPlane(s, plane.id, { physics: v }))}
          />
          {space.universe.forces.map((f) => (
            <Slider
              key={f.id}
              label={`${f.name || "Force"} here`}
              value={plane.forces[f.id] ?? f.strength}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) =>
                change(
                  "Plane force",
                  (s) => patchPlane(s, plane.id, { forces: { ...plane.forces, [f.id]: v } }),
                  `space.pf.${plane.id}.${f.id}`,
                )
              }
            />
          ))}
          {space.universe.forces.length === 0 && (
            <p className="ws-hint">
              Add a force (magic, mana) on the universe stage to set it for each plane.
            </p>
          )}
        </>
      )}
      {prime && (
        <p className="ws-hint">
          This is the universe your world is in. Its laws are set on the universe stage.
        </p>
      )}
      <TextField
        label="Note"
        value={plane.note}
        multiline
        maxLength={400}
        onCommit={(v) => change("Plane note", (s) => patchPlane(s, plane.id, { note: v }))}
      />
      {warnings.map((w) => (
        <p key={w} className="sp-warn">
          {w}
        </p>
      ))}
      <h5>Portals of this plane</h5>
      {links.length === 0 ? (
        <p className="ws-hint sp-empty">None.</p>
      ) : (
        <ul className="sp-sentences" aria-label="Portals of this plane">
          {links.map((q) => (
            <li key={q.id}>
              <button type="button" className="ws-link" onClick={() => onSelectPortal(q.id)}>
                {q.name || q.id}
              </button>
              : {portalOpenWords(q)}
            </li>
          ))}
        </ul>
      )}
      {!prime && (
        <div className="sp-buttons">
          <button
            type="button"
            className="ww-ghost"
            aria-pressed={plane.locked}
            onClick={() =>
              change(plane.locked ? "Unlock a plane" : "Lock a plane", (s) =>
                patchPlane(s, plane.id, { locked: !plane.locked }),
              )
            }
          >
            <Icon icon={plane.locked ? Lock : LockOpen} size="sm" />{" "}
            {plane.locked ? "Locked" : "Lock"}
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="remove-plane"
            onClick={() => {
              change("Remove a plane", (s) => void removePlane(s, plane.id));
              onGone();
            }}
          >
            <Icon icon={Trash2} size="sm" /> Remove plane
          </button>
        </div>
      )}
      <EntryBox
        name={plane.name}
        kind="plane"
        facts={[timeFlowWords(plane.timeFlow), `${countOf(links.length, "portal")}.`]}
        note={plane.note}
        worldName={worldName}
        path={plane.entry}
        onLink={(p) =>
          change("Link an entry", (s) => setEntry(s, { kind: "plane", id: plane.id }, p))
        }
      />
    </div>
  );
}

function EndEditor({
  title,
  end,
  space,
  stars,
  places,
  system,
  onChange,
}: {
  title: string;
  end: Portal["a"];
  space: PanelProps["space"];
  stars: readonly NeighbourStar[];
  places: { id: string; name: string }[];
  system: { planets: { id: string; name: string }[]; hostId: string };
  onChange: (patch: Partial<Portal["a"]>) => void;
}) {
  const prime = end.plane === PRIME_PLANE;
  const levels = prime
    ? PORTAL_LEVELS.filter((l) => l.id !== "place")
    : PORTAL_LEVELS.filter((l) => l.id === "place");
  return (
    <fieldset className="sp-end" data-end={title}>
      <legend>{title}</legend>
      <label className="sp-sel">
        <span>Plane</span>
        <select
          value={end.plane}
          onChange={(e) =>
            onChange({
              plane: e.target.value,
              level: e.target.value === PRIME_PLANE ? "galaxy" : "place",
              ref: "",
            })
          }
        >
          {space.planes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name || p.id}
            </option>
          ))}
        </select>
      </label>
      {prime && (
        <label className="sp-sel">
          <span>Where its mouth is</span>
          <select
            value={end.level}
            onChange={(e) => onChange({ level: e.target.value as Portal["a"]["level"], ref: "" })}
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
          <small className="ws-hint">{levels.find((l) => l.id === end.level)?.about}</small>
        </label>
      )}
      {prime && end.level === "star" && (
        <label className="sp-sel">
          <span>Star</span>
          <select value={end.ref} onChange={(e) => onChange({ ref: e.target.value })}>
            <option value="">Choose a star</option>
            {stars.slice(0, 80).map((s) => (
              <option key={s.id} value={s.id}>
                {s.home ? "Home" : s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {prime && end.level === "system" && (
        <label className="sp-sel">
          <span>Planet</span>
          <select value={end.ref} onChange={(e) => onChange({ ref: e.target.value })}>
            <option value="">Choose a planet</option>
            {system.planets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || p.id}
                {p.id === system.hostId ? " (this world)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {prime && end.level === "site" && (
        <label className="sp-sel">
          <span>Place on the surface</span>
          <select
            value={end.ref}
            onChange={(e) => onChange({ ref: e.target.value })}
            data-testid="end-site"
          >
            <option value="">
              {places.length ? "Choose a place" : "Build the surface to choose a place"}
            </option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <TextField
        label="In words"
        value={end.label}
        placeholder="the ford at Dihald"
        onCommit={(v) => onChange({ label: v })}
      />
    </fieldset>
  );
}

function PortalCard({
  portal,
  space,
  change,
  worldName,
  stars,
  places,
  inputs,
  onGone,
}: {
  portal: Portal;
  space: PanelProps["space"];
  change: PanelProps["change"];
  worldName: string;
  stars: readonly NeighbourStar[];
  places: { id: string; name: string }[];
  inputs: PanelProps["inputs"];
  onGone: () => void;
}) {
  const system = inputs.system ?? { planets: [], hostId: "" };
  const clock = useMemo(
    () =>
      inputs.system && portal.kind === "cyclic" && portal.trigger !== "year"
        ? deriveClock(inputs.system, inputs.system.hostId, inputs.seed, inputs.name)
        : null,
    [inputs.system, inputs.seed, inputs.name, portal.kind, portal.trigger],
  );
  const openings = useMemo(
    () => (inputs.system ? portalOpenings(portal, clock, inputs.system, 4, 1) : []),
    [portal, clock, inputs.system],
  );
  return (
    <div className="sp-card" data-testid="portal-card">
      <BackToMap />
      <h4>{portal.name || portal.id}</h4>
      <TextField
        label="Name"
        value={portal.name}
        onCommit={(v) => change("Portal name", (s) => patchPortal(s, portal.id, { name: v }))}
      />
      <EndEditor
        title="One end"
        end={portal.a}
        space={space}
        stars={stars}
        places={places}
        system={system}
        onChange={(p) =>
          change("Portal end", (s) => patchPortal(s, portal.id, { a: { ...portal.a, ...p } }))
        }
      />
      <EndEditor
        title="The other end"
        end={portal.b}
        space={space}
        stars={stars}
        places={places}
        system={system}
        onChange={(p) =>
          change("Portal end", (s) => patchPortal(s, portal.id, { b: { ...portal.b, ...p } }))
        }
      />
      <Choice
        label="How long it exists"
        value={portal.kind}
        options={PORTAL_KINDS.map((k) => ({ id: k.id, title: k.title }))}
        onChange={(v) => change("Portal kind", (s) => patchPortal(s, portal.id, { kind: v }))}
      />
      {portal.kind === "cyclic" && (
        <>
          <label className="sp-sel">
            <span>It opens</span>
            <select
              value={portal.trigger}
              onChange={(e) =>
                change("Portal trigger", (s) =>
                  patchPortal(s, portal.id, { trigger: e.target.value as Portal["trigger"] }),
                )
              }
            >
              {PORTAL_TRIGGERS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          {portal.trigger === "year" && (
            <NumberField
              label="Every"
              value={portal.everyYears}
              min={0.01}
              max={1e7}
              unit="years"
              onCommit={(v) =>
                change("Portal period", (s) => patchPortal(s, portal.id, { everyYears: v }))
              }
            />
          )}
        </>
      )}
      {portal.kind !== "permanent" && (
        <NumberField
          label="Open for"
          value={portal.openDays}
          min={0.01}
          max={1e6}
          unit="days"
          onCommit={(v) =>
            change("Portal open time", (s) => patchPortal(s, portal.id, { openDays: v }))
          }
        />
      )}
      <div className="sp-pair">
        <YearField
          label={portal.kind === "once" ? "Opens in year" : "From year"}
          value={portal.fromYear}
          onCommit={(v) =>
            change("Portal first year", (s) => patchPortal(s, portal.id, { fromYear: v }))
          }
        />
        <YearField
          label="Gone after year"
          value={portal.untilYear}
          onCommit={(v) =>
            change("Portal last year", (s) => patchPortal(s, portal.id, { untilYear: v }))
          }
        />
      </div>
      <Check
        label="It works both ways"
        checked={portal.twoWay}
        onChange={(v) =>
          change("Portal direction", (s) => patchPortal(s, portal.id, { twoWay: v }))
        }
      />
      <p className="ws-hint" data-testid="portal-words">
        {portalOpenWords(portal)}
      </p>
      {openings.length > 0 && (
        <p className="ws-hint" data-testid="portal-openings">
          Next openings by the world's calendar: {openings.join("; ")}.
        </p>
      )}
      <TextField
        label="Note"
        value={portal.note}
        multiline
        maxLength={400}
        onCommit={(v) => change("Portal note", (s) => patchPortal(s, portal.id, { note: v }))}
      />
      <div className="sp-buttons">
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={portal.locked}
          onClick={() =>
            change(portal.locked ? "Unlock a portal" : "Lock a portal", (s) =>
              patchPortal(s, portal.id, { locked: !portal.locked }),
            )
          }
        >
          <Icon icon={portal.locked ? Lock : LockOpen} size="sm" />{" "}
          {portal.locked ? "Locked" : "Lock"}
        </button>
        <button
          type="button"
          className="ww-ghost"
          data-testid="remove-portal"
          onClick={() => {
            change("Remove a portal", (s) => removePortal(s, portal.id));
            onGone();
          }}
        >
          <Icon icon={Trash2} size="sm" /> Remove portal
        </button>
      </div>
      <EntryBox
        name={portal.name}
        kind="portal"
        facts={[portalOpenWords(portal)]}
        note={portal.note}
        worldName={worldName}
        path={portal.entry}
        onLink={(p) =>
          change("Link an entry", (s) => setEntry(s, { kind: "portal", id: portal.id }, p))
        }
      />
    </div>
  );
}

function YearField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number | null;
  onCommit: (v: number | null) => void;
}) {
  return (
    <div className="sp-year">
      <Check
        label={label}
        checked={value !== null}
        onChange={(v) => onCommit(v ? (value ?? 0) : null)}
      />
      {value !== null && (
        <NumberField
          label="Year"
          value={value}
          min={-1e10}
          max={1e10}
          onCommit={(v) => onCommit(Math.round(v))}
          digits={10}
        />
      )}
    </div>
  );
}
