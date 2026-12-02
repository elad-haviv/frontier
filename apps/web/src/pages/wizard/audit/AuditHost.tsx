/**
 * Holds the checks for one world over every level: runs them, owns the open panel, and gives each
 * level's header the badge. The level screens register how to go to a place (`goRef`), since only
 * they know how to open their own pickers. Also owns the places an adopted world still waits to
 * put somewhere: the banner on the surface and the way to place them by a click on the map.
 */
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useProjectWork } from "../../../projectWork.ts";
import {
  AUDIT_LEVELS,
  type AuditLevel,
  type Finding,
  type Placement,
  type Severity,
  type Where,
  latLonOf,
  placeOne,
  placeWaitingDetailed,
  placeWords,
} from "../../../wizard/audit/index.ts";
import { makeEntry } from "../features/entryLink.ts";
import type { WizardSession } from "../session.ts";
import { AuditPanel } from "./AuditPanel.tsx";
import { AuditCtx, type AuditUi, useAuditRun } from "./auditStore.tsx";

export interface GoRef {
  current: ((where: Where) => void) | null;
}

/** How a spot was chosen for a place, told after the fact with where it went. */
export interface PlacedNote {
  text: string;
  /** Where each went, for "Show on the map". */
  at: [number, number, number][];
}

const DOCK_QUERY = "(min-width: 64rem)";

export function AuditHost({
  session,
  goRef,
  children,
}: {
  session: WizardSession;
  goRef: GoRef;
  children: ReactNode;
}) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const work = useProjectWork();
  const run = useAuditRun(state, work);
  const [params, setParams] = useSearchParams();
  const [open, setOpenState] = useState(params.get("audit") === "1");
  const opener = useRef<Element | null>(null);
  const [picking, setPicking] = useState(false);
  const [placed, setPlaced] = useState<PlacedNote | null>(null);
  const [spot, setSpot] = useState<{ label: string; severity: Severity; key: string } | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState("");
  const placedBase = useRef<unknown>(null);

  const setOpen = useCallback((next: boolean) => {
    if (next) opener.current = document.activeElement;
    setOpenState(next);
    if (next) setBack(null);
    if (!next) {
      setSpot(null);
      (opener.current as HTMLElement | null)?.focus?.();
    }
  }, []);

  // The wide screen docks the panel: the map shrinks instead of going under it.
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.setAttribute("data-checks-open", "");
    else root.removeAttribute("data-checks-open");
    return () => root.removeAttribute("data-checks-open");
  }, [open]);

  // A world just adopted is built from what the author brought, once, without being asked again.
  const started = useRef(false);
  useEffect(() => {
    if (params.get("adopt") !== "1" || started.current) return;
    if (state.phase !== "ready" || state.busy || state.built) return;
    started.current = true;
    const next = new URLSearchParams(params);
    next.delete("adopt");
    setParams(next, { replace: true });
    void session.runAll();
  }, [params, state.phase, state.busy, state.built, session, setParams]);

  const frame = state.frame;
  const waiting = state.inputs.adopt?.unplaced ?? [];

  // What was said about the places the wizard chose goes when the world changes again.
  useEffect(() => {
    if (!placed) return;
    if (placedBase.current === null) placedBase.current = state.inputs;
    else if (placedBase.current !== state.inputs) {
      placedBase.current = null;
      setPlaced(null);
    }
  }, [state.inputs, placed]);

  const placeAll = useCallback(() => {
    if (!frame) return;
    let done: Placement[] = [];
    placedBase.current = null;
    void session
      .edit("Place the waiting places", (d) => {
        done = placeWaitingDetailed(d, frame);
      })
      .then(() => {
        if (done.length === 0) return;
        setPicking(false);
        setPlaced({
          text: done
            .map((p) => {
              const { lat, lon } = latLonOf(p.at);
              return `${p.name} ${p.how} near ${placeWords(lat, lon).replace(", ", " ")}`;
            })
            .join(" · "),
          at: done.map((p) => p.at),
        });
      });
  }, [frame, session]);

  const placeNext = useCallback(
    (at: readonly [number, number, number]) => {
      const next = state.inputs.adopt?.unplaced[0];
      if (!next) return setPicking(false);
      void session.edit(`Place ${next.name}`, (d) => void placeOne(d, next.id, at));
      if (waiting.length <= 1) setPicking(false);
    },
    [session, state.inputs.adopt, waiting.length],
  );

  const level = (params.get("level") ?? "surface") as AuditLevel;
  const currentLevel: AuditLevel = AUDIT_LEVELS.includes(level) ? level : "surface";

  const go = useCallback(
    (w: Where, f: Finding) => {
      goRef.current?.(w);
      setSpot(
        w.lat !== undefined && w.lon !== undefined
          ? { label: f.what, severity: f.severity, key: f.key }
          : null,
      );
      if (!window.matchMedia(DOCK_QUERY).matches) {
        setOpenState(false);
        setBack(f.key);
      }
    },
    [goRef],
  );

  const ui: AuditUi = {
    run,
    open,
    setOpen,
    waiting,
    placeAll,
    picking,
    setPicking,
    placeNext,
    placed,
    dismissPlaced: () => setPlaced(null),
    undoPlaced: () => {
      setPlaced(null);
      void session.undo();
    },
    spot,
    checksBack: back
      ? () => {
          setFocusKey(back);
          setOpen(true);
        }
      : null,
  };

  return (
    <AuditCtx.Provider value={ui}>
      {children}
      {open && state.phase === "ready" && (
        <AuditPanel
          key={focusKey}
          session={session}
          run={run}
          inputs={state.inputs}
          worldName={state.inputs.name}
          built={!!frame}
          stages={state.stages}
          currentLevel={currentLevel}
          focusKey={focusKey}
          onClose={() => setOpen(false)}
          onGo={go}
          onSaveEntry={async (text) => {
            const path = `World checks/${state.inputs.name} checks.md`;
            const r = await makeEntry(work, path, text);
            return { path, made: r === "made" };
          }}
        />
      )}
      {!open && back && (
        <button
          type="button"
          className="ww-back-chip"
          data-testid="checks-back"
          onClick={() => ui.checksBack?.()}
        >
          <Icon icon={ArrowLeft} size="sm" /> Back to checks ({run.badge.count})
        </button>
      )}
      <SpotRing spot={spot} onGone={() => setSpot(null)} />
    </AuditCtx.Provider>
  );
}

/**
 * A ring on the map at the place "Go to the place" turned the map to: it pulses three times, then
 * stays as a still ring (with what the finding says) until the author touches the map, closes the
 * panel, or goes to another finding. The map is turned so the place is in its middle.
 */
function SpotRing({
  spot,
  onGone,
}: {
  spot: { label: string; severity: Severity; key: string } | null;
  onGone: () => void;
}) {
  const [map, setMap] = useState<Element | null>(null);
  useEffect(() => {
    if (!spot) return;
    const el = document.querySelector(".ww-map");
    setMap(el);
    if (!el) return;
    const gone = () => onGone();
    // The ring is where the map was turned to: a touch of the map moves the place, so the ring goes.
    const t = setTimeout(() => {
      el.addEventListener("pointerdown", gone, { once: true });
      el.addEventListener("wheel", gone, { once: true });
    }, 400);
    return () => {
      clearTimeout(t);
      el.removeEventListener("pointerdown", gone);
      el.removeEventListener("wheel", gone);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot]);
  const node = useMemo(
    () =>
      spot && map
        ? createPortal(
            <div
              className={`ww-spot is-${spot.severity}`}
              data-testid="spot-ring"
              role="img"
              aria-label={`The place: ${spot.label}`}
            >
              <i className="ww-spot-pulse" />
              <i className="ww-spot-ring" />
              <span className="ww-spot-label">{spot.label}</span>
            </div>,
            map,
          )
        : null,
    [spot, map],
  );
  return node;
}
