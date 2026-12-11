/**
 * Relations between entries and the trees that draw them (stage 30, reshaped in stage 63). Since
 * stage 63 a tree is a canvas that keeps its own ties: nothing a tree does changes an entry. The
 * `relations:` lists that entries had before are read only to copy them into trees once. This
 * file holds the kinds of relation, the trees file (`.frontier/trees.json`, one tree per line)
 * and the shape of `/api/relations`.
 */
import { z } from "zod";
import type { LibraryFileKind, ParsedLibraryFile } from "./libraryFiles.js";
import { mergeLibraryFile, parseLibraryFile, serialiseLibraryFile } from "./libraryFiles.js";
import { VaultPath } from "./state.js";

const Word = z.string().trim().min(1).max(40);

/**
 * A kind of relation. With `reverse` it is above and below: the word is written on the lower
 * entry and names the upper one ("parent: Corin" on Wren), the reverse on the upper ("child:
 * Wren" on Corin). Without it, it reads the same both ways ("partner", "rival").
 */
export const RelKind = z
  .object({
    name: Word,
    reverse: Word.optional(),
    /** Other words for the kind, written on the same side ("mother", "father"). */
    also: z.array(Word).optional(),
    /** Other words for the reverse ("son", "daughter"). */
    reverseAlso: z.array(Word).optional(),
    /** Drawn as a family: partners side by side, children hanging from the couple. */
    family: z.boolean().optional(),
    /** Drawn as a couple beside each other in a family. */
    couple: z.boolean().optional(),
  })
  .passthrough();
export type RelKind = z.infer<typeof RelKind>;

export const BUILT_IN_KINDS: RelKind[] = [
  {
    name: "parent",
    reverse: "child",
    also: ["mother", "father"],
    reverseAlso: ["son", "daughter"],
    family: true,
  },
  { name: "partner", also: ["wife", "husband", "consort", "spouse"], couple: true },
  { name: "descends from", reverse: "gave rise to" },
  { name: "serves", reverse: "served by", also: ["reports to", "vassal of"] },
  { name: "rival", also: ["enemy"] },
];

/** The kinds in use: the built-in ones, then the ones the author made, each name once. */
export function kindsOf(made: RelKind[] | undefined): RelKind[] {
  const out = [...BUILT_IN_KINDS];
  for (const k of made ?? []) {
    if (!wordIn(out, k.name) && !(k.reverse && wordIn(out, k.reverse))) out.push(k);
  }
  return out;
}

function wordIn(kinds: RelKind[], word: string) {
  return findKind(kinds, word) !== null;
}

/** Which kind a written word is, and whether it is the kind's reverse. Letter case is ignored. */
export function findKind(
  kinds: RelKind[],
  word: string,
): { kind: RelKind; reversed: boolean } | null {
  const w = word.trim().toLowerCase();
  for (const kind of kinds) {
    if (kind.name.toLowerCase() === w || kind.also?.some((a) => a.toLowerCase() === w))
      return { kind, reversed: false };
    if (
      kind.reverse &&
      (kind.reverse.toLowerCase() === w || kind.reverseAlso?.some((a) => a.toLowerCase() === w))
    )
      return { kind, reversed: true };
  }
  return null;
}

export const isAboveBelow = (k: RelKind): boolean => k.reverse !== undefined;

// ---------- The trees file ----------

export const TREES_FILE = ".frontier/trees.json";
const TreeId = z.string().regex(/^[a-z0-9]{8}$/);

/**
 * What a tree looks like, chosen in the New tree dialog. "board" (stage 63) places cards by hand
 * and draws any tie as a labelled line; "other" is the automatic look trees made before it had.
 */
export const TreeLook = z.enum(["family", "descent", "hierarchy", "other", "board"]);
export type TreeLook = z.infer<typeof TreeLook>;

/** Who a tie names: an entry's path, or "?" and a name for someone with no entry yet. */
const TieEnd = z.string().trim().min(1).max(400);

/**
 * One tie a tree keeps (stage 63). For a kind with a reverse, `a` is above `b` (the parent);
 * for a kind the same both ways, the two are in path order. A word that is no kind (on a board)
 * is kept as written and reads the same both ways.
 */
export const TreeTie = z
  .object({
    id: TreeId,
    kind: Word,
    a: TieEnd,
    b: TieEnd,
    /** The other parent of `b`, for a child of a couple. */
    with: TieEnd.optional(),
    how: z.string().trim().min(1).max(60).optional(),
    when: z.string().trim().min(1).max(120).optional(),
  })
  .passthrough();
export type TreeTie = z.infer<typeof TreeTie>;

const Spot = z.object({ x: z.number().finite(), y: z.number().finite() });

export const TreeLine = z
  .object({
    id: TreeId,
    name: z.string().trim().min(1).max(120),
    /** The kind of relation that builds it, by name. */
    kind: Word,
    look: TreeLook,
    /** The entry it starts from. */
    start: VaultPath,
    /** Descendants of the start, or the ancestors of `from`. */
    way: z.enum(["down", "up"]).optional(),
    from: VaultPath.optional(),
    /** Down the page, or across it. */
    dir: z.enum(["down", "right"]),
    /** How many generations show before the rest is folded; absent for all. */
    gens: z.number().int().min(1).max(30).optional(),
    /** Kinds drawn over the tree as lines, such as "rival". */
    show: z.array(Word).optional(),
    /** Entries whose branch is folded, and entries opened past `gens`. */
    folded: z.array(VaultPath).optional(),
    opened: z.array(VaultPath).optional(),
    /** Proposed relations are drawn unless this is set (stage 33). */
    hideProposed: z.boolean().optional(),
    /**
     * The tree's own ties (stage 63). A tree from before stage 63 has none written: it is read
     * with the relations it drew then, copied from the entries, until it is next saved.
     */
    ties: z.array(TreeTie).optional(),
    /** How many ties were copied from the entries when the tree was first read with ties. */
    copied: z.number().int().min(0).optional(),
    /** On a board: where each card is, by who it is. */
    places: z.record(z.string(), Spot).optional(),
    /** In the automatic looks: how far a card was dragged from where the layout puts it. */
    nudged: z.record(z.string(), Spot).optional(),
    /** On a board: entries put on it that have no tie yet. */
    cards: z.array(TieEnd).optional(),
  })
  .passthrough();
export type TreeLine = z.infer<typeof TreeLine>;

export const TreesFile = z
  .object({
    version: z.literal(1),
    trees: z.array(TreeLine),
    /** Kinds of relation the author made, beside the built-in ones. */
    kinds: z.array(RelKind).optional(),
    /** Checks the author said are right, as "check|entry|other entry". */
    fine: z.array(z.string()).optional(),
  })
  .passthrough()
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    for (const t of file.trees) {
      if (seen.has(t.id))
        ctx.addIssue({ code: "custom", message: `Two trees have the id ${t.id}.` });
      seen.add(t.id);
    }
  });
export type TreesFile = z.infer<typeof TreesFile>;

const moved = (p: string, from: string, to: string) =>
  p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p;

const renameKeys = <V>(r: Record<string, V>, m: (p: string) => string): Record<string, V> =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [m(k), v]));

/** The trees file after a rename of an entry or a folder. */
export function renameInTrees(file: TreesFile, from: string, to: string): TreesFile {
  const m = (p: string) => moved(p, from, to);
  return {
    ...file,
    trees: file.trees.map((t) => ({
      ...t,
      start: m(t.start),
      ...(t.from ? { from: m(t.from) } : {}),
      ...(t.folded ? { folded: t.folded.map(m) } : {}),
      ...(t.opened ? { opened: t.opened.map(m) } : {}),
      ...(t.ties
        ? {
            ties: t.ties.map((x) => ({
              ...x,
              a: m(x.a),
              b: m(x.b),
              ...(x.with ? { with: m(x.with) } : {}),
            })),
          }
        : {}),
      ...(t.places ? { places: renameKeys(t.places, m) } : {}),
      ...(t.nudged ? { nudged: renameKeys(t.nudged, m) } : {}),
      ...(t.cards ? { cards: t.cards.map(m) } : {}),
    })),
    ...(file.fine
      ? {
          fine: file.fine.map((f) =>
            f
              .split("|")
              .map((part, i) => (i === 0 ? part : m(part)))
              .join("|"),
          ),
        }
      : {}),
  };
}

export const TREES: LibraryFileKind<TreesFile> = {
  name: "trees",
  path: TREES_FILE,
  label: "Trees",
  noun: "trees",
  schema: TreesFile,
  list: "trees",
  topKeys: ["version", "trees", "kinds", "fine"],
  itemKeys: [
    "id",
    "name",
    "kind",
    "look",
    "start",
    "way",
    "from",
    "dir",
    "gens",
    "show",
    "folded",
    "opened",
    "hideProposed",
    "ties",
    "copied",
    "places",
    "nudged",
    "cards",
  ],
  key: (item) => (item as TreeLine).id,
  conflict: "trees_changed_on_both",
  empty: () => ({ version: 1, trees: [] }),
  follow: (file, from, to) => renameInTrees(file, from, to),
};

export const parseTrees = (text: string): ParsedLibraryFile<TreesFile> =>
  parseLibraryFile(TREES, text);
export const serialiseTrees = (file: TreesFile): string => serialiseLibraryFile(TREES, file);
export const mergeTrees = (
  base: TreesFile,
  mine: TreesFile,
  theirs: TreesFile,
): { file: TreesFile; clashes: string[] } => mergeLibraryFile(TREES, base, mine, theirs);

// ---------- /api/relations ----------

/**
 * Someone or something a relation names. `key` is the entry's path, or "?" and the name for a
 * name with no entry yet.
 */
export const RelPerson = z.object({
  key: z.string(),
  title: z.string(),
  path: VaultPath.nullable(),
  type: z.string().nullable(),
  /** Years read from the entry's beginning and ending dates, when they hold a number. */
  born: z.number().nullable(),
  died: z.number().nullable(),
  /** The dates as written, for the card: "212 – 281". */
  dates: z.string().nullable(),
});
export type RelPerson = z.infer<typeof RelPerson>;

/** Where a fact is written: the entry and the item's place in its `relations` list. */
export const RelSource = z.object({
  path: VaultPath,
  index: z.number().int().min(0),
  word: z.string(),
});
export type RelSource = z.infer<typeof RelSource>;

/**
 * One relation, as Frontier reads it from either side. For a kind with a reverse, `a` is the
 * upper one (the parent) and `b` the lower (the child); otherwise the order means nothing.
 */
export const RelFact = z.object({
  kind: z.string(),
  a: z.string(),
  b: z.string(),
  /** The other parent, when the child was written with one. */
  with: z.string().nullable(),
  how: z.string().nullable(),
  when: z.string().nullable(),
  /** Where an entry writes it; empty for a tie a tree keeps. */
  sources: z.array(RelSource),
  /** Set when the entries that write it disagree on `how` or `when`, in words. */
  disagree: z.string().nullable(),
  /** The tie this is, in the tree drawn (stage 63). */
  tie: z.string().optional(),
});
export type RelFact = z.infer<typeof RelFact>;

export const RelationsResponse = z.object({
  kinds: z.array(RelKind),
  /** Everyone a tree's tie, an entry's relations or a proposal names. */
  people: z.array(RelPerson),
  /**
   * The `relations:` lists still written in entries (stage 63: read only, to copy into a tree
   * and to offer to take them out of the entries).
   */
  written: z.array(RelFact),
  /**
   * Relations the AI proposed and the author has not decided (stage 33), in the same shape as
   * facts, with where to decide them. They are never counted in checks.
   */
  proposed: z
    .array(
      z.object({
        kind: z.string(),
        a: z.string(),
        b: z.string(),
        with: z.string().nullable(),
        how: z.string().nullable(),
        when: z.string().nullable(),
        proposal: z.string(),
        op: z.string(),
        /** The entry it would be saved on, and the word written there. */
        path: VaultPath,
        word: z.string(),
        /** The other one as the text names them, and the entry they were matched to. */
        who: z.string(),
        whoPath: VaultPath.nullable(),
        quote: z.string(),
        words: z.string(),
        stated: z.boolean(),
        also: z.array(z.object({ path: VaultPath, quote: z.string(), words: z.string() })),
        match: z.enum(["title", "alias", "none"]),
        maybe: VaultPath.nullable(),
        warning: z.string().nullable(),
      }),
    )
    .optional(),
  /** Entries never read for relations, for the Trees page's "Find relations" card. */
  unread: z.number().int().min(0).optional(),
  /** Words written that are not a kind, with where. They are kept and not drawn. */
  unknown: z.array(z.object({ path: VaultPath, index: z.number().int(), word: z.string() })),
});
export type RelationsResponse = z.infer<typeof RelationsResponse>;

/** `POST /api/relations/clear`: takes the `relations:` lists out of these entries, as drafts. */
export const ClearRelationsRequest = z.object({ paths: z.array(VaultPath).min(1).max(5000) });
export type ClearRelationsRequest = z.infer<typeof ClearRelationsRequest>;

// ---------- Ties ----------

/** A key for a tie that ignores its id: the same kind between the same two. */
export const tieKey = (t: { kind: string; a: string; b: string }): string =>
  `${t.kind}|${t.a}|${t.b}`;

/**
 * A tie for `kind` written from `from` to `other`, as an entry would have written it: the word on
 * `from` names `other` ("parent" on Wren naming Corin says Corin is above). Unknown words keep
 * their spelling and read the same both ways. Null for a tie of someone with themselves.
 */
export function orientTie(
  kinds: RelKind[],
  word: string,
  from: string,
  other: string,
): { kind: string; a: string; b: string } | null {
  if (from === other) return null;
  const found = findKind(kinds, word);
  if (found?.kind.reverse) {
    const [a, b] = found.reversed ? [from, other] : [other, from];
    return { kind: found.kind.name, a, b };
  }
  const kind = found?.kind.name ?? word.trim();
  const [a, b] = from < other ? [from, other] : [other, from];
  return { kind, a, b };
}

/** A tree's ties as facts, for drawing. */
export function factsOfTree(t: Pick<TreeLine, "ties">): RelFact[] {
  return (t.ties ?? []).map((x) => ({
    kind: x.kind,
    a: x.a,
    b: x.b,
    with: x.with ?? null,
    how: x.how ?? null,
    when: x.when ?? null,
    sources: [],
    disagree: null,
    tie: x.id,
  }));
}

/**
 * The relations written in entries that a tree from before stage 63 drew: those of its kind (and,
 * for a family, partners; and the kinds drawn over it), reachable from where it starts.
 */
export function factsReachable(
  facts: RelFact[],
  kinds: RelKind[],
  t: Pick<TreeLine, "kind" | "start" | "from" | "show">,
): RelFact[] {
  const kind = findKind(kinds, t.kind)?.kind;
  const names = new Set<string>([kind?.name ?? t.kind]);
  if (kind?.family) for (const k of kinds) if (k.couple) names.add(k.name);
  for (const s of t.show ?? []) names.add(findKind(kinds, s)?.kind.name ?? s);
  const useful = facts.filter((f) => names.has(f.kind));
  const by = new Map<string, RelFact[]>();
  const link = (k: string, f: RelFact) => by.set(k, [...(by.get(k) ?? []), f]);
  for (const f of useful) {
    link(f.a, f);
    link(f.b, f);
    if (f.with) link(f.with, f);
  }
  const seen = new Set<string>();
  const out = new Set<RelFact>();
  const todo = [t.start, ...(t.from ? [t.from] : [])];
  while (todo.length) {
    const k = todo.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const f of by.get(k) ?? []) {
      out.add(f);
      for (const n of [f.a, f.b, f.with]) if (n && !seen.has(n)) todo.push(n);
    }
  }
  return useful.filter((f) => out.has(f));
}

/**
 * An id for a tie made from a written relation, the same each time it is made from the same one,
 * so two reads of a tree not yet saved agree: eight letters and digits from the tie's key.
 */
export function stableTieId(key: string, salt = 0): string {
  let h1 = 0x811c9dc5 ^ salt;
  let h2 = 0x01000193 + salt;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 + c, 0x5bd1e995) ^ (h2 >>> 13);
  }
  const s = ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).replace(/[^a-z0-9]/g, "");
  return (s + "00000000").slice(0, 8);
}

/** Facts made into ties. Their ids come from the facts, so the same facts make the same ties. */
export function tiesOfFacts(facts: RelFact[]): TreeTie[] {
  const seen = new Set<string>();
  const ids = new Set<string>();
  const out: TreeTie[] = [];
  for (const f of facts) {
    const key = tieKey(f);
    if (seen.has(key)) continue;
    seen.add(key);
    let salt = 0;
    let id = stableTieId(key);
    while (ids.has(id)) id = stableTieId(key, ++salt);
    ids.add(id);
    out.push({
      id,
      kind: f.kind,
      a: f.a,
      b: f.b,
      ...(f.with ? { with: f.with } : {}),
      ...(f.how ? { how: f.how } : {}),
      ...(f.when ? { when: f.when } : {}),
    });
  }
  return out;
}

/**
 * The trees file as read since stage 63: each tree that has no ties of its own yet gets the
 * relations it drew from the entries, and says how many were copied. Nothing else changes.
 */
export function withCopiedTies(file: TreesFile, facts: RelFact[]): TreesFile {
  if (file.trees.every((t) => t.ties)) return file;
  const kinds = kindsOf(file.kinds);
  return {
    ...file,
    trees: file.trees.map((t) => {
      if (t.ties) return t;
      const ties = tiesOfFacts(factsReachable(facts, kinds, t));
      return { ...t, ties, copied: ties.length };
    }),
  };
}
