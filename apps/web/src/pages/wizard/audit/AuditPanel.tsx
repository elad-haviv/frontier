/**
 * World-lint: the panel that lists what the world says against itself, reachable from every level.
 * Each finding says where, what, why, how serious, and offers the author's choices: accept it as it
 * is, mark it intentional (a myth, the author's will), let the wizard fix it (one undoable step), or go
 * to the place. Nothing here changes the world until a button is pressed.
 */
import { Check, ChevronDown, ChevronRight, Download, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  AUDIT_KINDS,
  AUDIT_LEVELS,
  AUDIT_RULES,
  type AuditKind,
  type AuditLevel,
  type Finding,
  KIND_TITLES,
  LEVEL_TITLES,
  SEVERITY_TITLES,
  type Severity,
  type Where,
  applyFix,
  countBy,
  filterFindings,
  markFinding,
  reportCsv,
  reportMarkdown,
  rulesOff,
  setRuleOff,
  unmarkFinding,
} from "../../../wizard/audit/index.ts";
import type { WorldInputs } from "../../../wizard/index.ts";
import type { WizardSession } from "../session.ts";
import type { AuditRun } from "./auditStore.tsx";
import "./audit.css";

const SEVERITY_WORDS: Record<Severity, string> = {
  problem: "Cannot be true",
  warning: "Probably not meant",
  note: "Worth a look",
};

export function AuditPanel({
  session,
  run,
  inputs,
  worldName,
  built,
  waiting,
  onClose,
  onGo,
  onPlaceWaiting,
  onSaveEntry,
}: {
  session: WizardSession;
  run: AuditRun;
  inputs: WorldInputs;
  worldName: string;
  built: boolean;
  /** Places the author named that wait for a position. */
  waiting: number;
  onClose: () => void;
  onGo: (where: Where) => void;
  onPlaceWaiting: () => void;
  /** Keeps the report as an entry of the library (absent where that is not possible). */
  onSaveEntry?: (text: string) => Promise<string>;
}) {
  const [level, setLevel] = useState<AuditLevel | "">("");
  const [kind, setKind] = useState<AuditKind | "">("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const [openKey, setOpenKey] = useState("");
  const [why, setWhy] = useState<{ key: string; text: string } | null>(null);
  const [note, setNote] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const off = rulesOff(inputs);
  const shown = useMemo(
    () =>
      filterFindings(run.open, {
        level: level || undefined,
        kind: kind || undefined,
        severity: severity || undefined,
      }),
    [run.open, level, kind, severity],
  );
  const byLevel = useMemo(() => countBy(run.open, (f) => f.level), [run.open]);
  const byKind = useMemo(() => countBy(run.open, (f) => f.kind), [run.open]);

  useEffect(() => head.current?.focus(), []);
  // Escape closes it from anywhere on the page (the focus may have been on a button that went away).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const fix = (f: Finding) =>
    void session.edit(`Audit: ${f.fix?.label ?? "fix"}`, (d) => void applyFix(d, f));
  const mark = (f: Finding, as: "accepted" | "intentional", text = "") => {
    setWhy(null);
    setOpenKey("");
    void session.edit(
      as === "intentional" ? "Mark a finding intentional" : "Accept a finding",
      (d) => markFinding(d, f, as, text),
    );
  };

  const input = {
    world: worldName,
    open: run.open,
    aside: run.aside,
    rulesOff: [...off],
    surfaceChecked: run.surfaceChecked,
  };
  const download = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const [saved, setSaved] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [asideOpen, setAsideOpen] = useState(false);

  return (
    <aside
      id="ww-audit-panel"
      className="ww-audit-panel"
      role="complementary"
      aria-label="World-lint"
      data-testid="audit-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="ww-audit-head">
        <h2 tabIndex={-1} ref={head}>
          World-lint
        </h2>
        <button
          type="button"
          className="ww-ghost"
          onClick={run.rerun}
          disabled={run.running}
          data-testid="audit-rerun"
        >
          <Icon icon={RefreshCw} size="sm" /> Check again
        </button>
        <button type="button" className="ww-icon" aria-label="Close World-lint" onClick={onClose}>
          <Icon icon={X} size="sm" />
        </button>
      </header>

      <p className="ww-audit-summary" role="status" data-testid="audit-summary">
        {run.running && run.all.length === 0
          ? "Checking the world…"
          : run.open.length === 0
            ? "Nothing to report."
            : `${run.open.length} ${run.open.length === 1 ? "thing" : "things"} to look at.`}
        <span className="ww-audit-sub">
          {" "}
          {run.rulesRun} checks{run.ms !== null ? `, ${run.ms} ms` : ""}. Nothing here changes your
          world until you press a button.
        </span>
      </p>
      {run.running && (
        <div className="ww-audit-bar" aria-hidden="true">
          <i style={{ width: `${Math.round(run.progress * 100)}%` }} />
        </div>
      )}
      {!built && (
        <p className="ww-hint ww-audit-note" data-testid="audit-unbuilt">
          The surface is not built yet, so the checks that need its maps wait. Build it and they
          join in.
        </p>
      )}
      {waiting > 0 && built && (
        <p className="ww-audit-waiting" data-testid="audit-waiting">
          {waiting} {waiting === 1 ? "place you named waits" : "places you named wait"} for a
          position.{" "}
          <button type="button" className="ww-ghost" onClick={onPlaceWaiting}>
            Find places for them
          </button>
        </p>
      )}

      <div className="ww-audit-filters" role="group" aria-label="Filter the findings">
        <div className="ww-audit-levels" role="group" aria-label="By level">
          <button type="button" aria-pressed={level === ""} onClick={() => setLevel("")}>
            All <b>{run.open.length}</b>
          </button>
          {AUDIT_LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={level === l}
              disabled={!byLevel.get(l) && level !== l}
              data-level={l}
              onClick={() => setLevel(level === l ? "" : l)}
            >
              {LEVEL_TITLES[l]} <b>{byLevel.get(l) ?? 0}</b>
            </button>
          ))}
        </div>
        <label>
          <span>Kind</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as AuditKind | "")}>
            <option value="">Every kind</option>
            {AUDIT_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_TITLES[k]} ({byKind.get(k) ?? 0})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>How serious</span>
          <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity | "")}>
            <option value="">Any</option>
            {(Object.keys(SEVERITY_TITLES) as Severity[]).map((s) => (
              <option key={s} value={s}>
                {SEVERITY_WORDS[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="ww-audit-clean" data-testid="audit-clean">
          {run.open.length === 0
            ? "Nothing to report. Every check that can run on this world agrees with it."
            : "Nothing matches this filter."}
        </p>
      ) : (
        <ul className="ww-findings" aria-label="Findings" data-testid="findings">
          {shown.map((f) => {
            const isOpen = openKey === f.key;
            return (
              <li key={f.key} data-finding={f.key} data-severity={f.severity} data-level={f.level}>
                <button
                  type="button"
                  className="ww-finding-head"
                  aria-expanded={isOpen}
                  onClick={() => {
                    setOpenKey(isOpen ? "" : f.key);
                    setWhy(null);
                  }}
                >
                  <Icon icon={isOpen ? ChevronDown : ChevronRight} size="sm" />
                  <span className={`ww-sev is-${f.severity}`}>{SEVERITY_WORDS[f.severity]}</span>
                  <span className="ww-finding-what">{f.what}</span>
                  <span className="ww-finding-tags">
                    {LEVEL_TITLES[f.level]} · {KIND_TITLES[f.kind]}
                  </span>
                </button>
                {isOpen && (
                  <div className="ww-finding-body" data-testid="finding-open">
                    <dl>
                      <dt>Where</dt>
                      <dd>{f.where.label}</dd>
                      <dt>Why</dt>
                      <dd>{f.why}</dd>
                    </dl>
                    <div className="ww-finding-choices" role="group" aria-label="What you can do">
                      {f.fix && (
                        <button
                          type="button"
                          className="primary"
                          title={f.fix.detail}
                          data-testid="finding-fix"
                          onClick={() => fix(f)}
                        >
                          Let the wizard fix it: {f.fix.label}
                        </button>
                      )}
                      <button type="button" className="ww-ghost" onClick={() => onGo(f.where)}>
                        Go to the place
                      </button>
                      <button
                        type="button"
                        className="ww-ghost"
                        data-testid="finding-accept"
                        onClick={() => mark(f, "accepted")}
                      >
                        Accept as is
                      </button>
                      <button
                        type="button"
                        className="ww-ghost"
                        data-testid="finding-intentional"
                        aria-expanded={why?.key === f.key}
                        onClick={() => {
                          setNote("");
                          setWhy(why?.key === f.key ? null : { key: f.key, text: "" });
                        }}
                      >
                        Mark as intentional
                      </button>
                    </div>
                    {f.fix && (
                      <p className="ww-hint">{f.fix.detail} One step; Undo takes it back.</p>
                    )}
                    {why?.key === f.key && (
                      <form
                        className="ww-finding-why"
                        onSubmit={(e) => {
                          e.preventDefault();
                          mark(f, "intentional", note);
                        }}
                      >
                        <label>
                          <span>Why is it so? (a myth, your will; optional)</span>
                          <input
                            value={note}
                            maxLength={400}
                            autoFocus
                            onChange={(e) => setNote(e.target.value)}
                          />
                        </label>
                        <button type="submit" className="primary" data-testid="intentional-save">
                          Keep it, it is intentional
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="ww-audit-fold">
        <button
          type="button"
          className="ww-fold-head"
          aria-expanded={asideOpen}
          onClick={() => setAsideOpen(!asideOpen)}
          data-testid="aside-toggle"
        >
          <Icon icon={asideOpen ? ChevronDown : ChevronRight} size="sm" /> Set aside (
          {run.aside.length})
        </button>
        {asideOpen &&
          (run.aside.length === 0 ? (
            <p className="ww-hint">
              Nothing set aside. Findings you accept or mark intentional wait here.
            </p>
          ) : (
            <ul className="ww-aside" aria-label="Set aside" data-testid="aside-list">
              {run.aside.map(({ finding: f, mark: m }) => (
                <li key={f.key} data-aside={f.key}>
                  <span className={`ww-mark is-${m.as}`}>
                    {m.as === "intentional" ? "Intentional" : "Accepted"}
                  </span>
                  <span>
                    {f.what}
                    {m.note ? <i> {m.note}</i> : null}
                  </span>
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={() =>
                      void session.edit("Report a finding again", (d) => unmarkFinding(d, f.key))
                    }
                  >
                    Report it again
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </section>

      <section className="ww-audit-fold">
        <button
          type="button"
          className="ww-fold-head"
          aria-expanded={rulesOpen}
          onClick={() => setRulesOpen(!rulesOpen)}
          data-testid="rules-toggle"
        >
          <Icon icon={rulesOpen ? ChevronDown : ChevronRight} size="sm" /> Checks (
          {AUDIT_RULES.length - off.size} of {AUDIT_RULES.length} on)
        </button>
        {rulesOpen && (
          <div className="ww-rules" data-testid="rules-list">
            {AUDIT_LEVELS.map((l) => (
              <fieldset key={l}>
                <legend>{LEVEL_TITLES[l]}</legend>
                {AUDIT_RULES.filter((r) => r.level === l).map((r) => (
                  <label key={r.id} className="ww-rule">
                    <input
                      type="checkbox"
                      checked={!off.has(r.id)}
                      data-rule={r.id}
                      onChange={(e) =>
                        void session.edit(
                          e.target.checked ? "Switch a check on" : "Switch a check off",
                          (d) => setRuleOff(d, r.id, !e.target.checked),
                        )
                      }
                    />
                    <span>
                      <b>{r.title}</b>
                      <small>{r.about}</small>
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
            <p className="ww-hint">Checks you switch off are off for this world only.</p>
          </div>
        )}
      </section>

      <section className="ww-audit-report" aria-label="Report">
        <h3>Keep the report</h3>
        <div className="ww-audit-actions">
          <button
            type="button"
            className="ww-ghost"
            data-testid="report-md"
            onClick={() =>
              download(`${worldName} audit.md`, reportMarkdown(input), "text/markdown")
            }
          >
            <Icon icon={Download} size="sm" /> Download (Markdown)
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="report-csv"
            onClick={() => download(`${worldName} audit.csv`, reportCsv(input), "text/csv")}
          >
            <Icon icon={Download} size="sm" /> Download (CSV)
          </button>
          {onSaveEntry && (
            <button
              type="button"
              className="ww-ghost"
              data-testid="report-entry"
              onClick={() => void onSaveEntry(reportMarkdown(input)).then(setSaved)}
            >
              Save as an entry
            </button>
          )}
        </div>
        {saved && (
          <p className="ww-hint" role="status">
            <Icon icon={Check} size="sm" /> {saved}
          </p>
        )}
      </section>

      <div className="ww-later-box" data-testid="audit-later">
        <b>Coming later:</b> a tension map of disputed resources, bottlenecks, religious fault lines
        and non-state factions; checks of the places against the encyclopedia&rsquo;s relationship
        trees and timelines; the checks of a region&rsquo;s own statements; fixes that ask the
        wizard to add a ridge or an anomaly for you.
      </div>
    </aside>
  );
}
