/**
 * The World Wizard's screen for one world (`/world/:id`): the pipeline of stages on one side, the
 * map in the middle, and the selected stage's controls. See session.ts for what happens behind it
 * and docs/designs/stage-36-world-wizard-spec-v2.html (mock-up 4) for what it follows.
 */
import { Dices, Redo2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams } from "react-router-dom";
import { useDialogs } from "../../components/Dialogs.tsx";
import { Icon } from "../../components/ui/Icon.tsx";
import { Problem } from "../../components/ui/Problem.tsx";
import { Progress } from "../../components/ui/Progress.tsx";
import { useScope, useShortcut } from "../../keys.ts";
import { Link } from "../../nav.tsx";
import { useProjectWork } from "../../projectWork.ts";
import { type StageId, type ViewId, VIEW_IDS, makeGrid, worldOf } from "../../wizard/index.ts";
import { createEngine } from "../../wizard/engine/index.ts";
import { PlanetCard } from "./PlanetCard.tsx";
import { PipelinePanel } from "./PipelinePanel.tsx";
import { CONTROLS, STAGE_ABOUT } from "./StageControls.tsx";
import { LayerBar, Legend, MonthBar, SeaHandle } from "./MapWidgets.tsx";
import { type CompareShow, MapView } from "./MapView.tsx";
import { type Overlays, type MapMode } from "./mapDraw.ts";
import { wizardExtensions } from "./extensions.ts";
import { QuickStart, setTools, useMapPaint, useTools } from "./tools/index.tsx";
import { MakeMaps, useFeaturePins } from "./features/index.tsx";
import { loadPicture } from "./tools/importPicture.ts";
import { WizardSession, hasManualWork } from "./session.ts";
import { STAGE_VIEW, layerChoices, monthLabel, staleCount, stepMonth } from "./viewModel.ts";
import "./wizard.css";

function LayerKey({ n, onPress }: { n: number; onPress: () => void }) {
  useShortcut(`world.layer${n}`, onPress);
  return null;
}

export function WizardPage() {
  const { id = "" } = useParams();
  const work = useProjectWork();
  const [session, setSession] = useState<WizardSession | null>(null);

  useEffect(() => {
    const s = new WizardSession({
      worldId: id,
      api: work.api,
      engine: createEngine(),
      loadImport: (ref) => loadPicture(ref, work.ref.slug),
    });
    setSession(s);
    void s.load();
    return () => s.dispose();
  }, [id, work]);

  if (!session) return <Progress label="Opening the world" />;
  return <Wizard key={id} session={session} />;
}

function Wizard({ session }: { session: WizardSession }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const dialogs = useDialogs();
  const [selected, setSelected] = useState<StageId | "planet">("crust");
  const [view, setView] = useState<ViewId>("satellite");
  const [month, setMonth] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<MapMode>("globe");
  const [show, setShow] = useState<CompareShow>("split");
  const [overlays, setOverlays] = useState<Overlays>({
    rivers: true,
    wind: false,
    graticule: false,
    features: true,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const firstSelection = useRef(true);

  useScope("world");

  const { inputs, stages, frame, compare, busy, refining } = state;
  const tools = useTools();
  const { paint, lockMask } = useMapPaint(session, state, selected, setView);
  const pins = useFeaturePins(session, state);
  const seaM = state.liveSeaM ?? inputs.planet.seaLevelM;
  const row = (id: StageId) => stages.find((s) => s.id === id);
  const selectedRow = selected === "planet" ? undefined : row(selected);
  const working = busy !== null;

  // When a stage is picked its heading takes the focus, so a keyboard or screen-reader user lands
  // on what they chose (not on the first load).
  useEffect(() => {
    if (firstSelection.current) {
      firstSelection.current = false;
      return;
    }
    heading.current?.focus();
  }, [selected]);

  // A comparison shows the layer the stage makes.
  const compareStage = compare?.stage;
  useEffect(() => {
    const v = compareStage ? STAGE_VIEW[compareStage] : undefined;
    if (v) setView(v);
    setShow("split");
  }, [compareStage]);

  // Playing steps through the months.
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => setMonth((m) => stepMonth(m, 1)), 800);
    return () => window.clearInterval(t);
  }, [playing]);

  const world = worldOf(makeGrid(frame?.n ?? 32), frame?.rasters ?? {}, seaM);
  const choices = layerChoices(world, stages);
  const monthsReady = !!frame?.rasters["climate.temp.01"];
  const monthsOff = monthsReady ? null : "Run Climate to see the months.";

  const run = (id: StageId) => void session.runStage(id);
  const edit = (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) =>
    void session.edit(label, fn, key);

  useShortcut("world.view", () => setMode((m) => (m === "globe" ? "flat" : "globe")));
  useShortcut("world.prevMonth", () => (monthsReady ? setMonth((m) => stepMonth(m, -1)) : false));
  useShortcut("world.nextMonth", () => (monthsReady ? setMonth((m) => stepMonth(m, 1)) : false));
  useShortcut("world.run", () => {
    if (!selectedRow?.built || working) return false;
    run(selectedRow.id);
  });
  useShortcut("world.undo", () => void session.undo());
  useShortcut("world.redo", () => void session.redo());

  if (state.phase === "loading") return <Progress label="Opening the world" />;
  if (state.phase === "failed") {
    return (
      <div className="center">
        <Problem
          reason={state.error ?? "The world could not be opened."}
          onRetry={() => void session.load()}
        />
        <p>
          <Link to="/worlds">Back to the worlds</Link>
        </p>
      </div>
    );
  }

  const fresh = !stages.some((s) => s.built && s.hasOutputs);
  const stale = staleCount(stages);
  const Controls = selected === "planet" ? null : CONTROLS[selected];
  const ctx = { session, state, view, month, selected, setView };
  const extensions = wizardExtensions();

  async function reroll() {
    if (hasManualWork(inputs)) {
      const ok = await dialogs.confirm({
        title: "Roll a new seed?",
        body: "Your manual edits and locked regions would be thrown away with the old world.",
        action: "Roll a new seed",
        danger: true,
      });
      if (!ok) return;
    }
    await session.rerollSeed();
  }

  return (
    <div className="ww" data-resolution={frame?.n ?? 0}>
      <header className="ww-head">
        <nav className="ww-crumbs" aria-label="Where you are">
          <ol>
            <li>
              <span
                className="ww-later"
                title="The space level comes later. It will be made for you, with defaults like Earth's."
              >
                Space
              </span>
            </li>
            <li>
              <span
                className="ww-later"
                title="The solar system level comes later. It will be made for you, with defaults like Earth's."
              >
                System
              </span>
            </li>
            <li>
              <button
                type="button"
                className="ww-crumb"
                title="Open the planet card"
                onClick={() => setSelected("planet")}
              >
                {state.name}
              </button>
            </li>
            <li>
              <b aria-current="page">Surface</b>
            </li>
          </ol>
        </nav>
        <div className="ww-title">
          <NameField name={state.name} onCommit={(n) => void session.rename(n)} />
          <div className="ww-seed">
            <span>
              Seed <b>{inputs.seed}</b>
            </span>
            <button
              type="button"
              className="ww-icon"
              aria-label="Roll a new seed"
              title="Roll a new seed: every stage that is not locked is made again"
              disabled={working}
              onClick={() => void reroll()}
            >
              <Icon icon={Dices} size="sm" />
            </button>
            <button
              type="button"
              className="ww-ghost ww-browse-seeds"
              disabled={working}
              onClick={() => setTools({ browsing: true })}
            >
              Browse seeds…
            </button>
          </div>
          <div className="ww-undo">
            <button
              type="button"
              className="ww-icon"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!state.canUndo || working}
              onClick={() => void session.undo()}
            >
              <Icon icon={Undo2} size="sm" />
            </button>
            <button
              type="button"
              className="ww-icon"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!state.canRedo || working}
              onClick={() => void session.redo()}
            >
              <Icon icon={Redo2} size="sm" />
            </button>
          </div>
          <SaveLine session={session} />
        </div>
      </header>

      <div className="ww-body">
        <div className="ww-left">
          <PipelinePanel
            stages={stages}
            selected={selected}
            busy={working}
            onSelect={setSelected}
            onToggleLock={(s) => void session.toggleLock(s)}
          />
        </div>

        <section className="ww-center" aria-label="Map">
          <div className="ww-toolbar" role="toolbar" aria-label="Map tools">
            <LayerBar choices={choices} value={view} onChange={setView} />
            <div className="ww-seg" role="group" aria-label="Projection">
              {(["globe", "flat"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
                  {m === "globe" ? "Globe" : "Flat"}
                </button>
              ))}
            </div>
            <div className="ww-seg" role="group" aria-label="Overlays">
              {(["rivers", "wind", "graticule", "features"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={overlays[k]}
                  onClick={() => setOverlays({ ...overlays, [k]: !overlays[k] })}
                >
                  {{ rivers: "Rivers", wind: "Wind", graticule: "Grid", features: "Places" }[k]}
                </button>
              ))}
            </div>
            {/* Extension point: other parts of the wizard add their tools here. */}
            <div className="ww-toolbar-slot" data-slot="toolbar">
              {extensions.map((x) => (
                <span key={x.id}>{x.toolbar?.(ctx)}</span>
              ))}
            </div>
          </div>

          <MapView
            frame={frame}
            compare={compare ? { before: compare.before, after: compare.after } : null}
            show={show}
            seaM={seaM}
            view={view}
            month={month}
            mode={mode}
            overlays={frame || overlays.graticule ? overlays : { ...overlays, graticule: true }}
            meta={{}}
            paint={paint}
            lockMask={lockMask}
            pins={pins}
          >
            {!compare && frame && <Legend view={view} seaM={seaM} month={month} />}
            <SeaHandle
              value={seaM}
              onLive={(m) => session.setLiveSea(m)}
              onCommit={(m) => void session.commitSea(m)}
            />
            {compare && <span className="ww-tag">Preview, coarse</span>}
            {fresh && !working && !tools.quickDismissed && (
              <QuickStart session={session} state={state} />
            )}
            {fresh && !working && tools.quickDismissed && (
              <div className="ww-empty" data-nodrag>
                <p>
                  <b>An empty world.</b> Build it in one go and then change what you like, or run
                  the stages one at a time.
                </p>
              </div>
            )}
            {refining && (
              <div className="ww-refine" data-nodrag role="status">
                <progress value={refining.fraction} max={1} aria-label="Full resolution" />
                <span>Full resolution {Math.round(refining.fraction * 100)}%</span>
                <button type="button" onClick={() => session.cancel()}>
                  Cancel
                </button>
              </div>
            )}
          </MapView>

          {compare && (
            <section className="ww-compare" aria-label="Before and after">
              <h3>Before and after: {row(compare.stage)?.title}</h3>
              {compare.words.nothing ? (
                <p>Nothing changed: the same settings make the same world.</p>
              ) : (
                <ul>
                  {compare.words.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}
              <div className="ww-compare-actions">
                <div className="ww-seg" role="group" aria-label="Show">
                  {(["before", "split", "after"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={show === k}
                      onClick={() => setShow(k)}
                    >
                      {k === "before" ? "Before" : k === "after" ? "After" : "Split"}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          <MonthBar
            value={month}
            onChange={(m) => {
              setPlaying(false);
              setMonth(m);
            }}
            playing={playing}
            onPlay={() => setPlaying((p) => !p)}
            disabled={monthsOff}
          />
          <p className="ww-sr" aria-live="polite" role="status">
            {state.notice}
            {month !== 0 && ` Showing ${monthLabel(month, true)}.`}
          </p>
        </section>

        <div className="ww-right">
          {selected === "planet" ? (
            <section className="ww-controls" aria-labelledby="ww-ctl-h">
              <h2 id="ww-ctl-h" ref={heading} tabIndex={-1}>
                Planet card
              </h2>
              <p className="ww-hint">
                The physical values of this world. Both this screen and the solar system map read
                them.
              </p>
              <PlanetCard inputs={inputs} edit={edit} />
            </section>
          ) : (
            selectedRow && (
              <section className="ww-controls" aria-labelledby="ww-ctl-h">
                <h2 id="ww-ctl-h" ref={heading} tabIndex={-1}>
                  {selectedRow.number}. {selectedRow.title}
                </h2>
                <p className="ww-hint">{STAGE_ABOUT[selectedRow.id]}</p>
                {selectedRow.status === "stale" && selectedRow.reason && (
                  <p className="ww-stale-note">Stale. {selectedRow.reason}.</p>
                )}
                {Controls && (
                  <Controls inputs={inputs} edit={edit} openPlanet={() => setSelected("planet")} />
                )}
              </section>
            )
          )}
          {/* Extension point: sections other parts of the wizard add under the controls. */}
          <div data-slot="side-panel">
            {extensions.map((x) => (
              <div key={x.id}>{x.sidePanel?.(ctx)}</div>
            ))}
          </div>
        </div>

        <div className="ww-actions" role="group" aria-label="Run">
          {busy && (
            <div className="ww-busy" role="status">
              <progress value={busy.fraction} max={1} aria-label={busy.label} />
              <span>{busy.label}</span>
              <button type="button" onClick={() => session.cancel()}>
                Cancel
              </button>
            </div>
          )}
          {compare ? (
            <>
              <p className="ww-compare-line">
                {compare.words.lines[0] ?? "Nothing changed."} Compare, then choose.
              </p>
              <button type="button" onClick={() => void session.cancelCompare()}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void session.confirmCompare()}
              >
                Confirm
              </button>
            </>
          ) : fresh ? (
            <button
              type="button"
              className="primary"
              disabled={working}
              onClick={() => void session.runAll()}
            >
              Build the world
            </button>
          ) : (
            <>
              {selectedRow?.built && (
                <button
                  type="button"
                  className={stale === 0 ? "primary" : ""}
                  disabled={working || selectedRow.locked}
                  title={selectedRow.locked ? "Unlock the stage to run it." : undefined}
                  onClick={() => run(selectedRow.id)}
                >
                  Run {selectedRow.title}
                </button>
              )}
              <button
                type="button"
                className={stale > 0 ? "primary" : ""}
                disabled={working || stale === 0}
                onClick={() => void session.rerunDownstream()}
              >
                Re-run what&rsquo;s downstream{stale > 0 ? ` (${stale})` : ""}
              </button>
              <button type="button" disabled={working} onClick={() => void session.runAll()}>
                Run everything
              </button>
              <MakeMaps session={session} state={state} />
            </>
          )}
        </div>
      </div>
      {VIEW_IDS.map((_, i) => (
        <LayerKey
          key={i}
          n={i + 1}
          onPress={() => {
            const c = choices[i];
            if (c && !c.disabled) setView(c.id);
          }}
        />
      ))}
    </div>
  );
}

function NameField({ name, onCommit }: { name: string; onCommit: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  return (
    <h1 className="ww-name">
      <input
        aria-label="World name"
        value={text}
        maxLength={120}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (text.trim() ? onCommit(text) : setText(name))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </h1>
  );
}

function SaveLine({ session }: { session: WizardSession }) {
  const { save } = useSyncExternalStore(session.subscribe, session.getState);
  return (
    <span className={`ww-save is-${save.state}`} role="status">
      {save.message}
      {save.state === "failed" && (
        <button type="button" className="quiet" onClick={() => session.retrySave()}>
          Retry
        </button>
      )}
      {save.state === "stale" && (
        <>
          <button
            type="button"
            className="quiet"
            onClick={() => void session.resolveStale("theirs")}
          >
            Load that version
          </button>
          <button type="button" className="quiet" onClick={() => void session.resolveStale("mine")}>
            Keep mine
          </button>
        </>
      )}
    </span>
  );
}
