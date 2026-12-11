/**
 * What the trees draw (stage 30, stage 63). Each tree keeps its own ties in the trees library
 * file, saved through the save queue like the pins; `/api/relations` says who they name (titles
 * and dates from the entries), the kinds, the AI's proposals and the relations entries still
 * write. A tree's graph is made from its own ties; nothing here writes to an entry.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { projectKey } from "../projectStorage.ts";
import {
  factsOfTree,
  makeId,
  orientTie,
  type RelationsResponse,
  tieKey,
  type TreeLine,
  TREES,
  type TreesFile,
  type TreeTie,
} from "@frontier/schema";
import { makeEntryId } from "@frontier/vault";
import { ApiFailure } from "../api.ts";
import { onProjectChange } from "../project.ts";
import { projectWork } from "../projectWork.ts";
import { useLibraryFile } from "../sync/libraryFile.ts";
import { type Graph, kindNamed, makeGraph } from "./model.ts";

export interface RelationsState {
  state: "loading" | "ready" | "failed";
  response: RelationsResponse | null;
  error: string | null;
}

let snapshot: RelationsState = { state: "loading", response: null, error: null };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function show(next: Partial<RelationsState>) {
  snapshot = { ...snapshot, ...next };
  for (const l of [...listeners]) l();
}

/**
 * Reads the relations again; what is shown stays until the new answer comes. An answer for a
 * project that is no longer open is dropped: another project has other relations.
 */
export function reloadRelations(): Promise<void> {
  const work = projectWork();
  const mine: Promise<void> = work.api.relations().then(
    (r) => {
      if (work.open() && loading === mine) {
        show({ state: "ready", response: r, error: null });
      }
    },
    (err: unknown) => {
      if (!work.open() || loading !== mine) return;
      show({
        state: snapshot.response ? "ready" : "failed",
        error: err instanceof ApiFailure ? err.message : "The relations could not be read.",
      });
    },
  );
  loading = mine;
  return mine;
}

// Another project has other relations, and another person's view of them may differ (a writer's
// includes their own unsaved text): none are shown until the new project's own are read.
onProjectChange(() => {
  loading = null;
  show({ state: "loading", response: null, error: null });
});

export function useRelations(): RelationsState & { reload: () => Promise<void> } {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
  useEffect(() => {
    // Each screen that shows relations reads them fresh when it opens.
    void reloadRelations();
  }, []);
  return { ...s, reload: reloadRelations };
}

export function useTrees() {
  return useLibraryFile(TREES);
}

/** One tree's ties as a graph; with `proposed`, the AI's proposals drawn too (stage 33). */
export function treeGraph(
  r: RelationsResponse,
  tree: Pick<TreeLine, "ties">,
  opts: { proposed?: boolean } = {},
): Graph {
  return makeGraph(r, factsOfTree(tree), opts);
}

/** The relations entries still write, as a graph: for "Start from the relations in entries". */
export const writtenGraph = (r: RelationsResponse): Graph => makeGraph(r, r.written);

/**
 * Adds a tie to a tree: `word` as it would be said on `from`, naming `other` ("parent" on Wren,
 * naming Corin). Nothing is added when the tree has that tie already. Returns the tie, or null.
 */
export async function addTie(
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>,
  r: Pick<RelationsResponse, "kinds">,
  treeId: string,
  word: string,
  from: string,
  other: string,
  extra: { with?: string | null; how?: string | null; when?: string | null } = {},
): Promise<TreeTie | null> {
  const oriented = orientTie(r.kinds, word, from, other);
  if (!oriented) return null;
  const w = extra.with;
  const tie: TreeTie = {
    id: newTreeId(),
    ...oriented,
    ...(w && w !== oriented.a && w !== oriented.b ? { with: w } : {}),
    ...(extra.how ? { how: extra.how } : {}),
    ...(extra.when ? { when: extra.when } : {}),
  };
  await changeTree(change, treeId, (t) =>
    (t.ties ?? []).some((x) => tieKey(x) === tieKey(tie))
      ? t
      : { ...t, ties: [...(t.ties ?? []), tie] },
  );
  return tie;
}

/** Takes a tie out of a tree. */
export function removeTie(
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>,
  treeId: string,
  tieId: string,
): Promise<void> {
  return changeTree(change, treeId, (t) => ({
    ...t,
    ties: (t.ties ?? []).filter((x) => x.id !== tieId),
  }));
}

/** The trees an entry is in, with its ties there. */
export function treesWith(trees: TreeLine[], key: string): { tree: TreeLine; ties: TreeTie[] }[] {
  return trees
    .map((tree) => ({
      tree,
      ties: (tree.ties ?? []).filter((x) => x.a === key || x.b === key || x.with === key),
    }))
    .filter((x) => x.ties.length > 0 || (x.tree.cards ?? []).includes(key) || x.tree.start === key);
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const newTreeId = (): string => makeEntryId(random);
export const newOpId = (): string => makeId(random);

/** Changes one tree in the trees file. */
export function changeTree(
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>,
  id: string,
  fn: (t: TreeLine) => TreeLine,
): Promise<void> {
  return change((file) => ({ ...file, trees: file.trees.map((t) => (t.id === id ? fn(t) : t)) }));
}

/** Where something is added, seen from the selected card. */
export type AddWhere = "up" | "down" | "pair";

/** The word written on the selected entry for an addition there. */
export function wordFor(g: Graph, kindName: string, where: AddWhere): string {
  const kind = kindNamed(g, kindName);
  if (where === "pair") return g.kinds.find((k) => k.couple)?.name ?? "partner";
  if (!kind?.reverse) return kind?.name ?? kindName;
  return where === "up" ? kind.name : kind.reverse;
}

/** The title on the "+": "Add a parent of Wren", "Add what Wyverns descend from". */
export function addTitle(g: Graph, kindName: string, where: AddWhere, name: string): string {
  const kind = kindNamed(g, kindName);
  if (where === "pair") return `Add a partner of ${name}`;
  if (kind?.family) return where === "up" ? `Add a parent of ${name}` : `Add a child of ${name}`;
  const word = wordFor(g, kindName, where);
  return where === "up" ? `Add: ${name} ${word}…` : `Add: ${name} ${word}…`;
}

const TARGET = () => projectKey("frontier.trees.target");
const targetListeners = new Set<() => void>();

/**
 * The tree accepted AI relations go into (stage 63), outside a tree: the one last chosen on this
 * device, else the first tree. Null while there is no tree.
 */
export function useTargetTree(): [string | null, (id: string) => void, TreeLine[]] {
  const trees = useTrees();
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    targetListeners.add(l);
    return () => void targetListeners.delete(l);
  }, []);
  const list = trees.value?.trees ?? [];
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(TARGET());
  } catch {
    /* none kept */
  }
  const id = list.some((t) => t.id === chosen) ? chosen : (list[0]?.id ?? null);
  const set = (next: string) => {
    try {
      localStorage.setItem(TARGET(), next);
    } catch {
      /* for this visit only */
    }
    for (const l of [...targetListeners]) l();
  };
  return [id, set, list];
}
