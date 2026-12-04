/**
 * The audit as the screens use it: one run of the rules over the world as it is, kept for every level.
 * It runs a rule at a time with the screen free to paint between them, again a moment after the world
 * changes, and on demand. Nothing here changes the world; the panel's buttons do, through `session.edit`.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AuditContext,
  type Finding,
  AUDIT_RULES,
  activeRules,
  type CheckSummary,
  badgeOf,
  checkSummary,
  openFindings,
  runAuditSliced,
  setAside,
} from "../../../wizard/audit/index.ts";
import type { SessionState } from "../session.ts";
import type { ProjectWork } from "../../../projectWork.ts";
import { entryExists } from "../features/entryLink.ts";

export interface AuditRun {
  /** Everything the rules found, before the author's marks. */
  all: Finding[];
  open: Finding[];
  aside: ReturnType<typeof setAside>;
  /** The run is going on: the list may still grow. */
  running: boolean;
  /** 0 to 1 while running. */
  progress: number;
  /** The surface was built, so the rules that read its maps ran. */
  surfaceChecked: boolean;
  /** How many rules ran (those switched off do not). */
  rulesRun: number;
  /** How long the last full run took, in milliseconds. */
  ms: number | null;
  /** What the last run looked at, level by level. */
  summary: CheckSummary;
  /** How many of the places the author named still wait for a spot (they count as notes in the badge). */
  waiting: number;
  /** Runs again now. */
  rerun: () => void;
  badge: { count: number; worst: ReturnType<typeof badgeOf>["worst"] };
}

const nextFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** How many linked entries are looked up for the encyclopedia check in one run. */
const MAX_ENTRY_LOOKUPS = 30;

export function useAuditRun(state: SessionState, work: ProjectWork | null): AuditRun {
  const { inputs, frame, stages, busy, phase } = state;
  const [all, setAll] = useState<Finding[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ms, setMs] = useState<number | null>(null);
  const [again, setAgain] = useState(0);
  const [checked, setChecked] = useState(false);
  const [summary, setSummary] = useState<CheckSummary>(() =>
    checkSummary({ inputs: state.inputs, surface: null }, []),
  );
  const entries = useRef<{ round: number; known: Map<string, boolean> }>({
    round: -1,
    known: new Map(),
  });

  const stagesKey = stages.map((s) => `${s.id}:${s.status}`).join(",");
  useEffect(() => {
    // A moon's surface is not checked this round: the rules are written for a planet.
    if (phase !== "ready" || busy || state.body !== null) return;
    let stop = false;
    const wait = setTimeout(async () => {
      setRunning(true);
      setProgress(0);
      // Whether linked entries are still in the library: looked up once for each manual run.
      if (work && entries.current.round !== again) {
        const known = new Map<string, boolean>();
        const paths = [
          ...new Set(
            Object.values(inputs.featureMeta).flatMap((m) => (m.entryPath ? [m.entryPath] : [])),
          ),
        ].slice(0, MAX_ENTRY_LOOKUPS);
        await Promise.all(paths.map(async (p) => known.set(p, await entryExists(work, p))));
        entries.current = { round: again, known };
      }
      const ctx: AuditContext = {
        inputs,
        surface: frame ? { n: frame.n, rasters: frame.rasters, features: frame.features } : null,
        stages: stages.map((s) => ({
          id: s.id,
          title: s.title,
          status: s.status,
          reason: s.reason,
        })),
        ...(work ? { entryExists: entries.current.known } : {}),
      };
      // The time the rules take, not the time the screen spent painting between them.
      let yielded = 0;
      const pause = async () => {
        const s0 = performance.now();
        await nextFrame();
        yielded += performance.now() - s0;
      };
      const t1 = performance.now();
      const found = await runAuditSliced(
        ctx,
        pause,
        (d, t) => !stop && setProgress(d / t),
        () => stop,
      );
      if (stop || !found) return;
      setAll(found);
      setSummary(checkSummary(ctx, found));
      setChecked(!!frame);
      setMs(Math.max(1, Math.round(performance.now() - t1 - yielded)));
      setRunning(false);
    }, 350);
    return () => {
      stop = true;
      clearTimeout(wait);
    };
    // The inputs and the maps are what the rules read; the frame's version changes when a map does.
  }, [inputs, frame?.version, stagesKey, busy, phase, again, work, state.body]);

  const rerun = useCallback(() => {
    entries.current = { round: -1, known: new Map() };
    setAgain((n) => n + 1);
  }, []);
  const open = useMemo(() => openFindings(inputs, all), [inputs, all]);
  const aside = useMemo(() => setAside(inputs, all), [inputs, all]);
  const waiting = inputs.adopt?.unplaced.length ?? 0;
  // A place that waits for a spot is a note, so the badge never reads nothing while one does.
  const badge = useMemo(() => {
    const b = badgeOf(open);
    return waiting > 0 ? { count: b.count + waiting, worst: b.worst ?? ("note" as const) } : b;
  }, [open, waiting]);
  return {
    all,
    open,
    aside,
    running,
    progress,
    surfaceChecked: checked,
    rulesRun: activeRules(inputs).length || AUDIT_RULES.length,
    ms,
    summary,
    waiting,
    rerun,
    badge,
  };
}

/** What the badge and the panel share: the run, and whether the panel is open. */
export interface AuditUi {
  run: AuditRun;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The places the author named that wait for a spot. */
  waiting: readonly { id: string; name: string; kind: string; role?: string | undefined }[];
  /** Lets the wizard choose spots for them. */
  placeAll: () => void;
  /** The author is placing them by clicking on the map: the next click puts the first one. */
  picking: boolean;
  setPicking: (on: boolean) => void;
  placeNext: (at: readonly [number, number, number]) => void;
  /** What the wizard did, said after the fact, with its Undo. */
  placed: { text: string; at: [number, number, number][] } | null;
  dismissPlaced: () => void;
  undoPlaced: () => void;
  /** The place "Go to the place" turned the map to. */
  spot: { label: string; severity: "problem" | "warning" | "note"; key: string } | null;
  /** Reopens the checks where the author left them (set while the panel is closed after a Go). */
  checksBack: (() => void) | null;
}

export const AuditCtx = createContext<AuditUi | null>(null);
export const useAuditUi = (): AuditUi | null => useContext(AuditCtx);
