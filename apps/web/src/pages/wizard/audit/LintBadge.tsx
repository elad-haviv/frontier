/** The World-lint button with its count, in the header of every level. */
import { ListChecks } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useAuditUi } from "./auditStore.tsx";

/**
 * `surface`: the header of the surface has no room for it on a phone, where the same count and the
 * same panel are the "World-lint" row under the pipeline.
 */
export function LintBadge({ surface = false }: { surface?: boolean }) {
  const ui = useAuditUi();
  if (!ui) return null;
  const { count, worst } = ui.run.badge;
  const said =
    count === 0
      ? "World-lint: nothing to report"
      : `World-lint: ${count} ${count === 1 ? "thing" : "things"} to look at`;
  return (
    <button
      type="button"
      className={`ww-lint-badge${surface ? " is-on-surface" : ""}${worst ? ` is-${worst}` : ""}${ui.open ? " is-open" : ""}`}
      aria-label={said}
      aria-expanded={ui.open}
      aria-controls="ww-audit-panel"
      title={said}
      data-testid="lint-badge"
      data-count={count}
      onClick={() => ui.setOpen(!ui.open)}
    >
      <Icon icon={ListChecks} size="sm" />
      <span className="ww-lint-word">Checks</span>
      <b className="ww-lint-count" aria-hidden="true">
        {ui.run.running && ui.run.all.length === 0 ? "…" : count}
      </b>
    </button>
  );
}
