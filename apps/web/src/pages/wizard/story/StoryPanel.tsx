/**
 * The story-constraint layer: facts the story needs ("from the capital to the port takes about
 * three weeks by ship in winter"), checked against the world. Each one says whether it holds, and
 * when it fails, why and what could be changed: another way of travelling, season or place, a
 * different number (those change the statement, and are written down as "bent"), and changes to
 * the world (a road), which are only proposals. Used on the surface and in a region.
 */
import { BIOMES, BIOME_KINDS } from "@frontier/schema";
import { Check as CheckIcon, CircleHelp, X } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  COMPARISONS,
  COMPARISON_WORDS,
  type Constraint,
  type TravelConstraint,
  type TravelPlace,
  type TravelWorld,
  type Verdict,
  MODE_INFO,
  SEASONS,
  SEASON_TITLES,
  TRAVEL_MODES,
  applyFix,
  refOf,
  statementText,
  tally,
} from "../../../wizard/travel/index.ts";
import { newConstraintId } from "../../../wizard/region/edits.ts";
import { PlacePick } from "./PlacePick.tsx";
import { type StoryUi, setStoryUi } from "./store.ts";

export type EditList = (
  label: string,
  fn: (list: Constraint[]) => Constraint[],
  key?: string,
) => void;

const STATUS_WORD = { holds: "Holds", fails: "Fails", unknown: "Cannot be checked" } as const;

function StatusMark({ status }: { status: Verdict["status"] }) {
  return (
    <span className={`st-status is-${status}`}>
      {status === "holds" ? (
        <Icon icon={CheckIcon} size="sm" />
      ) : status === "fails" ? (
        <Icon icon={X} size="sm" />
      ) : (
        <Icon icon={CircleHelp} size="sm" />
      )}
      <span>{STATUS_WORD[status]}</span>
    </span>
  );
}

function Editor({
  c,
  places,
  edit,
}: {
  c: Constraint;
  places: readonly TravelPlace[];
  edit: EditList;
}) {
  const set = (patch: Partial<Constraint>, label = "Change a story statement", key?: string) =>
    edit(
      label,
      (list) =>
        list.map((x) => (x.id === c.id ? ({ ...x, ...patch, bent: undefined } as Constraint) : x)),
      key,
    );
  if (c.kind === "travel") {
    return (
      <div className="st-editor">
        <PlacePick
          label="From"
          value={c.from}
          places={places}
          onChange={(r) => r && set({ from: r })}
        />
        <PlacePick label="To" value={c.to} places={places} onChange={(r) => r && set({ to: r })} />
        <div className="st-row">
          <label>
            Way of travelling
            <select
              value={c.mode}
              onChange={(e) => set({ mode: e.target.value as TravelConstraint["mode"] })}
            >
              {TRAVEL_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_INFO[m].title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Season
            <select
              value={c.season}
              onChange={(e) => set({ season: e.target.value as TravelConstraint["season"] })}
            >
              {SEASONS.map((s) => (
                <option key={s} value={s}>
                  {SEASON_TITLES[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="st-row">
          <label>
            It takes
            <select
              value={c.cmp}
              onChange={(e) => set({ cmp: e.target.value as TravelConstraint["cmp"] })}
            >
              {COMPARISONS.map((k) => (
                <option key={k} value={k}>
                  {COMPARISON_WORDS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Days
            <input
              type="number"
              min={0.5}
              max={3650}
              step={0.5}
              value={c.days}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0.5)
                  set({ days: v }, "Change a story statement", `story:${c.id}:days`);
              }}
            />
          </label>
        </div>
      </div>
    );
  }
  return (
    <div className="st-editor">
      <PlacePick
        label="Place"
        value={c.place}
        places={places}
        onChange={(r) => r && set({ place: r })}
      />
      <div className="st-row">
        <label>
          Kind of ground
          <select value={c.biome} onChange={(e) => set({ biome: e.target.value })}>
            {BIOME_KINDS.filter((k) => k !== "ocean").map((k) => (
              <option key={k} value={k}>
                {BIOMES[k].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Within (km)
          <input
            type="number"
            min={1}
            max={20000}
            step={10}
            value={c.km}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 1)
                set({ km: v }, "Change a story statement", `story:${c.id}:km`);
            }}
          />
        </label>
      </div>
    </div>
  );
}

export function StoryPanel({
  level,
  constraints,
  world,
  places,
  verdicts,
  detail,
  ui,
  edit,
}: {
  level: "surface" | "region";
  constraints: readonly Constraint[];
  world: TravelWorld | null;
  places: readonly TravelPlace[];
  verdicts: ReadonlyMap<string, Verdict>;
  /** The open statement's verdict with what could be changed. */
  detail: Verdict | null;
  ui: StoryUi;
  edit: EditList;
}) {
  const t = tally(verdicts.values());
  const addTravel = () => {
    const a = ui.a ? ui.a : places[0] ? refOf(places[0]) : null;
    const b = ui.b ? ui.b : places[1] ? refOf(places[1]) : null;
    if (!a || !b) return;
    const id = newConstraintId(constraints);
    edit("Add a story statement", (list) => [
      ...list,
      {
        id,
        kind: "travel",
        from: a,
        to: b,
        mode: ui.mode,
        season: ui.season,
        cmp: "atMost",
        days: 10,
      },
    ]);
    setStoryUi({ open: id, focus: id });
  };
  const addNear = () => {
    const p = ui.a ? ui.a : places[0] ? refOf(places[0]) : null;
    if (!p) return;
    const id = newConstraintId(constraints);
    edit("Add a story statement", (list) => [
      ...list,
      { id, kind: "near", place: p, biome: "jungle", km: 300 },
    ]);
    setStoryUi({ open: id, focus: id });
  };
  const remove = (id: string) => {
    edit("Remove a story statement", (list) => list.filter((c) => c.id !== id));
    if (ui.open === id || ui.focus === id) setStoryUi({ open: null, focus: null });
  };
  return (
    <section className="ww-controls st-panel" aria-labelledby="st-story-h">
      <h2 id="st-story-h" tabIndex={-1}>
        Story constraints
      </h2>
      <p className="ww-hint">
        Facts the story needs, such as &ldquo;from the capital to the port takes about three weeks
        by ship&rdquo;. The wizard checks each against the {level === "region" ? "region" : "world"}
        , says which hold and which fail and why, and offers what could be changed. A fix changes
        the statement, and says so; a change to the world is only ever a proposal. Nothing in the
        world is changed.
      </p>
      {!world && (
        <p className="ww-stale-note">
          Build the world first: heights, water and biomes are needed to check anything.
        </p>
      )}
      <div className="st-add" role="group" aria-label="Add a statement">
        <button
          type="button"
          className="ww-ghost"
          disabled={places.length < 2}
          onClick={addTravel}
          title={places.length < 2 ? "Needs two places on the map" : undefined}
        >
          Add: travel time
        </button>
        <button type="button" className="ww-ghost" disabled={places.length < 1} onClick={addNear}>
          Add: near a kind of ground
        </button>
      </div>
      {constraints.length === 0 ? (
        <p className="ww-hint st-empty">
          No statements yet. Add one, or make one from the travel tool.
        </p>
      ) : (
        <>
          <p className="st-tally" role="status" data-testid="story-tally">
            {t.holds} hold{t.holds === 1 ? "s" : ""} · {t.fails} fail{t.fails === 1 ? "s" : ""}
            {t.unknown > 0 ? ` · ${t.unknown} cannot be checked` : ""}
          </p>
          <ul className="st-list" aria-label="Story statements">
            {constraints.map((c) => {
              const v = verdicts.get(c.id);
              const open = ui.open === c.id;
              const d = open && detail?.id === c.id ? detail : null;
              return (
                <li
                  key={c.id}
                  className={`st-item is-${v?.status ?? "unknown"}`}
                  data-status={v?.status ?? "unknown"}
                >
                  <button
                    type="button"
                    className="st-item-head"
                    aria-expanded={open}
                    onClick={() =>
                      setStoryUi(
                        open
                          ? { open: null, focus: null }
                          : { open: c.id, focus: c.id, picking: null },
                      )
                    }
                  >
                    <StatusMark status={v?.status ?? "unknown"} />
                    <span className="st-text">{statementText(c)}</span>
                    <span className="st-sum">{v?.summary ?? ""}</span>
                  </button>
                  {c.bent && (
                    <p className="st-bent">
                      <b>Bent:</b> {c.bent}
                    </p>
                  )}
                  {open && (
                    <div className="st-item-body">
                      {v && v.why.length > 0 && (
                        <ul className="st-why" aria-label="Why it does not hold">
                          {v.why.map((w) => (
                            <li key={w}>{w}</li>
                          ))}
                        </ul>
                      )}
                      {d && d.fixes.length > 0 && (
                        <div className="st-fixes">
                          <h3>What could change</h3>
                          <ul>
                            {d.fixes.map((f) => (
                              <li key={f.id} className={f.patch ? "" : "is-proposal"}>
                                <span>{f.text}</span>
                                {f.patch ? (
                                  <button
                                    type="button"
                                    className="ww-ghost"
                                    onClick={() =>
                                      edit("Apply a fix to a story statement", (list) =>
                                        list.map((x) => (x.id === c.id ? applyFix(x, f) : x)),
                                      )
                                    }
                                  >
                                    Apply
                                  </button>
                                ) : (
                                  <span className="st-tag">Proposal only</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {d && v?.status === "fails" && d.fixes.length === 0 && (
                        <p className="ww-hint">
                          Nothing simple would make it hold. Change the statement, or the world.
                        </p>
                      )}
                      <details className="st-edit" open={v?.status === "unknown"}>
                        <summary>Edit the statement</summary>
                        <Editor c={c} places={places} edit={edit} />
                      </details>
                      <div className="st-actions">
                        <button
                          type="button"
                          className="ww-ghost"
                          aria-pressed={ui.focus === c.id}
                          onClick={() => setStoryUi({ focus: ui.focus === c.id ? null : c.id })}
                        >
                          {ui.focus === c.id
                            ? "Hide the way on the map"
                            : "Show the way on the map"}
                        </button>
                        <button type="button" className="ww-ghost" onClick={() => remove(c.id)}>
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="ww-hint st-later">
        <b>Coming later:</b> statements about borders, peoples and sizes (&ldquo;a desert empire
        next to a jungle&rdquo;), a solver that tunes the world&rsquo;s own settings or adds an
        anomaly to satisfy a statement, and sending proposals up to the surface map.
      </p>
    </section>
  );
}
