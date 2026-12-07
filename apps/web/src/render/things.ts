/**
 * The three kinds of thing Frontier keeps outside the vault that an entry can name in a link
 * (stage 44): maps, chronicles and trees. `[[Name]]` opens one, `![[Name]]` shows it in the page.
 * A note or picture with the same name wins (the server resolves those first); `map:`,
 * `chronicle:` and `tree:` in front of the name choose the kind.
 */
import { useEffect, useState } from "react";
import { TREES } from "@frontier/schema";
import { projectWork } from "../projectWork.ts";
import { onProjectChange } from "../project.ts";
import { libraryFileClient } from "../sync/libraryFile.ts";

export type ThingKind = "map" | "chronicle" | "tree";

export interface Thing {
  kind: ThingKind;
  id: string;
  title: string;
  /** For a map: its kind, which decides how an embed draws it. */
  mapKind?: "sphere" | "flat" | "stars" | "system";
}

export const THING_WORD: Record<ThingKind, string> = {
  map: "Map",
  chronicle: "Chronicle",
  tree: "Tree",
};

/** The order a bare name is looked for in, when two kinds share it. */
const ORDER: ThingKind[] = ["map", "chronicle", "tree"];
const PREFIX = /^(map|chronicle|tree):\s*/i;

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** The thing a link's target names, or null. `target` is what is written between the brackets. */
export function findThing(things: readonly Thing[], target: string): Thing | null {
  const m = PREFIX.exec(target.trim());
  const kind = m ? (m[1]!.toLowerCase() as ThingKind) : null;
  const name = norm(m ? target.trim().slice(m[0].length) : target);
  if (name === "") return null;
  const same = things.filter((t) => norm(t.title) === name && (!kind || t.kind === kind));
  same.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return same[0] ?? null;
}

/**
 * What to write after "[[" to name `thing`: its title, with the kind in front when another thing
 * or a note of the same name could be taken for it.
 */
export function thingText(
  thing: Thing,
  things: readonly Thing[],
  noteNames: readonly string[] = [],
): string {
  const name = norm(thing.title);
  const clash =
    things.some((t) => t !== thing && norm(t.title) === name) ||
    noteNames.some((n) => norm(n) === name);
  return clash ? `${thing.kind}:${thing.title}` : thing.title;
}

let cache: { at: number; things: Thing[] } | null = null;
onProjectChange(() => (cache = null));

/** Every map, chronicle and tree of the open project, read again after 30 seconds. */
export async function loadThings(): Promise<Thing[]> {
  if (cache && Date.now() - cache.at < 30_000) return cache.things;
  const work = projectWork();
  const trees = libraryFileClient(TREES);
  const [maps, chronicles] = await Promise.all([
    work.api.maps(),
    work.api.chronicles(),
    trees.start().catch(() => undefined),
  ]);
  const things: Thing[] = [
    ...maps.maps.map((m) => ({
      kind: "map" as const,
      id: m.id,
      title: m.title,
      mapKind: m.space.kind,
    })),
    ...chronicles.chronicles.map((c) => ({ kind: "chronicle" as const, id: c.id, title: c.title })),
    ...(trees.current().value?.trees ?? []).map((t) => ({
      kind: "tree" as const,
      id: t.id,
      title: t.name,
    })),
  ];
  if (work.open()) cache = { at: Date.now(), things };
  return things;
}

/** The things of the open project; empty until they are read, and when they cannot be. */
export function useThings(enabled = true): { things: Thing[]; ready: boolean } {
  const [state, setState] = useState<{ things: Thing[]; ready: boolean }>({
    things: cache?.things ?? [],
    ready: cache !== null,
  });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadThings().then(
      (things) => live && setState({ things, ready: true }),
      () => live && setState((s) => ({ ...s, ready: true })),
    );
    return () => {
      live = false;
    };
  }, [enabled]);
  return state;
}
