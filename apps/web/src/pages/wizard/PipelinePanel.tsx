/**
 * The pipeline: all eleven stages in order, each with its status. The stages that are built can be
 * selected, locked and run; the rest are listed greyed as "Coming later". On a desktop it is a
 * column of two-line rows; on a phone it is one row of numbered circles under the map, coloured
 * by status, with the selected stage named below them.
 */
import { Lock, LockOpen } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { StageId } from "../../wizard/index.ts";
import type { StageRow } from "../../wizard/engine/index.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { onRovingKey } from "./Seg.tsx";
import { type RowStatus, STATUS_HELP, STATUS_WORDS } from "./viewModel.ts";

export function StatusChip({ row, status = row.status }: { row: StageRow; status?: RowStatus }) {
  return (
    <span className={`ww-chip is-${status}`} title={STATUS_HELP[status]} data-status={status}>
      <i aria-hidden="true" />
      <span className="ww-chip-word">{STATUS_WORDS[status]}</span>
    </span>
  );
}

/**
 * "Given": the author brought it; "Inferred": worked out from something the author brought. Both
 * say what they mean in a tooltip, and the card of what was brought says it in words.
 */
export function GivenChip({ how }: { how: "given" | "inferred" | undefined }) {
  if (!how) return null;
  return (
    <span
      className={`ww-given is-${how}`}
      data-given={how}
      title={
        how === "given"
          ? "Given: you brought this. It is kept exactly and locked; no run changes it."
          : "Inferred: worked out from something you brought, like the coast read from your height map."
      }
    >
      {how === "given" && <Icon icon={Lock} size="sm" />}
      {how === "given" ? "Given" : "Inferred"}
    </span>
  );
}

const KEY: RowStatus[] = ["empty", "generated", "edited", "stale", "locked"];

/** What each status looks like and means: the same dots and shapes as the rows, said in words. */
export function StatusKey({ showOff }: { showOff?: boolean }) {
  return (
    <ul className="ww-status-key" aria-label="What the statuses mean">
      {(showOff ? [...KEY, "off" as const] : KEY).map((k) => (
        <li key={k} title={STATUS_HELP[k]}>
          <span className={`ww-chip is-${k}`}>
            <i aria-hidden="true" />
            <span className="ww-chip-word">{STATUS_WORDS[k]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The reason a row gives for being out of date: in full for the cause and the picked stage. */
function reasonOf(s: StageRow, stages: StageRow[], selected: boolean): string | null {
  if (s.status !== "stale" || !s.reason) return null;
  const downstream = s.deps.some((d) => stages.find((r) => r.id === d)?.status === "stale");
  return selected || !downstream ? s.reason : null;
}

/** A tool that works across the stages (travel times, story constraints, regions). */
export interface CrossRow {
  id: string;
  title: string;
  /** A short count or state beside the title ("2 fail"). */
  badge?: string | undefined;
  selected: boolean;
  /** A way out, not a tool to switch to (it has no pressed state). */
  action?: boolean;
  onClick: () => void;
}

/** The tools across the stages: under the stages on a wide screen, in the foot row on a phone. */
export function CrossLayers({ rows, phone }: { rows: readonly CrossRow[]; phone?: boolean }) {
  if (rows.length === 0) return null;
  return (
    <div
      className={`ww-cross${phone ? " is-phone" : ""}`}
      role="group"
      aria-label="Across the world"
    >
      {!phone && <h3>Across the world</h3>}
      <ul onKeyDown={onRovingKey}>
        {rows.map((r, i) => (
          <li key={r.id}>
            <button
              type="button"
              data-roving=""
              data-cross={r.id}
              className={`ww-cross-pick${r.selected ? " is-selected" : ""}`}
              aria-pressed={r.action ? undefined : r.selected}
              tabIndex={r.selected || (i === 0 && !rows.some((x) => x.selected)) ? 0 : -1}
              onClick={r.onClick}
            >
              <span>{r.title}</span>
              {r.badge && <span className="ww-cross-badge">{r.badge}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PipelinePanel({
  stages,
  selected,
  onSelect,
  onToggleLock,
  busy,
  phone,
  onPlanet,
  cross,
  platesOff,
  given,
  card,
  cardLabel = "Planet card",
}: {
  /** What the button that opens the body's card says ("Moon card" on a moon). */
  cardLabel?: string;
  /** Stages the author brought (adopting a world): given, or worked out from a given. */
  given?: ReadonlyMap<string, "given" | "inferred">;
  /** The card that lists everything the author brought (adopted worlds only). */
  card?: ReactNode;
  /** The optional Tectonic plates stage is turned off in this world: its row says so. */
  platesOff?: boolean;
  stages: StageRow[];
  selected: StageId | "planet" | null;
  onSelect: (id: StageId) => void;
  onToggleLock: (id: StageId) => void;
  busy: boolean;
  phone: boolean;
  /** Opens the planet card (on a phone, where the breadcrumb that does it is not shown). */
  onPlanet: () => void;
  /** Tools across the stages, listed under them. */
  cross?: readonly CrossRow[];
}) {
  const built = stages.filter((s) => s.built);
  const later = stages.filter((s) => !s.built);
  const stop = built.some((s) => s.id === selected) ? selected : built[0]?.id;
  const picked = stages.find((s) => s.id === selected);
  const statusOf = (s: StageRow): RowStatus => (platesOff && s.id === "plates" ? "off" : s.status);

  // On a phone the dots are one row that scrolls: the picked one is brought into view.
  const dots = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!phone) return;
    dots.current
      ?.querySelector<HTMLElement>('[aria-current="step"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [phone, selected]);

  const lock = (s: StageRow, tabIndex?: number) => (
    <button
      type="button"
      className="ww-lock"
      aria-pressed={s.locked}
      aria-label={`Lock ${s.title}`}
      title={s.locked ? "Locked: running everything leaves it alone" : "Lock this stage"}
      disabled={busy}
      tabIndex={tabIndex}
      onClick={() => onToggleLock(s.id)}
    >
      <Icon icon={s.locked ? Lock : LockOpen} size="sm" />
    </button>
  );

  // A stage that does not apply to this world (a moon has no rivers) says why, in plain words.
  const notHere = (s: StageRow) => (
    <li key={s.id} className="ww-stage is-unavailable" data-unavailable={s.id}>
      <span className="ww-stage-pick" aria-disabled="true">
        <b className="ww-num" aria-hidden="true">
          {s.number}
        </b>
        <span className="ww-stage-title">{s.title}</span>
        <span className="ww-chip is-later">
          <span className="ww-chip-word">Not for this world</span>
        </span>
        <span className="ww-why">{s.unavailable}</span>
      </span>
    </li>
  );

  const laterRow = (s: StageRow) =>
    s.unavailable ? (
      notHere(s)
    ) : (
      <li key={s.id} className="ww-stage is-later" title="Comes in a later version">
        <span className="ww-stage-pick" aria-disabled="true">
          <b className="ww-num" aria-hidden="true">
            {s.number}
          </b>
          <span className="ww-stage-title">{s.title}</span>
          <span className="ww-chip is-later">
            <span className="ww-chip-word">Coming later</span>
          </span>
        </span>
      </li>
    );

  if (phone) {
    return (
      <nav className="ww-pipeline is-phone" aria-label="Pipeline">
        <h2 className="ww-sr">Pipeline</h2>
        <ol className="ww-dots" ref={dots} onKeyDown={onRovingKey}>
          {built.map((s) => (
            <li
              key={s.id}
              data-status={statusOf(s)}
              className={`ww-stage${selected === s.id ? " is-selected" : ""}`}
            >
              <button
                type="button"
                className="ww-stage-pick"
                data-roving=""
                tabIndex={s.id === stop ? 0 : -1}
                aria-current={selected === s.id ? "step" : undefined}
                aria-label={
                  statusOf(s) === "off"
                    ? `${s.number}, ${s.title}, off, optional`
                    : `${s.number} ${s.title}, ${STATUS_WORDS[s.status]}`
                }
                onClick={() => onSelect(s.id)}
              >
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-sr-text">{s.title}</span>
                <StatusChip row={s} status={statusOf(s)} />
              </button>
            </li>
          ))}
          {/* Still listed, for a screen reader, so the pipeline reads whole. */}
          {later
            .filter((s) => !s.unavailable)
            .map((s) => (
              <li
                key={s.id}
                className="ww-stage is-later ww-sr-text"
                title="Comes in a later version"
              >
                {s.number} {s.title}, coming later
                <span className="ww-chip is-later">Coming later</span>
              </li>
            ))}
        </ol>
        {later.some((s) => s.unavailable) && (
          // Seven rows of "not for this world" would push the map's controls off a phone's screen.
          <details className="ww-not-here-fold" data-testid="not-here-fold">
            <summary>{later.filter((s) => s.unavailable).length} stages not for this world</summary>
            <ul className="ww-not-here" aria-label="Stages that are not for this world">
              {later.filter((s) => s.unavailable).map(notHere)}
            </ul>
          </details>
        )}
        <div className="ww-dots-foot">
          <StatusFold showOff={!!platesOff} />
          {later.some((s) => !s.unavailable) && (
            <span className="ww-later-count">
              +{later.filter((s) => !s.unavailable).length} later
            </span>
          )}
          <button type="button" className="ww-ghost ww-planet-button" onClick={onPlanet}>
            {cardLabel}
          </button>
        </div>
        {cross && <CrossLayers rows={cross} phone />}
        {card}
        {picked && (
          <div className="ww-picked">
            <p>
              <b>
                {picked.number}. {picked.title}
              </b>
              <span className="ww-picked-status">
                {STATUS_WORDS[statusOf(picked)]}
                {given?.get(picked.id) === "given" ? " · Given by you" : ""}
                {given?.get(picked.id) === "inferred" ? " · Inferred from what you gave" : ""}
                {statusOf(picked) !== "off" && reasonOf(picked, stages, true)
                  ? ` · ${reasonOf(picked, stages, true)}`
                  : ""}
              </span>
            </p>
            {lock(picked)}
          </div>
        )}
      </nav>
    );
  }

  return (
    <nav className="ww-pipeline" aria-label="Pipeline">
      {card}
      <h2>Pipeline</h2>
      <StatusKey showOff={!!platesOff} />
      <ol onKeyDown={onRovingKey}>
        {stages.map((s) => {
          if (!s.built) return laterRow(s);
          const isSel = selected === s.id;
          const status = statusOf(s);
          const reason = status === "off" ? null : reasonOf(s, stages, isSel);
          return (
            <li
              key={s.id}
              data-status={status}
              className={`ww-stage${isSel ? " is-selected" : ""}`}
            >
              <button
                type="button"
                className="ww-stage-pick"
                data-roving=""
                tabIndex={s.id === stop ? 0 : -1}
                aria-current={isSel ? "step" : undefined}
                aria-label={`${s.number} ${s.title}, ${STATUS_WORDS[status]}`}
                onClick={() => onSelect(s.id)}
              >
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-stage-title">{s.title}</span>
                <span className="ww-stage-sub">
                  <StatusChip row={s} status={status} />
                  <GivenChip how={given?.get(s.id)} />
                  {reason && <span className="ww-reason">{reason}</span>}
                </span>
              </button>
              {lock(s, isSel ? 0 : -1)}
            </li>
          );
        })}
      </ol>
      {cross && <CrossLayers rows={cross} />}
    </nav>
  );
}

/** On a phone the key is folded away, a tap from being read. */
function StatusFold({ showOff }: { showOff: boolean }) {
  return (
    <details className="ww-key-fold">
      <summary>What the dots mean</summary>
      <StatusKey showOff={showOff} />
    </details>
  );
}
