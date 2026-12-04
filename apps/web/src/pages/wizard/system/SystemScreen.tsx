/**
 * The solar-system level of the World Wizard: stages 1 (the star), 3 (planets) and 4 (the planet
 * card), the other four listed as "Coming later". It follows mock-up 3 of the spec: the pipeline
 * on one side, the orbit view with its time strip in the middle, the selected body's controls on
 * the other side. Phone: the orbit view on top, the stages as a row of circles, the bodies as a
 * wrapping list, then the controls. It edits the world through `session.edit`, so every change is
 * one undo step, is saved with the world, and marks the surface stages that read it out of date.
 */
import { Dices, Lock, LockOpen, Pause, Play, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { Link } from "../../../nav.tsx";
import {
  type BuiltSystemStage,
  type PlanetBody,
  type SystemInputs,
  PLANET_TYPE_NAMES,
  addPlanet,
  dateOf,
  derivePlanet,
  deriveClock,
  deriveSources,
  editSystem,
  generateSystem,
  hostOf,
  orbitRangeAU,
  patchBelt,
  patchMoon,
  patchPlanet,
  planetColor,
  planetSkyName,
  spacingWarnings,
  systemOf,
  systemStageRows,
  toggleStageLock,
} from "../../../wizard/system/index.ts";
import {
  type NeighbourStar,
  contextOf,
  defineSystem,
  editSpace,
  editStarSystem,
  HOME_STAR_ID,
  neighbourhoodOf,
  skyCulturesWithFigures,
  skyFieldFor,
  spaceOf,
  starStepLabel,
} from "../../../wizard/space/index.ts";
import { useOptionalDialogs } from "../../../components/Dialogs.tsx";
import { usePeoplesView } from "../space/usePeoples.ts";
import type { WizardSession, SessionState } from "../session.ts";
import { Check } from "../Fields.tsx";
import { Seg, onRovingKey } from "../Seg.tsx";
import { STATUS_HELP, STATUS_WORDS, staleCount } from "../viewModel.ts";
import { ClockLists } from "./ClockLists.tsx";
import { ClockPanel } from "./ClockPanel.tsx";
import { MoonDiagram } from "./MoonDiagram.tsx";
import { MoonsPanel, NO_MOON } from "./MoonsPanel.tsx";
import { OrbitView } from "./OrbitView.tsx";
import { OtherMoons, OtherSmall, planetChoiceText, removeWords } from "./OtherBodies.tsx";
import { type Change } from "./Parts.tsx";
import { PlanetPanel } from "./PlanetPanel.tsx";
import { SkyBlock, useClockPlay, useSkyState } from "./SkyBlock.tsx";
import { SmallPanel } from "./SmallPanel.tsx";
import { StarPanel } from "./StarPanel.tsx";
import { type ScaleMode, viewScale } from "./orbitGeometry.ts";
import "./system.css";
import { LintBadge } from "../audit/LintBadge.tsx";

type StageKey = "star" | "planets" | "card" | "moons" | "small" | "clock";

const SPEEDS = [
  { id: "day", text: "1 day a second", years: 1 / 365.25 },
  { id: "month", text: "1 month a second", years: 1 / 12 },
  { id: "year", text: "1 year a second", years: 1 },
] as const;
const T_MAX = 20;

const readSimple = (): boolean => {
  try {
    return localStorage.getItem("ww-system-simple") === "1";
  } catch {
    return false;
  }
};

function useReducedMotion(): boolean {
  const [on, setOn] = useState(
    () =>
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const q = matchMedia("(prefers-reduced-motion: reduce)");
    const h = () => setOn(q.matches);
    q.addEventListener("change", h);
    return () => q.removeEventListener("change", h);
  }, []);
  return on;
}

/** Another star's system, as the screen is given it. */
interface OtherStar {
  id: string;
  name: string;
  system: SystemInputs;
}

interface ScreenProps {
  session: WizardSession;
  state: SessionState;
  /** Back to the surface level. */
  onSurface: () => void;
  /** Opens a moon of this system as a world of its own (its surface level). */
  onOpenMoon?: (moonId: string) => void | Promise<unknown>;
  /** Up to the space level. */
  onSpace: () => void;
  /** To the space level's sky chart, to edit the constellations. */
  onEditSky?: () => void;
  /** Open on the sky view (from the space level's "See this sky"). */
  startSky?: boolean;
  /** Open on this stage ("moons", "planets", "card", "small"), with this body picked (from the checks' "Go to the place"). */
  startStage?: string | null;
  startRef?: string | null;
  /** To the surface level's planet card. */
  onOpenCard: () => void;
  /** Open the system of this other star of the neighbourhood (the home system when absent). */
  starId?: string | null;
}

/**
 * The solar-system screen: the home system, or (with `starId`) the system of another star of the
 * neighbourhood, which is a full system record of its own that the home world never reads.
 */
export function SystemScreen(allProps: ScreenProps) {
  // `star=home` is the home system.
  const starId = allProps.starId && allProps.starId !== HOME_STAR_ID ? allProps.starId : null;
  const props = { ...allProps, starId };
  const { state, session, onSpace } = props;
  // The screen opens at its top, not where the Neighbourhood was scrolled to.
  useEffect(() => {
    if (!starId) return;
    document.querySelector("main.content")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [starId]);
  const { inputs } = state;
  const star = useMemo<NeighbourStar | null>(
    () =>
      starId
        ? (neighbourhoodOf(spaceOf(inputs), contextOf(inputs)).find((x) => x.id === starId) ?? null)
        : null,
    [starId, inputs],
  );
  if (!starId) return <SystemBody {...props} other={null} />;
  const system = inputs.space?.systems[starId];
  const name = star?.name ?? "this star";
  if (!system) {
    return (
      <NoStarSystem session={session} state={state} name={name} star={star} onSpace={onSpace} />
    );
  }
  return <SystemBody key={starId} {...props} other={{ id: starId, name, system }} />;
}

/** The breadcrumb of another star's system: Space, then the star. One "Space" button on a phone. */
function OtherCrumbs({ name, onSpace }: { name: string; onSpace: () => void }) {
  return (
    <>
      <button
        type="button"
        className="ww-back ww-back-btn ws-phone-back"
        data-testid="back-to-space-phone"
        onClick={onSpace}
      >
        &lsaquo; Space
      </button>
      <nav className="ww-crumbs ws-other-crumbs" aria-label="Where you are">
        <ol>
          <li>
            <button
              type="button"
              className="ww-crumb"
              title={`Back to the neighbourhood, with ${name} picked`}
              onClick={onSpace}
            >
              Space
            </button>
          </li>
          <li>
            <b aria-current="page">{name}</b>
          </li>
        </ol>
      </nav>
    </>
  );
}

/** A star whose system is gone (removed, or its making undone): say so and offer to make one. */
function NoStarSystem({
  session,
  state,
  name,
  star,
  onSpace,
}: {
  session: WizardSession;
  state: SessionState;
  name: string;
  star: NeighbourStar | null;
  onSpace: () => void;
}) {
  return (
    <div className="ww ws" data-level="system" data-other="" data-planet-count={0}>
      <div className="ws-page">
        <header className="ws-head">
          <div className="ws-nav">
            <OtherCrumbs name={star ? name : "Star"} onSpace={onSpace} />
          </div>
          <div className="ws-title">
            <h1 className="ws-h1">
              {star ? `Solar system of ${name}` : "This star is not in the neighbourhood now"}
            </h1>
            <div className="ws-tools">
              <div className="ww-undo">
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Undo"
                  title={state.undoLabel ? `Undo ${state.undoLabel} (Ctrl+Z)` : "Undo (Ctrl+Z)"}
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
            </div>
          </div>
        </header>
        <section className="ws-empty" data-testid="no-star-system">
          {star && <p>This star has no system now.</p>}
          {star && (
            <button
              type="button"
              className="ww-ghost"
              data-testid="make-star-system"
              onClick={() =>
                void session.edit(starStepLabel(name, "Make its system"), (d) =>
                  editSpace(d, (sp) => defineSystem(sp, star, d.seed, d.mythMode)),
                )
              }
            >
              Make its system
            </button>
          )}
          <button type="button" className="ww-ghost" onClick={onSpace}>
            Back to Space
          </button>
        </section>
      </div>
    </div>
  );
}

function SystemBody({
  session,
  state,
  onSurface,
  onOpenMoon,
  onSpace,
  onEditSky,
  onOpenCard,
  startSky: startSkyProp = false,
  startStage: startStageProp,
  startRef: startRefProp,
  other,
}: ScreenProps & { other: OtherStar | null }) {
  const { inputs } = state;
  const isHome = other === null;
  // Another star's system has no sky view or planet card, and is not opened from a "go to" link.
  const startSky = isHome && startSkyProp;
  const startStage = isHome ? startStageProp : null;
  const startRef = isHome ? startRefProp : null;
  const dialogs = useOptionalDialogs();
  const system = useMemo(() => (other ? other.system : systemOf(inputs)), [inputs, other]);
  const sources = useMemo(() => deriveSources(system), [system]);
  const host = hostOf(system);
  const rows = systemStageRows(system);

  const wantStage = (["star", "planets", "card", "moons", "small", "clock"] as const).find(
    (k) => k === startStage,
  );
  const [selected, setSelected] = useState<string>(
    startSky
      ? host.id
      : wantStage === "planets" && startRef && system.planets.some((p) => p.id === startRef)
        ? startRef
        : wantStage && wantStage !== "star"
          ? host.id
          : "star",
  );
  const [stage, setStage] = useState<StageKey>(startSky ? "clock" : (wantStage ?? "star"));
  const [simple, setSimple] = useState(readSimple);
  const [scaleMode, setScaleMode] = useState<ScaleMode>("readable");
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]["id"]>("month");
  const [placing, setPlacing] = useState(false);
  const [moonSel, setMoonSel] = useState(wantStage === "moons" ? (startRef ?? "") : "");
  const [smallSel, setSmallSel] = useState(wantStage === "small" ? (startRef ?? "") : "");
  const sky = useSkyState();
  const reduced = useReducedMotion();
  const heading = useRef<HTMLHeadingElement>(null);

  const isWorld = (p: PlanetBody) => isHome && p.id === system.hostId;
  const labelOf = (p: PlanetBody) => (isWorld(p) ? inputs.name : p.name || p.id);
  /** What a planet is called in a heading or a list: its name, or "planet g" while it is only a letter. */
  const nameOf = (p: PlanetBody) => (isWorld(p) ? inputs.name : planetSkyName(p.name || p.id));
  // The sky and the calendar are the home world's: another star's system has no clock here.
  const clock = useMemo(
    () => (isHome ? deriveClock(system, system.hostId, inputs.seed, inputs.name) : null),
    [isHome, system, inputs.seed, inputs.name],
  );
  // The space level's stars, once its sky stage has been made; before that the old random field.
  const skyField = useMemo(() => skyFieldFor(inputs), [inputs]);
  const peoples = usePeoplesView(state);
  const cultures = useMemo(
    () => skyCulturesWithFigures(spaceOf(inputs), peoples),
    [inputs, peoples],
  );
  useClockPlay(clock, sky, reduced);
  const selectedPlanet = system.planets.find((p) => p.id === selected) ?? null;
  const planetSel = selectedPlanet ?? host;
  const isStarSel = selected === "star" || (selected === "companion" && system.companion !== null);

  // Removing the second star while it is selected goes back to the star.
  useEffect(() => {
    if (selected === "companion" && !system.companion) setSelected("star");
  }, [selected, system.companion]);

  // Time runs while playing, unless the person's system asks for less motion.
  useEffect(() => {
    if (!playing || reduced) return;
    let raf = 0;
    let last = performance.now();
    const rate = SPEEDS.find((s) => s.id === speed)!.years;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setT((v) => (v + dt * rate) % T_MAX);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, reduced, speed]);

  const scale = useMemo(() => viewScale(system, scaleMode, sources), [system, scaleMode, sources]);
  const unstable = useMemo(() => {
    const out = new Set<string>();
    for (const p of system.planets)
      if (derivePlanet(system, p, sources).warnings.length) out.add(p.id);
    for (const w of spacingWarnings(system)) out.add(w.id);
    return out;
  }, [system, sources]);

  /** One undoable change; every change also moves the roll counter on, so Random gives a new value each time. */
  const change: Change = (label, fn, key) => {
    if (!other) {
      void session.edit(
        label,
        (d) =>
          editSystem(d, (s) => {
            fn(s, d);
            s.seedOffset += 1;
          }),
        key,
      );
      return;
    }
    // Another star's system: only that system changes (no planet card, no tides, no surface), the
    // step is named for the star, and a run of changes merges only within the same star.
    const scoped = key?.startsWith("stroke:")
      ? `stroke:${other.id}.${key.slice(7)}`
      : key
        ? `${other.id}.${key}`
        : undefined;
    void session.edit(
      starStepLabel(other.name, label),
      (d) =>
        void editStarSystem(d, other.id, (s) => {
          fn(s, { ...d });
          s.seedOffset += 1;
        }),
      scoped,
    );
  };

  const select = (id: string) => {
    setSelected(id);
    setStage((st) =>
      id === "star" || id === "companion" ? "star" : st === "star" ? "planets" : st,
    );
    setPlacing(false);
  };
  const pickStage = (key: StageKey) => {
    setStage(key);
    if (key === "star") setSelected((s) => (s === "companion" ? s : "star"));
    else setSelected((s) => (system.planets.some((p) => p.id === s) ? s : host.id));
    heading.current?.focus();
  };
  const moonHostId = system.planets.some((p) => p.id === selected) ? selected : host.id;
  const moonHost = system.planets.find((p) => p.id === moonHostId) ?? host;
  // The first moon (or ring) is the one being edited until another is picked.
  const moonShown =
    moonSel === NO_MOON
      ? ""
      : system.moons.some((m) => m.hostId === moonHost.id && m.id === moonSel) ||
          system.rings.some((r) => r.hostId === moonHost.id && r.id === moonSel)
        ? moonSel
        : (system.moons.find((m) => m.hostId === moonHost.id)?.id ??
          system.rings.find((r) => r.hostId === moonHost.id)?.id ??
          "");
  const smallShown =
    system.belts.some((b) => b.id === smallSel) || system.comets.some((c) => c.id === smallSel)
      ? smallSel
      : (system.belts[0]?.id ?? system.comets[0]?.id ?? "");

  const generate = () =>
    void session.edit("Generate system", (d) => {
      d.system = generateSystem(d.seed, systemOf(d), d.mythMode);
      editSystem(d, () => undefined);
    });

  const addAt = (at?: { aAU?: number; phaseDeg?: number }) => {
    let created = "";
    if (other) {
      void session.edit(
        starStepLabel(other.name, "Add a planet"),
        (d) =>
          void editStarSystem(d, other.id, (s) => {
            created = addPlanet(s, d.seed, at);
            s.seedOffset += 1;
          }),
      );
    } else {
      void session.edit("Add a planet", (d) =>
        editSystem(d, (s) => {
          created = addPlanet(s, d.seed, at);
          s.seedOffset += 1;
        }),
      );
    }
    // The id is known once the edit has run (it runs at once).
    if (created) select(created);
    setStage("planets");
    setPlacing(false);
  };

  const toggleSimple = (v: boolean) => {
    setSimple(v);
    try {
      localStorage.setItem("ww-system-simple", v ? "1" : "0");
    } catch {
      /* private window: the choice just is not remembered */
    }
  };

  const staleN = staleCount(state.stages);
  const staleWhy = state.stages.find((s) => s.status === "stale" && s.reason)?.reason ?? null;
  const allLocked = system.locks.star && system.locks.planets;

  const stageButton = (r: (typeof rows)[number]) => {
    const key = r.id as StageKey;
    const sel = r.built && stage === key;
    const chip = (
      <span
        className={`ww-chip is-${r.status}`}
        title={STATUS_HELP[r.status]}
        data-status={r.status}
      >
        <i aria-hidden="true" />
        <span className="ww-chip-word">{STATUS_WORDS[r.status]}</span>
      </span>
    );
    if (!r.built || (!isHome && (r.id === "card" || r.id === "clock"))) {
      const homeOnly = r.built;
      return (
        <li
          key={r.id}
          className="ww-stage is-later ws-stage"
          data-stage={r.id}
          data-home-only={homeOnly ? "" : undefined}
        >
          <span
            className="ww-stage-pick"
            title={
              homeOnly
                ? "The planet card, the sky and the calendar are for the home world only"
                : "Comes in a later version"
            }
          >
            <b className="ww-num" aria-hidden="true">
              {r.number}
            </b>
            <span className="ww-stage-title">{r.title}</span>
            <span className="ww-chip is-later">
              {homeOnly ? "Home world only" : "Coming later"}
            </span>
          </span>
        </li>
      );
    }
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
          onClick={() => pickStage(key)}
        >
          <b className="ww-num" aria-hidden="true">
            {r.number}
          </b>
          <span className="ww-stage-title">{r.title}</span>
          <span className="ww-stage-sub">{chip}</span>
        </button>
        {/* Nothing can make an existing system of another star again, so a lock there would do
            nothing: the locks are the home system's. */}
        {isHome && r.id !== "card" && r.id !== "clock" && (
          <button
            type="button"
            className="ww-lock"
            aria-pressed={r.locked}
            aria-label={`${r.locked ? "Unlock" : "Lock"} ${r.title}`}
            title={
              r.locked
                ? "Locked: Generate system leaves it alone"
                : "Lock: Generate system leaves it alone"
            }
            onClick={() =>
              change(r.locked ? "Unlock a stage" : "Lock a stage", (s) =>
                toggleStageLock(s, key as BuiltSystemStage),
              )
            }
          >
            <Icon icon={r.locked ? Lock : LockOpen} size="sm" />
          </button>
        )}
      </li>
    );
  };

  const bodyItems: { id: string; label: string; sub: string; colour: string; tag?: string }[] = [
    {
      id: "star",
      label: system.companion ? "Main star" : "Star",
      sub: `${sources.primary.spectralType}, ${sources.primary.massSolar} × Sun`,
      colour: sources.primary.colour,
    },
    ...(sources.secondary
      ? [
          {
            id: "companion",
            label: "Second star",
            sub: `${sources.secondary.spectralType}, ${sources.secondary.massSolar} × Sun`,
            colour: sources.secondary.colour,
          },
        ]
      : []),
    ...system.planets.map((p) => ({
      id: p.id,
      label: labelOf(p),
      sub: `${PLANET_TYPE_NAMES[p.type]}, ${Number(p.semiMajorAU.toPrecision(3))} AU`,
      colour: planetColor(p),
      ...(isWorld(p) ? { tag: "this world" } : {}),
    })),
  ];
  const stop = Math.max(
    0,
    bodyItems.findIndex((b) => b.id === selected),
  );

  return (
    <div
      className="ww ws"
      data-level="system"
      data-other={other ? "" : undefined}
      data-simple={simple ? "" : undefined}
      data-planet-count={system.planets.length}
    >
      <div className="ws-page">
        <header className="ws-head">
          <div className="ws-nav">
            {isHome && (
              <Link to="/worlds" className="ww-back ws-back">
                &lsaquo; Worlds
              </Link>
            )}
            {other ? (
              <OtherCrumbs name={other.name} onSpace={onSpace} />
            ) : (
              <nav className="ww-crumbs" aria-label="Where you are">
                <ol>
                  <li>
                    <button
                      type="button"
                      className="ww-crumb"
                      title="Open the space level: the galaxy, the stars round home and the planes"
                      onClick={onSpace}
                    >
                      Space
                    </button>
                  </li>
                  <li>
                    <b aria-current="page">System</b>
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
            )}
          </div>
          <div className="ws-title">
            <h1 className="ws-h1">Solar system of {other ? other.name : inputs.name}</h1>
            <div className="ws-tools">
              {isHome && (
                <button
                  type="button"
                  className="ww-ghost ws-generate"
                  disabled={allLocked}
                  title={
                    allLocked
                      ? "The star and the planets are locked"
                      : "Make the star and the planets from the seed. Locked stages are left alone; this world keeps its own values."
                  }
                  onClick={generate}
                >
                  <Icon icon={Dices} size="sm" /> Generate system
                </button>
              )}
              {isHome && <LintBadge />}
              <div className="ww-undo">
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Undo"
                  title={state.undoLabel ? `Undo ${state.undoLabel} (Ctrl+Z)` : "Undo (Ctrl+Z)"}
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

        {other && (
          <p className="ws-other" role="note" data-testid="other-star-note">
            This is the solar system of another star. Nothing here changes {inputs.name} or its
            checks. Moons, rings and belts are shown but cannot be changed yet.
          </p>
        )}
        {isHome && staleN > 0 && (
          <p className="ws-stale" role="status" data-testid="surface-stale">
            <span className="ws-stale-text">
              Surface out of date{staleWhy ? `: ${staleWhy.toLowerCase()}` : ""}.
            </span>{" "}
            <button type="button" className="ws-link" onClick={onSurface}>
              Go to the surface
            </button>
          </p>
        )}

        <div className="ws-body">
          {!simple && (
            <nav className="ww-pipeline ws-pipeline" aria-label="Solar system stages">
              <h2>Solar system stages</h2>
              <ol onKeyDown={onRovingKey}>{rows.map(stageButton)}</ol>
              <p className="ws-hint">
                The frost line and habitable zone come from the star. The formation disc will use
                them later.{" "}
                {isHome
                  ? "Moons, belts, comets and the sky come after the planets."
                  : "Moons, belts and comets come after the planets."}
              </p>
            </nav>
          )}

          <section
            className="ws-center"
            aria-label={
              stage === "clock" ? "Sky view" : stage === "moons" ? "Moon view" : "Orbit view"
            }
          >
            <Seg
              label="Show"
              className="ww-seg ws-viewtabs"
              items={[
                {
                  id: "orbits",
                  text: "Orbits",
                  on: stage === "star" || stage === "planets" || stage === "card",
                  onClick: () => pickStage(stage === "card" ? "card" : "planets"),
                  title: "The star and its planets from above",
                },
                {
                  id: "moons",
                  text: "Moons",
                  on: stage === "moons",
                  onClick: () => pickStage("moons"),
                  title: "A planet's moons and rings",
                },
                {
                  id: "small",
                  text: (
                    <>
                      <span className="ws-tab-long">Small bodies</span>
                      <span className="ws-tab-short" aria-hidden="true">
                        Belts
                      </span>
                    </>
                  ),
                  on: stage === "small",
                  onClick: () => pickStage("small"),
                  title: "Small bodies: asteroid belts and comets, drawn in the orbit view",
                },
                ...(isHome
                  ? [
                      {
                        id: "sky",
                        text: (
                          <>
                            <span className="ws-tab-long">Sky and calendar</span>
                            <span className="ws-tab-short" aria-hidden="true">
                              Sky
                            </span>
                          </>
                        ),
                        on: stage === "clock",
                        onClick: () => pickStage("clock"),
                        title: "The sky from a place on this world, and its clock",
                      },
                    ]
                  : []),
              ]}
            />
            {stage === "clock" && clock ? (
              <SkyBlock
                clock={clock}
                system={system}
                st={sky}
                reduced={reduced}
                hostLabel={inputs.name}
                field={skyField}
                cultures={cultures}
                {...(onEditSky ? { onEditSky } : {})}
              >
                <ClockLists clock={clock} system={system} st={sky} hostLabel={inputs.name} />
              </SkyBlock>
            ) : stage === "moons" ? (
              <>
                <div className="ws-view">
                  <MoonDiagram
                    system={system}
                    sources={sources}
                    planet={moonHost}
                    planetLabel={labelOf(moonHost)}
                    hours={sky.hours}
                    selected={moonShown}
                    onSelect={setMoonSel}
                    {...(isHome
                      ? {
                          onDistance: (id: string, km: number) => {
                            const m = system.moons.find((x) => x.id === id);
                            if (!m) return;
                            const v = Number(Math.max(100, km).toPrecision(4));
                            if (v === m.semiMajorKm) return;
                            change(
                              "Moon distance",
                              (sys) => patchMoon(sys, id, { semiMajorKm: v }),
                              `stroke:system.moondist.${id}`,
                            );
                          },
                        }
                      : {})}
                  />
                </div>
                {isHome && (
                  <p className="ws-hint">
                    Drag a moon toward or away from the planet to change its distance. Where it is
                    on its orbit follows the time set in the sky view (year{" "}
                    {clock ? dateOf(clock, sky.hours).year : 1}).
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="ws-view">
                  <OrbitView
                    system={system}
                    sources={sources}
                    scale={scale}
                    t={t}
                    selected={selected}
                    hostLabel={inputs.name}
                    showHost={isHome}
                    unstable={unstable}
                    placing={placing}
                    labelOf={labelOf}
                    onSelect={select}
                    onDistance={(id, au) => {
                      const p = system.planets.find((x) => x.id === id);
                      if (!p) return;
                      const [lo, hi] = orbitRangeAU(system, p, inputs.mythMode, isHome);
                      const v = Number(Math.min(hi, Math.max(lo, au)).toPrecision(3));
                      if (v === p.semiMajorAU) return;
                      change(
                        isHome ? "Planet distance" : `Planet ${p.name || p.id} distance`,
                        (s) => patchPlanet(s, id, { semiMajorAU: v }),
                        `stroke:system.dist.${id}`,
                      );
                    }}
                    onPlace={(at) => addAt(at)}
                    smallSelected={stage === "small" ? smallShown : ""}
                    onSelectSmall={(id) => {
                      setSmallSel(id);
                      setStage("small");
                    }}
                    {...(isHome
                      ? {
                          onBeltEdge: (id: string, edge: "inner" | "outer", au: number) => {
                            const b = system.belts.find((x) => x.id === id);
                            if (!b) return;
                            const v = Number(Math.max(0.005, au).toPrecision(3));
                            if (v === (edge === "inner" ? b.innerAU : b.outerAU)) return;
                            change(
                              "Belt edge",
                              (sys) =>
                                patchBelt(
                                  sys,
                                  id,
                                  edge === "inner" ? { innerAU: v } : { outerAU: v },
                                ),
                              `stroke:system.belt.${id}.${edge}`,
                            );
                          },
                        }
                      : {})}
                  />
                  <ul className="ws-keys" aria-label="Key to the picture">
                    <li>
                      <i className="ws-key-hz" aria-hidden="true" /> Habitable zone
                    </li>
                    <li>
                      <i className="ws-key-frost" aria-hidden="true" /> Frost line
                    </li>
                    {isHome && (
                      <li>
                        <i className="ws-key-host" aria-hidden="true" /> This world
                      </li>
                    )}
                  </ul>
                </div>
                <div className="ws-strip" role="group" aria-label="Time and view">
                  <button
                    type="button"
                    className="ww-icon ws-play"
                    aria-label={playing ? "Pause" : "Play"}
                    aria-pressed={playing}
                    disabled={reduced}
                    title={
                      reduced
                        ? "Motion is off because your system asks for less. Use the time slider."
                        : playing
                          ? "Pause"
                          : "Play"
                    }
                    onClick={() => setPlaying((p) => !p)}
                  >
                    <Icon icon={playing ? Pause : Play} size="sm" />
                  </button>
                  <label className="ws-time">
                    <span>
                      Time <output>{t.toFixed(2)} years</output>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={T_MAX}
                      step={0.01}
                      value={t}
                      aria-label="Time in years"
                      onChange={(e) => setT(Number(e.target.value))}
                    />
                  </label>
                  {!simple && (
                    <>
                      <label className="ws-speed">
                        <span>Speed</span>
                        <select
                          value={speed}
                          onChange={(e) =>
                            setSpeed(e.target.value as (typeof SPEEDS)[number]["id"])
                          }
                        >
                          {SPEEDS.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.text}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Seg
                        label="Scale"
                        items={[
                          {
                            id: "readable",
                            text: "Readable",
                            on: scaleMode === "readable",
                            onClick: () => setScaleMode("readable"),
                            title: "Distances squeezed so the inner planets show",
                          },
                          {
                            id: "scale",
                            text: "To scale",
                            on: scaleMode === "scale",
                            onClick: () => setScaleMode("scale"),
                            title: "Distances drawn in proportion",
                          },
                        ]}
                      />
                    </>
                  )}
                  <Check label="Simple mode" checked={simple} onChange={toggleSimple} />
                  {!simple && (
                    <button
                      type="button"
                      className={`ww-ghost${placing ? " is-on" : ""}`}
                      aria-pressed={placing}
                      onClick={() => setPlacing((p) => !p)}
                      title="Then click in the picture where the planet goes"
                    >
                      {placing ? "Click in the picture…" : "Place a planet"}
                    </button>
                  )}
                </div>
                <p className="ws-hint ws-simple-note">
                  Simple mode: fewer controls; nothing is lost.
                </p>
                <ul className="ws-bodies" aria-label="Bodies" onKeyDown={onRovingKey}>
                  {bodyItems.map((b, i) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        data-roving=""
                        data-body-id={b.id}
                        tabIndex={i === stop ? 0 : -1}
                        aria-current={selected === b.id ? "true" : undefined}
                        className={selected === b.id ? "is-selected" : ""}
                        onClick={() => select(b.id)}
                      >
                        <i style={{ background: b.colour }} aria-hidden="true" />
                        <span className="ws-body-name">{b.label}</span>
                        <span className="ws-body-sub">
                          {b.sub}
                          {b.tag ? ` · ${b.tag}` : ""}
                          {unstable.has(b.id) ? " · unstable" : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type="button" className="ws-add" onClick={() => addAt()}>
                      + Add a planet
                    </button>
                  </li>
                </ul>
              </>
            )}
          </section>

          <section className="ws-inspector" aria-labelledby="ws-insp-h">
            <h2 id="ws-insp-h" ref={heading} tabIndex={-1} className="ws-insp-h">
              {stage === "moons"
                ? "5. Moons and rings"
                : stage === "small"
                  ? "6. Small bodies"
                  : stage === "clock"
                    ? "7. Time, calendar and sky"
                    : isStarSel
                      ? "1. The star"
                      : stage === "card"
                        ? "4. Planet card"
                        : "3. Planets"}
            </h2>
            {stage === "moons" && other ? (
              <OtherMoons
                key={moonHost.id}
                system={system}
                sources={sources}
                planet={moonHost}
                planetName={nameOf(moonHost)}
                planetLabel={labelOf(moonHost)}
                selId={moonShown}
                onSelect={setMoonSel}
                planetChoices={system.planets.map((p) => ({
                  id: p.id,
                  label: planetChoiceText(nameOf(p), p),
                }))}
                onPickPlanet={(id) => {
                  setSelected(id);
                  setMoonSel("");
                }}
              />
            ) : stage === "small" && other ? (
              <OtherSmall
                system={system}
                sources={sources}
                selId={smallShown}
                onSelect={setSmallSel}
              />
            ) : stage === "moons" ? (
              <MoonsPanel
                key={moonHost.id}
                inputs={inputs}
                system={system}
                sources={sources}
                hostId={moonHost.id}
                planetLabel={labelOf(moonHost)}
                planetName={nameOf(moonHost)}
                selId={moonShown}
                onSelect={setMoonSel}
                planetChoices={system.planets.map((p) => ({
                  id: p.id,
                  label: `${nameOf(p)} (${PLANET_TYPE_NAMES[p.type].toLowerCase()}, ${Number(p.semiMajorAU.toPrecision(3))} AU)`,
                }))}
                onPickPlanet={(id) => {
                  setSelected(id);
                  setMoonSel("");
                }}
                change={change}
                simple={simple}
                surface={
                  onOpenMoon
                    ? {
                        has: (id) => !!inputs.moonWorlds?.[id],
                        open: (id) => void onOpenMoon(id),
                        undo: () => void session.undo(),
                        ...(dialogs
                          ? {
                              confirmLoss: (names: string[]) =>
                                dialogs.confirm({
                                  title: "Make moons again?",
                                  body: `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} not kept, so making moons again removes ${names.length === 1 ? "it and its surface" : "them and their surfaces"}. You can undo this.`,
                                  action: "Make moons",
                                  danger: true,
                                }),
                            }
                          : {}),
                      }
                    : undefined
                }
              />
            ) : stage === "small" ? (
              <SmallPanel
                inputs={inputs}
                system={system}
                sources={sources}
                clock={clock}
                selId={smallShown}
                onSelect={setSmallSel}
                change={change}
                simple={simple}
                hostLabel={inputs.name}
              />
            ) : stage === "clock" && clock ? (
              <ClockPanel
                system={system}
                clock={clock}
                st={sky}
                hostLabel={inputs.name}
                onAddMoons={() => {
                  setSelected(host.id);
                  pickStage("moons");
                }}
              />
            ) : isStarSel ? (
              <StarPanel
                inputs={inputs}
                system={system}
                sources={sources}
                simple={simple}
                change={change}
                which={selected === "companion" ? "companion" : "star"}
                home={isHome}
              />
            ) : (
              <>
                {isHome && (
                  <Seg
                    label="Part of the planet"
                    items={[
                      {
                        id: "planets",
                        text: "Orbit and size",
                        on: stage !== "card",
                        onClick: () => setStage("planets"),
                      },
                      {
                        id: "card",
                        text: "Planet card",
                        on: stage === "card",
                        onClick: () => setStage("card"),
                      },
                    ]}
                  />
                )}
                <PlanetPanel
                  key={planetSel.id}
                  inputs={inputs}
                  system={system}
                  sources={sources}
                  planet={planetSel}
                  simple={simple}
                  stage={stage === "card" ? "card" : "planets"}
                  change={change}
                  hostLabel={inputs.name}
                  onRemoved={() => setSelected(host.id)}
                  onAdd={() => addAt()}
                  onOpenCard={onOpenCard}
                  home={isHome}
                  {...(dialogs
                    ? {
                        confirmRemove: (name: string, moons: number, rings: number) =>
                          dialogs.confirm({
                            title: `Remove planet ${name}?`,
                            body: removeWords(moons, rings),
                            action: "Remove",
                            danger: true,
                          }),
                      }
                    : {})}
                />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
