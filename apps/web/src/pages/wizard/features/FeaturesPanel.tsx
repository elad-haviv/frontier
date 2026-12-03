/**
 * The Places panel: every place of the world (those the stages found and those the author added)
 * grouped by kind with a filter. Picking one flies the map there; for the picked place the author
 * can name it (by hand or with the Name dice), write a note, lock it, hide or delete it, and link it
 * to an encyclopedia entry. Every change is one undoable step of the world's inputs.
 */
import { ChevronDown, Dices, Lock, LockOpen, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "../../../nav.tsx";
import { entryUrl } from "../../../api.ts";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useDialogs } from "../../../components/Dialogs.tsx";
import { statementsUsing } from "../../../wizard/travel/index.ts";
import { ActionButton } from "../../../components/ui/ActionButton.tsx";
import { useDeviceKeys } from "../../../aiKeys.ts";
import { useProjectWork } from "../../../projectWork.ts";
import { makeGrid, worldOf } from "../../../wizard/index.ts";
import {
  type FeatureRow,
  USER_KINDS,
  type UserKind,
  deleteIn,
  detailLine,
  groupRows,
  kindWords,
  listLabel,
  nameAllIn,
  placeHeading,
  nameOne,
  restoreIn,
  sectionsOf,
  setEntryIn,
  setLockIn,
  setNameIn,
  setNoteIn,
  unnamedCount,
} from "../../../wizard/features/model.ts";
import { entryPathFor, entryText } from "../../../wizard/export/entries.ts";
import { featureFacts, nearbyFacts, speciesFacts } from "../../../wizard/export/facts.ts";
import { isSpeciesKind, rangeLayer } from "../../../wizard/stages/lifeIds.ts";
import {
  civFactPairs,
  growthPoints,
  isCivRow,
  peopleText,
  yearLabel,
} from "../../../wizard/features/civ.ts";
import { setTools } from "../tools/toolsStore.ts";
import { HistoryBody } from "../civ/HistoryPanel.tsx";
import { historyOf } from "../../../wizard/features/civ.ts";
import { settlementsSkipped } from "../../../wizard/stages/civilisations.ts";
import type { ExtensionContext } from "../extensions.ts";
import { makeEntry, useEntryStatus } from "./entryLink.ts";
import { type FeatureData, isSketch, useFeatureData } from "./useFeatures.ts";
import { flyTo, noteFilesMade, setCardTab, setFeaturesUi, useFeaturesUi } from "./store.ts";

const PLACE_WORDS: Record<UserKind, string> = {
  landmark: "Landmark",
  settlement: "Settlement",
  custom: "Custom",
};

export function FeaturesPanel({ ctx }: { ctx: ExtensionContext }) {
  const { session, state, selected: stage } = ctx;
  const ui = useFeaturesUi();
  const data = useFeatureData(state);
  const built = state.frame !== null;
  const featureStage = stage === "landmarks" || stage === "civilisations" || stage === "life";
  const open = ui.open ?? (featureStage || ui.selected !== null);
  const groups = useMemo(() => groupRows(data.rows, ui.filter), [data.rows, ui.filter]);
  const row = data.rows.find((r) => r.id === ui.selected) ?? null;
  const skipped = settlementsSkipped(state.inputs);
  const unnamed = unnamedCount(data.rows);
  const sketch = isSketch(state);
  // The History tab comes once the history exists (the stage has run); the full-size run is still
  // working it out while a sketch stands in for it.
  const ran = state.stages.some((s) => s.id === "civilisations" && s.hasOutputs);
  const events = useMemo(
    () => (sketch ? 0 : historyOf(state.frame?.features ?? [], 1).length),
    [state.frame, sketch],
  );
  const hasHistory = ran && skipped === null;
  const remembered = stage === "planet" ? undefined : ui.tabs[stage];
  const tab: "places" | "history" = !hasHistory
    ? "places"
    : (remembered ?? (stage === "civilisations" ? "history" : "places"));
  const choose = (t: "places" | "history") => {
    if (stage !== "planet") setCardTab(stage, t);
    if (!open) setFeaturesUi({ open: true });
  };

  // Escape puts the "add a place" mode down.
  useEffect(() => {
    if (!ui.placing) return;
    const stop = (e: KeyboardEvent) => e.key === "Escape" && setFeaturesUi({ placing: null });
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [ui.placing]);

  if (!built) return null;

  const tabs: readonly ("places" | "history")[] = hasHistory ? ["places", "history"] : ["places"];
  const move = (e: React.KeyboardEvent<HTMLElement>) => {
    const at = tabs.indexOf(tab);
    let next = at;
    if (e.key === "ArrowRight") next = (at + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    choose(tabs[next]!);
    requestAnimationFrame(() => document.getElementById(`wf-tab-${tabs[next]!}`)?.focus());
  };

  return (
    <section className="wf wf-card" aria-label="Places and history">
      <div className="wf-tabs" role="tablist" aria-label="Places and history" onKeyDown={move}>
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`wf-tab-${t}`}
            aria-selected={tab === t}
            aria-controls="wf-panel"
            tabIndex={tab === t ? 0 : -1}
            onClick={() => choose(t)}
          >
            {t === "places" ? "Places" : "History"}{" "}
            <span className="wf-count">{t === "places" ? data.rows.length : events}</span>
          </button>
        ))}
        <button
          type="button"
          className="wf-fold"
          aria-expanded={open}
          aria-label={open ? "Fold the card" : "Open the card"}
          title={open ? "Fold" : "Open"}
          onClick={() => setFeaturesUi({ open: !open })}
        >
          <Icon icon={ChevronDown} size="sm" />
        </button>
      </div>
      {open && tab === "history" && (
        <div className="wf-body" role="tabpanel" id="wf-panel" aria-labelledby="wf-tab-history">
          {sketch ? (
            <p className="ww-hint" role="status">
              Working out the full history…
            </p>
          ) : (
            <HistoryBody ctx={ctx} />
          )}
        </div>
      )}
      {open && tab === "places" && (
        <div className="wf-body" role="tabpanel" id="wf-panel" aria-labelledby="wf-tab-places">
          {sketch && (stage === "civilisations" || stage === "life") && (
            <p className="ww-hint" role="status">
              Ready in a moment: the {stage === "life" ? "species" : "peoples and their places"} are
              being worked out at full size.
            </p>
          )}
          <p className="ww-hint">
            The places of this world. Pick one to fly the map there, name it, lock it, or link it to
            an entry. Click a dot on the map to pick it; drag the picked one to move it.
          </p>
          <div className="wf-tools">
            <input
              type="search"
              className="wf-filter"
              aria-label="Filter places"
              placeholder="Filter by name or kind"
              value={ui.filter}
              onChange={(e) => setFeaturesUi({ filter: e.target.value })}
            />
            <button
              type="button"
              className="ww-ghost"
              disabled={unnamed === 0}
              title="Gives every place that has no name a made-up one, in one step you can undo"
              onClick={() =>
                void session.edit("Name everything", (d) => {
                  nameAllIn(d, data.rows);
                })
              }
            >
              Name everything{unnamed > 0 ? ` (${unnamed})` : ""}
            </button>
          </div>
          <div className="wf-add" role="group" aria-label="Add a place">
            <span>Add a place</span>
            {USER_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                className="ww-ghost"
                aria-pressed={ui.placing === k}
                onClick={() => setFeaturesUi({ placing: ui.placing === k ? null : k })}
              >
                {PLACE_WORDS[k]}
              </button>
            ))}
          </div>
          {ui.placing && (
            <p className="wf-placing" role="status">
              Click the map to put a {ui.placing === "custom" ? "place" : ui.placing} there. Escape
              stops.
            </p>
          )}
          {skipped && (
            <p className="ww-stale-note" role="status">
              No settlement sites: {skipped}
            </p>
          )}

          {groups.length === 0 && (
            <p className="ww-hint">
              {data.rows.length === 0
                ? "No places yet. Run Landmarks and Civilisations, or add one by hand."
                : "No place matches the filter."}
            </p>
          )}
          {sectionsOf(groups).map((sec) => (
            <section key={sec.id} className="wf-section" aria-label={sec.title}>
              <h3>{sec.title}</h3>
              {sec.groups.map((g) => (
                <details
                  key={g.kind}
                  className="wf-group"
                  open={
                    ui.filter.trim() !== "" || g.rows.some((r) => r.id === ui.selected) || undefined
                  }
                >
                  <summary>
                    {g.title} <span className="wf-count">{g.rows.length}</span>
                  </summary>
                  <ul>
                    {g.rows.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          className={`wf-row${r.id === ui.selected ? " is-picked" : ""}`}
                          aria-pressed={r.id === ui.selected}
                          data-feature-id={r.id}
                          onClick={() => flyTo(r.id, r.position)}
                        >
                          <span>{listLabel(r)}</span>
                          {r.locked && <Icon icon={Lock} size="sm" />}
                          {r.user && <em>yours</em>}
                          {r.entryPath && <em>entry</em>}
                        </button>
                        {r.id === ui.selected && (
                          <FeatureDetail key={r.id} ctx={ctx} row={r} data={data} />
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </section>
          ))}

          {data.hidden.length > 0 && (
            <details className="wf-group">
              <summary>
                Hidden <span className="wf-count">{data.hidden.length}</span>
              </summary>
              <ul>
                {data.hidden.map((h) => (
                  <li key={h.id} className="wf-hidden">
                    <span>{h.name ?? kindWords(h.kind).singular}</span>
                    <button
                      type="button"
                      className="ww-ghost"
                      onClick={() =>
                        void session.edit("Restore a place", (d) => restoreIn(d, h.id))
                      }
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {row && !groups.some((g) => g.rows.some((r) => r.id === row.id)) && (
            <FeatureDetail key={row.id} ctx={ctx} row={row} data={data} />
          )}
        </div>
      )}
    </section>
  );
}

function FeatureDetail({
  ctx,
  row,
  data,
}: {
  ctx: ExtensionContext;
  row: FeatureRow;
  data: FeatureData;
}) {
  const { session, state } = ctx;
  const dialogs = useDialogs();
  const [name, setName] = useState(row.name ?? "");
  const [note, setNote] = useState(row.note);
  useEffect(() => setName(row.name ?? ""), [row.name]);
  useEffect(() => setNote(row.note), [row.note]);
  const feature = data.featureById.get(row.id);

  const commitName = () => {
    if (name.trim() === (row.name ?? "")) return;
    void session.edit("Name a place", (d) => setNameIn(d, row.id, name), `name:${row.id}`);
  };
  const commitNote = () => {
    if (note.trim() === row.note.trim()) return;
    void session.edit("Note on a place", (d) => setNoteIn(d, row.id, note), `note:${row.id}`);
  };

  return (
    <section className="wf-detail" aria-label={`The picked place: ${placeHeading(row)}`}>
      <h3>{placeHeading(row)}</h3>
      <p className="ww-hint">{detailLine(row.kind, row.props)}</p>
      {isSpeciesKind(row.kind) && <SpeciesFacts ctx={ctx} row={row} data={data} />}
      {isCivRow(row) && <CivFacts row={row} data={data} />}
      <div className="wf-name">
        <input
          type="text"
          aria-label="Place name"
          placeholder="No name yet"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(row.name ?? "");
          }}
        />
        <button
          type="button"
          className="ww-ghost"
          title={row.name ? "Another name" : "Make a name"}
          onClick={() => void session.edit("Name a place", (d) => void nameOne(d, row, data.rows))}
        >
          <Icon icon={Dices} size="sm" /> Name
        </button>
      </div>
      <label className="wf-note">
        <span>Notes</span>
        <textarea
          aria-label="Notes"
          rows={3}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={commitNote}
        />
      </label>
      <div className="wf-actions">
        {!row.user && (
          <button
            type="button"
            className="ww-ghost"
            aria-pressed={row.locked}
            disabled={!feature}
            title={
              row.locked
                ? "Locked: it keeps its place and values when the stage runs again"
                : "Lock it so it stays as it is when the stage runs again"
            }
            onClick={() =>
              feature &&
              void session.edit(row.locked ? "Unlock a place" : "Lock a place", (d) =>
                setLockIn(d, feature, !row.locked),
              )
            }
          >
            <Icon icon={row.locked ? Lock : LockOpen} size="sm" /> {row.locked ? "Locked" : "Lock"}
          </button>
        )}
        <button
          type="button"
          className="ww-ghost"
          title={
            row.user
              ? "Removes the place for good (undo brings it back)"
              : "Hides it from now on, even when the stage runs again. It can be restored from Hidden."
          }
          onClick={async () => {
            // Story statements that name this place can no longer be checked once it is gone.
            const used = statementsUsing(state.inputs.story, row.id);
            if (used > 0) {
              const ok = await dialogs.confirm({
                title: `${row.user ? "Delete" : "Hide"} ${placeHeading(row)}?`,
                body: `${used} story ${used === 1 ? "statement uses" : "statements use"} it and will not be checked. You can undo this.`,
                action: row.user ? "Delete" : "Hide",
                danger: true,
              });
              if (!ok) return;
            }
            setFeaturesUi({ selected: null });
            void session.edit(row.user ? "Delete a place" : "Hide a place", (d) =>
              deleteIn(d, row),
            );
          }}
        >
          <Icon icon={Trash2} size="sm" /> {row.user ? "Delete" : "Hide"}
        </button>
        {row.kind === "settlement" && ctx.openSite && (
          <button
            type="button"
            className="ww-ghost"
            data-testid="places-open-site"
            title="Open this place as its own map: the town, its buildings and its years"
            onClick={() => ctx.openSite?.(row.id)}
          >
            Open the town plan
          </button>
        )}
      </div>
      {row.geom === "point" && !row.locked && row.kind !== "holy-site" && (
        <p className="ww-hint">Drag it on the map to move it.</p>
      )}
      <EntryLink ctx={ctx} row={row} data={data} state={state} />
    </section>
  );
}

/** The facts of a state, people, culture, religion, settlement or route, and a settlement's growth. */
function CivFacts({ row, data }: { row: FeatureRow; data: FeatureData }) {
  const pairs = civFactPairs(row, data.rows);
  const growth = row.kind === "settlement" ? growthPoints(row.props) : [];
  return (
    <div className="wf-civ">
      <dl className="wf-facts" aria-label="Facts">
        {pairs.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {growth.length >= 2 && <Growth points={growth} />}
    </div>
  );
}

/** A settlement's people at each moment of the history, as a small line. */
function Growth({ points }: { points: { year: number; pop: number }[] }) {
  const w = 220;
  const h = 44;
  const pad = 4;
  const x0 = points[0]!.year;
  const x1 = points[points.length - 1]!.year;
  const top = Math.max(1, ...points.map((p) => p.pop));
  const at = (p: { year: number; pop: number }): [number, number] => [
    pad + ((p.year - x0) / Math.max(1, x1 - x0)) * (w - 2 * pad),
    h - pad - (p.pop / top) * (h - 2 * pad),
  ];
  const line = points.map((p) => at(p).join(",")).join(" ");
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return (
    <figure className="wf-growth">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`People over time: ${peopleText(first.pop)} in ${yearLabel(first.year)}, ${peopleText(last.pop)} ${last.year === 0 ? "now" : `in ${yearLabel(last.year)}`}`}
      >
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" />
        {points.map((p) => {
          const [x, y] = at(p);
          return <circle key={p.year} cx={x} cy={y} r="2.2" fill="currentColor" />;
        })}
      </svg>
      <figcaption>
        People: {peopleText(first.pop)} in {yearLabel(first.year)}, {peopleText(last.pop)}{" "}
        {last.year === 0 ? "now" : yearLabel(last.year)}
      </figcaption>
    </figure>
  );
}

/** What a picked species is: its food chain, build and range, and a way to paint the range. */
function SpeciesFacts({
  ctx,
  row,
  data,
}: {
  ctx: ExtensionContext;
  row: FeatureRow;
  data: FeatureData;
}) {
  const lines = speciesFacts(row, data.rows);
  const empty = row.props["empty"] === true;
  return (
    <div className="wf-species">
      <ul className="ww-hint">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {empty && (
        <p className="ww-life-warn" role="status">
          No place in this world fits its conditions. Widen them in the Life controls, or paint its
          range by hand.
        </p>
      )}
      {ctx.selected === "life" ? (
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            setTools({ lifeLayer: rangeLayer(row.id), brushOn: true });
            ctx.setView("life");
          }}
        >
          Paint its range
        </button>
      ) : (
        <p className="ww-hint">
          To paint its range, pick Life in the pipeline and turn on the brush.
        </p>
      )}
    </div>
  );
}

function EntryLink({
  ctx,
  row,
  data,
  state,
}: {
  ctx: ExtensionContext;
  row: FeatureRow;
  data: FeatureData;
  state: ExtensionContext["state"];
}) {
  const { session } = ctx;
  const work = useProjectWork();
  const keys = useDeviceKeys().keys;
  const hasKey = Object.keys(keys).length > 0;
  const [again, setAgain] = useState(0);
  const status = useEntryStatus(work, row.entryPath, again);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<string[] | null>(null);

  const frame = state.frame;
  const world = useMemo(
    () => (frame ? worldOf(makeGrid(frame.n), frame.rasters, state.inputs.planet.seaLevelM) : null),
    [frame, state.inputs.planet.seaLevelM],
  );
  const path = row.name ? entryPathFor(row.name) : null;
  const facts = useMemo(
    () => (world ? featureFacts(row, world, data.rows, state.inputs.planet.radiusEarth) : []),
    [world, row, data.rows, state.inputs.planet.radiusEarth],
  );

  async function create(paragraphs?: string[]) {
    if (!path || !row.name || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const text = entryText({
        title: row.name,
        row,
        facts,
        worldName: state.name,
        ...(paragraphs ? { paragraphs } : {}),
      });
      const result = await makeEntry(work, path, text);
      if (result === "made") noteFilesMade(1);
      await session.edit("Link to an entry", (d) => setEntryIn(d, row.id, path));
      setAgain((n) => n + 1);
      setDraft(null);
      setMessage(
        result === "made"
          ? `Made the entry ${path}. It is waiting in your unsaved changes.`
          : `An entry at ${path} was already there, so the place is linked to it and nothing was written.`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The entry could not be made.");
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    if (!row.name || busy) return;
    setBusy(true);
    setProblem("");
    setMessage("");
    try {
      const { draft: d } = await work.api.draftPlaceEntry({
        world: state.name,
        name: row.name,
        kind: kindWords(row.kind).singular.toLowerCase(),
        facts: facts.filter((f) => !f.startsWith("Near: ")).slice(0, 30),
        neighbours: nearbyFacts(row, data.rows, 6371 * state.inputs.planet.radiusEarth, 6),
        note: row.note,
      });
      setDraft(d.paragraphs);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The draft could not be made.");
    } finally {
      setBusy(false);
    }
  }

  const unlink = () => {
    setMessage("");
    void session.edit("Unlink an entry", (d) => setEntryIn(d, row.id, null));
  };

  return (
    <fieldset className="wf-entry">
      <legend>Encyclopedia entry</legend>
      {row.entryPath ? (
        <div className="wf-linked">
          {status === "missing" ? (
            <>
              <p role="status">
                The entry <b>{row.entryPath}</b> was deleted.
              </p>
              <div className="wf-actions">
                <button type="button" className="ww-ghost" onClick={unlink}>
                  Unlink it
                </button>
                <ActionButton
                  className="ww-ghost"
                  disabled={busy || !path}
                  onClick={() => void create()}
                >
                  Make it again
                </ActionButton>
              </div>
            </>
          ) : (
            <>
              <p>
                Linked to <b>{row.entryPath}</b>
                {status === "checking" ? " …" : ""}
              </p>
              <div className="wf-actions">
                <Link className="wf-open" to={entryUrl(row.entryPath)}>
                  Open entry
                </Link>
                <button type="button" className="ww-ghost" onClick={unlink}>
                  Unlink
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="ww-seg" role="group" aria-label="Entry choice">
            <button type="button" aria-pressed={!draft}>
              No entry
            </button>
            <ActionButton
              disabled={!path || busy}
              title={path ? "A skeleton entry with a few facts from the world" : "Name it first"}
              onClick={() => void create()}
            >
              Make an entry
            </ActionButton>
            <ActionButton
              aria-pressed={!!draft}
              disabled={!path || busy || !hasKey}
              title={
                !hasKey
                  ? "Needs an AI key set up on this device (Settings)"
                  : path
                    ? "The AI writes a short entry from the facts; you accept or discard it"
                    : "Name it first"
              }
              onClick={() => void ask()}
            >
              Draft with AI
            </ActionButton>
          </div>
          {!path && <p className="ww-hint">Give it a name to be able to make an entry of it.</p>}
        </>
      )}
      {draft && (
        <div className="wf-draft" role="group" aria-label="AI draft">
          <p className="ww-hint">
            The AI wrote this. Change it if you like, then accept or discard.
          </p>
          <textarea
            aria-label="AI draft"
            rows={7}
            value={draft.join("\n\n")}
            onChange={(e) => setDraft(e.target.value.split(/\n{2,}/).filter((p) => p.trim()))}
          />
          <div className="wf-actions">
            <button type="button" className="ww-ghost" onClick={() => setDraft(null)}>
              Discard
            </button>
            <ActionButton
              className="primary"
              disabled={busy || draft.length === 0}
              onClick={() => void create(draft)}
            >
              Accept as an entry
            </ActionButton>
          </div>
        </div>
      )}
      {message && (
        <p className="wf-message" role="status">
          {message}
        </p>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </fieldset>
  );
}
