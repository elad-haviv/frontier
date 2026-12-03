/**
 * The space level of the World Wizard: the universe, the galaxy, the stars round home, special
 * objects, the sky and its constellations, routes, planes and cosmic events. It follows the
 * solar-system screen: the pipeline of stages on one side with their status and lock, a map in the
 * middle (the galaxy, the neighbourhood, the sky chart, the planes diagram or the timeline), the
 * selected stage's controls on the other side. Phone: the map on top, the stages as a row of
 * circles, then the controls. Every change is one undoable step saved with the world.
 */
import { Dices, Lock, LockOpen, Redo2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { Link } from "../../../nav.tsx";
import { rowsOf } from "../../../wizard/features/model.ts";
import {
  OBJECT_KINDS,
  type SpaceStageId,
  SPACE_STAGES,
  PRIME_PLANE,
  addEvent,
  addNeighbour,
  addPortal,
  contextOf,
  countOf,
  eventFacts,
  makeStage,
  editSpace,
  galaxyFacts,
  makeContextOf,
  makeSpace,
  neighbourhoodOf,
  patchGalaxy,
  patchNeighbour,
  patchPlane,
  skyCultures,
  skyFieldOf,
  spaceOf,
  spaceStageRows,
  toggleLine,
  toggleSpaceLock,
  unreachablePlanes,
  universeAgeGyr,
  travelBetween,
  HOME_STAR_ID,
} from "../../../wizard/space/index.ts";
import type { SessionState, WizardSession } from "../session.ts";
import { Check } from "../Fields.tsx";
import { Seg, onRovingKey } from "../Seg.tsx";
import { STATUS_HELP, STATUS_WORDS } from "../viewModel.ts";
import { usePeoplesView } from "./usePeoples.ts";
import { GalaxyMap, ObjectSymbol } from "./GalaxyMap.tsx";
import { NO_FILTER, NeighbourMap, type StarFilter } from "./NeighbourMap.tsx";
import {
  EventsPanel,
  GalaxyPanel,
  ObjectsPanel,
  type PanelProps,
  UniversePanel,
} from "./Panels.tsx";
import { PlanesPanel, RoutesPanel, SkyPanel, StarsPanel } from "./Panels2.tsx";
import { PlanesDiagram } from "./PlanesDiagram.tsx";
import { type SpaceChange, revealCard } from "./Parts.tsx";
import { SkyChart } from "./SkyChart.tsx";
import { Timeline } from "./Timeline.tsx";
import "../system/system.css";
import "./space.css";
import { LintBadge } from "../audit/LintBadge.tsx";

type View = "universe" | "galaxy" | "near" | "sky" | "planes" | "time";

const VIEW_OF_STAGE: Record<SpaceStageId, View> = {
  universe: "universe",
  galaxy: "galaxy",
  stars: "near",
  objects: "galaxy",
  sky: "sky",
  routes: "near",
  planes: "planes",
  events: "time",
};
const STAGES_OF_VIEW: Record<View, SpaceStageId[]> = {
  universe: ["universe"],
  galaxy: ["galaxy", "objects"],
  near: ["stars", "routes"],
  sky: ["sky"],
  planes: ["planes"],
  time: ["events"],
};
const VIEWS: { id: View; text: string; title: string; picture: string }[] = [
  {
    id: "universe",
    text: "Universe",
    title: "Universe (stage 1): its age, laws and forces",
    picture: "on the universe card",
  },
  {
    id: "galaxy",
    text: "Galaxy",
    title:
      "Galaxy (stages 2 and 4): the galaxy from above, with home marked and its special objects",
    picture: "on the galaxy map",
  },
  {
    id: "near",
    text: "Neighbourhood",
    title: "Neighbourhood (stages 3 and 6): the stars around home and the routes between them",
    picture: "on the neighbourhood map",
  },
  {
    id: "sky",
    text: "Sky chart",
    title: "Sky chart (stage 5): the whole sky from home, and its constellations",
    picture: "on the sky chart",
  },
  {
    id: "planes",
    text: "Planes",
    title: "Planes (stage 7): the planes and the portals between them",
    picture: "on the planes diagram",
  },
  {
    id: "time",
    text: "Timeline",
    title: "Timeline (stage 8): cosmic events on one line of time",
    picture: "on the timeline",
  },
];

export function SpaceScreen({
  session,
  state,
  onSystem,
  onSurface,
  onOpenCard,
  onOpenSky,
  onOpenStarSystem,
}: {
  session: WizardSession;
  state: SessionState;
  onSystem: () => void;
  onSurface: () => void;
  onOpenCard: () => void;
  /** To the solar system's sky view, to see the stars as the world sees them. */
  onOpenSky: () => void;
  /** Open the system of another star of the neighbourhood. */
  onOpenStarSystem: (starId: string) => void;
}) {
  const { inputs } = state;
  const space = useMemo(() => spaceOf(inputs), [inputs]);
  const ctx = useMemo(() => makeContextOf(inputs), [inputs]);
  const rows = useMemo(() => spaceStageRows(space, ctx), [space, ctx]);
  const stars = useMemo(() => neighbourhoodOf(space, contextOf(inputs)), [space, inputs]);
  const field = useMemo(() => skyFieldOf(space, contextOf(inputs), stars), [space, inputs, stars]);
  const peoples = usePeoplesView(state);
  const cultures = skyCultures(space, peoples);
  const unreachable = useMemo(() => new Set(unreachablePlanes(space).map((p) => p.id)), [space]);
  const places = useMemo(() => {
    if (!state.frame) return [];
    return rowsOf(state.frame.features, inputs)
      .filter((r) => r.geom === "point" && r.name)
      .map((r) => ({ id: r.id, name: r.name! }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 200);
  }, [state.frame, inputs]);

  // `?stage=sky` (from the System screen's "Edit the constellations in Space") opens on that stage.
  const [first] = useState<SpaceStageId>(() => {
    const want = new URLSearchParams(window.location.search).get("stage");
    return SPACE_STAGES.find((s) => s.id === want)?.id ?? "galaxy";
  });
  const [stage, setStage] = useState<SpaceStageId>(first);
  const [view, setView] = useState<View>(VIEW_OF_STAGE[first]);
  const [side, setSide] = useState(false);
  const [showBand, setShowBand] = useState(true);
  const [showZones, setShowZones] = useState(false);
  const [showObjects, setShowObjects] = useState(true);
  const [said, setSaid] = useState("");
  const [bandFocus, setBandFocus] = useState(false);
  const [showHeights, setShowHeights] = useState(false);
  const [selObject, setSelObject] = useState("");
  // `?star=<id>` (back from that star's system) opens with the star picked.
  const [selStar, setSelStar] = useState(
    () => new URLSearchParams(window.location.search).get("star") ?? "",
  );
  const [filter, setFilter] = useState<StarFilter>(NO_FILTER);
  const [placing, setPlacing] = useState(false);
  const [cultureId, setCultureId] = useState("home");
  const [selK, setSelK] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tripFrom, setTripFrom] = useState(HOME_STAR_ID);
  const [tripTo, setTripTo] = useState("");
  const [selPlane, setSelPlane] = useState(
    () =>
      (first === "planes" ? new URLSearchParams(window.location.search).get("ref") : null) ??
      PRIME_PLANE,
  );
  const [selPortal, setSelPortal] = useState("");
  const [selEvent, setSelEvent] = useState("");

  const change: SpaceChange = (label, fn, key) =>
    void session.edit(label, (d) => editSpace(d, (s) => fn(s, d)), key);
  const pickStage = (id: SpaceStageId) => {
    setStage(id);
    setView(VIEW_OF_STAGE[id]);
    setPlacing(false);
  };
  const showView = (v: View) => {
    setView(v);
    if (!STAGES_OF_VIEW[v].includes(stage)) setStage(STAGES_OF_VIEW[v][0]!);
  };
  const makeAll = () =>
    change("Make space", (s, d) => makeSpace(s, makeContextOf({ ...d, space: s })));

  const panel: PanelProps = { inputs, space, ctx, stars, rows, change };
  const allLocked = SPACE_STAGES.every((s) => space.locks[s.id]);
  const trip =
    tripFrom && tripTo && stage === "routes"
      ? { a: tripFrom, b: tripTo, path: pathOf(space, stars, tripFrom, tripTo) }
      : null;
  const seen = useMemo(
    () => Object.fromEntries(space.events.map((e) => [e.id, eventFacts(e, stars).seenYearsAgo])),
    [space.events, stars],
  );
  const cultureConstellations = space.sky.constellations.filter((c) => c.cultureId === cultureId);
  const galaxy = useMemo(() => galaxyFacts(space.galaxy, inputs.seed), [space.galaxy, inputs.seed]);

  const heading = SPACE_STAGES.find((s) => s.id === stage)!;
  const stageButton = (r: (typeof rows)[number]) => {
    const sel = stage === r.id;
    return (
      <li
        key={r.id}
        data-status={r.status}
        data-stage={r.id}
        className={`ww-stage ws-stage${sel ? " is-selected" : ""}`}
      >
        <button
          type="button"
          className="ww-stage-pick"
          data-roving=""
          aria-current={sel ? "step" : undefined}
          aria-label={`${r.number} ${r.title}, ${STATUS_WORDS[r.status]}`}
          onClick={() => pickStage(r.id)}
        >
          <b className="ww-num" aria-hidden="true">
            {r.number}
          </b>
          <span className="ww-stage-title">{r.title}</span>
          <span className="ww-stage-sub">
            <span
              className={`ww-chip is-${r.status}`}
              title={r.why ? `${STATUS_HELP[r.status]} ${r.why}` : STATUS_HELP[r.status]}
              data-status={r.status}
            >
              <i aria-hidden="true" />
              <span className="ww-chip-word">{STATUS_WORDS[r.status]}</span>
            </span>
          </span>
        </button>
        <button
          type="button"
          className="ww-lock"
          aria-pressed={r.locked}
          aria-label={`${r.locked ? "Unlock" : "Lock"} ${r.title}`}
          title={
            r.locked ? "Locked: Make space leaves it alone" : "Lock: Make space leaves it alone"
          }
          onClick={() =>
            change(r.locked ? "Unlock a stage" : "Lock a stage", (s) => toggleSpaceLock(s, r.id))
          }
        >
          <Icon icon={r.locked ? Lock : LockOpen} size="sm" />
        </button>
      </li>
    );
  };

  return (
    <div
      className="ww ws sp"
      data-level="space"
      data-stage={stage}
      data-made={inputs.space ? "true" : "false"}
    >
      <div className="ws-page">
        <div className="sr-only" role="status" aria-live="polite" data-testid="sp-live">
          {said}
        </div>
        <header className="ws-head">
          <div className="ws-nav">
            <Link to="/worlds" className="ww-back ws-back">
              &lsaquo; Worlds
            </Link>
            <nav className="ww-crumbs" aria-label="Where you are">
              <ol>
                <li>
                  <b aria-current="page">Space</b>
                </li>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the solar system this world belongs to"
                    onClick={onSystem}
                  >
                    System
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the planet card"
                    onClick={onOpenCard}
                  >
                    {inputs.name}
                  </button>
                </li>
                <li>
                  <button type="button" className="ww-crumb" onClick={onSurface}>
                    Surface
                  </button>
                </li>
              </ol>
            </nav>
          </div>
          <div className="ws-title">
            <h1 className="ws-h1">Space of {inputs.name}</h1>
            <div className="ws-tools">
              <button
                type="button"
                className="ww-ghost ws-generate"
                disabled={allLocked}
                title={
                  allLocked
                    ? "Every stage is locked"
                    : "Make every stage that is not locked from the seed. Your own work and locked things stay."
                }
                onClick={makeAll}
                data-testid="make-space"
              >
                <Icon icon={Dices} size="sm" /> Make all of space
              </button>
              <span className="sp-tool-note">Locked stages and your own changes stay.</span>
              <LintBadge />
              <div className="ww-undo">
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Undo"
                  title="Undo (Ctrl+Z)"
                  disabled={!state.canUndo}
                  onClick={() => void session.undo()}
                >
                  <Icon icon={Undo2} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!state.canRedo}
                  onClick={() => void session.redo()}
                >
                  <Icon icon={Redo2} size="sm" />
                </button>
              </div>
              <span className={`ww-save is-${state.save.state}`} role="status">
                {state.save.message}
              </span>
            </div>
          </div>
        </header>

        {!inputs.space && (
          <p className="ws-stale sp-skeleton" role="status" data-testid="space-skeleton">
            <span className="ws-stale-text">
              <b>Space is optional.</b> It is the sky above your world: the galaxy it sits in, the
              stars nearby, the constellations its people see, and other planes reached by portals.
              Until you make something here, your world uses a plain starry sky. The picture below
              is a skeleton made for you (a galaxy like ours with home in the middle of its
              habitable band). <b>Make all of space</b> makes all eight stages at once; you can also
              make one stage at a time with its own button.
            </span>
          </p>
        )}

        <div className="ws-body">
          <nav className="ww-pipeline ws-pipeline" aria-label="Space stages">
            <h2>Space stages</h2>
            <ol onKeyDown={onRovingKey}>{rows.map(stageButton)}</ol>
            <p className="ws-hint">
              Each stage reads the ones above it: change the galaxy and the stars, the sky and the
              routes become "out of date" until you make them again.
            </p>
          </nav>

          <section className="ws-center" aria-label="Space view">
            <Seg
              label="Show"
              className="ww-seg ws-viewtabs sp-viewtabs"
              items={VIEWS.map((v) => ({
                id: v.id,
                text: (
                  <>
                    {v.text}
                    <small className="sp-tab-stages" aria-hidden="true">
                      {STAGES_OF_VIEW[v.id]
                        .map((id) => SPACE_STAGES.findIndex((x) => x.id === id) + 1)
                        .join(" · ")}
                    </small>
                  </>
                ),
                on: view === v.id,
                onClick: () => showView(v.id),
                title: v.title,
              }))}
            />
            <div className="sp-stage-select">
              <label className="sp-sel">
                <span>Stage</span>
                <select
                  value={stage}
                  onChange={(e) => pickStage(e.target.value as SpaceStageId)}
                  data-testid="stage-select"
                >
                  {rows.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.number} · {r.title} · {STATUS_WORDS[r.status]}
                    </option>
                  ))}
                </select>
              </label>
              {(() => {
                const r = rows.find((x) => x.id === stage);
                if (!r) return null;
                return (
                  <button
                    type="button"
                    className="ww-lock"
                    aria-pressed={r.locked}
                    aria-label={r.locked ? "Unlock this stage" : "Lock this stage"}
                    title={r.locked ? "Unlock this stage" : "Lock this stage"}
                    onClick={() =>
                      change(r.locked ? "Unlock a stage" : "Lock a stage", (s) =>
                        toggleSpaceLock(s, r.id),
                      )
                    }
                  >
                    <Icon icon={r.locked ? Lock : LockOpen} size="sm" />
                  </button>
                );
              })()}
            </div>
            <p className="sp-showing" data-testid="showing">
              Showing: {heading.number} {heading.title}, {VIEWS.find((v) => v.id === view)?.picture}
            </p>
            {view === "universe" && (
              <div className="ws-view sp-universe sp-view-auto" data-testid="universe-card">
                <h2>{inputs.mythMode ? "A mythological cosmos" : "A physical universe"}</h2>
                <dl className="sp-card-facts">
                  <div>
                    <dt>Age</dt>
                    <dd>
                      {universeAgeGyr(space).toFixed(1)} billion years
                      {space.universe.ageGyr === null ? " (the usual)" : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Galaxy</dt>
                    <dd>
                      {space.galaxy.name || "Unnamed"}, {space.galaxy.shape}, {galaxy.sizeSentence}
                    </dd>
                  </div>
                  <div>
                    <dt>Forces</dt>
                    <dd>
                      {space.universe.forces.length
                        ? space.universe.forces.map((f) => f.name || f.id).join(", ")
                        : "Only ordinary physics"}
                    </dd>
                  </div>
                  <div>
                    <dt>Planes</dt>
                    <dd>
                      {countOf(space.planes.length, "plane")},{" "}
                      {space.portals.length
                        ? `joined by ${countOf(space.portals.length, "portal")}`
                        : "no portals"}
                    </dd>
                  </div>
                </dl>
                {inputs.mythMode && space.universe.creation && (
                  <blockquote className="sp-story">{space.universe.creation}</blockquote>
                )}
                <p className="sp-card-note">
                  Everything below follows this card: no star can be older than the universe, and
                  Mythological here turns on Myth mode for the whole world.
                </p>
              </div>
            )}
            {view === "galaxy" && (
              <>
                <div className={`ws-view${side ? " sp-view-auto" : ""}`}>
                  <GalaxyMap
                    galaxy={space.galaxy}
                    seed={inputs.seed}
                    objects={space.objects}
                    selectedObject={selObject}
                    side={side}
                    showBand={showBand}
                    showZones={showZones}
                    showObjects={showObjects || stage === "objects"}
                    bandFocus={bandFocus}
                    editable={stage === "galaxy" && !space.locks["galaxy"]}
                    onSelectObject={(id) => {
                      setSelObject(id);
                      setStage("objects");
                      revealCard();
                    }}
                    onMoveHome={(r, a) => {
                      setSaid(
                        `Home moved to ${Math.round(r * 100)}% of the way out, at ${a} degrees`,
                      );
                      change(
                        "Move home",
                        (s) => patchGalaxy(s, { homeRadius: r, homeAngleDeg: a }),
                        "stroke:space.home",
                      );
                    }}
                    onOpenNeighbourhood={() => {
                      setStage("stars");
                      setView("near");
                      setSelStar(HOME_STAR_ID);
                    }}
                  />
                </div>
                {(showObjects || stage === "objects") && space.objects.length > 0 && !side && (
                  <ul className="ws-keys" aria-label="Key to the objects" data-testid="object-key">
                    {OBJECT_KINDS.filter((k) => space.objects.some((o) => o.kind === k.id)).map(
                      (k) => (
                        <li key={k.id}>
                          <ObjectSymbol kind={k.id} /> {k.title}
                        </li>
                      ),
                    )}
                  </ul>
                )}
                <div className="sp-strip" role="group" aria-label="Galaxy view options">
                  <Seg
                    label="Seen from"
                    items={[
                      { id: "top", text: "Above", on: !side, onClick: () => setSide(false) },
                      { id: "side", text: "The side", on: side, onClick: () => setSide(true) },
                    ]}
                  />
                  <Check label="Habitable band" checked={showBand} onChange={setShowBand} />
                  <Check label="Zones" checked={showZones} onChange={setShowZones} />
                  <Check label="Objects" checked={showObjects} onChange={setShowObjects} />
                </div>
                <p className="ws-hint">
                  {side
                    ? "Seen from the side: the disc is only about 1,000 light-years thick. "
                    : ""}
                  Press "You are here" to see the stars around home, or drag it to move home (on the
                  galaxy stage). The dashed teal ring is the habitable band: the ring where stars
                  have enough heavy elements for planets and little deadly radiation.
                </p>
              </>
            )}
            {view === "near" && (
              <>
                <div className="ws-view">
                  <NeighbourMap
                    stars={stars}
                    radiusLy={space.stars.radiusLy}
                    selected={selStar}
                    filter={filter}
                    lanes={
                      stage === "routes" || space.routes.lanes.length > 0 ? space.routes.lanes : []
                    }
                    trip={trip}
                    placing={placing}
                    draggable={stage === "stars" && !space.locks["stars"]}
                    showHeights={showHeights}
                    onSelect={(id) => {
                      setSelStar(id);
                      revealCard();
                      if (stage === "routes") setTripTo(id);
                    }}
                    onPlace={(x, y) => {
                      change("Place a star", (s) => {
                        const id = addNeighbour(s, { x, y });
                        queueMicrotask(() => setSelStar(id));
                      });
                      setPlacing(false);
                    }}
                    onMove={(id, x, y) =>
                      change(
                        "Move a star",
                        (s) => patchNeighbour(s, id, { x, y }),
                        `stroke:space.star.${id}`,
                      )
                    }
                  />
                </div>
                <ul className="ws-keys" aria-label="Key to the picture">
                  <li>
                    <i className="sp-key-home" aria-hidden="true" /> You are here
                  </li>
                  <li>
                    <i className="sp-key-defined" aria-hidden="true" /> Has a system of its own
                  </li>
                  <li>
                    <i className="sp-key-lane" aria-hidden="true" /> A lane or gate
                  </li>
                  {showHeights && (
                    <>
                      <li>
                        <i className="sp-key-above" aria-hidden="true" /> blue: above the galaxy's
                        plane
                      </li>
                      <li>
                        <i className="sp-key-below" aria-hidden="true" /> orange: below
                      </li>
                    </>
                  )}
                  <li className="sp-key-right">
                    <button type="button" className="ws-link" onClick={onSystem}>
                      Open home's solar system &rsaquo;
                    </button>
                  </li>
                </ul>
                <div className="sp-strip" role="group" aria-label="Neighbourhood options">
                  <Check label="Show heights" checked={showHeights} onChange={setShowHeights} />
                </div>
                <p className="ws-hint">
                  Dots are seen from above, north up. Colour is the star's type: blue is hot and
                  rare, orange-red is cool and common. Bigger dots are brighter stars, not nearer
                  ones. With "Show heights" ticked, a line from a dot shows how far the star lies
                  above (blue) or below (orange, dashed) the galaxy's flat disc.
                </p>
              </>
            )}
            {view === "sky" && (
              <>
                <div className="ws-view sp-skyview sp-view-auto">
                  <SkyChart
                    field={field}
                    constellations={cultureConstellations}
                    selected={selK}
                    from={from}
                    drawing={stage === "sky" && !!selK}
                    onPickStar={(id) => {
                      if (!selK) return;
                      if (!from || from === id) {
                        setFrom(id);
                        return;
                      }
                      const nm = (sid: string) => {
                        const st = field.stars.find((x) => x.id === sid);
                        return st?.name || `star ${sid}`;
                      };
                      const had = cultureConstellations
                        .find((c) => c.id === selK)
                        ?.lines.some(
                          ([a, b]) => (a === from && b === id) || (a === id && b === from),
                        );
                      setSaid(
                        `Line ${had ? "removed" : "drawn"} between ${nm(from)} and ${nm(id)}`,
                      );
                      change("Join two stars", (s) => toggleLine(s, selK, from, id));
                      setTo(id);
                      setFrom(id);
                    }}
                  />
                </div>
                <p className="ws-hint">
                  {selK
                    ? "Press a bright star, then another, to draw or remove the line between them. Press the same star twice to start again."
                    : "Pick a constellation in the list to draw it."}{" "}
                  The pale stripe is the band of the galaxy.
                </p>
              </>
            )}
            {view === "planes" && (
              <>
                <div className="ws-view sp-view-auto">
                  <PlanesDiagram
                    planes={space.planes}
                    portals={space.portals}
                    unreachable={unreachable}
                    selectedPlane={selPlane}
                    selectedPortal={selPortal}
                    onSelectPlane={(id) => {
                      setSelPlane(id);
                      setSelPortal("");
                      setStage("planes");
                      revealCard();
                    }}
                    onSelectPortal={(id) => {
                      setSelPortal(id);
                      setStage("planes");
                      revealCard();
                    }}
                    onJoin={(a, b) =>
                      change("Add a portal", (s) => {
                        const id = addPortal(s, a, b);
                        queueMicrotask(() => setSelPortal(id));
                      })
                    }
                    onMove={(id, x, y) =>
                      change(
                        "Move a plane",
                        (s) => patchPlane(s, id, { x, y }),
                        `stroke:space.plane.${id}`,
                      )
                    }
                  />
                </div>
                <ul className="ws-keys" aria-label="Key to the picture">
                  <li>
                    <i className="sp-key-solid" aria-hidden="true" /> Always open
                  </li>
                  <li>
                    <i className="sp-key-dashed" aria-hidden="true" /> Opens again and again
                  </li>
                  <li>
                    <i className="sp-key-dotted" aria-hidden="true" /> Opens once
                  </li>
                </ul>
                <ul className="ws-keys" aria-label="Key to the planes">
                  <li>
                    <i className="sp-key-plane" aria-hidden="true" /> a universe
                  </li>
                  <li>
                    <i className="sp-key-pocket" aria-hidden="true" /> a pocket world (a small world
                    someone made)
                  </li>
                  <li>
                    <i className="sp-key-beside" aria-hidden="true" /> a plane beside this one
                  </li>
                  <li>&times;4 time runs 4 times faster there</li>
                  <li>&divide;2 half as fast</li>
                </ul>
                <p className="ws-hint">
                  Press a plane or a portal's dot to read it. Drag a plane to move it. Drag from the
                  edge of one plane to another to join them with a portal. From the keyboard, the
                  arrow keys move between planes and portals, and Shift with an arrow moves a plane.
                </p>
              </>
            )}
            {view === "time" && (
              <>
                <div className="ws-view sp-view-auto">
                  <Timeline
                    events={space.events}
                    selected={selEvent}
                    universeGyr={universeAgeGyr(space)}
                    seen={seen}
                    onMake={() =>
                      change(
                        "Make: cosmic events",
                        (s, d) =>
                          void makeStage(
                            s,
                            "events",
                            makeContextOf({ ...d, space: s }),
                            rows.find((r) => r.id === "events")?.status !== "empty",
                          ),
                      )
                    }
                    onAdd={() =>
                      change("Add an event", (s) => {
                        const id = addEvent(s, {
                          name: "A new event",
                          kind: "supernova",
                          ly: 120,
                          yearsAgo: 100000,
                        });
                        queueMicrotask(() => setSelEvent(id));
                      })
                    }
                    onSelect={(id) => {
                      setSelEvent(id);
                      setStage("events");
                      revealCard();
                    }}
                  />
                </div>
                <p className="ws-hint">
                  Each step to the left is ten times further back, so a billion years and a thousand
                  years both fit. The solar system's own clock, with its eclipses and calendar, is
                  on the System screen.
                </p>
              </>
            )}
          </section>

          <section className="ws-inspector" aria-labelledby="sp-insp-h">
            <h2 id="sp-insp-h" tabIndex={-1} className="ws-insp-h">
              {heading.number}. {heading.title}
            </h2>
            {stage === "universe" && <UniversePanel {...panel} />}
            {stage === "galaxy" && <GalaxyPanel {...panel} onHomeFocus={setBandFocus} />}
            {stage === "stars" && (
              <StarsPanel
                {...panel}
                selected={selStar}
                onSelect={setSelStar}
                filter={filter}
                onFilter={setFilter}
                placing={placing}
                onPlacing={setPlacing}
                onSystem={onSystem}
                onOpenSystem={onOpenStarSystem}
              />
            )}
            {stage === "objects" && (
              <ObjectsPanel {...panel} selected={selObject} onSelect={setSelObject} />
            )}
            {stage === "sky" && (
              <SkyPanel
                {...panel}
                field={field}
                cultureId={
                  cultures.some((c) => c.id === cultureId) || cultureId.startsWith("people:")
                    ? cultureId
                    : "home"
                }
                peoples={peoples}
                onCulture={(id) => {
                  setCultureId(id);
                  setSelK("");
                }}
                selected={selK}
                onSelect={setSelK}
                from={from}
                onFrom={setFrom}
                to={to}
                onTo={setTo}
                onOpenSky={onOpenSky}
              />
            )}
            {stage === "routes" && (
              <RoutesPanel
                {...panel}
                from={tripFrom}
                to={tripTo}
                onFrom={setTripFrom}
                onTo={setTripTo}
              />
            )}
            {stage === "planes" && (
              <PlanesPanel
                {...panel}
                state={state}
                selectedPlane={selPlane}
                onSelectPlane={(id) => {
                  setSelPlane(id);
                  setSelPortal("");
                }}
                selectedPortal={selPortal}
                onSelectPortal={setSelPortal}
                places={places}
              />
            )}
            {stage === "events" && (
              <EventsPanel {...panel} selected={selEvent} onSelect={setSelEvent} />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function pathOf(
  space: ReturnType<typeof spaceOf>,
  stars: ReturnType<typeof neighbourhoodOf>,
  a: string,
  b: string,
): string[] {
  const sa = stars.find((s) => s.id === a);
  const sb = stars.find((s) => s.id === b);
  if (!sa || !sb) return [];
  return travelBetween(space, sa, sb).path;
}
