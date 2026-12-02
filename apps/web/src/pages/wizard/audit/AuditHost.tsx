/**
 * Holds the audit for one world over every level: runs it, owns the open panel, and gives each
 * level's header the badge. The level screens register how to go to a place (`go`), since only they
 * know how to open their own pickers.
 */
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSearchParams } from "react-router-dom";
import { useProjectWork } from "../../../projectWork.ts";
import { placeWaiting, type Where } from "../../../wizard/audit/index.ts";
import { makeEntry } from "../features/entryLink.ts";
import type { WizardSession } from "../session.ts";
import { AuditPanel } from "./AuditPanel.tsx";
import { AuditCtx, type AuditUi, useAuditRun } from "./auditStore.tsx";

export interface GoRef {
  current: ((where: Where) => void) | null;
}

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

  const setOpen = useCallback((next: boolean) => {
    if (next) opener.current = document.activeElement;
    setOpenState(next);
    if (!next) (opener.current as HTMLElement | null)?.focus?.();
  }, []);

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

  const ui: AuditUi = { run, open, setOpen };
  const waiting = state.inputs.adopt?.unplaced.length ?? 0;
  const frame = state.frame;
  return (
    <AuditCtx.Provider value={ui}>
      {children}
      {open && state.phase === "ready" && (
        <AuditPanel
          session={session}
          run={run}
          inputs={state.inputs}
          worldName={state.inputs.name}
          built={!!frame}
          waiting={waiting}
          onClose={() => setOpen(false)}
          onGo={(w) => {
            if (goRef.current) goRef.current(w);
            if (window.matchMedia("(max-width: 48rem)").matches) setOpen(false);
          }}
          onPlaceWaiting={() => {
            if (!frame) return;
            void session.edit("Place the waiting places", (d) => void placeWaiting(d, frame));
          }}
          onSaveEntry={async (text) => {
            const path = `World audits/${state.inputs.name} audit.md`;
            const r = await makeEntry(work, path, text);
            return r === "made"
              ? `Saved as ${path}, waiting among your unsaved changes.`
              : `${path} is already there; nothing was written over it.`;
          }}
        />
      )}
    </AuditCtx.Provider>
  );
}
