import type { PrivateNote } from "@frontier/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api.ts";
import { readOwn, writeOwn } from "../../personStorage.ts";

const NONE: PrivateNote[] = [];
const WHAT = "notes";

/** The notes last read for each entry, kept on this device for the person, to read offline. */
type Kept = Record<string, PrivateNote[]>;
const isKept = (raw: unknown): Kept | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Kept) : null;
/** Entries whose notes are kept on the device; the oldest go first. */
const KEEP_ENTRIES = 200;

function keep(path: string, notes: PrivateNote[]): void {
  const kept = readOwn(WHAT, isKept) ?? {};
  delete kept[path];
  if (notes.length > 0) kept[path] = notes;
  const paths = Object.keys(kept);
  for (const old of paths.slice(0, Math.max(0, paths.length - KEEP_ENTRIES))) delete kept[old];
  writeOwn(WHAT, kept);
}

/**
 * Stage 43: the person's own private notes on an entry. Read when the entry opens; the last list
 * read is kept on the device, so the notes can be read (not changed) with no connection. `set`
 * takes a list the server answered with, after a change.
 */
export function useNotes(
  path: string,
  enabled: boolean,
): {
  notes: PrivateNote[];
  loaded: boolean;
  /** True while what is shown is the device's copy. */
  fromDevice: boolean;
  reload: () => void;
  set: (notes: PrivateNote[]) => void;
} {
  const [state, setState] = useState<{
    path: string;
    list: PrivateNote[];
    fromDevice: boolean;
  } | null>(null);
  const read = useRef(0);
  const set = useCallback(
    (list: PrivateNote[]) => {
      ++read.current;
      setState({ path, list, fromDevice: false });
      keep(path, list);
    },
    [path],
  );
  const load = useCallback(() => {
    if (!enabled) return;
    const mine = ++read.current;
    api.notes(path).then(
      (r) => {
        if (mine !== read.current) return;
        setState({ path, list: r.notes, fromDevice: false });
        keep(path, r.notes);
      },
      () => {
        if (mine !== read.current) return;
        const kept = readOwn(WHAT, isKept)?.[path];
        setState((s) =>
          s?.path === path ? s : { path, list: kept ?? NONE, fromDevice: kept !== undefined },
        );
      },
    );
  }, [path, enabled]);
  useEffect(load, [load]);
  const here = state?.path === path;
  return {
    notes: here ? state.list : NONE,
    loaded: here,
    fromDevice: here && state.fromDevice,
    reload: load,
    set,
  };
}
