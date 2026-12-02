/**
 * Checks: the panel that lists what the world says against itself, reachable from every level.
 * Each finding says what, where and why, how serious it is, and offers the author's choices: let the
 * wizard fix it (the panel first lists everything the fix will change, and its Undo stays in the
 * panel), go to the place, or keep it as it is. Nothing here changes the world until a button is
 * pressed. (Called "World-lint" in the code and the design note; the author reads "Checks".)
 */
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Lock,
  Minus,
  RefreshCw,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  AUDIT_KINDS,
  AUDIT_LEVELS,
  AUDIT_RULES,
  type AuditKind,
  type AuditLevel,
  type Finding,
  type FixPreview,
  KIND_TITLES,
  LEVEL_TITLES,
  SEVERITY_ORDER,
  SEVERITY_TITLES,
  type Severity,
  type StageInfo,
  type Where,
  applyFix,
  countBy,
  filterFindings,
  keepFinding,
  keptWords,
  previewFix,
  reportCsv,
  reportMarkdown,
  rulesOff,
  setRuleOff,
  unmarkFinding,
} from "../../../wizard/audit/index.ts";
import type { WorldInputs } from "../../../wizard/index.ts";
import type { StageRow } from "../../../wizard/engine/index.ts";
import type { WizardSession } from "../session.ts";
import { SeverityIcon } from "./LintBadge.tsx";
import type { AuditRun } from "./auditStore.tsx";
import "./audit.css";

const LEVEL_ORDER = (l: AuditLevel): number => AUDIT_LEVELS.indexOf(l);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The titles of stages as a short sentence: "Climate, Water, Erosion and 5 more". */
export function stageList(titles: readonly string[]): string {
  return titles.length <= 3
    ? titles.join(", ")
    : `${titles.slice(0, 3).join(", ")} and ${titles.length - 3} more`;
}

function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia("(max-width: 48rem)").matches);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 48rem)");
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

interface Done {
  text: string;
  /** The stages that were out of date before the fix, so what the fix made so can be counted. */
  staleBefore: ReadonlySet<string>;
  /** The inputs the fix made: the box goes when they change again. */
  base: WorldInputs | null;
}

const INTRO_KEY = (world: string, seed: number): string => `ww-checks-intro:${world}:${seed}`;

export function AuditPanel({
  session,
  run,
  inputs,
  worldName,
  built,
  stages,
  currentLevel,
  focusKey = "",
  onClose,
  onGo,
  onSaveEntry,
}: {
  session: WizardSession;
  run: AuditRun;
  inputs: WorldInputs;
  worldName: string;
  built: boolean;
  stages: readonly StageRow[];
  /** The level the author is on, so its findings come first. */
  currentLevel: AuditLevel;
  /** A finding to open at once (the one the author came back to). */
  focusKey?: string;
  onClose: () => void;
  onGo: (where: Where, finding: Finding) => void;
  /** Keeps the report as an entry of the library (absent where that is not possible). */
  onSaveEntry?: (text: string) => Promise<{ path: string; made: boolean }>;
}) {
  const phone = usePhone();
  const [level, setLevel] = useState<AuditLevel | "">("");
  const [kind, setKind] = useState<AuditKind | "">("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openKey, setOpenKey] = useState(focusKey);
  const [keepKey, setKeepKey] = useState("");
  const [note, setNote] = useState("");
  const [askGiven, setAskGiven] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [tall, setTall] = useState(false);
  const [active, setActive] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [asideOpen, setAsideOpen] = useState(false);
  const [saved, setSaved] = useState<{ path: string; made: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [introGone, setIntroGone] = useState(() => {
    try {
      return localStorage.getItem(INTRO_KEY(worldName, inputs.seed)) === "1";
    } catch {
      return false;
    }
  });
  const head = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  const undoBtn = useRef<HTMLButtonElement>(null);
  const refocus = useRef<{ index: number } | null>(null);
  const bodyId = useId();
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
  const filtered = !!(level || kind || severity);
  const manyFindings = run.open.length > 5;
  const stageInfos: StageInfo[] = useMemo(
    () =>
      stages.map((s) => ({ id: s.id, title: s.title, status: s.status, deps: s.deps as string[] })),
    [stages],
  );
  const openFinding = shown.find((f) => f.key === openKey);
  const preview: FixPreview | null = useMemo(
    () => (openFinding?.fix ? previewFix(inputs, openFinding, stageInfos) : null),
    [openFinding, inputs, stageInfos],
  );

  useEffect(() => head.current?.focus(), []);

  // Escape closes the panel from where the focus is in it or on the badge, never from another popover.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const at = document.activeElement;
      const mine =
        !at ||
        at === document.body ||
        !!root.current?.contains(at) ||
        !!at.closest?.('[data-testid="lint-badge"]');
      if (!mine) return;
      const other = document.querySelector(
        '[aria-expanded="true"]:not([data-testid="lint-badge"]):not(#ww-audit-panel *)',
      );
      if (other) return;
      onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  // The count is spoken once when it changes, not the whole summary after every edit.
  const first = useRef(true);
  useEffect(() => {
    if (run.running) return;
    if (first.current) {
      first.current = false;
      return;
    }
    setSaid(
      run.badge.count === 0
        ? "Checks: all clear."
        : `Checks: now ${plural(run.badge.count, "thing")} to look at.`,
    );
  }, [run.badge.count, run.running]);

  // After a finding goes away, the focus goes to the next one (or the one before, or the summary).
  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = null;
    const heads = root.current?.querySelectorAll<HTMLButtonElement>(".ww-finding-head");
    const next = heads?.[Math.min(r.index, (heads?.length ?? 0) - 1)];
    if (next) next.focus();
    else head.current?.focus();
  }, [shown]);

  // The box that says what a fix did goes when the world changes again.
  useEffect(() => {
    setDone((d) => {
      if (!d) return d;
      if (!d.base) return { ...d, base: inputs };
      return d.base === inputs ? d : null;
    });
  }, [inputs]);
  useEffect(() => {
    if (done && undoBtn.current && !done.base) undoBtn.current.focus();
  }, [done]);

  const indexOf = (key: string): number => shown.findIndex((f) => f.key === key);

  const fix = (f: Finding, p: FixPreview, allowGiven: boolean) => {
    refocus.current = { index: indexOf(f.key) };
    setAskGiven("");
    setOpenKey("");
    setDone({
      text: `Done: ${p.result}.${p.lines.some((l) => l.what.startsWith("Planet card")) ? " The card was changed as listed." : ""}`,
      staleBefore: new Set(stages.filter((s) => s.status === "stale").map((s) => s.id)),
      base: null,
    });
    void session.edit(`Checks: ${p.result}`, (d) => void applyFix(d, f, { allowGiven }));
  };
  const keep = (f: Finding, reason: string) => {
    refocus.current = { index: indexOf(f.key) };
    setKeepKey("");
    setOpenKey("");
    void session.edit("Checks: keep a finding as it is", (d) => keepFinding(d, f, reason));
  };

  const newStale = done
    ? stages.filter((s) => s.status === "stale" && !done.staleBefore.has(s.id))
    : [];

  const input = {
    world: worldName,
    open: run.open,
    aside: run.aside,
    rulesOff: AUDIT_RULES.filter((r) => off.has(r.id)).map((r) => r.title),
    surfaceChecked: run.surfaceChecked,
    date: new Date(),
    seed: inputs.seed,
    summary: run.summary,
  };
  const download = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const total = AUDIT_RULES.length - off.size;
  const checking = run.running;
  const doneCount = Math.min(total, Math.round(run.progress * total));

  // The list, grouped: this level's findings first when there are findings elsewhere too.
  const onLevel = shown.filter((f) => f.level === currentLevel);
  const elsewhere = shown.filter((f) => f.level !== currentLevel);
  const splitByLevel = !level && onLevel.length > 0 && elsewhere.length > 0;
  const groups: { id: string; title: string; items: Finding[] }[] = splitByLevel
    ? [
        { id: "here", title: `On this level (${onLevel.length})`, items: onLevel },
        { id: "else", title: `Elsewhere (${elsewhere.length})`, items: elsewhere },
      ]
    : SEVERITY_ORDER.flatMap((s) => {
        const items = shown
          .filter((f) => f.severity === s)
          .sort(
            (a, b) => LEVEL_ORDER(a.level) - LEVEL_ORDER(b.level) || a.key.localeCompare(b.key),
          );
        return items.length
          ? [{ id: s, title: `${SEVERITY_TITLES[s]} (${items.length})`, items }]
          : [];
      });

  const onListKey = (e: React.KeyboardEvent) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const heads = [
      ...(root.current?.querySelectorAll<HTMLButtonElement>(".ww-finding-head") ?? []),
    ];
    const at = heads.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const to =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? heads.length - 1
          : Math.max(0, Math.min(heads.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    heads[to]?.focus();
  };

  const firstKey = groups[0]?.items[0]?.key ?? "";
  const filterCount = [level, kind, severity].filter(Boolean).length;
  const showFilters = manyFindings || filtered;
  const clearFilters = useCallback(() => {
    setLevel("");
    setKind("");
    setSeverity("");
  }, []);
  const showLevelChips = showFilters && (!phone || filtersOpen);
  const showMore = showFilters && (!phone || filtersOpen);

  return (
    <aside
      ref={root}
      id="ww-audit-panel"
      className={`ww-audit-panel${tall ? " is-tall" : ""}`}
      role="complementary"
      aria-label="Checks"
      data-testid="audit-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="ww-audit-top">
        <button
          type="button"
          className="ww-sheet-handle"
          aria-label={tall ? "Make the checks sheet shorter" : "Make the checks sheet taller"}
          onClick={() => setTall(!tall)}
        />
        <header className="ww-audit-head">
          <h2 tabIndex={-1} ref={head}>
            Checks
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
          <button type="button" className="ww-icon" aria-label="Close the checks" onClick={onClose}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
      </div>

      <p className="ww-audit-summary" data-testid="audit-summary">
        {run.running && run.all.length === 0 && run.ms === null
          ? "Checking the world…"
          : run.open.length === 0
            ? "All clear."
            : `${plural(run.open.length, "thing")} to look at.`}
        <span className="ww-audit-sub">
          {" "}
          {run.rulesRun} checks ran. Nothing changes until you press a button.
          {run.summary.off > 0 && (
            <>
              {" "}
              · {plural(run.summary.off, "check")} switched off for this world{" "}
              <button
                type="button"
                className="ww-linklike"
                onClick={() => {
                  setRulesOpen(true);
                  root.current?.querySelector('[data-testid="rules-toggle"]')?.scrollIntoView?.();
                }}
              >
                Show
              </button>
            </>
          )}
        </span>
      </p>
      <span className="ww-sr" role="status" aria-live="polite">
        {said}
      </span>
      {checking && (
        <>
          <div className="ww-audit-bar" aria-hidden="true">
            <i style={{ width: `${Math.round(run.progress * 100)}%` }} />
          </div>
          <p className="ww-hint" data-testid="audit-checking">
            Checking… {doneCount} of {total}
          </p>
        </>
      )}
      {!built && (
        <p className="ww-hint ww-audit-note" data-testid="audit-unbuilt">
          The surface is not built yet, so the checks that need its maps wait. Build it and they
          join in.
        </p>
      )}

      {done && (
        <div className="ww-fix-done" role="status" data-testid="fix-done">
          <p>{done.text}</p>
          <div className="ww-fix-done-row">
            <button
              ref={undoBtn}
              type="button"
              className="ww-ghost"
              data-testid="fix-undo"
              onClick={() => {
                setDone(null);
                void session.undo();
              }}
            >
              <Icon icon={Undo2} size="sm" /> Undo
            </button>
            {newStale.length > 0 && (
              <>
                <span className="ww-hint">
                  Out of date now: {stageList(newStale.map((s) => s.title))}.
                </span>
                <button
                  type="button"
                  className="primary"
                  data-testid="fix-run-stale"
                  onClick={() => void session.rerunDownstream()}
                >
                  Run the {newStale.length} {newStale.length === 1 ? "stage" : "stages"} again
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {run.open.length > 0 && showFilters && phone && (
        <button
          type="button"
          className="ww-ghost ww-filter-btn"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <Icon icon={SlidersHorizontal} size="sm" /> Filter{filterCount ? ` · ${filterCount}` : ""}
        </button>
      )}
      {run.open.length > 0 && showFilters && (showLevelChips || showMore) && (
        <div className="ww-audit-filters" role="group" aria-label="Filter the findings">
          {showLevelChips && (
            <div className="ww-audit-levels" role="group" aria-label="By level">
              <button type="button" aria-pressed={level === ""} onClick={() => setLevel("")}>
                All <b>{run.open.length}</b>
              </button>
              {AUDIT_LEVELS.filter((l) => (byLevel.get(l) ?? 0) > 0 || level === l).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={level === l}
                  data-level={l}
                  onClick={() => setLevel(level === l ? "" : l)}
                >
                  {LEVEL_TITLES[l]} <b>{byLevel.get(l) ?? 0}</b>
                </button>
              ))}
            </div>
          )}
          {showMore && (
            <details className="ww-more-filters" open={phone || filtered}>
              <summary>More filters</summary>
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
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as Severity | "")}
                >
                  <option value="">Any</option>
                  {SEVERITY_ORDER.map((s) => (
                    <option key={s} value={s}>
                      {SEVERITY_TITLES[s]}
                    </option>
                  ))}
                </select>
              </label>
            </details>
          )}
        </div>
      )}

      {run.open.length === 0 ? (
        checking ? null : (
          <div className="ww-audit-clean" data-testid="audit-clean">
            <p className="ww-clean-head">
              <b>All clear.</b> {plural(run.summary.passed, "check")} found nothing that contradicts
              itself
              {run.summary.nothing > 0 ? `; ${run.summary.nothing} had nothing to look at yet` : ""}
              .
            </p>
            <ul className="ww-checked" aria-label="What was checked" data-testid="audit-checked">
              {run.summary.levels
                .filter((l) => l.ran > 0)
                .map((l) => {
                  const looked = l.ran - l.nothing.length;
                  return (
                    <li key={l.level} data-checked={l.level} data-passed={looked > 0}>
                      <Icon icon={looked > 0 ? Check : Minus} size="sm" />
                      <span>
                        {looked > 0 ? (
                          <>
                            <b>{l.title}:</b> {plural(l.passed, "check")} passed
                            {l.nothing.length > 0
                              ? `; ${l.nothing.length} had nothing to look at (${l.why})`
                              : ""}
                          </>
                        ) : (
                          <>
                            <b>{l.title}:</b> {l.why}, nothing to check
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
            </ul>
            {!introGone && (
              <p className="ww-hint ww-clean-intro">
                Checks look for things in your world that cannot both be true, like a town standing
                in the sea, or a moon so close it would break apart. They never change anything on
                their own.{" "}
                <button
                  type="button"
                  className="ww-linklike"
                  onClick={() => {
                    setIntroGone(true);
                    try {
                      localStorage.setItem(INTRO_KEY(worldName, inputs.seed), "1");
                    } catch {
                      /* the note simply shows again */
                    }
                  }}
                >
                  Got it
                </button>
              </p>
            )}
          </div>
        )
      ) : shown.length === 0 ? (
        <p className="ww-audit-clean" data-testid="audit-clean">
          Nothing matches these filters.{" "}
          <button type="button" className="ww-linklike" onClick={clearFilters}>
            Clear filters
          </button>
        </p>
      ) : (
        <div
          className={`ww-findings-wrap${checking ? " is-dim" : ""}`}
          data-testid="findings"
          onKeyDown={onListKey}
        >
          {groups.map((g) => (
            <section key={g.id} aria-label={g.title}>
              <h3 className="ww-group-title">{g.title}</h3>
              <ul className="ww-findings">
                {g.items.map((f) => {
                  const isOpen = openKey === f.key;
                  const id = `${bodyId}-${f.key.replace(/[^a-z0-9]/gi, "-")}`;
                  const p = isOpen ? preview : null;
                  return (
                    <li
                      key={f.key}
                      data-finding={f.key}
                      data-severity={f.severity}
                      data-level={f.level}
                    >
                      <button
                        type="button"
                        className="ww-finding-head"
                        aria-expanded={isOpen}
                        aria-controls={id}
                        tabIndex={(active || firstKey) === f.key ? 0 : -1}
                        onFocus={() => setActive(f.key)}
                        onClick={() => {
                          setOpenKey(isOpen ? "" : f.key);
                          setKeepKey("");
                          setAskGiven("");
                        }}
                      >
                        <Icon icon={isOpen ? ChevronDown : ChevronRight} size="sm" />
                        <span className={`ww-sev is-${f.severity}`}>
                          <SeverityIcon severity={f.severity} />
                          {SEVERITY_TITLES[f.severity]}
                          <span className="ww-sr">.</span>
                        </span>
                        <span className="ww-finding-what">{f.what}</span>
                        <span className="ww-finding-tags">
                          {LEVEL_TITLES[f.level]} · {KIND_TITLES[f.kind]}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="ww-finding-body" id={id} data-testid="finding-open">
                          <dl>
                            <dt>Where</dt>
                            <dd>{f.where.label}</dd>
                            <dt>Why</dt>
                            <dd>{f.why}</dd>
                          </dl>
                          {f.fix && p && (
                            <div className="ww-fixbox" data-testid="fix-preview">
                              <h4>The wizard can fix it</h4>
                              <ul className="ww-fixlist" aria-label="What it will change">
                                {[...p.lines]
                                  .sort((a, b) => Number(b.given) - Number(a.given))
                                  .map((l, i) => (
                                    <li key={i} data-given={l.given}>
                                      <span className="ww-fix-what">
                                        {l.given && (
                                          <span className="ww-given is-given">
                                            <Icon icon={Lock} size="sm" />
                                            Given
                                          </span>
                                        )}{" "}
                                        {l.what}
                                        {l.given ? " (you gave this)" : ""}
                                      </span>
                                      {l.before || l.after ? (
                                        <span className="ww-fix-change">
                                          {l.before} <span aria-label="becomes">→</span> {l.after}
                                        </span>
                                      ) : null}
                                    </li>
                                  ))}
                              </ul>
                              {p.stale.length > 0 && (
                                <p className="ww-hint" data-testid="fix-stale">
                                  Out of date afterwards: {stageList(p.stale)} (run{" "}
                                  {p.stale.length === 1 ? "it" : "them"} again to see the change).
                                </p>
                              )}
                              <p className="ww-hint">One step. Undo stays here in the panel.</p>
                              {p.touchesGiven ? (
                                askGiven === f.key ? (
                                  <div
                                    className="ww-fix-ask"
                                    role="group"
                                    aria-label="Change what you gave?"
                                  >
                                    <p>This changes something you gave. Change it?</p>
                                    <button
                                      type="button"
                                      className="primary"
                                      data-testid="finding-fix-given-yes"
                                      onClick={() => fix(f, p, true)}
                                    >
                                      Yes, change what I gave
                                    </button>
                                    <button
                                      type="button"
                                      className="ww-ghost"
                                      onClick={() => setAskGiven("")}
                                    >
                                      No, leave it
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="ww-ghost"
                                    data-testid="finding-fix"
                                    onClick={() => setAskGiven(f.key)}
                                  >
                                    Change what you gave
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  className="primary"
                                  data-testid="finding-fix"
                                  onClick={() => fix(f, p, false)}
                                >
                                  {p.result}
                                </button>
                              )}
                            </div>
                          )}
                          <div
                            className="ww-finding-choices"
                            role="group"
                            aria-label="What else you can do"
                          >
                            <button
                              type="button"
                              className="ww-ghost"
                              data-testid="finding-go"
                              onClick={() => onGo(f.where, f)}
                            >
                              Go to the place
                            </button>
                            <button
                              type="button"
                              className="ww-ghost"
                              data-testid="finding-keep"
                              aria-expanded={keepKey === f.key}
                              onClick={() => {
                                setNote("");
                                setKeepKey(keepKey === f.key ? "" : f.key);
                              }}
                            >
                              Keep it as it is…
                            </button>
                          </div>
                          {keepKey === f.key && (
                            <form
                              className="ww-finding-why"
                              onSubmit={(e) => {
                                e.preventDefault();
                                keep(f, note);
                              }}
                            >
                              <label>
                                <span>
                                  Why? (optional, for your notes: a myth, a curse, a story reason)
                                </span>
                                <input
                                  value={note}
                                  maxLength={400}
                                  autoFocus
                                  onChange={(e) => setNote(e.target.value)}
                                />
                              </label>
                              <div className="ww-finding-choices">
                                <button type="submit" className="primary" data-testid="keep-save">
                                  Keep it
                                </button>
                                <button
                                  type="button"
                                  className="ww-ghost"
                                  onClick={() => setKeepKey("")}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {run.aside.length > 0 && (
        <section className="ww-audit-fold">
          <button
            type="button"
            className="ww-fold-head"
            aria-expanded={asideOpen}
            onClick={() => setAsideOpen(!asideOpen)}
            data-testid="aside-toggle"
          >
            <Icon icon={asideOpen ? ChevronDown : ChevronRight} size="sm" /> Kept as they are (
            {run.aside.length})
          </button>
          {asideOpen && (
            <ul className="ww-aside" aria-label="Kept as they are" data-testid="aside-list">
              {run.aside.map(({ finding: f, mark: m }) => (
                <li key={f.key} data-aside={f.key}>
                  <span className={`ww-mark is-${m.as}`}>Kept</span>
                  <span>
                    {f.what}
                    <i className="ww-aside-why"> {keptWords(m)}</i>
                    <small className="ww-aside-where">
                      {LEVEL_TITLES[f.level]} › {m.where || f.where.label}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={() =>
                      void session.edit("Checks: show a finding again", (d) =>
                        unmarkFinding(d, f.key),
                      )
                    }
                  >
                    Show it again
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="ww-audit-fold">
        <button
          type="button"
          className="ww-fold-head"
          aria-expanded={rulesOpen}
          onClick={() => setRulesOpen(!rulesOpen)}
          data-testid="rules-toggle"
        >
          <Icon icon={rulesOpen ? ChevronDown : ChevronRight} size="sm" /> The checks (
          {AUDIT_RULES.length - off.size} of {AUDIT_RULES.length} on)
        </button>
        {rulesOpen && (
          <div className="ww-rules" data-testid="rules-list">
            {off.size > 0 && (
              <p className="ww-rules-off">
                {AUDIT_RULES.length - off.size} of {AUDIT_RULES.length} on ·{" "}
                <button
                  type="button"
                  className="ww-linklike"
                  data-testid="rules-all-on"
                  onClick={() =>
                    void session.edit("Checks: switch all checks back on", (d) => {
                      for (const id of [...off]) setRuleOff(d, id, false);
                    })
                  }
                >
                  Switch all back on
                </button>
              </p>
            )}
            {AUDIT_LEVELS.map((l) => {
              const mine = AUDIT_RULES.filter((r) => r.level === l);
              return (
                <fieldset key={l}>
                  <legend>
                    {LEVEL_TITLES[l]} · {mine.filter((r) => !off.has(r.id)).length} of {mine.length}{" "}
                    on
                  </legend>
                  {mine.map((r) => (
                    <label key={r.id} className="ww-rule">
                      <input
                        type="checkbox"
                        checked={!off.has(r.id)}
                        data-rule={r.id}
                        onChange={(e) =>
                          void session.edit(
                            e.target.checked
                              ? "Checks: switch a check on"
                              : "Checks: switch a check off",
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
              );
            })}
            <p className="ww-hint">Checks you switch off are off for this world only.</p>
            <p className="ww-hint" data-testid="audit-later">
              More checks are coming: a tension map, checks against the encyclopedia&rsquo;s trees
              and timelines, and fixes that add a ridge or an anomaly.
            </p>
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
              download(`${worldName} checks.md`, reportMarkdown(input), "text/markdown")
            }
          >
            <Icon icon={Download} size="sm" /> Download (Markdown)
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="report-csv"
            onClick={() => download(`${worldName} checks.csv`, reportCsv(input), "text/csv")}
          >
            <Icon icon={Download} size="sm" /> Download (spreadsheet)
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
          <p className="ww-hint ww-saved" role="status" data-testid="report-saved">
            <Icon icon={Check} size="sm" />{" "}
            {saved.made ? (
              <span>
                Saved as <b>{saved.path.replace(/\.md$/, "")}</b> (not yet saved to the library: it
                waits with your other unsaved changes).
              </span>
            ) : (
              <span>{saved.path} is already there; nothing was written over it.</span>
            )}
          </p>
        )}
      </section>
    </aside>
  );
}
