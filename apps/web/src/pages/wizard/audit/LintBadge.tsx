/** The Checks button with its count, in the header of every level. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Eye, ListChecks, OctagonX, TriangleAlert } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import type { Severity } from "../../../wizard/audit/index.ts";
import { useAuditUi } from "./auditStore.tsx";

/** One icon for each way of being wrong, so the three differ in shape and not in colour alone. */
export function SeverityIcon({ severity }: { severity: Severity }) {
  return (
    <Icon
      icon={severity === "problem" ? OctagonX : severity === "warning" ? TriangleAlert : Eye}
      size="sm"
      className="ww-sev-icon"
    />
  );
}

/**
 * `surface`: on the surface the badge sits in the row of the seed, undo and redo. On a phone it is
 * the icon alone, with the count in a small circle, so there is a count on the screen used most.
 */
export function LintBadge({ surface = false }: { surface?: boolean }) {
  const ui = useAuditUi();
  if (!ui) return null;
  const { count, worst } = ui.run.badge;
  const problems = ui.run.open.filter((f) => f.severity === "problem").length;
  const said =
    count === 0
      ? "Checks: all clear"
      : `Checks: ${count} ${count === 1 ? "thing" : "things"} to look at${
          problems > 0 ? `, ${problems} cannot be true` : ""
        }`;
  const checking = ui.run.running && ui.run.all.length === 0 && ui.run.ms === null;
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
        {checking ? (
          "…"
        ) : count === 0 ? (
          <Icon icon={Check} size="sm" />
        ) : (
          <>
            {worst && <SeverityIcon severity={worst} />}
            {count}
          </>
        )}
      </b>
    </button>
  );
}

/**
 * On a phone the badge floats over the map's corner (inside the map, so it adds no row to the header
 * or the toolbar and takes nothing from the map's height).
 */
export function MapCornerBadge() {
  const [map, setMap] = useState<Element | null>(null);
  useEffect(() => {
    const found = document.querySelector(".ww-center .ww-map");
    if (found !== map) setMap(found);
  });
  return map ? createPortal(<LintBadge surface />, map) : null;
}
