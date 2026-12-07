import { NOTE_DEPTH, type PrivateNote } from "@frontier/schema";

/** A note with its follow-ups, as the panel draws it. */
export interface NoteNode {
  note: PrivateNote;
  depth: number;
  kids: NoteNode[];
}

/** The notes as a tree: notes on the entry, each with its follow-ups, in their order. */
export function noteTree(notes: readonly PrivateNote[]): NoteNode[] {
  const byParent = new Map<string | null, PrivateNote[]>();
  const ids = new Set(notes.map((n) => n.id));
  for (const n of notes) {
    // A follow-up whose note is not in the list is shown on the entry, never lost.
    const parent = n.parent && ids.has(n.parent) ? n.parent : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), n]);
  }
  const build = (parent: string | null, depth: number): NoteNode[] =>
    (byParent.get(parent) ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((note) => ({ note, depth, kids: build(note.id, depth + 1) }));
  return build(null, 0);
}

/** How many notes a tree holds, follow-ups included. */
export const countNotes = (nodes: readonly NoteNode[]): number =>
  nodes.reduce((n, x) => n + 1 + countNotes(x.kids), 0);

/** How many levels a note and its follow-ups take: 1 for a note with none. */
export const heightOf = (node: NoteNode): number => 1 + Math.max(0, ...node.kids.map(heightOf));

/** Whether a note may take a follow-up. */
export const canFollowUp = (node: NoteNode): boolean => node.depth + 1 < NOTE_DEPTH;

/** A node and where it is: its siblings, its place among them, and its parent. */
export interface Placed {
  node: NoteNode;
  siblings: NoteNode[];
  index: number;
  parent: NoteNode | null;
}

export function findNode(
  nodes: NoteNode[],
  id: string,
  parent: NoteNode | null = null,
): Placed | null {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.note.id === id) return { node, siblings: nodes, index: i, parent };
    const inside = findNode(node.kids, id, node);
    if (inside) return inside;
  }
  return null;
}

/** The move asked of the server, or null when the note cannot go that way. */
export type Step = "up" | "down" | "in" | "out";
export function stepMove(
  tree: NoteNode[],
  id: string,
  step: Step,
): { parent: string | null; before: string | null } | null {
  const at = findNode(tree, id);
  if (!at) return null;
  const parentId = at.parent?.note.id ?? null;
  if (step === "up") {
    if (at.index === 0) return null;
    return { parent: parentId, before: at.siblings[at.index - 1]!.note.id };
  }
  if (step === "down") {
    if (at.index >= at.siblings.length - 1) return null;
    const after = at.siblings[at.index + 2];
    return { parent: parentId, before: after ? after.note.id : null };
  }
  if (step === "in") {
    // A follow-up of the note above it, at the end of that note's follow-ups.
    const above = at.siblings[at.index - 1];
    if (!above || above.depth + 1 + heightOf(at.node) > NOTE_DEPTH) return null;
    return { parent: above.note.id, before: null };
  }
  // Out: after its note, among that note's siblings.
  if (!at.parent) return null;
  const outer = findNode(tree, at.parent.note.id)!;
  const after = outer.siblings[outer.index + 1];
  return { parent: outer.parent?.note.id ?? null, before: after ? after.note.id : null };
}

/** Whether dropping `id` before `target` keeps it out of its own follow-ups and within the depth. */
export function canDropBefore(tree: NoteNode[], id: string, target: string): boolean {
  if (id === target) return false;
  const moving = findNode(tree, id);
  const at = findNode(tree, target);
  if (!moving || !at) return false;
  if (findNode(moving.node.kids, target)) return false;
  return at.node.depth + heightOf(moving.node) <= NOTE_DEPTH;
}
