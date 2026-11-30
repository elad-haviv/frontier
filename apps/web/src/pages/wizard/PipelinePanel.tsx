/**
 * The pipeline: all eleven stages in order, each with its status. The stages that are built can be
 * selected, locked and run; the rest are listed greyed with "Later". On a desktop it is a column;
 * on a phone it is a strip of chips above the selected stage's controls.
 */
import { Lock, LockOpen } from "lucide-react";
import type { StageId } from "../../wizard/index.ts";
import type { StageRow } from "../../wizard/engine/index.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { STATUS_HELP, STATUS_WORDS } from "./viewModel.ts";

export function StatusChip({ row }: { row: StageRow }) {
  // Locked with nothing built yet reads as empty: the lock icon beside it says the rest.
  const status = row.status;
  return (
    <span className={`ww-chip is-${status}`} title={STATUS_HELP[status]} data-status={status}>
      <i aria-hidden="true" />
      {STATUS_WORDS[status]}
    </span>
  );
}

export function PipelinePanel({
  stages,
  selected,
  onSelect,
  onToggleLock,
  busy,
}: {
  stages: StageRow[];
  selected: StageId | "planet" | null;
  onSelect: (id: StageId) => void;
  onToggleLock: (id: StageId) => void;
  busy: boolean;
}) {
  return (
    <nav className="ww-pipeline" aria-label="Pipeline">
      <h2>Pipeline</h2>
      <ol>
        {stages.map((s) =>
          s.built ? (
            <li key={s.id} className={`ww-stage${selected === s.id ? " is-selected" : ""}`}>
              <button
                type="button"
                className="ww-stage-pick"
                aria-current={selected === s.id ? "step" : undefined}
                aria-label={`${s.number} ${s.title}`}
                onClick={() => onSelect(s.id)}
              >
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-stage-title">{s.title}</span>
                <StatusChip row={s} />
              </button>
              <button
                type="button"
                className="ww-lock"
                aria-pressed={s.locked}
                aria-label={`Lock ${s.title}`}
                title={s.locked ? "Locked: running everything leaves it alone" : "Lock this stage"}
                disabled={busy}
                onClick={() => onToggleLock(s.id)}
              >
                <Icon icon={s.locked ? Lock : LockOpen} size="sm" />
              </button>
              {s.status === "stale" && s.reason && <p className="ww-reason">{s.reason}</p>}
            </li>
          ) : (
            <li key={s.id} className="ww-stage is-later" title="Comes in a later version">
              <span className="ww-stage-pick" aria-disabled="true">
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-stage-title">{s.title}</span>
                <span className="ww-chip is-later">Later</span>
              </span>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
